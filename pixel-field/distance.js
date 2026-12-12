import { curvatureArc, curvatureSections, curvatureWarp, curvedStrips } from './curvature.js';

const signedEdgeNames = ['x_top', 'x_bottom', 'y_left', 'y_right', 'x', 'y'];
const rgbChannelNames = ['r', 'g', 'b'];
const signedColumns = signedEdgeNames.flatMap((edge) =>
  rgbChannelNames.map((channel) => `signed_${edge}_${channel}`));

function rgbDifference(from, to) {
  return to.map((value, channel) => value - from[channel]);
}

function averageRGB(first, second) {
  return first.map((value, channel) => (value + second[channel]) / 2);
}

function overlapWeights(index, size) {
  return [(size - 1 - index) / size, (index + 1) / size];
}

function blendEdges(first, second, weights) {
  return first.map((value, channel) => value * weights[0] + second[channel] * weights[1]);
}

function applySignedXCorrection(samples, direction) {
  const median = direction === 'signed_x_median';
  // Samples are in row order. Treat a missing cell as a break in the signed-X reference.
  for (let start = 0; start < samples.length;) {
    let end = start + 1;
    while (end < samples.length && samples[end].dy === samples[start].dy &&
      samples[end].dx === samples[end - 1].dx + 1) end++;
    const row = samples.slice(start, end);
    const relativeY = [[0, 0, 0]];
    for (const { signedDifferences: edges } of row) {
      relativeY.push(relativeY.at(-1).map((v, c) => v + edges[c] - edges[c + 3]));
    }
    const anchor = rgbChannelNames.map((_, c) => {
      const values = relativeY.map((vector) => vector[c]);
      if (!median) return values.reduce((sum, value) => sum + value, 0) / values.length;
      values.sort((a, b) => a - b);
      const middle = (values.length - 1) / 2;
      return (values[Math.floor(middle)] + values[Math.ceil(middle)]) / 2;
    });
    // Subtract (relativeY − anchor) before taking the RGB norm. The same corrected
    // vector appears at every edge in the run, so area-aligning it leaves it unchanged.
    const correctedY = row[0].signedDifferences.slice(6, 9).map((value, c) => value + anchor[c]);
    for (const sample of row) {
      const rawY = sample.signedDifferences.slice(15, 18);
      sample.beforeZ = Math.sqrt(squaredMagnitude(rawY));
      sample.correctedY = correctedY;
      sample.d = Math.sqrt(squaredMagnitude(correctedY));
    }
    start = end;
  }
}

function medianHorizontalDistance(corner, margin) {
  const distances = [];
  for (let y = -margin; y <= margin; y++) {
    for (let x = -margin; x < margin; x++) {
      const left = corner(x, y);
      const right = corner(x + 1, y);
      if (left && right) distances.push(Math.sqrt(squaredMagnitude(rgbDifference(left, right))));
    }
  }
  if (!distances.length) return null;
  distances.sort((a, b) => a - b);
  const middle = (distances.length - 1) / 2;
  return (distances[Math.floor(middle)] + distances[Math.ceil(middle)]) / 2;
}

function fitMedianCorrection(samples) {
  // Each row is a fixed Y position. Fit only the variation across X.
  const rows = new Map();
  for (const { dy, medianResult: point } of samples) {
    if (!rows.has(dy)) rows.set(dy, []);
    rows.get(dy).push(point);
  }
  let covariance = 0;
  let xVariation = 0;
  let yVariation = 0;
  for (const row of rows.values()) {
    const meanX = row.reduce((sum, point) => sum + point.correctedX, 0) / row.length;
    const meanY = row.reduce((sum, point) => sum + point.alignedY, 0) / row.length;
    for (const { correctedX, alignedY } of row) {
      const x = correctedX - meanX;
      const y = alignedY - meanY;
      covariance += x * y;
      xVariation += x * x;
      yVariation += y * y;
    }
  }
  // Search both signs, up to a full-strength correction.
  const gain = xVariation > 0 ? Math.max(-1, Math.min(1, -covariance / xVariation)) : 0;
  for (const sample of samples) {
    const point = sample.medianResult;
    point.appliedX = gain * point.correctedX;
    sample.d = point.alignedY + point.appliedX;
  }
  const spread = (variation) => Math.sqrt(Math.max(0, variation) / samples.length);
  return {
    gain,
    before: samples.length ? spread(yVariation) : null,
    after: samples.length ? spread(yVariation + 2 * gain * covariance + gain ** 2 * xVariation) : null,
  };
}

