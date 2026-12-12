import { noisePanel } from './noise-ui.js';
import { makeCurvedRGBExport, makeDistanceCSV, maximumDistance, neighborhoodPatchExtent, sampleNeighborhood } from './distance.js';
import { curvedOutline } from './curvature.js';
import { SurfaceViewer, drawAxes } from './viewer.js';
import { detectRidge, followRidge } from './ridge.js';
import { fitBottom, bottomCSV } from './bottom.js';

const byId = (id) => document.getElementById(id);
const imageCanvas = byId('image-canvas');
let imageWidth, imageHeight, tile, loading, generation = 0;
const host = window.frameElement?.fieldHost;
const imageStage = byId('image-stage');
const imageFrame = byId('image-frame');
const pixels = imageCanvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
const correctedSquare = byId('corrected-square');
const correctedCanvas = byId('corrected-square-canvas');
const correctedPixels = correctedCanvas.getContext('2d');
const transformedSquare = byId('transformed-square');
const transformedCanvas = byId('transformed-square-canvas');
const transformedPixels = transformedCanvas.getContext('2d');
const fileInput = byId('file-input');
const direction = byId('direction');
const surfaceLayout = byId('surface-layout');
const showVectors = byId('show-vectors');
const bottomEnabled = byId('fit-bottom');
const bottomModel = byId('fit-model');
const showMeasurements = byId('show-measurements');
let probe = null;
const rotation = byId('rotation');
const centerX = byId('center-x');
const centerY = byId('center-y');
const angleCorrection = byId('angle-correction');
const halfPixelAveraging = byId('half-pixel-averaging');
const curvatureAdjustment = byId('curvature-adjustment');
const curvatureRadius = byId('curvature-radius');
const twoRadii = byId('two-radii');
const leftRadius = byId('left-radius');
const rightRadius = byId('right-radius');
const thirdRadius = byId('third-radius');
const arcCount = byId('arc-count');
const arcSigns = [1, 2, 3].map(i => byId('arc-sign-' + i));
const radiusIncrease = byId('radius-increase');
const radiusDecrease = byId('radius-decrease');
const curvedRGBExport = byId('export-curved-rgb');
const curvedFootprint = byId('curved-footprint');
const curvedFootprintContext = curvedFootprint.getContext('2d');
const samplingLabels = {
  pixel_area: 'pixel-area averaging',
  bilinear_point: 'centre-point sampling',
  half_pixel: 'half-pixel averaging',
};
const sweepSlider = byId('sweep-slider');
const sweepPlay = byId('sweep-play');
const sweepPrev = byId('sweep-prev');
const sweepNext = byId('sweep-next');
const sweepExport = byId('export-sweep');
const sweepStep = Number(sweepSlider.step);
const sweepLast = Number(sweepSlider.max) / sweepStep;
const sizeButtons = [...document.querySelectorAll('[data-size]')];
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
let point = null;
let size = Number(sizeButtons.find((button) => button.getAttribute('aria-pressed') === 'true').dataset.size);
let imageName = '',materialSource;
let last = null;
let imageRequest = 0;
let viewer = null;
let beforeViewer = null;
let sweep = null;
let playTimer = null;
let playing = false;
const imageView = { zoom: 1, x: 0, y: 0 };
let imageDrag = null;

// A parent index records the actual path even when a user resumes an
// earlier point. Positions and tangents stay at full source precision.
const ridgeList = byId('ridge-points');
const fitRidgeRadius = byId('fit-ridge-radius');
const ridgeLog = byId('ridge-log');
const ridgeBody = byId('ridge-log-body');
const ridgeFields = [direction, angleCorrection, halfPixelAveraging, curvatureAdjustment,
  curvatureRadius, twoRadii, arcCount, ...arcSigns, leftRadius, rightRadius, thirdRadius];
const ridgeMemory = new Map();
let ridgeKey, ridgeSaved = true, ridgePoints = [], ridgeIndex = -1;

function ridgeSettings() {
  return ridgeFields.map(input => input.type === 'checkbox' ? input.checked : input.value);
}

function activeRidge() {
  const r = ridgePoints[ridgeIndex];
  return r && point && point.x === r.x && point.y === r.y && rotationDegrees() === r.angle &&
    size === r.size && ridgeSettings().every((value,i) => value === r.settings[i]) ? r : null;
}

function storeRidge() {
  if (host?.view) { rebuildRidgeList(); return; }
  ridgeMemory.set(ridgeKey, ridgePoints);
  try {
    localStorage.setItem(ridgeKey, JSON.stringify(ridgePoints));
    ridgeSaved = true;
  } catch {
    ridgeSaved = false;
  }
  rebuildRidgeList();
}

function loadRidge(key) {
  ridgeKey = 'pixel-field:ridge:v1:' + key;
  ridgeIndex = -1;
  ridgePoints = ridgeMemory.get(ridgeKey) ?? [];
  ridgeSaved = true;
  try {
    const saved = JSON.parse(localStorage.getItem(ridgeKey) || '[]');
    if (!ridgeMemory.has(ridgeKey) && Array.isArray(saved) && saved.every((r,i) =>
      r && [r.x,r.y,r.angle,r.tx,r.ty,r.z,r.dz,r.rms].every(Number.isFinite) &&
      Number.isInteger(r.parent) && r.parent >= -1 && r.parent < i &&
      sizeButtons.some(b => Number(b.dataset.size) === r.size) &&
      Array.isArray(r.settings) && r.settings.length === ridgeFields.length)) ridgePoints = saved;
  } catch {
    ridgeSaved = false;
  }
  rebuildRidgeList();
}

// Read the saved grid, including points from earlier versions. A disabled
// radius input may still contain the last manual value on a straight grid.
function recordedRadii(p) {
  const value = field => p.settings[ridgeFields.indexOf(field)];
  if (!value(curvatureAdjustment)) return [];
  if (!value(twoRadii)) return [Number(value(curvatureRadius))];
  return [leftRadius,rightRadius,thirdRadius].slice(0,Number(value(arcCount)))
    .map((field,i) => Number(value(field))*Number(value(arcSigns[i])));
}

function radiusLabel(p) {
  const radii = recordedRadii(p);
  return radii.length ? radii.map(r => (r>0 ? '+' : '')+number.format(r)).join(' / ') : '∞';
}

function renderRidgeLog() {
  if (!ridgeLog.open) return;
  const fragment = document.createDocumentFragment();
  for (let i=ridgePoints.length-1; i>=0; --i) {
    const r = ridgePoints[i];
    const tr = document.createElement('tr');
    const recall = document.createElement('button');
    recall.type = 'button';
    recall.textContent = '#' + (i+1);
    recall.dataset.point = i;
    tr.insertCell().append(recall);
    const cells = [r.parent<0 ? '—' : '#'+(r.parent+1), r.x.toFixed(2)+', '+r.y.toFixed(2),
      formatAngle(r.angle),radiusLabel(r),r.straightRms?.toFixed(3) ?? '—',
      r.flatRms?.toFixed(3) ?? '—',r.autoRadius ? 'Auto' : r.parent<0 ? 'Detect' : 'Manual'];
    for (const label of cells) tr.insertCell().textContent = label;
    fragment.append(tr);
  }
  ridgeBody.replaceChildren(fragment);
  ridgeBody.parentElement.parentElement.scrollTop = 0;
  highlightRidgeLog();
}

function highlightRidgeLog() {
  if (!ridgeLog.open) return;
  ridgeBody.querySelector('[aria-current]')?.removeAttribute('aria-current');
  if (activeRidge()) ridgeBody.rows[ridgePoints.length-1-ridgeIndex]?.setAttribute('aria-current','true');
}

ridgeLog.addEventListener('toggle',renderRidgeLog);
ridgeBody.addEventListener('click', event => {
  const btn = event.target.closest('button[data-point]');
  if (btn) recallRidge(Number(btn.dataset.point));
});

function rebuildRidgeList() {
  const count = ridgePoints.length;
  const placeholder = new Option(count ? count + ' saved · Recall point' : 'No saved points', '');
  placeholder.disabled = true;
  ridgeList.replaceChildren(placeholder);
  ridgePoints.forEach((p, i) => ridgeList.add(new Option(
    '#' + (i+1) + ' · R ' + radiusLabel(p) + ' · ' + formatAngle(p.angle) + ' · ' + p.x.toFixed(2) + ', ' + p.y.toFixed(2), i)));
  ridgeList.disabled = byId('undo-ridge').disabled = byId('export-ridge').disabled = !count;
  ridgeLog.hidden = !count;
  renderRidgeLog();
}

