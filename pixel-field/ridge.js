import { sampleNeighborhood } from './distance.js';

const rad = Math.PI / 180;
const wrap = a => ((a % 360) + 540) % 360 - 180;
const clamp = (a, limit) => Math.max(-limit, Math.min(limit, a));

// Find two-sided local maxima of Z across the tangent. Fit the vertex of
// each three-sample parabola, counting a tied pair of maxima only once.
function peaks(grid, size) {
  const columns = new Map();
  const pitch = grid.cellPitch;
  for (const {dx, dy, d} of grid.samples) {
    if (Math.abs(dx) > (size - 2) / 2) continue;
    if (!columns.has(dx)) columns.set(dx, new Map());
    columns.get(dx).set(dy, d);
  }
  const all = [];
  for (const [x, column] of columns) {
    const list = [];
    for (const [y, z] of column) {
      const a = column.get(y - 1), b = column.get(y + 1);
      if (!(a < z && z >= b) || z <= 1e-6) continue;
      const bend = 2*z - a - b;
      if (bend < 1e-6) continue;
      const d = (b - a) / (2 * bend);
      const h = z + (b - a) * d / 4;
      const left = Math.min(a, column.get(y - 2) ?? a);
      const right = Math.min(b, column.get(y + 2) ?? b);
      const prominence = h - Math.max(left, right);
      if (prominence < 1e-5) continue;
      list.push({u:x*pitch, v:(y+d)*pitch, z:h, strength:Math.sqrt(h * prominence)});
    }
    if (list.length) all.push(list);
  }
  return all;
}

// Score a coherent row of crests. A single high spike cannot win a fit.
function consensus(columns, size, range, follow) {
  let best = null;
  const required = Math.ceil(.6 * (size - 1));
  if (columns.length < required) return null;
  for (let k = -Math.ceil(range*4); k <= Math.ceil(range*4); k++) {
    const v = k / 4;
    const selected = [];
    let total = 0;
    for (const list of columns) {
      let choice, weight = 0;
      for (const p of list) {
        const delta = (p.v - v) / .95;
        const w = p.strength * (1 - delta*delta);
        if (w > weight) { choice = p; weight = w; }
      }
      if (choice) { selected.push(choice); total += weight; }
    }
    if (selected.length < required || selected[0].u >= 0 || selected.at(-1).u <= 0) continue;
    const score = total / (1 + (v / (follow ? 1.25 : size*.28))**2);
    if (!best || score > best.score) best = {selected, score};
  }
  return best;
}

// Weighted least squares for the lateral peak positions and Z heights,
// both evaluated at the midpoint u = 0. u increases along local X.
function fitPeaks(selected) {
  let weight = 0, x = 0, y = 0, z = 0;
  for (const p of selected) {
    weight += p.strength;
    x += p.strength * p.u;
    y += p.strength * p.v;
    z += p.strength * p.z;
  }
  x /= weight; y /= weight; z /= weight;
  let xx = 0, xy = 0, xz = 0;
  for (const p of selected) {
    const w = p.strength * (p.u - x);
    xx += w * (p.u - x);
    xy += w * (p.v - y);
    xz += w * (p.z - z);
  }
  const slope = xy/xx, dz = xz/xx;
  const rms = Math.sqrt(selected.reduce((s,p) =>
    s + p.strength * (p.v - y - slope*(p.u - x))**2, 0) / weight);
  return {offset:y - slope*x, tilt:Math.atan(slope)/rad, z:z - dz*x, dz, rms, support:selected.length};
}

// Use the measured Y peak locations for geometry when the corrected
// rows are constant. Peak height and centring still use the chosen Z.
function measureCrest(grid, width, withPoints = false) {
  const group = consensus(peaks(grid, width), width, .65, true);
  if (!group) return null;
  const fit = fitPeaks(group.selected);
  let points = group.selected;
  if (grid.signedXCorrection) {
    const samples = grid.samples.map(p => ({...p, d:p.beforeZ}));
    const before = consensus(peaks({...grid,samples},width),width,.65,true);
    if (!before) return null;
    points = before.selected;
    const {tilt, rms, support} = fitPeaks(points);
    Object.assign(fit,{tilt, rms, support});
  }
  // Unlike scatter about a fitted line, this penalises tilt and offset.
  fit.flatRms = Math.sqrt(points.reduce((s,p) => s+p.v*p.v,0)/points.length);
  if (withPoints) fit.points = points;
  return fit;
}

