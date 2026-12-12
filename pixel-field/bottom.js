// Constrained weighted least squares for the lower surface of a measured Z grid.
// Coordinates are local rectified pixels. X increases right and Y increases up.
function dot(row, values) {
  return row.reduce((sum, v, i) => sum + v * values[i], 0);
}

// Partial pivoting for the small active-set systems (at most 12 unknowns).
function solve(matrix, rhs) {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i]]);
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let j = i + 1; j < n; j++) {
      if (Math.abs(a[j][i]) > Math.abs(a[pivot][i])) pivot = j;
    }
    if (Math.abs(a[pivot][i]) < 1e-11) return null;
    [a[i], a[pivot]] = [a[pivot], a[i]];
    for (let j = i + 1; j < n; j++) {
      const f = a[j][i] / a[i][i];
      for (let k = i; k <= n; k++) a[j][k] -= f * a[i][k];
    }
  }
  const solution = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let value = a[i][n];
    for (let j = i + 1; j < n; j++) value -= a[i][j] * solution[j];
    solution[i] = value / a[i][i];
  }
  return solution;
}

function lowerLeastSquares(rows, z, weights, floor, centerSupported) {
  const count = rows[0].length;
  const h = Array.from({ length: count }, () => Array(count).fill(0));
  const rhs = Array(count).fill(0);
  const limits = [];
  function bound(row, low, high) {
    limits.push({ row, limit: high }, { row: row.map(a => -a), limit: -low });
  }
  rows.forEach((row, i) => {
    bound(row, floor, z[i]);
    for (let j = 0; j < count; j++) {
      rhs[j] += weights[i] * row[j] * z[i];
      for (let k = 0; k < count; k++) h[j][k] += weights[i] * row[j] * row[k];
    }
  });
  const current = Array(count).fill(0);
  current[0] = Math.min(...z); // A constant feasible starting surface.
  if (centerSupported) bound([1, ...current.slice(1)], floor, Math.max(...z));
  const active = [];
  for (let iteration = 0; iteration < 160; iteration++) {
    // Minimize over the active contact planes. Stop at the first new bound.
    const matrix = h.map((row, j) => [...row, ...active.map(a => a.row[j])]);
    for (const a of active) matrix.push([...a.row, ...Array(active.length).fill(0)]);
    const solution = solve(matrix, [...rhs, ...active.map(a => a.limit)]);
    if (!solution) return null;
    const step = current.map((v, i) => solution[i] - v);
    let fraction = 1;
    let contact = null;
    for (const constraint of limits) {
      if (active.includes(constraint)) continue;
      const delta = dot(constraint.row, step);
      if (delta <= 1e-10) continue;
      const slack = constraint.limit - dot(constraint.row, current);
      if (delta * fraction > slack + 1e-10) {
        fraction = Math.max(0, slack / delta);
        contact = constraint;
      }
    }
    for (let j = 0; j < count; j++) current[j] += fraction * step[j];
    if (contact) {
      active.push(contact);
      continue;
    }
    // A negative multiplier means this contact is holding the fit too low or high.
    const multipliers = solution.slice(count);
    const lowest = Math.min(...multipliers);
    if (lowest >= -1e-10) {
      if (!current.every(Number.isFinite)) return null;
      return limits.every(a => dot(a.row, current) <= a.limit + 1e-8) ? current : null;
    }
    active.splice(multipliers.indexOf(lowest), 1);
  }
  return null;
}

function fitQuadraticOrPlane(coords, z, weights, floor, centered, requested) {
  const plane = coords.map(([x, y]) => [1, x, y]);
  // Require redundant observations. A 2x2 grid only supports a local plane.
  if (requested === 'quadratic' && z.length >= 9) {
    const rows = plane.map(([one, x, y]) => [one, x, y, x*x, x*y, y*y]);
    const fit = lowerLeastSquares(rows, z, weights, floor, centered);
    if (fit) return fit;
  }
  return lowerLeastSquares(plane, z, weights, floor, centered);
}