function squaredMagnitude([r, g, b]) {
  return r * r + g * g + b * b;
}

const coordinateTolerance = 1e-9;

function clipToHalfPlane(polygon, axis, boundary, sign) {
  const clipped = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const start = (a[axis] - boundary) * sign;
    const end = (b[axis] - boundary) * sign;
    if (start >= 0) clipped.push(a);
    if ((start >= 0) !== (end >= 0)) {
      const t = start / (start - end);
      const point = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
      point[axis] = boundary;
      clipped.push(point);
    }
  }
  return clipped;
}

function squareOverlap(square, left, top) {
  const xClip = clipToHalfPlane(clipToHalfPlane(square, 0, left, 1), 0, left + 1, -1);
  const polygon = clipToHalfPlane(clipToHalfPlane(xClip, 1, top, 1), 1, top + 1, -1);
  let twiceArea = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x, y] = polygon[i];
    const [nextX, nextY] = polygon[(i + 1) % polygon.length];
    twiceArea += x * nextY - nextX * y;
  }
  return Math.abs(twiceArea) / 2;
}

function rotationAxes(degrees) {
  const quarterTurn = Math.round(degrees / 90);
  if (Math.abs(degrees - quarterTurn * 90) < coordinateTolerance) {
    return [[1, 0], [0, 1], [-1, 0], [0, -1]][(quarterTurn % 4 + 4) % 4];
  }
  const angle = (degrees % 360 + 360) % 360 * Math.PI / 180;
  return [Math.cos(angle), Math.sin(angle)];
}

export function neighborhoodPatchExtent(size, rotation, samplingMethod = 'pixel_area') {
  const [cos, sin] = rotationAxes(rotation);
  const projectedWidth = Math.abs(cos) + Math.abs(sin);
  const centreReach = (size - 1) / 2 * projectedWidth;
  let reach = centreReach;
  if (samplingMethod === 'pixel_area') reach += (projectedWidth - 1) / 2;
  // Moving along the grid line, then rounding to a midpoint, can reach one extra source pixel.
  if (samplingMethod === 'half_pixel') reach += 1.25;
  return Math.ceil(reach - coordinateTolerance);
}