// Check the original lattice before trusting peaks created by rotation.
// A ramp has constant Z. A spot has no dominant gradient direction.
function directionalContrast(grid) {
  let xx = 0, yy = 0, xy = 0, lo = Infinity, hi = 0;
  const min = Array(6).fill(Infinity), max = Array(6).fill(-Infinity);
  for (const {signedDifferences: rgb, d} of grid.samples) {
    lo = Math.min(lo,d);
    hi = Math.max(hi,d);
    // Rounding a constant RGB ramp to 8 bits can alternate between two
    // consecutive differences. Require more variation on at least one axis.
    for (let j = 0; j < 12; j++) {
      const i = (j < 6 ? 0 : 3) + j%3;
      min[i] = Math.min(min[i],rgb[j]);
      max[i] = Math.max(max[i],rgb[j]);
    }
    for (let c = 0; c < 3; ++c) {
      const gx = rgb[12+c], gy = rgb[15+c];
      xx += gx*gx; yy += gy*gy; xy += gx*gy;
    }
  }
  return hi-lo > 1e-5 && max.some((v,i) => v-min[i] > 1) &&
    Math.hypot(xx-yy, 2*xy) > .14*(xx+yy);
}

// The search uses continuous image coordinates (positive rows down).
// The optional sampler remeasures peaks in the active display mode.
export function detectRidge(patch, size, heading, follow, measure) {
  const {data, x, y} = patch;
  const reach = follow ? Math.min(1.5, size/5) : size*.34;
  const turn = follow ? 30 : 90;
  // Extra flank samples bracket peaks when the displayed grid has only two rows.
  const sample = (cx, cy, n, a) => sampleNeighborhood(data, cx, cy, n, 'sum', a, 'pixel_area');
  const width = Math.max(5, size);
  const scout = Math.max(7, size);
  if (!directionalContrast(sample(Math.round(x),Math.round(y),scout,0))) return null;
  let best = null;
  function tryAngle(delta) {
    if (Math.abs(delta) > turn) return;
    const angle = heading + delta;
    const group = consensus(peaks(sample(x, y, scout, angle), width), width, reach, follow);
    if (!group) return;
    const score = group.score / (1 + (follow ? (delta/30)**2 : 0));
    if (!best || score > best.score) best = {...group, score, angle};
  }
  for (let d = -turn; d <= turn; d += 6) tryAngle(d);
  if (!best) return null;
  const coarse = best.angle - heading;
  for (let i = -5; i <= 5; ++i) tryAngle(coarse + i);

  // Intersect the fitted line with the previous normal on every follow
  // step. Recentring therefore never changes the requested forward step.
  let angle = best.angle, cx = x, cy = y;
  let fit = fitPeaks(best.selected);
  const adjust = (gain = 1) => {
    const next = angle + gain * clamp(fit.tilt, 12);
    if (follow && Math.abs(next-heading) > turn) return false;
    const normal = (follow ? heading : next) * rad;
    const shift = gain * fit.offset * Math.cos((next-angle)*rad) / Math.cos(next*rad-normal);
    cx -= shift*Math.sin(normal);
    cy += shift*Math.cos(normal);
    angle = next;
    return Math.hypot(cx-x, cy-y) <= reach + 1e-6;
  };
  if (!adjust()) return null;
  if (!follow && Math.cos((angle-heading)*rad) < 0) angle += 180;
  const guarded = size === 3;
  for (let pass = 0; pass < 6; ++pass) {
    const grid = (measure ?? sample)(cx, cy, width, angle);
    fit = measureCrest(grid, width);
    if (!fit) return null;
    if (Math.abs(fit.offset) < .02 && Math.abs(fit.tilt) < .2) break;
    if (pass < 5 && !adjust(.72)) return null;
  }
  if (fit.rms > .55 || Math.abs(fit.offset) > .25 || Math.abs(fit.tilt) > 6) return null;
  angle = wrap(angle);
  const tx = Math.cos(angle*rad), ty = Math.sin(angle*rad);
  return {x:cx, y:cy, angle, tx, ty, ...fit, guarded};
}

// Subtract the sag of a trial circle from the observed peak locations.
// k is signed inverse radius. A search in k passes smoothly through a line.
function arcResidual(points, k) {
  return fitPeaks(points.map(p => {
    const sag = k*p.u*p.u / (1+Math.sqrt(1-(k*p.u)**2));
    return {...p, v:p.v-sag};
  }));
}

