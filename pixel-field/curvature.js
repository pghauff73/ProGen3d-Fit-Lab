// All arc lengths are measured from the selected center along local grid X.
export function curvatureArc(v, model) {
  if (model.middleCurvature === undefined) {
    return [v >= 0 ? model.rightCurvature ?? model.curvature : model.curvature, 0, 0];
  }
  const join = model.join;
  if (Math.abs(v) <= join) return [model.middleCurvature, 0, 0];
  const start = v < 0 ? -join : join;
  return [v < 0 ? model.curvature : model.rightCurvature, start, model.middleCurvature * start];
}

export function curvatureSections(start, end, model) {
  const joins = model.middleCurvature !== undefined ? [-model.join, model.join]
    : model.rightCurvature !== undefined ? [0] : [];
  const bounds = [start, ...joins.filter(v => start < v && v < end), end];
  return bounds.slice(1).map((hi, i) => {
    const lo = bounds[i];
    const [k, origin, angle] = curvatureArc((lo + hi) / 2, model);
    return [lo, hi, k, angle - k * origin];
  });
}

export function curvatureWarp(dx, dy, model) {
  if (!model) return [dx, dy];
  const crossX = model.crossAxis === 'dx';
  const u = crossX ? dx : dy;
  const v = crossX ? dy : dx;
  const [k, start, angle] = curvatureArc(v, model);
  const length = v - start;
  const turn = k * length;
  const alongStep = k === 0 ? length : Math.sin(turn) / k;
  const acrossStep = k === 0 ? 0 : 2 * Math.sin(turn / 2) ** 2 / k;
  const alongStart = angle === 0 ? start : Math.sin(angle) / model.middleCurvature;
  const acrossStart = angle === 0 ? 0 : 2 * Math.sin(angle / 2) ** 2 / model.middleCurvature;
  const along = alongStart + alongStep * Math.cos(angle) - acrossStep * Math.sin(angle) - u * Math.sin(angle + turn);
  const across = acrossStart + alongStep * Math.sin(angle) + acrossStep * Math.cos(angle) + u * Math.cos(angle + turn);
  const cos = Math.cos(model.tilt);
  const sin = Math.sin(model.tilt);
  const x = across * cos + along * sin;
  const y = -across * sin + along * cos;
  return crossX ? [x, y] : [y, x];
}

export function curvedStrips(dx, dy, size, model, count = Math.ceil(size * 4)) {
  const crossX = model.crossAxis === 'dx';
  const half = size / 2;
  const along = crossX ? dy : dx;
  const at = (u, v) => crossX ? curvatureWarp(dx + u, v, model) : curvatureWarp(v, dy + u, model);
  return curvatureSections(along - half, along + half, model).flatMap(([lo, hi]) => {
    const steps = Math.ceil(count * (hi - lo) / size);
    return Array.from({ length: steps }, (_, i) => {
      const start = lo + (hi - lo) * i / steps;
      const end = lo + (hi - lo) * (i + 1) / steps;
      return [at(-half, start), at(half, start), at(half, end), at(-half, end)];
    });
  });
}

export function curvedOutline(dx, dy, size, model) {
  const strips = curvedStrips(dx, dy, size, model);
  const last = strips.at(-1);
  return [...strips.map((strip) => strip[0]), last[3], last[2],
    ...strips.reverse().map((strip) => strip[1])];
}