export function sampleNeighborhood(imageData, x, y, size, direction, rotation = 0,
  samplingMethod = 'pixel_area', curvatureModel = null, traceSource = false) {
  const { data, width, height } = imageData;
  const margin = (size - 1) / 2;
  const radius = margin - .5;
  const [cos, sin] = rotationAxes(rotation);
  const footprint = .5 * (Math.abs(cos) + Math.abs(sin));
  const areaCorrection = samplingMethod === 'pixel_area';
  const curvedAreas = curvatureModel ? new Map() : null;
  const curvedContributions = curvatureModel && traceSource ? new Map() : null;
  const halfPixel = samplingMethod === 'half_pixel' && cos !== 0 && sin !== 0;
  const imageX = (dx, dy) => x + dx * cos - dy * sin;
  const imageY = (dx, dy) => y + dx * sin + dy * cos;
  const contains = (dx, dy, reach) => {
    const col = imageX(dx, dy);
    const row = imageY(dx, dy);
    return col - reach >= -.5 - coordinateTolerance && col + reach <= width - .5 + coordinateTolerance
      && row - reach >= -.5 - coordinateTolerance && row + reach <= height - .5 + coordinateTolerance;
  };
  const rgb = (col, row) => {
    const index = (row * width + col) * 4;
    return [data[index], data[index + 1], data[index + 2]];
  };
  function interpolate(col, row) {
    col = Math.max(0, Math.min(width - 1, col));
    row = Math.max(0, Math.min(height - 1, row));
    const left = Math.floor(col);
    const top = Math.floor(row);
    const right = Math.min(width - 1, left + 1);
    const bottom = Math.min(height - 1, top + 1);
    const dx = col - left;
    const dy = row - top;
    const tl = rgb(left, top);
    const tr = rgb(right, top);
    const bl = rgb(left, bottom);
    const br = rgb(right, bottom);
    return tl.map((value, channel) => (
      (1 - dy) * ((1 - dx) * value + dx * tr[channel])
      + dy * ((1 - dx) * bl[channel] + dx * br[channel])
    ));
  }
  const square = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]
    .map(([sx, sy]) => [sx * cos - sy * sin, sx * sin + sy * cos]);
  function integrateArea(polygons, col, row, [minX, maxX, minY, maxY], parts = null) {
    const rgbIntegral = [0, 0, 0];
    let total = 0;
    const left = Math.max(0, Math.ceil(col + minX - .5));
    const right = Math.min(width - 1, Math.floor(col + maxX + .5));
    const top = Math.max(0, Math.ceil(row + minY - .5));
    const bottom = Math.min(height - 1, Math.floor(row + maxY + .5));
    for (let py = top; py <= bottom; py++) {
      for (let px = left; px <= right; px++) {
        const weight = polygons.reduce((sum, shape) =>
          sum + squareOverlap(shape, px - col - .5, py - row - .5), 0);
        if (weight <= 0) continue;
        const index = (py * width + px) * 4;
        for (let channel = 0; channel < rgbIntegral.length; channel++) {
          rgbIntegral[channel] += weight * data[index + channel];
        }
        if (parts) parts.push({ dx: px - x, dy: py - y, rgb: rgb(px, py), area: weight });
        total += weight;
      }
    }
    return total ? { rgbIntegral, area: total } : null;
  }
  function areaSample(col, row) {
    // At right angles the box overlap is exactly bilinear interpolation.
    if (cos === 0 || sin === 0) return interpolate(col, row);
    const overlap = integrateArea([square], col, row, [-footprint, footprint, -footprint, footprint]);
    return overlap ? overlap.rgbIntegral.map((value) => value / overlap.area) : null;
  }
  function curvedSample(dx, dy) {
    const crossX = curvatureModel.crossAxis === 'dx';
    const cross = crossX ? dx : dy;
    const along = crossX ? dy : dx;
    const sections = curvatureSections(along - .5, along + .5, curvatureModel);
    const area = sections.reduce((sum, [lo, hi, k]) => sum + (hi - lo) * (1 - k * cross), 0);
    // Bound the combined circular-segment area omitted by the outer and inner chords.
    const tolerance = 1e-5;
    const strips = Math.max(4, ...sections.map(([, , k]) => Math.ceil(Math.sqrt(
      Math.abs(k) * ((1 - k * cross) ** 2 + (k / 2) ** 2) / (6 * tolerance)))));
    const rotate = ([u, v]) => [u * cos - v * sin, u * sin + v * cos];
    const polygons = curvedStrips(dx, dy, 1, curvatureModel, strips)
      .map((strip) => strip.map(rotate));
    const vertices = polygons.flat();
    for (const [lo, hi, k, phase] of sections) {
      if (k === 0) continue;
      // Include the true arc extrema in the bounds, including between chord endpoints.
      const tilt = curvatureModel.tilt;
      const normal = rotate(crossX ? [Math.cos(tilt), -Math.sin(tilt)] : [-Math.sin(tilt), Math.cos(tilt)]);
      const tangent = rotate(crossX ? [Math.sin(tilt), Math.cos(tilt)] : [Math.cos(tilt), Math.sin(tilt)]);
      for (let axis = 0; axis < 2; axis++) {
        const zero = Math.atan2(normal[axis], tangent[axis]) + Math.PI / 2 - phase;
        const turn = zero + Math.round((k * (lo + hi) / 2 - zero) / Math.PI) * Math.PI;
        const v = turn / k;
        if (v < lo || v > hi) continue;
        for (const u of [cross - .5, cross + .5]) {
          vertices.push(rotate(curvatureWarp(crossX ? u : v, crossX ? v : u, curvatureModel)));
        }
      }
    }
    const xs = vertices.map(([u]) => u);
    const ys = vertices.map(([, v]) => v);
    const bounds = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const [minX, maxX, minY, maxY] = bounds;
    if (x + minX < -.5 - coordinateTolerance || x + maxX > width - .5 + coordinateTolerance
      || y + minY < -.5 - coordinateTolerance || y + maxY > height - .5 + coordinateTolerance) return null;
    const parts = curvedContributions ? [] : null;
    const overlap = integrateArea(polygons, x, y, bounds, parts);
    if (!overlap) return null;
    const key = `${dx},${dy}`;
    curvedAreas.set(key, area);
    // Scale the tessellated overlaps to the analytic tile area before area-normalizing RGB.
    const curvedAreaScale = area / overlap.area;
    if (curvedContributions) {
      for (const part of parts) part.area *= curvedAreaScale;
      curvedContributions.set(key, parts);
    }
    return overlap.rgbIntegral.map((value) => (value * curvedAreaScale) / area);
  }
  const walkColumns = Math.abs(cos) + coordinateTolerance >= Math.abs(sin);
  const lineSlope = walkColumns ? sin / cos : cos / sin;
  function halfPixelSample(col, row) {
    const major = walkColumns ? col : row;
    const minor = walkColumns ? row : col;
    const majorSize = walkColumns ? width : height;
    const minorSize = walkColumns ? height : width;
    const whole = Math.round(major);
    // Intersect the same grid-X line with the nearest whole source column or row.
    const alongLine = minor + (whole - major) * lineSlope;
    const halfway = Math.round(2 * alongLine + coordinateTolerance) / 2;
    const lower = Math.floor(halfway);
    const upper = Math.ceil(halfway);
    if (whole < 0 || whole >= majorSize || lower < 0 || upper >= minorSize) return null;
    const read = (i) => walkColumns ? rgb(whole, i) : rgb(i, whole);
    const first = read(lower);
    return lower === upper ? first : averageRGB(first, read(upper));
  }
  const reference = interpolate(x, y);
  const samples = [];
  const sampleRGB = halfPixel ? halfPixelSample : areaCorrection ? areaSample : interpolate;
  const sample = curvatureModel ? curvedSample : (dx, dy) => sampleRGB(imageX(dx, dy), imageY(dx, dy));
  const cellReach = areaCorrection ? 2 * footprint : footprint + .5;
  const cornerSamples = new Map();
  function corner(dx, dy) {
    const key = `${dx},${dy}`;
    if (!cornerSamples.has(key)) cornerSamples.set(key, sample(dx, dy));
    return cornerSamples.get(key);
  }
  const cornerIfInside = (dx, dy) =>
    curvatureModel || halfPixel || contains(dx, dy, areaCorrection ? footprint : .5) ? corner(dx, dy) : null;
  const medianCorrected = direction === 'area_median_sum';
  const signedXCorrection = direction === 'signed_x_mean' || direction === 'signed_x_median';
  const upwardY = medianCorrected || signedXCorrection;
  const xMedian = medianCorrected ? medianHorizontalDistance(cornerIfInside, margin) : null;
  const areaDifference = direction === 'area_y_minus_x';
  const signed = direction === 'difference' || areaDifference || medianCorrected;
  const areaAligned = direction === 'area_sum' || areaDifference || upwardY;
  const centered = direction === 'sum' || areaAligned || signed;
  const cellPitch = areaAligned ? size / (size - 1) : 1;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (!upwardY && !curvatureModel && !halfPixel && !contains(dx, dy, cellReach)) continue;
      const step = direction === 'radial' ? Math.min(1, 1 / Math.hypot(dx, dy)) : 0;
      const innerX = dx * (1 - step);
      const innerY = dy * (1 - step);
      if (!curvatureModel && areaCorrection && step && !contains(innerX, innerY, footprint)) continue;
      const readCorner = upwardY ? cornerIfInside : corner;
      const tl = readCorner(dx - .5, dy - .5);
      const tr = readCorner(dx + .5, dy - .5);
      const bl = readCorner(dx - .5, dy + .5);
      const br = readCorner(dx + .5, dy + .5);
      if (!tl || !tr || !bl || !br) continue;
      const xTop = rgbDifference(tl, tr);
      const xBottom = rgbDifference(bl, br);
      // Preserve the existing sign convention in legacy exports.
      const yLeft = upwardY ? rgbDifference(bl, tl) : rgbDifference(tl, bl);
      const yRight = upwardY ? rgbDifference(br, tr) : rgbDifference(tr, br);
      const xWeights = areaAligned ? overlapWeights(dy + radius, size) : null;
      const yWeights = areaAligned ? overlapWeights(dx + radius, size) : null;
      const signedDifferences = [
        ...xTop, ...xBottom, ...yLeft, ...yRight,
        ...(xWeights ? blendEdges(xTop, xBottom, xWeights) : averageRGB(xTop, xBottom)),
        ...(yWeights ? blendEdges(yLeft, yRight, yWeights) : averageRGB(yLeft, yRight)),
      ];
      let squared;
      let xSquared;
      let ySquared;
      let medianResult;
      if (centered) {
        const xTopPower = squaredMagnitude(xTop);
        const xBottomPower = squaredMagnitude(xBottom);
        const yLeftPower = squaredMagnitude(yLeft);
        const yRightPower = squaredMagnitude(yRight);
        xSquared = xTopPower * (xWeights?.[0] ?? .5) + xBottomPower * (xWeights?.[1] ?? .5);
        ySquared = yLeftPower * (yWeights?.[0] ?? .5) + yRightPower * (yWeights?.[1] ?? .5);
        if (medianCorrected) {
          const correctedX = (xMedian - Math.sqrt(xTopPower)) * xWeights[0]
            + (xMedian - Math.sqrt(xBottomPower)) * xWeights[1];
          const alignedY = Math.sqrt(yLeftPower) * yWeights[0] + Math.sqrt(yRightPower) * yWeights[1];
          medianResult = { correctedX, alignedY };
        }
        const total = xSquared + ySquared;
        const difference = xSquared - ySquared;
        squared = direction === 'difference' ? (Math.abs(difference) <= 1e-12 * total ? 0 : difference) : total;
      } else if (direction === 'radial') {
        const from = sample(innerX, innerY);
        const to = sample(dx, dy);
        if (!from || !to) continue;
        squared = squaredMagnitude(rgbDifference(from, to));
      } else {
        squared = squaredMagnitude(direction === 'y' ? yLeft : xTop);
      }
      let d = Math.sign(squared) * Math.sqrt(Math.abs(squared));
      if (areaDifference) d = Math.sqrt(ySquared) - Math.sqrt(xSquared);
      samples.push({ dx, dy, d, xSquared, ySquared, signedDifferences, medianResult });
    }
  }
  const previewGrid = Array.from({ length: size * size }, (_, index) => {
    const dx = index % size - margin;
    const dy = Math.floor(index / size) - margin;
    return cornerIfInside(dx, dy);
  });
  const areaGrid = areaCorrection ? previewGrid : null;
  const areaReference = areaGrid?.[margin * (size + 1)] ?? null;
  if (signedXCorrection) applySignedXCorrection(samples, direction);
  return {
    reference, areaReference, areaGrid, previewGrid, samples, radius, size, direction, rotation,
    signed, samplingMethod, curvatureModel, curvedAreas, curvedContributions, cellPitch, xMedian,
    medianFit: medianCorrected ? fitMedianCorrection(samples) : null, signedXCorrection,
  };
}