// Fit a single arc for one forward step. Scout the crest without bending,
// use geometry to shortlist radii, then resample the ORIGINAL pixel areas
// for the finalists. Only an actual reduction on the resampled grid counts.
export function followRidge(patch, size, heading, direction = 'sum', priorK = 0) {
  const {data,x,y} = patch;
  const n = Math.max(5,size);
  const maxK = 1/(n/2+.05);
  const reach = Math.min(1.5,size/5);
  const nx = -Math.sin(heading*rad), ny = Math.cos(heading*rad);
  const read = (cx,cy,w,a,k=0) => sampleNeighborhood(data,cx,cy,w,direction,a,'pixel_area',
    k ? {crossAxis:'dy',tilt:0,curvature:k} : null);
  const seed = detectRidge(patch,size,heading,true,read);
  if (!seed && !priorK) return null;
  // On tight curves the straight-grid detector can lose the outer columns.
  // A previous curvature gives a second, local prediction of the turn.
  const guess = Math.asin(clamp(priorK*size/4,.5));
  const initialAngle = seed ? heading+wrap(seed.angle-heading) : heading+guess/rad;
  const initialShift = seed ? (seed.x-x)*nx+(seed.y-y)*ny : Math.tan(guess/2)*size/4;

  function evaluate(angle,shift,k) {
    const tick = Math.round(angle*10);
    angle = tick/10;
    if (Math.abs(angle-heading) > 30+1e-8 || Math.abs(shift)>reach || Math.abs(k)>maxK) return null;
    const cx = x+shift*nx, cy = y+shift*ny;
    const fit = measureCrest(read(cx,cy,n,angle,k),n,true);
    if (!fit || !(fit.z>0)) return null;
    const score = fit.flatRms + .6*(1-fit.support/(n-1));
    return {...fit,x:cx,y:cy,angle,shift,k,score};
  }
  function refine(angle,shift,k,passes) {
    let best = null;
    for (let i=0; i<passes; i++) {
      const current = evaluate(angle,shift,k);
      if (!current) break;
      if (!best || current.score<best.score) best=current;
      if (Math.abs(current.offset)<.012 && Math.abs(current.tilt)<.1) break;
      shift += .7*current.offset / Math.cos((current.angle-heading)*rad);
      angle = current.angle + .7*clamp(current.tilt,5);
    }
    return best;
  }
  function fineAngle(base) {
    if (!base) return null;
    let best = base;
    // Walk in tenths of a degree until the local score stops improving.
    // Keep the search close to the same crest on noisy, competing ridges.
    const visited = new Set([Math.round(base.angle*10)]);
    for (let i=0; i<10; ++i) {
      const centre=best;
      for (const d of [-1,1]) {
        const tick=Math.round(centre.angle*10)+d;
        if (visited.has(tick)) continue;
        visited.add(tick);
        const p = evaluate(tick/10,base.shift,base.k);
        if (p && p.support>=base.support && p.score<best.score && p.flatRms<best.flatRms) best=p;
      }
      if (best===centre) break;
    }
    return best;
  }
  const straight = fineAngle(refine(initialAngle,initialShift,0,3));
  let best = straight;
  if (straight && straight.flatRms>.01) {
    // Search both signs, including curvatures tighter and gentler than
    // the previous step. The local linear term predicts the tangent change.
    let guessK=0, minRms=Infinity;
    let step=maxK/24;
    for (const count of [24,4]) {
      const centre = guessK;
      for (let i=-count; i<=count; i++) {
        const k=centre+i*step;
        if (Math.abs(k)>maxK) continue;
        const {rms}=arcResidual(straight.points,k);
        if (rms<minRms) { guessK=k; minRms=rms; }
      }
      step/=4;
    }
    const tried = new Set();
    function trial(k,passes) {
      if (!k || Math.abs(k)>maxK || tried.has(k)) return;
      tried.add(k);
      const arc=arcResidual(straight.points,k);
      const angle=straight.angle+arc.tilt;
      const shift=straight.shift+arc.offset/Math.cos((angle-heading)*rad);
      const fit=refine(angle,shift,k,passes);
      if (!fit || fit.support<straight.support || fit.z<straight.z*.75 ||
        Math.abs(fit.offset)>.25 || Math.abs(fit.tilt)>6) return;
      if (fit.flatRms<best.flatRms && fit.rms<=straight.rms+.005) best=fit;
    }
    const probe = Math.max(maxK/48,Math.abs(guessK));
    trial(guessK,4);
    trial(probe,2);
    trial(-probe,2);
    trial(priorK,2);
    const centre = best.k || guessK;
    const spacing = Math.max(maxK/96,Math.abs(centre)*.25);
    for (const sign of [-1,1]) trial(centre+sign*spacing,3);
    if (best.k) {
      const local=best.k;
      for (const sign of [-1,1]) trial(local+sign*spacing/3,3);
      best=fineAngle(best);
    }
    // Suppress small changes in radius driven by interpolation jitter.
    if (straight.flatRms-best.flatRms < Math.max(.01,.05*straight.flatRms)) best=straight;
  } else if (!straight && priorK) {
    const scout=Math.max(n,7);
    const raw=sampleNeighborhood(data,Math.round(x),Math.round(y),scout,'sum',0,'pixel_area');
    if (!directionalContrast(raw)) return null;
    best=fineAngle(refine(initialAngle,initialShift,priorK,5));
  }
  if (!best || best.rms>.55 || Math.abs(best.offset)>.25 || Math.abs(best.tilt)>6) return null;
  const {points,score,shift,k,...result}=best;
  const angle=Math.round(wrap(best.angle)*10)/10;
  return {...result,angle,tx:Math.cos(angle*rad),ty:Math.sin(angle*rad),guarded:size===3,
    autoRadius:true, radius:k ? 1/k : null, straightRms:straight?.flatRms ?? null};
}