function refreshRidge() {
  const r = activeRidge();
  byId('detect-ridge').disabled = !point;
  byId('step-ridge').disabled = byId('reverse-ridge').disabled = !r;
  byId('zoom-ridge').hidden = !r;
  byId('ridge-stride').textContent = '¼ square · ' + (size/4).toFixed(2) + ' px';
  byId('ridge-warning').hidden = true;
  ridgeList.value = r ? String(ridgeIndex) : '';
  highlightRidgeLog();
  const result = byId('ridge-result');
  result.replaceChildren();
  function add(label, bold = false) {
    const item = document.createElement(bold ? 'b' : 'span');
    item.textContent = label;
    result.append(item);
  }
  if (r) {
    add('Peak (' + r.x.toFixed(2) + ', ' + r.y.toFixed(2) + ') · Z ' + r.z.toFixed(2), true);
    add('T = X (' + r.tx.toFixed(3) + ', ' + r.ty.toFixed(3) + ') · ' + formatAngle(r.angle));
    add('R ' + radiusLabel(r) + (recordedRadii(r).length ? ' px' : ' · straight'));
    if (r.autoRadius) {
      const baseline = r.straightRms == null ? '' : r.straightRms.toFixed(3)+' → ';
      add('Centreline RMS ' + baseline + r.flatRms.toFixed(3) + ' px');
    }
    add('dZ/ds ' + r.dz.toFixed(2));
    add('Line RMS ' + r.rms.toFixed(3) + ' px · ' + r.support + '/' + (Math.max(size,5)-1) + ' columns' +
      (r.guarded ? ' · 5×5 fit' : ''));
    add(ridgePoints.length + ' saved');
  } else {
    add('Select a point near a Z crest, then detect a ridge.' +
      (size === 3 ? ' A 5×5 fit checks both sides of the peak.' : '') +
      (ridgePoints.length ? ' Recall a saved point to continue.' : ''));
  }
  if (!ridgeSaved) add('Session only · Export CSV to keep a copy.');
}

function ridgeWarning(message) {
  byId('ridge-warning').textContent = message;
  byId('ridge-warning').hidden = false;
}

function centerRidge(zoomIn) {
  const frame = imageFrame.getBoundingClientRect();
  const width = frame.width / imageView.zoom, height = frame.height / imageView.zoom;
  const scale = width / imageWidth;
  if (zoomIn) imageView.zoom = Math.max(1, Math.min(20, imageStage.clientHeight / (size*2.8)) / scale);
  const w = width * imageView.zoom, h = height * imageView.zoom;
  const x = ((point.x+.5)/imageWidth - .5)*w;
  const y = ((point.y+.5)/imageHeight - .5)*h;
  const dx = imageView.x+x, dy = imageView.y+y;
  if (!zoomIn && Math.abs(dx) < imageStage.clientWidth*.4 && Math.abs(dy) < imageStage.clientHeight*.4) return;
  imageView.x = -x + Math.min(70, imageStage.clientWidth*.12);
  imageView.y = -y + Math.min(38, imageStage.clientHeight*.09);
  applyImageView();
}

function recallRidge(index) {
  const r = ridgePoints[index];
  if (!r) return;
  ridgeIndex = index;
  size = r.size;
  for (const button of sizeButtons) button.setAttribute('aria-pressed', String(Number(button.dataset.size) === size));
  syncSweepVisibility();
  ridgeFields.forEach((input,i) => {
    if (input.type === 'checkbox') input.checked = r.settings[i];
    else input.value = r.settings[i];
  });
  rotation.value = r.angle;
  select(r.x,r.y);
  centerRidge(false);
}

function traceRidge(sign) {
  if (loading || !last) return;
  const prev = sign ? activeRidge() : null;
  if (!point || (sign && !prev)) return;
  stopPlayback();
  syncSweepControls();
  const auto = prev && fitRidgeRadius.checked;
  if (!auto && curvatureAdjustment.checked && (!last.neighborhood.curvatureModel ||
    (size === 3 && (last.neighborhood.signedRadii ?? [requestedRadius()]).some(r => !validRadius(r,5))))) {
    return ridgeWarning('Set each radius magnitude above ' + Math.max(size,5)/2 + ' px for this fit.');
  }
  const stride = sign*size/4;
  const predicted = prev ? {x:prev.x+stride*prev.tx, y:prev.y+stride*prev.ty} : point;
  const inside = p => p.x >= 0 && p.x <= imageWidth-1 && p.y >= 0 && p.y <= imageHeight-1;
  if (!inside(predicted)) return ridgeWarning('The next step leaves the image. The trace is unchanged.');
  const extent = Math.max(7,size)*2;
  const patch = readPatch(extent, predicted);
  const heading = rotationDegrees() + (sign < 0 ? 180 : 0);
  const method = selectedSamplingMethod();
  const prior = prev ? recordedRadii(prev) : [];
  const priorK = prior.length === 1 ? sign/prior[0] : 0;
  const fit = auto ? followRidge(patch, size, heading, direction.value, priorK) :
    detectRidge(patch, size, heading, !!prev, (x,y,n,angle) =>
      sampleForView({data:patch.data,x,y}, n, direction.value, angle, method));
  const peak = fit && {...fit, x:predicted.x + (fit.x - patch.x), y:predicted.y + (fit.y - patch.y)};
  if (!peak || !inside(peak)) {
    return ridgeWarning('No consistent peak with data on both sides. Try a closer starting point, a wider square or Centered X + Y. The trace is unchanged.');
  }
  const lateral = (peak.y-predicted.y)*(prev?.tx ?? peak.tx) - (peak.x-predicted.x)*(prev?.ty ?? peak.ty);
  if (auto) {
    angleCorrection.checked = true;
    halfPixelAveraging.checked = twoRadii.checked = false;
    curvatureAdjustment.checked = fit.radius !== null;
    curvatureRadius.value = fit.radius ?? '';
  }
  ridgePoints.push({...peak, size, parent:prev ? ridgeIndex : -1, stride, lateral, settings:ridgeSettings()});
  storeRidge();
  if (bottomEnabled.checked) showMeasurements.checked = true;
  recallRidge(ridgePoints.length-1);
}