export function makeCurvedRGBExport({ size, rotation, areaGrid, curvedAreas, curvedContributions, curvatureModel }, point) {
  const rows = [[
    'selected_x', 'selected_y', 'rotation_degrees', 'neighborhood_size',
    'tile_dx', 'tile_dy', 'tile_area_px2', 'source_x', 'source_y',
    'source_r', 'source_g', 'source_b', 'overlap_area_px2', 'area_ratio',
    'weighted_r', 'weighted_g', 'weighted_b', 'tile_r', 'tile_g', 'tile_b',
  ]];
  const paired = curvatureModel?.rightCurvature !== undefined;
  if (paired) rows[0].push('left_signed_radius_px', 'right_signed_radius_px');
  if (curvatureModel?.middleCurvature !== undefined) rows[0].push('middle_signed_radius_px');
  const margin = (size - 1) / 2;
  areaGrid.forEach((colour, index) => {
    const dx = index % size - margin;
    const dy = Math.floor(index / size) - margin;
    const prefix = [point.x, point.y, rotation, size, dx, dy];
    const key = `${dx},${dy}`;
    if (!colour) {
      rows.push([...prefix, ...Array(rows[0].length - prefix.length).fill('')]);
      return;
    }
    const area = curvedAreas.get(key);
    for (const part of curvedContributions.get(key)) {
      const ratio = part.area / area;
      const row = [...prefix, area, Math.round(point.x + part.dx), Math.round(point.y + part.dy), ...part.rgb, part.area,
        ratio, ...part.rgb.map((value) => value * ratio), ...colour];
      if (paired) row.push(1 / curvatureModel.curvature, 1 / curvatureModel.rightCurvature);
      if (curvatureModel?.middleCurvature !== undefined) row.push(1 / curvatureModel.middleCurvature);
      rows.push(row);
    }
  });
  return rows.map((row) => row.join(',')).join('\n') + '\n';
}