export function fitBottom(neighborhood, requested = 'quadratic') {
  const { samples, radius, cellPitch = 1, signed } = neighborhood;
  if (samples.length < 3) return null;
  const sorted = samples.map(s => s.d).sort((a, b) => a - b);
  const lower = sorted[Math.floor((sorted.length - 1) / 4)];
  const spread = Math.max(1, sorted[Math.floor((sorted.length - 1) / 2)] - lower);
  const weights = samples.map(({ d }) => 1 / (1 + (Math.max(0, d - lower) / spread) ** 2));
  const centered = samples.filter(s => Math.abs(s.dx) === .5 && Math.abs(s.dy) === .5).length === 4;
  const span = radius * cellPitch;
  const height = Math.max(1, ...samples.map(s => Math.abs(s.d)));
  const coords = samples.map(({ dx, dy }) => [dx / radius, -dy / radius]);
  const z = samples.map(s => s.d / height);
  const floor = signed ? -Math.max(...z.map(Math.abs)) : 0;
  const solution = fitQuadraticOrPlane(coords, z, weights, floor, centered, requested);
  if (!solution) return null;
  const [a, b, c, d = 0, e = 0, f = 0] = solution.map((v, i) =>
    v * height / (i === 0 ? 1 : i <= 2 ? span : span * span));
  function evaluate(x, y) {
    const value = a + b*x + c*y + d*x*x + e*x*y + f*y*y;
    const slopeX = b + 2*d*x + e*y;
    const slopeY = c + e*x + 2*f*y;
    return {
      x, y, value, slopeX, slopeY,
      right: Math.atan(slopeX) * 180 / Math.PI,
      up: Math.atan(slopeY) * 180 / Math.PI,
    };
  }
  const cells = samples.map((s, i) => {
    const cell = evaluate(s.dx * cellPitch, -s.dy * cellPitch);
    // Remove roundoff at a constraint that is active to machine precision.
    cell.value = Math.min(s.d, Math.max(height * floor, cell.value));
    return { ...cell, dx: s.dx, dy: s.dy, measured: s.d, gap: s.d - cell.value, weight: weights[i] };
  });
  return {
    model: solution.length === 6 ? 'quadratic' : 'plane',
    coefficients: [a, b, c, d, e, f], cells, evaluate,
    center: centered ? evaluate(0, 0) : null,
    rms: Math.sqrt(cells.reduce((sum, cell) => sum + cell.gap ** 2, 0) / cells.length),
    contacts: cells.filter(cell => cell.gap < 1e-6).length,
  };
}

export function bottomCSV(neighborhood, point, bottom, beforeBottom) {
  const { rotation, size, direction, cellPitch, samplingMethod, manualRadius, signedRadii, curvatureModel } = neighborhood;
  const radii = curvatureModel ? signedRadii || [manualRadius] : [];
  const angle = rotation * Math.PI / 180;
  const rows = [[
    'selected_x', 'selected_y', 'rotation_degrees', 'neighborhood_size', 'direction', 'sampling_method',
    'r1_px', 'r2_px', 'r3_px', 'x_vector_col', 'x_vector_row', 'y_vector_col', 'y_vector_row',
    'series', 'model', 'cell_pitch_px', 'location', 'local_x_right_px', 'local_y_up_px',
    'measured_z', 'bottom_z', 'gap', 'fit_weight', 'dz_dx', 'dz_dy_up',
    'right_deg', 'left_deg', 'up_deg', 'down_deg', 'rms_gap',
    'a', 'b_x', 'c_y', 'd_xx', 'e_xy', 'f_yy',
  ]];
  const series = beforeBottom ? [['before', beforeBottom], ['after', bottom]] : [['measured', bottom]];
  for (const [name, fit] of series) {
    const locations = fit.center ? [fit.center, ...fit.cells] : fit.cells;
    for (const p of locations) {
      rows.push([
        point.x, point.y, rotation, size, direction, samplingMethod,
        radii[0], radii[1], radii[2], Math.cos(angle), Math.sin(angle), Math.sin(angle), -Math.cos(angle),
        name, fit.model, cellPitch, p === fit.center ? 'center' : 'cell', p.x, p.y,
        p.measured, p.value, p.gap, p.weight, p.slopeX, p.slopeY,
        p.right, -p.right, p.up, -p.up, fit.rms, ...fit.coefficients,
      ]);
    }
  }
  return rows.map(row => row.join(',')).join('\n') + '\n';
}