function drawRidgePath(ctx, x, y, sx, sy) {
  if (!ridgePoints.length) return;
  const px = p => x + (p.x - point.x)*sx, py = p => y + (p.y - point.y)*sy;
  ctx.save();
  ctx.beginPath();
  for (const p of ridgePoints) {
    const q = ridgePoints[p.parent];
    if (!q) continue;
    ctx.moveTo(px(q), py(q));
    ctx.lineTo(px(p), py(p));
  }
  ctx.strokeStyle = '#37132a';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = '#ff87bc';
  ctx.lineWidth = 2;
  ctx.stroke();
  const active = activeRidge();
  for (const p of ridgePoints) {
    if (px(p) < -20 || py(p) < -20 || px(p) > ctx.canvas.width+20 || py(p) > ctx.canvas.height+20) continue;
    // Show saved directions once individual steps can be distinguished.
    const gap = p.size/4 * Math.min(sx,sy);
    if (gap >= 16 && p !== active) {
      ctx.save();
      ctx.translate(px(p),py(p));
      ctx.rotate(Math.atan2(p.ty*sy,p.tx*sx));
      const len = Math.min(15,gap*.48);
      ctx.beginPath();
      ctx.moveTo(0,0);
      ctx.lineTo(len,0);
      ctx.moveTo(len-4,-3);
      ctx.lineTo(len,0);
      ctx.lineTo(len-4,3);
      ctx.strokeStyle = '#37132a';
      ctx.lineWidth = 3.6;
      ctx.stroke();
      ctx.strokeStyle = '#ff87bc';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(px(p), py(p), Math.min(sx,sy) < 2 ? 1.7 : 3.3, 0, Math.PI*2);
    ctx.fillStyle = '#ff4794';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}

byId('detect-ridge').addEventListener('click', () => traceRidge(0));
byId('step-ridge').addEventListener('click', () => traceRidge(1));
byId('reverse-ridge').addEventListener('click', () => traceRidge(-1));
byId('zoom-ridge').addEventListener('click', () => centerRidge(true));
ridgeList.addEventListener('change', () => recallRidge(Number(ridgeList.value)));
byId('undo-ridge').addEventListener('click', () => {
  const removed = ridgePoints.pop();
  if (!removed) return;
  storeRidge();
  if (ridgePoints.length) recallRidge(removed.parent >= 0 ? removed.parent : ridgePoints.length-1);
  else { ridgeIndex = -1; update(); }
});
byId('export-ridge').addEventListener('click', () => {
  const rows = [['point','parent','column_px','row_px','peak_z','tangent_col','tangent_row','dz_per_px',
    'clockwise_deg','square_px','forward_px','normal_shift_px','rms_px','peak_columns','fit_width_px',
    'residual_offset_px','residual_tilt_deg','radius_mode','signed_radius_px','curvature_per_px',
    'straight_centreline_rms_px','final_centreline_rms_px','r1_px','r2_px','r3_px',...ridgeFields.map(f => f.id)]];
  ridgePoints.forEach((r,i) => {
    const radii = recordedRadii(r);
    const single = radii.length===1;
    const mode = r.autoRadius ? 'auto' : r.parent<0 ? 'detect' : 'manual';
    rows.push([i+1,r.parent+1||'',r.x,r.y,r.z,r.tx,r.ty,r.dz,r.angle,r.size,
      r.stride,r.lateral,r.rms,r.support,Math.max(5,r.size),r.offset,r.tilt,mode,
      single ? radii[0] : radii.length ? '' : 'straight',single ? 1/radii[0] : radii.length ? '' : 0,
      r.straightRms,r.flatRms,radii[0],radii[1],radii[2],...r.settings]);
  });
  downloadCSV(rows.map(row => row.join(',')).join('\r\n'), 'ridge-trace', 'pixel_area');
});

function setStatus(message) {
  byId('app-message').textContent = message;
  byId('app-message').hidden = !message;
}

function rendererChanged(status) {
  const badge = byId('render-status');
  badge.lastChild.textContent = status === 'hdr' ? 'WebGL2 · HDR' : 'WebGL2 · tone mapped';
  const error = byId('view-error');
  error.hidden = status !== 'lost';
  if (status === 'lost') error.textContent = 'The graphics context was lost. Waiting for WebGL2 to reconnect.';
}

try {
  viewer = new SurfaceViewer(byId('gl-canvas'), rendererChanged);
} catch (error) {
  byId('render-status').hidden = true;
  byId('reset-view').disabled = true;
  byId('view-error').textContent = error.message.startsWith('WebGL2') ? error.message :
    'The 3D renderer could not initialize. Measurements are still available.';
  byId('view-error').hidden = false;
  console.error(error);
}
byId('reset-view').addEventListener('click', () => {
  viewer?.reset();
  beforeViewer?.reset();
});

function fitImageInStage() {
  if (!point) return;
  const scale = Math.min(imageStage.clientWidth / imageWidth, imageStage.clientHeight / imageHeight);
  imageFrame.style.width = imageWidth * scale + 'px';
  imageFrame.style.height = imageHeight * scale + 'px';
  applyImageView();
}

function applyImageView() {
  const { zoom } = imageView;
  // Keep part of the image visible even after dragging beyond the frame.
  const width = imageFrame.clientWidth * zoom;
  const height = imageFrame.clientHeight * zoom;
  const xLimit = (imageStage.clientWidth + width) / 2 - Math.min(48, width, imageStage.clientWidth);
  const yLimit = (imageStage.clientHeight + height) / 2 - Math.min(48, height, imageStage.clientHeight);
  imageView.x = Math.max(-xLimit, Math.min(xLimit, imageView.x));
  imageView.y = Math.max(-yLimit, Math.min(yLimit, imageView.y));
  imageFrame.style.transform = `translate(${imageView.x}px, ${imageView.y}px) scale(${zoom})`;
  imageStage.classList.toggle('pixelated', width >= imageWidth && height >= imageHeight);
  drawMarkers();
}

function resetImageView() {
  Object.assign(imageView, { zoom: 1, x: 0, y: 0 });
  if (point) applyImageView();
}

function drawVectors(ctx, x, y, radians, length) {
  const ridge = activeRidge();
  if (showVectors.checked || ridge) drawAxes(ctx, x, y, radians,
    showVectors.checked ? radians - Math.PI / 2 : null, length, !!ridge);
}

function drawMarkers() {
  const frame = imageFrame.getBoundingClientRect();
  const stage = imageStage.getBoundingClientRect();
  const patchX = frame.width / imageWidth;
  const patchY = frame.height / imageHeight;
  const patch = byId('patch-marker');
  const marker = byId('pixel-marker');
  const footprint = byId('corrected-footprint');
  const model = last?.neighborhood.curvatureModel;
  const placement = {
    left: frame.left - stage.left + (point.x + .5) * patchX + 'px',
    top: frame.top - stage.top + (point.y + .5) * patchY + 'px',
    transform: `translate(-50%, -50%) rotate(${rotationDegrees()}deg)`,
  };
  Object.assign(marker.style, { left:placement.left, top:placement.top, display:'block' });
  Object.assign(patch.style, {
    ...placement, width: size * patchX + 'px', height: size * patchY + 'px', display: model ? 'none' : 'block',
  });
  footprint.hidden = !!model || !last?.neighborhood.areaReference || Math.min(patchX, patchY) < 5;
  if (!footprint.hidden) {
    Object.assign(footprint.style, { ...placement, width: patchX + 'px', height: patchY + 'px' });
  }
  curvedFootprint.hidden = (!model && !showVectors.checked && !ridgePoints.length) || !curvedFootprintContext;
  if (curvedFootprint.hidden) return;
  const width = imageStage.clientWidth;
  const height = imageStage.clientHeight;
  if (curvedFootprint.width !== width) curvedFootprint.width = width;
  if (curvedFootprint.height !== height) curvedFootprint.height = height;
  const ctx = curvedFootprintContext;
  ctx.clearRect(0, 0, width, height);
  const x = frame.left - stage.left + (point.x + .5) * patchX;
  const y = frame.top - stage.top + (point.y + .5) * patchY;
  const angle = rotationDegrees() * Math.PI / 180;
  if (model) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(patchX, patchY);
    ctx.rotate(angle);
    tracePolygon(ctx, curvedOutline(0, 0, size, model));
    ctx.restore();
    ctx.strokeStyle = '#eaffae';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  drawRidgePath(ctx, x, y, patchX, patchY);
  drawVectors(ctx, x, y, angle, Math.min(72, Math.max(30, size * patchX * .38)));
}

function tracePolygon(context, vertices, scale = 1) {
  context.beginPath();
  for (const [x, y] of vertices) context.lineTo(x * scale, y * scale);
  context.closePath();
}

function drawSquareGrid(context, areaGrid, size, pixelSize, highlightCentre) {
  const gridSpan = size * pixelSize;
  const start = -gridSpan / 2;
  areaGrid.forEach((colour, index) => {
    const x = start + index % size * pixelSize;
    const y = start + Math.floor(index / size) * pixelSize;
    context.fillStyle = colour ? `rgb(${colour.join(' ')})` : '#263337';
    context.fillRect(x, y, pixelSize, pixelSize);
  });
  context.strokeStyle = '#eff7ee62';
  context.lineWidth = 1;
  context.beginPath();
  for (let i = 1; i < size; i++) {
    const edge = start + pixelSize * i;
    context.moveTo(edge, start);
    context.lineTo(edge, -start);
    context.moveTo(start, edge);
    context.lineTo(-start, edge);
  }
  context.stroke();
  context.strokeStyle = '#f4ffd8';
  context.lineWidth = 1.5;
  context.strokeRect(start, start, gridSpan, gridSpan);
  if (highlightCentre) context.strokeRect(-pixelSize / 2, -pixelSize / 2, pixelSize, pixelSize);
}

function drawTransformedSquare({ areaGrid, areaReference, curvatureModel, curvedAreas, size }) {
  const show = !!curvatureModel && !!transformedPixels && !!areaGrid?.some(Boolean);
  transformedSquare.hidden = !show;
  byId('square-previews').classList.toggle('paired', show);
  if (!show) return;
  byId('transformed-square-title').textContent = `Transformed ${size}×${size}`;
  const margin = (size - 1) / 2;
  const tileAreas = areaGrid.flatMap((colour, index) => {
    if (!colour) return [];
    const dx = index % size - margin;
    const dy = Math.floor(index / size) - margin;
    return [curvedAreas.get(`${dx},${dy}`)];
  });
  const low = number.format(1 / Math.max(...tileAreas));
  const high = number.format(1 / Math.min(...tileAreas));
  byId('transformed-area-range').textContent = `Area factor ${low}–${high}`;
  const width = transformedCanvas.width;
  transformedPixels.fillStyle = '#263337';
  transformedPixels.fillRect(0, 0, width, width);
  transformedPixels.save();
  transformedPixels.translate(width / 2, width / 2);
  drawSquareGrid(transformedPixels, areaGrid, size, width / (size + 1), !!areaReference);
  transformedPixels.restore();
  drawVectors(transformedPixels, width / 2, width / 2, 0, width * .31);
}

function drawCorrectedSquare({ previewGrid: areaGrid, rotation, size, curvatureModel, curvatureRequested, manualRadius, signedRadii, samplingMethod }) {
  correctedSquare.hidden = !correctedPixels;
  if (correctedSquare.hidden) return;
  const areaReference = areaGrid[(areaGrid.length - 1) / 2];
  const gridName = curvatureModel ? 'Curved' : samplingMethod === 'pixel_area' ? 'Corrected' : 'Sampled';
  byId('corrected-square-title').textContent = `${gridName} ${size}×${size}`;
  byId('corrected-square-angle').textContent = `${number.format(rotation)}°`;
  const formatStep = (x, y) => '(' + [x, y].map(v => (Math.abs(v) < .0005 ? 0 : v).toFixed(3)).join(', ') + ')';
  const radians = rotation * Math.PI / 180;
  byId('axis-readout').hidden = !showVectors.checked;
  byId('source-x-vector').textContent = formatStep(Math.cos(radians), Math.sin(radians));
  byId('source-y-vector').textContent = formatStep(Math.sin(radians), -Math.cos(radians));
  const validCount = areaGrid.filter(Boolean).length;
  correctedCanvas.hidden = validCount === 0;
  const label = byId('corrected-square-rgb');
  label.textContent = areaReference
    ? `Centre RGB ${areaReference.map((value) => number.format(value)).join(' · ')}`
    : 'Centre square extends outside image';
  const coverage = byId('corrected-square-valid');
  coverage.hidden = validCount === areaGrid.length;
  coverage.textContent = `${validCount} of ${areaGrid.length} squares inside image`;
  const curvature = byId('corrected-square-curvature');
  curvature.hidden = !curvatureRequested;
  if (signedRadii) {
    curvature.textContent = curvatureModel
      ? signedRadii.map((r, i) => `R${i + 1} = ${r < 0 ? '−' : '+'}${number.format(Math.abs(r))} px`).join(' · ')
      : `Flat preview. All radius magnitudes must exceed ${number.format(size / 2)} px.`;
  } else if (curvatureModel) {
    curvature.textContent = `Manual R = ${number.format(manualRadius)} px`;
  } else {
    curvature.textContent = `Use a radius larger than ${number.format(size / 2)} px in magnitude`;
  }
  if (!validCount) return;

  const width = correctedCanvas.width;
  const edge = curvatureModel ? curvedOutline(0, 0, size, curvatureModel) : [];
  const angle = rotation * Math.PI / 180;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  const edgeReach = Math.max(0, ...edge.map(([u, v]) => Math.max(Math.abs(u * cos - v * sin), Math.abs(u * sin + v * cos))));
  const sourceSpan = Math.max(size * Math.SQRT2, 2 * edgeReach) + 1;
  const pixelSize = width / sourceSpan;
  correctedPixels.fillStyle = '#263337';
  correctedPixels.fillRect(0, 0, width, width);
  correctedPixels.imageSmoothingEnabled = false;
  correctedPixels.drawImage(imageCanvas, point.x + .5 - sourceSpan / 2, point.y + .5 - sourceSpan / 2,
    sourceSpan, sourceSpan, 0, 0, width, width);
  correctedPixels.fillStyle = '#101b2266';
  correctedPixels.fillRect(0, 0, width, width);
  correctedPixels.save();
  correctedPixels.translate(width / 2, width / 2);
  correctedPixels.rotate(angle);
  if (curvatureModel) {
    correctedPixels.strokeStyle = '#eff7ee70';
    correctedPixels.lineWidth = .75;
    areaGrid.forEach((colour, index) => {
      const dx = index % size - (size - 1) / 2;
      const dy = Math.floor(index / size) - (size - 1) / 2;
      tracePolygon(correctedPixels, curvedOutline(dx, dy, 1, curvatureModel), pixelSize);
      correctedPixels.fillStyle = colour ? `rgb(${colour.join(' ')})` : '#263337';
      correctedPixels.fill();
      correctedPixels.stroke();
    });
    correctedPixels.strokeStyle = '#f4ffd8';
    correctedPixels.lineWidth = 1.5;
    tracePolygon(correctedPixels, edge, pixelSize);
    correctedPixels.stroke();
    correctedPixels.restore();
    // Overlay the original image lattice so its intersections with the curved tiles are visible.
    correctedPixels.save();
    correctedPixels.translate(width / 2, width / 2);
    correctedPixels.rotate(angle);
    tracePolygon(correctedPixels, edge, pixelSize);
    correctedPixels.clip();
    correctedPixels.rotate(-angle);
    correctedPixels.strokeStyle = '#17282bb3';
    correctedPixels.lineWidth = 1;
    correctedPixels.setLineDash([2, 2]);
    correctedPixels.beginPath();
    for (let i = -Math.ceil(sourceSpan / 2); i < sourceSpan / 2; i++) {
      const boundary = (i + .5) * pixelSize;
      correctedPixels.moveTo(boundary, -width / 2);
      correctedPixels.lineTo(boundary, width / 2);
      correctedPixels.moveTo(-width / 2, boundary);
      correctedPixels.lineTo(width / 2, boundary);
    }
    correctedPixels.stroke();
    correctedPixels.restore();
  } else {
    drawSquareGrid(correctedPixels, areaGrid, size, pixelSize, !!areaReference);
    correctedPixels.restore();
  }
  drawRidgePath(correctedPixels, width / 2, width / 2, pixelSize, pixelSize);
  drawVectors(correctedPixels, width / 2, width / 2, angle, size * pixelSize * .38);
  correctedCanvas.setAttribute('aria-label', `${size} by ${size} ${gridName.toLowerCase()} grid. Positive X rotates ${rotation} degrees clockwise from right. Positive Y is perpendicular toward local up.`);
}

function rotationDegrees() {
  const angle = rotation.valueAsNumber;
  return Number.isFinite(angle) ? angle % 360 : 0;
}

function readPatch(extent, center = point) {
  const x = Math.max(0, Math.floor(center.x - extent));
  const y = Math.max(0, Math.floor(center.y - extent));
  const width = Math.min(imageWidth, Math.ceil(center.x + extent) + 1) - x;
  const height = Math.min(imageHeight, Math.ceil(center.y + extent) + 1) - y;
  const values = tile ? tile.ctx.getImageData(x-tile.x, y-tile.y, width, height) :
    pixels.getImageData(x, y, width, height);
  return { data: values, x: center.x - x, y: center.y - y };
}

function selectedSamplingMethod() {
  if (halfPixelAveraging.checked) return 'half_pixel';
  return angleCorrection.checked ? 'pixel_area' : 'bilinear_point';
}

function readNeighborhood(angle) {
  const method = selectedSamplingMethod();
  const patch = readPatch(curvatureAdjustment.checked ? size : neighborhoodPatchExtent(size, angle, method));
  return sampleForView(patch, size, direction.value, angle, method);
}

function requestedRadius() {
  return curvatureRadius.valueAsNumber;
}

function validRadius(radius, size) {
  return Number.isFinite(radius) && Math.abs(radius) > size / 2;
}

function nextManualRadius(step) {
  const base = requestedRadius();
  if (!validRadius(base, size)) return step * (Math.floor(size / 2) + 1);
  const next = Number((base + step).toPrecision(14));
  return validRadius(next, size) && next !== base ? next : null;
}

function stepRadius(step) {
  const next = nextManualRadius(step);
  if (next === null || curvatureRadius.disabled) return;
  curvatureRadius.value = next;
  resetSweep();
  update();
}

function sampleForView(patch, size, axis, angle, method) {
  const { data, x, y } = patch;
  if (!curvatureAdjustment.checked) return sampleNeighborhood(data, x, y, size, axis, angle, method);
  const manualRadius = requestedRadius();
  const inputs = arcCount.value === '3' ? [leftRadius, rightRadius, thirdRadius] : [leftRadius, rightRadius];
  const signedRadii = twoRadii.checked ? inputs.map((input, i) => input.valueAsNumber * Number(arcSigns[i].value)) : null;
  let model = null;
  if (signedRadii) {
    if (inputs.every(input => Number.isFinite(input.valueAsNumber) && input.valueAsNumber > size / 2)) {
      model = { crossAxis: 'dy', tilt: 0, curvature: 1 / signedRadii[0], rightCurvature: 1 / signedRadii.at(-1) };
      if (signedRadii.length === 3) Object.assign(model, { middleCurvature: 1 / signedRadii[1], join: size / 6 });
    }
  } else if (validRadius(manualRadius, size)) {
    model = { crossAxis: 'dy', tilt: 0, curvature: 1 / manualRadius };
  }
  const neighborhood = sampleNeighborhood(data, x, y, size, axis, angle, 'pixel_area', model);
  return { ...neighborhood, curvatureRequested: true, manualRadius: signedRadii ? null : manualRadius, signedRadii };
}

function sweepPosition() {
  const angle = (rotationDegrees() + 360) % 360;
  return angle / sweepStep;
}

function nearestSweepIndex(position = sweepPosition()) {
  return Math.max(0, Math.min(sweepLast, Math.round(position)));
}

function syncSweepControls() {
  if (size !== 7) return;
  const angle = rotationDegrees();
  const position = sweepPosition();
  const index = nearestSweepIndex(position);
  const exact = position === index;
  sweepSlider.value = index * sweepStep;
  sweepSlider.setAttribute('aria-valuetext', `${sweepSlider.value} degrees`);
  byId('sweep-angle').value = `${number.format(angle)}°`;
  byId('sweep-frame').textContent = exact ? `${index + 1} / ${sweepLast + 1}` : 'Manual angle';
  byId('sweep-scale').textContent = sweep && exact ? '3.5° steps · shared scale' : '3.5° steps';
  sweepPlay.textContent = playing ? 'Pause' : 'Play';
  sweepPrev.disabled = position <= 0;
  sweepNext.disabled = position >= sweepLast;
  sweepExport.disabled = !sweep;
}

function syncSweepVisibility() {
  const enabled = size === 7;
  byId('sweep').hidden = !enabled;
  sweepExport.hidden = !enabled;
}

function stopPlayback() {
  clearTimeout(playTimer);
  playTimer = null;
  playing = false;
}

function resetSweep() {
  stopPlayback();
  sweep = null;
}

function setSweepIndex(index) {
  rotation.value = Math.max(0, Math.min(sweepLast, index)) * sweepStep;
  update();
}

function scheduleSweep() {
  if (!playing || !sweep || playTimer !== null) return;
  playTimer = setTimeout(() => {
    playTimer = null;
    const next = nearestSweepIndex() + 1;
    if (next >= sweepLast) stopPlayback();
    setSweepIndex(next);
    scheduleSweep();
  }, 380);
}

function prepareSweep() {
  if (size !== 7 || sweep) return;
  const method = selectedSamplingMethod();
  const patch = readPatch(curvatureAdjustment.checked ? 7 : neighborhoodPatchExtent(7, 45, method));
  const axis = direction.value;
  const frames = Array.from({ length: sweepLast + 1 }, (_, index) =>
    sampleForView(patch, 7, axis, index * sweepStep, method));
  sweep = { frames, maximum: Math.max(...frames.map(maximumDistance)) };
}

function formatAngle(value) {
  return number.format(Math.abs(value) < .005 ? 0 : value) + '°';
}

function drawCut(axis, fit, position, maximum, signed) {
  const canvas = byId('cut-' + axis);
  const ctx = canvas.getContext('2d');
  if (!ctx || !canvas.clientWidth) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  ctx.scale(scale, scale);
  const { cellPitch, radius } = last.neighborhood;
  const across = axis === 'x' ? 'y' : 'x';
  const values = [];
  for (let j = -radius; j <= radius; j++) {
    const key = axis === 'x' ? 'dx' : 'dy';
    const cells = fit.cells.filter(cell => cell[key] === (axis === 'x' ? j : -j)
      && (position === fit.center ? Math.abs(cell[across]) === cellPitch / 2 : cell[across] === position[across]));
    if (cells.length === (position === fit.center ? 2 : 1)) {
      const average = field => cells.reduce((sum, cell) => sum + cell[field], 0) / cells.length;
      values.push({ offset: j * cellPitch, measured: average('measured'), value: average('value') });
    } else values.push(null);
  }
  const limit = maximum || 1;
  const start = signed ? -limit : 0;
  const span = radius * cellPitch;
  const x = offset => 42 + (offset / span + 1) / 2 * (w - 66);
  const z = value => h - 26 - (value - start) * (h - 46) / (limit - start);
  ctx.font = '11px system-ui';
  ctx.fillStyle = '#53625e';
  ctx.textAlign = 'right';
  for (const value of maximum ? [start, (start + limit) / 2, limit] : [0]) {
    ctx.fillText(number.format(value), 36, z(value) + 3);
    ctx.strokeStyle = '#dce4de';
    ctx.beginPath();
    ctx.moveTo(42, z(value));
    ctx.lineTo(w - 24, z(value));
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.fillText('Z', 17, 12);
  for (const offset of [-span, 0, span]) ctx.fillText(number.format(offset), x(offset), h - 8);
  ctx.setLineDash([3, 4]);
  ctx.strokeStyle = '#8b9b95';
  ctx.beginPath();
  ctx.moveTo(x(position[axis]), 16);
  ctx.lineTo(x(position[axis]), h - 26);
  ctx.stroke();
  ctx.setLineDash([]);
  for (const [field, color] of [['measured', '#bd5715'], ['value', '#02786a']]) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.beginPath();
    values.forEach((v, i) => {
      if (!v) return;
      if (values[i - 1]) ctx.lineTo(x(v.offset), z(v[field]));
      else ctx.moveTo(x(v.offset), z(v[field]));
    });
    ctx.stroke();
    for (const v of values) {
      if (!v) continue;
      ctx.beginPath();
      ctx.arc(x(v.offset), z(v[field]), 2.8, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}

function updateBottomPanel() {
  const { neighborhood, bottom, viewMax } = last;
  const enabled = bottomEnabled.checked;
  bottomModel.disabled = !enabled;
  showMeasurements.disabled = !bottom;
  byId('bottom-panel').hidden = !enabled;
  byId('bottom-result').hidden = !bottom;
  byId('export-bottom').disabled = !bottom;
  byId('bottom-center').disabled = !bottom?.center;
  const status = byId('bottom-status');
  if (!bottom) {
    status.textContent = 'Fitting needs three non-collinear measured cells. Move the patch inward or increase its size.';
    return;
  }
  const model = bottom.model === 'quadratic' ? 'Quadratic' : 'Plane';
  const fallback = bottom.model === bottomModel.value ? '' : ' · too few independent cells for a quadratic';
  const series = neighborhood.signedXCorrection ? 'After correction · ' : '';
  status.textContent = series + model + fallback + ' · ' + bottom.contacts + ' of ' + bottom.cells.length
    + ' cells touch the fit. Select a measured cell below to inspect its tangents.';
  let position = probe && bottom.cells.find(p => p.dx === probe.dx && p.dy === probe.dy);
  if (!position) {
    position = bottom.center || bottom.cells.reduce((a, b) => Math.hypot(a.x, a.y) < Math.hypot(b.x, b.y) ? a : b);
  }
  viewer?.setProbe(showVectors.checked ? position : null);
  const before = last.beforeBottom;
  if (before) beforeViewer?.setProbe(showVectors.checked ? before.evaluate(position.x, position.y) : null);
  const center = position === bottom.center;
  probe = center ? null : { dx: position.dx, dy: position.dy };
  byId('bottom-center').disabled = center || !bottom.center;
  byId('bottom-probe').textContent = center ? 'Centre · fitted Z' :
    'Fitted Z at (' + number.format(position.x) + ', ' + number.format(position.y) + ')';
  byId('bottom-z').textContent = number.format(Math.abs(position.value) < .005 ? 0 : position.value);
  byId('bottom-x').textContent = formatAngle(position.right) + ' / ' + formatAngle(-position.right);
  byId('bottom-y').textContent = formatAngle(position.up) + ' / ' + formatAngle(-position.up);
  byId('bottom-rms').textContent = bottom.rms.toFixed(3);
  byId('cut-note').textContent = center
    ? 'Centre cuts average the two middle rows or columns. Offsets in px.'
    : 'Cuts through the selected cell. Offsets in px. Gap ' + number.format(position.gap) + '.';
  for (const button of byId('distance-grid').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(!center && button.dataset.cell === position.dx + ',' + position.dy));
  }
  drawCut('x', bottom, position, viewMax, neighborhood.signed);
  drawCut('y', bottom, position, viewMax, neighborhood.signed);
}

function fillDistanceGrid(neighborhood, maximum) {
  const { samples, radius, cellPitch, medianFit, signedXCorrection } = neighborhood;
  const upwardY = medianFit || signedXCorrection;
  const offsets = Array.from({ length: radius * 2 + 1 }, (_, i) => i - radius);
  const values = new Map(samples.map((sample) => [`${sample.dx},${sample.dy}`, sample]));
  const fitted = new Map(last.bottom?.cells.map(cell => [cell.dx + ',' + cell.dy, cell]));
  const head = document.createElement('thead');
  const body = document.createElement('tbody');
  function appendCell(row, tag, text, scope) {
    const cell = document.createElement(tag);
    cell.textContent = text;
    if (scope) cell.scope = scope;
    row.append(cell);
  }
  const heading = document.createElement('tr');
  appendCell(heading, 'th', upwardY ? 'Δy ↑ / Δx →' : 'Δy ↓ / Δx →', 'col');
  for (const dx of offsets) appendCell(heading, 'th', number.format(dx * cellPitch), 'col');
  head.append(heading);
  for (const dy of offsets) {
    const row = document.createElement('tr');
    appendCell(row, 'th', number.format((upwardY ? -dy : dy) * cellPitch), 'row');
    for (const dx of offsets) {
      const sample = values.get(`${dx},${dy}`);
      appendCell(row, 'td', sample ? number.format(Math.abs(sample.d) < .005 ? 0 : sample.d) : '—');
      if (sample) {
        const cell = row.lastElementChild;
        if (maximum > 0) cell.style.setProperty('--heat', `${Math.abs(sample.d) / maximum * 83}%`);
        cell.classList.toggle('negative', sample.d < 0);
        if (signedXCorrection) {
          cell.title = `Before ${number.format(sample.beforeZ)} · After ${number.format(sample.d)}`;
        } else if (sample.medianResult) {
          cell.title = `Y ${number.format(sample.medianResult.alignedY)} · Median − X ${number.format(sample.medianResult.correctedX)} · Applied X ${number.format(sample.medianResult.appliedX)}`;
        } else if (sample.xSquared !== undefined) {
          cell.title = `X² ${number.format(sample.xSquared)} · Y² ${number.format(sample.ySquared)}`;
        }
        const fit = fitted.get(dx + ',' + dy);
        if (fit) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = cell.textContent;
          button.dataset.cell = dx + ',' + dy;
          button.title = [cell.title, 'Bottom ' + number.format(fit.value), 'Gap ' + number.format(fit.gap),
            'Right ' + formatAngle(fit.right), 'Up ' + formatAngle(fit.up)].filter(Boolean).join(' · ');
          button.setAttribute('aria-label', 'Inspect X ' + number.format(fit.x) + ', Y up ' + number.format(fit.y)
            + ', measured Z ' + number.format(sample.d));
          cell.classList.add('probe-cell');
          cell.replaceChildren(button);
        }
      }
    }
    body.append(row);
  }
  byId('distance-grid').replaceChildren(head, body);
}

function updateSurface() {
  if (!last) return;
  const { neighborhood, viewMax } = last;
  surfaceLayout.hidden = !neighborhood.curvatureModel;
  const rectified = !!neighborhood.curvatureModel && surfaceLayout.value === 'transformed';
  const compare = neighborhood.signedXCorrection;
  byId('before-stage').hidden = !compare;
  byId('surface-comparison').classList.toggle('active', compare);
  const { bottom, beforeBottom } = last;
  const overlay = !!bottom && showMeasurements.checked;
  byId('view-caption').textContent = (compare ? 'AFTER · ' : '') + (bottom ? 'BOTTOM FIT' : 'RGB DISTANCE');
  byId('before-stage').querySelector('.view-title span').textContent =
    beforeBottom ? 'BEFORE · BOTTOM FIT' : 'BEFORE · Y DISTANCE';
  byId('sample-key').textContent = overlay ? 'Measured Z above fit' : bottom ? 'Bottom fit' : compare ? 'Shared Z scale' : 'Measured cells';
  byId('sample-key').classList.toggle('has-gaps', overlay);
  viewer?.setNeighborhood({ ...neighborhood, rectified, bottom, ridge:activeRidge(), showMeasurements: overlay }, viewMax);
  if (!compare) return;
  const error = byId('before-view-error');
  if (!beforeViewer && error.hidden) {
    try {
      beforeViewer = new SurfaceViewer(byId('before-gl-canvas'), (status) => {
        error.hidden = status !== 'lost';
        error.textContent = 'WebGL2 context lost. Waiting to reconnect.';
      });
    } catch {
      error.textContent = 'WebGL2 could not initialize this view.';
      error.hidden = false;
    }
  }
  beforeViewer?.setNeighborhood({ ...last.before, rectified, bottom: beforeBottom,
    showMeasurements: overlay }, viewMax);
}

function drawYProfiles({ samples, radius, cellPitch, signedXCorrection }, maximum) {
  byId('profile-panel').hidden = !signedXCorrection;
  if (!signedXCorrection) return;
  const svg = byId('profile-plot');
  svg.replaceChildren();
  const add = (tag, attributes, label) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (label !== undefined) element.textContent = label;
    svg.append(element);
  };
  const left = 48, right = 580, top = 18, bottom = 177;
  const yPixel = (z) => bottom - z / (maximum || 1) * (bottom - top);
  const xPixel = (dy) => left + (radius - dy) / (2 * radius) * (right - left);
  for (const ratio of (maximum ? [0, .25, .5, .75, 1] : [0])) {
    const y = yPixel(maximum * ratio);
    add('line', { x1: left, x2: right, y1: y, y2: y, stroke: '#e1e5de' });
    add('text', { x: left - 8, y: y + 4, 'text-anchor': 'end' }, number.format(maximum * ratio));
  }
  for (let dy = radius; dy >= -radius; dy--) {
    add('text', { x: xPixel(dy), y: bottom + 16, 'text-anchor': 'middle' }, number.format(-dy * cellPitch));
  }
  add('text', { x: (left + right) / 2, y: 216, 'text-anchor': 'middle' }, 'Y offset ↑ (px)');
  add('text', { x: 14, y: top }, 'Z');
  const cells = new Map(samples.map((sample) => [`${sample.dx},${sample.dy}`, sample]));
  for (const [key, stroke] of [['beforeZ', '#516477'], ['d', '#006d65']]) {
    for (let dx = -radius; dx <= radius; dx++) {
      let path = '';
      let connected = false;
      for (let dy = radius; dy >= -radius; dy--) {
        const sample = cells.get(`${dx},${dy}`);
        if (sample) path += `${connected ? 'L' : 'M'}${xPixel(dy)} ${yPixel(sample[key])}`;
        connected = !!sample;
      }
      add('path', { d: path, fill: 'none', stroke, 'stroke-width': key === 'd' ? 2 : 1.2,
        'stroke-opacity': key === 'd' ? .76 : .52 });
    }
  }
}

const refreshNoise = noisePanel(readPatch,downloadCSV);
function update() {
  if (!point) return;
  if (host?.view && !covered(point)) {
    const key = point.x + ',' + point.y;
    if (loading !== key) fetchTile(key);
    return;
  }
  if (loading) { generation++; loading = null; }

  const fittingX = direction.value === 'area_median_sum' || direction.value.startsWith('signed_x_');
  angleCorrection.disabled = fittingX;
  halfPixelAveraging.disabled = fittingX;
  if (fittingX) {
    angleCorrection.checked = true;
    halfPixelAveraging.checked = false;
  }
  twoRadii.disabled = !curvatureAdjustment.checked;
  const paired = curvatureAdjustment.checked && twoRadii.checked;
  byId('single-radius-control').hidden = paired;
  byId('left-radius-control').hidden = byId('right-radius-control').hidden = !paired;
  byId('arc-count-control').hidden = !paired;
  byId('third-radius-control').hidden = !paired || arcCount.value !== '3';
  for (const input of [leftRadius, rightRadius, thirdRadius]) {
    input.disabled = !paired || (input === thirdRadius && arcCount.value !== '3');
    input.setAttribute('aria-invalid', String(!input.disabled && !(input.valueAsNumber > size / 2)));
  }
  curvatureRadius.disabled = !curvatureAdjustment.checked || paired;
  const manualRadius = requestedRadius();
  curvatureRadius.setAttribute('aria-invalid',
    String(curvatureAdjustment.checked && !validRadius(manualRadius, size)));
  prepareSweep();
  const angle = rotationDegrees();
  const position = sweepPosition();
  const index = nearestSweepIndex(position);
  const calibrated = position === index;
  const cached = calibrated ? sweep?.frames[index] : null;
  const neighborhood = cached ? { ...cached, rotation: angle } : readNeighborhood(angle);
  const max = maximumDistance(neighborhood);
  const viewMax = (calibrated ? sweep?.maximum : undefined) ?? max;
  const before = neighborhood.signedXCorrection
    ? { ...neighborhood, samples: neighborhood.samples.map(sample => ({ ...sample, d: sample.beforeZ })) }
    : null;
  const bottom = bottomEnabled.checked ? fitBottom(neighborhood, bottomModel.value) : null;
  const beforeBottom = bottom && before ? fitBottom(before, bottomModel.value) : null;
  last = { neighborhood, viewMax, before, bottom, beforeBottom };
  refreshRidge();
  radiusIncrease.disabled = curvatureRadius.disabled || nextManualRadius(1) === null;
  radiusDecrease.disabled = curvatureRadius.disabled || nextManualRadius(-1) === null;
  updateSurface();
  drawMarkers();
  drawCorrectedSquare(neighborhood);
  drawTransformedSquare(neighborhood);
  const cells = size - 1;
  byId('cell-grid-size').textContent = `· ${cells}×${cells}`;
  byId('sample-count').textContent = `${neighborhood.samples.length} / ${cells * cells}`;
  byId('measured-max-label').textContent = neighborhood.signedXCorrection ? 'Before and after maximum' :
    neighborhood.signed ? 'Maximum |Z|' : 'Maximum measured distance';
  byId('measured-max').textContent = neighborhood.samples.length ? number.format(max) : '—';
  const viewMin = neighborhood.signed ? -viewMax || 0 : 0;
  byId('view-range').textContent = `${number.format(viewMin)} to ${number.format(viewMax)}`;
  byId('scale-max').textContent = number.format(viewMax);
  byId('scale-min').textContent = number.format(viewMin);
  byId('scale-zero').hidden = !neighborhood.signed || viewMax === 0;
  byId('view-scale').classList.toggle('signed', neighborhood.signed);
  const fit = neighborhood.medianFit;
  const description = neighborhood.signedXCorrection
    ? 'X → and Y ↑. Signed X correction is applied to Y RGB before calculating Z. Both views use the same scale.'
    : fit
    ? fit.before === null ? 'No complete cells at this center.' :
      `X → and Y ↑. Median X ${number.format(neighborhood.xMedian)}. X gain ${fit.gain.toFixed(4)}. Y-profile RMS spread ${fit.before.toFixed(3)} → ${fit.after.toFixed(3)} on this patch.`
    : neighborhood.direction === 'area_y_minus_x'
      ? 'Z is the area-aligned Y distance minus the X distance. The 3D scale uses maximum |Z|.'
    : neighborhood.signed
    ? 'Positive means stronger horizontal change. Negative means stronger vertical change.'
    : neighborhood.direction === 'sum'
      ? 'Each axis uses half the squared RGB change from each opposite edge.'
      : neighborhood.direction === 'area_sum'
        ? 'Lengthened tiles align the squared X and Y changes by their area overlaps.'
        : 'Each value is a vertex height on the surface.';
  const method = samplingLabels[neighborhood.samplingMethod];
  byId('distance-description').textContent = angle % 90 === 0
    ? description
    : `${description} Rotated samples use ${method}.`;
  byId('pixel-coordinate').textContent = `(${number.format(point.x)}, ${number.format(point.y)})`;
  const color = neighborhood.areaReference ?? neighborhood.reference;
  byId('pixel-color').textContent = `RGB ${color.map((value) => number.format(value)).join(', ')}`;
  byId('pixel-swatch').style.background = `rgb(${color.join(' ')})`;
  byId('export').disabled = !neighborhood.samples.length;
  curvedRGBExport.hidden = !neighborhood.curvatureModel || !neighborhood.curvedAreas.size;
  fillDistanceGrid(neighborhood, viewMax);
  refreshNoise(point,neighborhood,imageRequest,materialSource);
  updateBottomPanel();
  drawYProfiles(neighborhood, viewMax);
  syncSweepControls();
}

function select(x, y) {
  probe = null;
  resetSweep();
  point = {
    x: Math.max(0, Math.min(imageWidth - 1, x)),
    y: Math.max(0, Math.min(imageHeight - 1, y)),
  };
  centerX.value = point.x;
  centerY.value = point.y;
  update();
}

async function loadImage(url, displayName, demo = false, preset = null, file = null) {
  const request = ++imageRequest;
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    let key = displayName;
    if (file) {
      try {
        const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        key = 'file-' + Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2,'0')).join('');
      } catch {
        key = [file.name,file.size,file.lastModified].join('-');
      }
    }
    if (request !== imageRequest) return;
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('The image is empty.');
    imageCanvas.width = image.naturalWidth;
    imageCanvas.height = image.naturalHeight;
    imageWidth = host?.view?.width || image.naturalWidth;
    imageHeight = host?.view?.height || image.naturalHeight;
    centerX.disabled = centerY.disabled = false;
    centerX.min = centerY.min = 0;
    centerX.max = imageWidth - 1;
    centerY.max = imageHeight - 1;
    pixels.drawImage(image, 0, 0);
    imageName = displayName;
    materialSource={width:imageWidth,height:imageHeight,id:host?.view?.hash||host?.view?.id||key};
    if (!host?.view) loadRidge(key + '-' + imageWidth + 'x' + imageHeight);
    byId('image-name').textContent = displayName;
    byId('image-name').title = demo ? 'Demo photo from Unsplash' : displayName;
    byId('image-size').textContent = `${number.format(imageWidth)} × ${number.format(imageHeight)} px`;
    if (preset) {
      size = 9;
      for (const button of sizeButtons) button.setAttribute('aria-pressed', String(Number(button.dataset.size) === size));
      syncSweepVisibility();
      rotation.value = 0;
      direction.value = 'sum';
      angleCorrection.checked = bottomEnabled.checked = showMeasurements.checked = showVectors.checked = true;
      halfPixelAveraging.checked = curvatureAdjustment.checked = twoRadii.checked = false;
      bottomModel.value = 'quadratic';
      viewer?.reset();
    }
    const x = preset?.x ?? Math.floor((demo ? .698 : .5) * imageWidth);
    const y = preset?.y ?? Math.floor((demo ? .770 : .5) * imageHeight);
    if (host?.view) {
      const entry = host.view.record;
      ridgePoints = entry?.trace || [];
      ridgeIndex = entry?.active ?? -1;
      if (entry) {
        size = entry.grid.size;
        rotation.value = entry.grid.angle;
        ridgeFields.forEach((input, i) => {
          input[input.type === 'checkbox' ? 'checked' : 'value'] = entry.grid.settings[i];
        });
        fitRidgeRadius.checked = entry.autoRadius;
        surfaceLayout.value = entry.surface;
        bottomModel.value = entry.bottom;
        for (const button of sizeButtons) button.setAttribute('aria-pressed', String(Number(button.dataset.size) === size));
        syncSweepVisibility();
      }
      rebuildRidgeList();
    }
    resetImageView();
    point = { x, y };
    fitImageInStage();
    select(x, y);
    setStatus('');
  } catch {
    if (request === imageRequest) setStatus('Could not load this image. Choose a valid JPEG, PNG, WebP, or another browser-supported image.');
  }
}