export function maximumDistance({ samples }) {
  return Math.max(0, ...samples.map((sample) => Math.max(Math.abs(sample.d), sample.beforeZ ?? 0)));
}

export function makeDistanceCSV(neighborhoods, point, maximum) {
  const includeCurvature = neighborhoods.some((frame) => frame.curvatureRequested);
  const includeRadii = neighborhoods.some((frame) => frame.signedRadii);
  const includeThird = neighborhoods.some((frame) => frame.signedRadii?.length === 3);
  const includeMedian = neighborhoods.some((frame) => frame.direction === 'area_median_sum');
  const includeSignedX = neighborhoods.some((frame) => frame.signedXCorrection);
  const includeNormalized = includeMedian || neighborhoods.some((frame) => frame.direction === 'area_y_minus_x');
  const includeAlignment = includeNormalized || includeSignedX || neighborhoods.some((frame) => frame.direction === 'area_sum');
  const rows = [[
    'frame', 'rotation_degrees', 'direction', 'selected_x', 'selected_y',
    'neighborhood_size', 'cell_dx', 'cell_dy', 'measured_z', 'display_maximum',
    'display_minimum', 'centered_x_squared', 'centered_y_squared',
    ...signedColumns,
    'sampling_method',
  ]];
  if (includeCurvature) {
    rows[0].push('curvature_applied', 'curvature_px_inverse', 'ridge_cross_axis', 'ridge_tilt_degrees',
      'ridge_z_second_rgb_per_px2', 'transformed_image_x', 'transformed_image_y',
      'nominal_square_area_px2', 'curved_area_top_left_px2', 'curved_area_top_right_px2',
      'curved_area_bottom_left_px2', 'curved_area_bottom_right_px2', 'curvature_radius_mode', 'manual_radius_px');
    if (includeRadii) rows[0].push('left_signed_radius_px', 'right_signed_radius_px',
      'row_left_signed_radius_px', 'row_right_signed_radius_px');
    if (includeThird) rows[0].push('middle_signed_radius_px', 'row_middle_signed_radius_px');
  }
  if (includeAlignment) {
    rows[0].push('aligned_grid_x', 'aligned_grid_y', 'x_top_area_ratio', 'x_bottom_area_ratio',
      'y_left_area_ratio', 'y_right_area_ratio');
  }
  if (includeMedian) rows[0].push('median_x_z', 'aligned_corrected_x_z', 'aligned_y_z',
    'aligned_grid_y_up', 'x_gain', 'applied_x_z', 'y_profile_rms_before', 'y_profile_rms_after',
    'signed_y_orientation');
  if (includeSignedX) rows[0].push('before_z', 'corrected_y_r', 'corrected_y_g', 'corrected_y_b',
    'aligned_grid_y_up', 'signed_y_orientation');
  if (includeNormalized) rows[0].push('normalized_z');
  const missingDifferences = Array(signedColumns.length).fill('');
  neighborhoods.forEach(({ samples, radius, rotation, direction, size, signed, samplingMethod,
    curvatureModel, curvedAreas, manualRadius = null, signedRadii, cellPitch = 1, xMedian, medianFit, signedXCorrection }, index) => {
    const distances = new Map(samples.map((sample) => [`${sample.dx},${sample.dy}`, sample]));
    const prefix = [index + 1, rotation, direction, point.x, point.y, size];
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const sample = distances.get(`${dx},${dy}`);
        const row = [...prefix, dx, dy, sample?.d ?? '', maximum, signed ? -maximum : 0,
          sample?.xSquared ?? '', sample?.ySquared ?? '',
          ...(sample?.signedDifferences ?? missingDifferences), samplingMethod];
        if (includeCurvature) {
          const [u, v] = curvatureWarp(dx * cellPitch, dy * cellPitch, curvatureModel);
          const [cos, sin] = rotationAxes(rotation);
          const k = curvatureModel ? curvatureArc(dx * cellPitch, curvatureModel)[0] : null;
          row.push(Boolean(curvatureModel), k ?? '', curvatureModel?.crossAxis ?? '',
            curvatureModel ? curvatureModel.tilt * 180 / Math.PI : '', curvatureModel?.heightSecond ?? '',
            point.x + u * cos - v * sin, point.y + u * sin + v * cos, curvatureModel ? 1 : '');
          for (const [sx, sy] of [[-.5, -.5], [.5, -.5], [-.5, .5], [.5, .5]]) {
            row.push(curvedAreas?.get(`${dx + sx},${dy + sy}`) ?? '');
          }
          row.push(signedRadii?.length === 3 ? 'three_radii_thirds' : signedRadii ? 'two_radii_midpoint' : 'manual', Number.isFinite(manualRadius) ? manualRadius : '');
          if (includeRadii) {
            const left = signedRadii?.[0], right = signedRadii?.at(-1);
            row.push(Number.isFinite(left) ? left : '', Number.isFinite(right) ? right : '',
              signedRadii && curvatureModel ? left - dy * cellPitch : '',
              signedRadii && curvatureModel ? right - dy * cellPitch : '');
            if (includeThird) {
              const middle = signedRadii?.length === 3 ? signedRadii[1] : null;
              row.push(Number.isFinite(middle) ? middle : '', Number.isFinite(middle) && curvatureModel ? middle - dy * cellPitch : '');
            }
          }
        }
        if (includeAlignment) {
          row.push(dx * cellPitch, dy * cellPitch, ...overlapWeights(dy + radius, size),
            ...overlapWeights(dx + radius, size));
        }
        if (includeMedian) row.push(xMedian ?? '', sample?.medianResult?.correctedX ?? '',
          sample?.medianResult?.alignedY ?? '', medianFit ? -dy * cellPitch : '',
          medianFit?.gain ?? '', sample?.medianResult?.appliedX ?? '',
          medianFit?.before ?? '', medianFit?.after ?? '', medianFit ? 'bottom_to_top' : 'top_to_bottom');
        if (includeSignedX) row.push(sample?.beforeZ ?? '', ...(sample?.correctedY ?? ['', '', '']),
          signedXCorrection ? -dy * cellPitch : '', signedXCorrection ? 'bottom_to_top' : '');
        if (includeNormalized) row.push(sample ? maximum > 0 ? sample.d / maximum : 0 : '');
        rows.push(row);
      }
    }
  });
  return rows.map((row) => row.join(',')).join('\n') + '\n';
}