async function loadFile(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  try {
    await loadImage(url, file.name || 'Loaded image', false, null, file);
  } finally {
    URL.revokeObjectURL(url);
  }
}

byId('chair-example').addEventListener('click', () => {
  loadImage('./winthrop.webp', 'Winthrop chair', false, { x: 732, y: 683 });
});
fileInput.addEventListener('change', () => {
  loadFile(fileInput.files[0]);
  fileInput.value = '';
});
imageStage.addEventListener('dragover', (event) => {
  event.preventDefault();
  imageStage.classList.add('dragging');
});
imageStage.addEventListener('dragleave', () => imageStage.classList.remove('dragging'));
imageStage.addEventListener('drop', (event) => {
  event.preventDefault();
  imageStage.classList.remove('dragging');
  loadFile(event.dataTransfer.files[0]);
});
byId('reset-image').addEventListener('click', resetImageView);
imageStage.addEventListener('contextmenu', (event) => event.preventDefault());
imageStage.addEventListener('wheel', (event) => {
  if (!point) return;
  event.preventDefault();
  const { left, top, width, height } = imageStage.getBoundingClientRect();
  const x = event.clientX - left - width / 2;
  const y = event.clientY - top - height / 2;
  const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1);
  const fittedScale = imageFrame.clientWidth / imageWidth;
  const maxZoom = Math.max(16, 24 / fittedScale);
  const zoom = Math.max(1, Math.min(maxZoom, imageView.zoom * Math.exp(-delta * .002)));
  if (zoom === imageView.zoom) return;
  const ratio = zoom / imageView.zoom;
  imageView.x = zoom === 1 ? 0 : x - (x - imageView.x) * ratio;
  imageView.y = zoom === 1 ? 0 : y - (y - imageView.y) * ratio;
  imageView.zoom = zoom;
  applyImageView();
}, { passive: false });
imageStage.addEventListener('pointerdown', (event) => {
  if (!point || imageDrag || event.button !== 2 || event.target.closest('button')) return;
  imageDrag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  imageStage.setPointerCapture(event.pointerId);
  imageStage.classList.add('panning');
});
imageStage.addEventListener('pointermove', (event) => {
  if (imageDrag?.id !== event.pointerId) return;
  imageView.x += event.clientX - imageDrag.x;
  imageView.y += event.clientY - imageDrag.y;
  imageDrag.x = event.clientX;
  imageDrag.y = event.clientY;
  applyImageView();
});
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  imageStage.addEventListener(name, (event) => {
    if (imageDrag?.id !== event.pointerId) return;
    imageDrag = null;
    imageStage.classList.remove('panning');
  });
}
imageCanvas.addEventListener('click', (event) => {
  if (!point || event.button !== 0) return;
  const rect = imageCanvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width * imageWidth - .5;
  const y = (event.clientY - rect.top) / rect.height * imageHeight - .5;
  select(Number(x.toFixed(4)), Number(y.toFixed(4)));
});
for (const input of [centerX, centerY]) {
  input.addEventListener('change', () => {
    if (!point) return;
    const x = centerX.valueAsNumber;
    const y = centerY.valueAsNumber;
    stopPlayback();
    select(Number.isFinite(x) ? x : point.x, Number.isFinite(y) ? y : point.y);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') input.blur();
  });
}
imageCanvas.addEventListener('keydown', (event) => {
  if (!point) return;
  const movement = {
    ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
  }[event.key];
  if (!Array.isArray(movement)) return;
  event.preventDefault();
  select(point.x + movement[0], point.y + movement[1]);
});
sizeButtons.forEach((button) => button.addEventListener('click', () => {
  const next = Number(button.dataset.size);
  if (next === size) return;
  resetSweep();
  probe = null;
  size = next;
  for (const candidate of sizeButtons) candidate.setAttribute('aria-pressed', String(candidate === button));
  syncSweepVisibility();
  update();
}));
direction.addEventListener('change', () => {
  resetSweep();
  update();
});
surfaceLayout.addEventListener('change', updateSurface);
showMeasurements.addEventListener('change', updateSurface);
showVectors.addEventListener('change', () => {
  if (!last) return;
  drawMarkers();
  drawCorrectedSquare(last.neighborhood);
  drawTransformedSquare(last.neighborhood);
  updateBottomPanel();
});
bottomEnabled.addEventListener('change', update);
bottomModel.addEventListener('change', update);
byId('distance-grid').addEventListener('click', event => {
  const cell = event.target.closest('button[data-cell]');
  if (!cell || !last?.bottom) return;
  const [dx, dy] = cell.dataset.cell.split(',').map(Number);
  probe = { dx, dy };
  updateBottomPanel();
});
byId('bottom-center').addEventListener('click', () => {
  probe = null;
  updateBottomPanel();
});
new ResizeObserver(() => {
  if (last?.bottom) updateBottomPanel();
}).observe(byId('cut-x'));
byId('export-bottom').addEventListener('click', () => {
  if (!last?.bottom) return;
  const { neighborhood, bottom, beforeBottom } = last;
  downloadCSV(bottomCSV(neighborhood, point, bottom, beforeBottom),
    neighborhood.rotation + 'deg-bottom-' + bottom.model, neighborhood.samplingMethod);
});
for (const [option, other] of [[angleCorrection, halfPixelAveraging], [halfPixelAveraging, angleCorrection]]) {
  option.addEventListener('change', () => {
    if (option.checked) other.checked = false;
    if (!angleCorrection.checked) curvatureAdjustment.checked = false;
    resetSweep();
    update();
  });
}
curvatureAdjustment.addEventListener('change', () => {
  if (curvatureAdjustment.checked) {
    if (!curvatureRadius.value) curvatureRadius.value = 14;
    angleCorrection.checked = true;
    halfPixelAveraging.checked = false;
  }
  resetSweep();
  update();
});
for (const input of [curvatureRadius, twoRadii, arcCount, ...arcSigns, leftRadius, rightRadius, thirdRadius]) {
  input.addEventListener('change', () => {
    resetSweep();
    update();
  });
}
curvatureRadius.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') curvatureRadius.blur();
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault();
    stepRadius(event.key === 'ArrowUp' ? 1 : -1);
  }
});
radiusIncrease.addEventListener('click', () => stepRadius(1));
radiusDecrease.addEventListener('click', () => stepRadius(-1));
rotation.addEventListener('input', () => {
  stopPlayback();
  update();
});
sweepSlider.addEventListener('input', () => {
  stopPlayback();
  setSweepIndex(sweepSlider.valueAsNumber / sweepStep);
});
function stepSweep(delta) {
  stopPlayback();
  const index = sweepPosition();
  setSweepIndex(delta > 0 ? Math.floor(index) + 1 : Math.ceil(index) - 1);
}
sweepPrev.addEventListener('click', () => stepSweep(-1));
sweepNext.addEventListener('click', () => stepSweep(1));
sweepPlay.addEventListener('click', () => {
  if (playing) {
    stopPlayback();
    syncSweepControls();
    return;
  }
  playing = true;
  const index = nearestSweepIndex();
  setSweepIndex(index >= sweepLast ? 0 : index);
  scheduleSweep();
});
function downloadCSV(content, label, samplingMethod) {
  const image = imageName.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase();
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  const methodSuffix = { pixel_area: '', bilinear_point: '-point', half_pixel: '-half-pixel' }[samplingMethod];
  const curvatureSuffix = !curvatureAdjustment.checked ? '' : twoRadii.checked ? '-' + arcCount.value + '-arcs' : '-curvature';
  link.download = label === 'ridge-trace' ? image + '-ridge-trace.csv' : `${image}-${point.x}-${point.y}-${size}x${size}-${direction.value}-${label}${methodSuffix}${curvatureSuffix}.csv`;
  if (host?.saveCSV) host.saveCSV(content,label);
  else link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
byId('export').addEventListener('click', () => {
  if (!last?.neighborhood.samples.length) return;
  const { neighborhood, viewMax } = last;
  downloadCSV(makeDistanceCSV([neighborhood], point, viewMax), `${neighborhood.rotation}deg-distances`,
    neighborhood.samplingMethod);
});
curvedRGBExport.addEventListener('click', () => {
  const { neighborhood } = last;
  if (!neighborhood.curvatureModel) return;
  const { data, x, y } = readPatch(neighborhood.size);
  const traced = sampleNeighborhood(data, x, y, neighborhood.size, 'sum', neighborhood.rotation,
    neighborhood.samplingMethod, neighborhood.curvatureModel, true);
  downloadCSV(makeCurvedRGBExport(traced, point), `${neighborhood.rotation}deg-curved-rgb`, traced.samplingMethod);
});
sweepExport.addEventListener('click', () => {
  if (size !== 7 || !sweep) return;
  downloadCSV(makeDistanceCSV(sweep.frames, point, sweep.maximum), 'sweep-distances',
    sweep.frames[0].samplingMethod);
});

syncSweepVisibility();
new ResizeObserver(fitImageInStage).observe(imageStage);
if (host?.view) {
  document.querySelector('.image-actions').hidden = true;
  const v = host.view;
  loadImage(v.preview, v.name, false, v.record?.grid || {x:(v.width-1)/2,y:(v.height-1)/2});
} else if (host) byId('chair-example').click();
else loadImage('./alpine-lake.jpg', 'Alpine lake', true);

// Project mode draws a small preview but every measurement reads an upright source tile.
function covered(p) {
  const pad = 44; // 17 px ridge scout, a quarter step and interpolation margin.
  return tile && Math.max(0, p.x-pad) >= tile.x && Math.max(0, p.y-pad) >= tile.y &&
    Math.min(imageWidth,p.x+pad) <= tile.x+tile.ctx.canvas.width &&
    Math.min(imageHeight,p.y+pad) <= tile.y+tile.ctx.canvas.height;
}
async function fetchTile(key) {
  const pending = ++generation;
  refreshNoise(null);
  loading = key;
  last = null;
  setStatus('Reading the original image…');
  const w = Math.min(imageWidth,384), h = Math.min(imageHeight,384);
  const x = Math.max(0,Math.min(imageWidth-w,Math.floor(point.x-w/2)));
  const y = Math.max(0,Math.min(imageHeight-h,Math.floor(point.y-h/2)));
  try {
    const canvas = document.createElement('canvas');
    canvas.width=w; canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    await host.read(ctx,x,y,w,h);
    if (pending !== generation) return;
    tile={x,y,ctx}; loading=null;
    setStatus(''); resetSweep(); update();
  } catch(error) {
    if (pending !== generation) return;
    loading=null; setStatus(error.message);
  }
}
if (host?.view) {
  window.fieldRecord = () => {
    if (!point || loading || !last) throw Error('Select a valid source patch before saving.');
    return {grid:{...point,size,angle:rotationDegrees(),settings:ridgeSettings()},
      trace:ridgePoints,active:ridgeIndex,autoRadius:fitRidgeRadius.checked,
      surface:surfaceLayout.value,bottom:bottomModel.value};
  };
}
if (host) {
  // Distinguish a tap from a drag and anchor pinch zoom at the two-finger midpoint.
  const fingers=new Map();
  let moved=false;
  imageStage.style.touchAction='none';
  imageStage.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='touch'||e.target.closest('button'))return;
    if(!fingers.size)moved=false;
    fingers.set(e.pointerId,[e.clientX,e.clientY]);
  });
  imageStage.addEventListener('pointermove',e=>{
    const prev=fingers.get(e.pointerId);
    if(!prev)return;
    const delta=[e.clientX-prev[0],e.clientY-prev[1]];
    if(!moved && fingers.size===1 && Math.hypot(...delta)<4)return;
    moved=true;
    const other=[...fingers].find(([id])=>id!==e.pointerId)?.[1];
    if(other){
      const old=Math.hypot(prev[0]-other[0],prev[1]-other[1]);
      const distance=Math.hypot(e.clientX-other[0],e.clientY-other[1]);
      if(old>0&&distance>0)imageStage.dispatchEvent(new WheelEvent('wheel',{
        deltaY:-500*Math.log(distance/old),clientX:(prev[0]+other[0])/2,clientY:(prev[1]+other[1])/2
      }));
    }
    imageView.x+=delta[0]/fingers.size; imageView.y+=delta[1]/fingers.size;
    fingers.set(e.pointerId,[e.clientX,e.clientY]);applyImageView();
  });
  for(const event of ['pointerup','pointercancel'])imageStage.addEventListener(event,e=>fingers.delete(e.pointerId));
  imageStage.addEventListener('click',e=>{
    if(moved&&e.pointerType==='touch'){e.stopPropagation();moved=false;}
  },true);
}
