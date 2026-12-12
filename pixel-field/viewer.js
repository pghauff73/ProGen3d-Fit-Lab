import { maximumDistance } from './distance.js';
import { curvatureWarp } from './curvature.js';

const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
uniform mat4 camera;
uniform float dotSize;
out vec3 world;
out vec3 n;
void main() {
  world = position;
  n = normal;
  gl_Position = camera * vec4(position, 1.);
  gl_PointSize = dotSize;
}`;

const displayColor = `
vec3 toneMap(vec3 x) {
  x = max(x, 0.);
  return pow(clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.), vec3(1. / 2.2));
}`;

const lit = `#version 300 es
precision highp float;
in vec3 world;
in vec3 n;
uniform vec3 eye;
uniform bool hdr;
uniform bool signedRange;
uniform int paint;
uniform vec4 ink;
out vec4 color;
${displayColor}

vec3 ramp(float t) {
  vec3 navy = vec3(.026, .065, .52);
  vec3 blue = vec3(.038, .36, .76);
  vec3 cyan = vec3(.08, .64, .54);
  vec3 lime = vec3(.68, .79, .16);
  vec3 sun = vec3(1., .81, .38);
  if (t < .3) return mix(navy, blue, t / .3);
  if (t < .57) return mix(blue, cyan, (t - .3) / .27);
  if (t < .85) return mix(cyan, lime, (t - .57) / .28);
  return mix(lime, sun, (t - .85) / .15);
}

vec3 pbrLight(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 base) {
  vec3 H = normalize(V + L);
  float nv = max(dot(N, V), .001);
  float nl = max(dot(N, L), 0.);
  float nh = max(dot(N, H), 0.);
  float vh = max(dot(V, H), 0.);
  float roughness = .42;
  float metallic = .13;
  float a2 = pow(roughness, 4.);
  float denominator = nh * nh * (a2 - 1.) + 1.;
  float distribution = a2 / (3.141593 * denominator * denominator);
  float k = pow(roughness + 1., 2.) / 8.;
  float geometry = nv * nl / ((nv * (1. - k) + k) * (nl * (1. - k) + k));
  vec3 f0 = mix(vec3(.04), base, metallic);
  vec3 fresnel = f0 + (1. - f0) * pow(1. - vh, 5.);
  vec3 diffuse = (1. - fresnel) * (1. - metallic) * base / 3.141593;
  return (diffuse + distribution * geometry * fresnel / max(4. * nv * nl, .001)) * radiance * nl;
}

void main() {
  if (paint != 0) {
    if (paint == 2 && length(gl_PointCoord - .5) > .47) discard;
    color = vec4(hdr ? ink.rgb : toneMap(ink.rgb), ink.a);
    return;
  }
  vec3 N = normalize(n) * (gl_FrontFacing ? 1. : -1.);
  vec3 V = normalize(eye - world);
  float signedHeight = clamp(world.y / .55, -1., 1.);
  vec3 base = signedRange
    ? mix(vec3(.17, .22, .33), signedHeight < 0. ? vec3(.78, .065, .31) : vec3(.06, .75, .57), abs(signedHeight))
    : ramp(clamp(world.y / 1.1, 0., 1.));
  vec3 lighting = base * (.28 + .20 * max(N.y, 0.));
  lighting += pbrLight(N, V, normalize(vec3(-.65, 1., .5)), vec3(3.2, 3.13, 2.85), base);
  lighting += pbrLight(N, V, normalize(vec3(.65, .45, -.8)), vec3(.44, .82, 1.6), base);
  lighting += pbrLight(N, V, normalize(vec3(.55, .25, .4)), vec3(.65, .80, .72), base);
  color = vec4(hdr ? lighting : toneMap(lighting), 1.);
}`;

const screen = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = p;
  gl_Position = vec4(p * 2. - 1., 0., 1.);
}`;

const finish = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D scene;
out vec4 color;
${displayColor}
void main() {
  color = vec4(toneMap(texture(scene, uv).rgb), 1.);
}`;

function createProgram(gl, vertexSource, fragmentSource) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  return program;
}

function buffer(gl, values, location, size) {
  const name = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, name);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
  return name;
}

function createGeometry(gl, vertices, normals, indices) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = [buffer(gl, vertices, 0, 3)];
  if (normals) buffers.push(buffer(gl, normals, 1, 3));
  if (indices) {
    const index = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    buffers.push(index);
  }
  gl.bindVertexArray(null);
  return { vao, count: indices ? indices.length : vertices.length / 3, buffers, indexed: Boolean(indices) };
}

function deleteGeometry(gl, shape) {
  if (!shape) return;
  gl.deleteVertexArray(shape.vao);
  shape.buffers.forEach((name) => gl.deleteBuffer(name));
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => {
  const d = Math.hypot(...v);
  return v.map((x) => x / (d || 1));
};

// The image canvas points down, so a positive local Y vector starts at -90°.
export function drawAxes(ctx, x, y, xAngle, yAngle, length, ridge = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 14px system-ui';
  const outline = '#0b1828';
  for (const [label, angle, color] of [[ridge ? 'T' : 'X', xAngle, ridge ? '#ff80b6' : '#ff995e'], ['Y', yAngle, '#60e6ff']]) {
    if (angle === null) continue;
    ctx.save();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(length, 0);
    ctx.moveTo(length - 7, -4);
    ctx.lineTo(length, 0);
    ctx.lineTo(length - 7, 4);
    ctx.lineWidth = 5;
    ctx.strokeStyle = outline;
    ctx.stroke();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.translate(length + 11, 0);
    ctx.rotate(-angle);
    ctx.lineWidth = 3.7;
    ctx.strokeStyle = outline;
    ctx.strokeText(label, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, ridge ? 4.8 : 3.2, 0, 2 * Math.PI);
  ctx.fillStyle = ridge ? '#ff4794' : 'white';
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = outline;
  ctx.stroke();
  ctx.restore();
}

function perspective(aspect) {
  const f = 1 / Math.tan(Math.PI / 10);
  const near = .06;
  const far = 50;
  return [
    f / aspect, 0, 0, 0, 0, f, 0, 0,
    0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0,
  ];
}

function lookAt(eye, focus) {
  const back = unit(eye.map((x, i) => x - focus[i]));
  const right = unit(cross([0, 1, 0], back));
  const up = cross(back, right);
  return [
    right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0,
    -dot(right, eye), -dot(up, eye), -dot(back, eye), 1,
  ];
}

function multiply(a, b) {
  const result = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    for (let k = 0; k < 4; k++) result[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  }
  return result;
}

function baseGrid(y) {
  const minor = [];
  const border = [];
  for (let i = -5; i <= 5; i++) {
    const s = i / 5 * 1.16;
    const points = [s, y, -1.16, s, y, 1.16, -1.16, y, s, 1.16, y, s];
    (Math.abs(i) === 5 ? border : minor).push(...points);
  }
  return { minor, border };
}

export function makeMesh(neighborhood, fixedMaximum) {
  const { samples, radius, signed, curvatureModel, rectified, cellPitch = 1 } = neighborhood;
  const max = fixedMaximum ?? maximumDistance(neighborhood);
  const heightScale = (signed ? .55 : 1.1) / (max || 1);
  const { bottom, showMeasurements } = neighborhood;
  const points = samples.map(({ dx, dy, d }, i) => {
    const u = dx * cellPitch;
    const v = dy * cellPitch;
    const [x, y] = rectified ? [u, v] : curvatureWarp(u, v, curvatureModel);
    return [x / radius, (bottom ? bottom.cells[i].value : d) * heightScale, y / radius];
  });
  const byOffset = new Map(samples.map(({ dx, dy }, i) => [`${dx},${dy}`, i]));
  const at = (dx, dy) => byOffset.get(`${dx},${dy}`);
  const indices = [];
  const normals = points.map(() => [0, 0, 0]);
  const wire = [];

  function face(a, b, c) {
    indices.push(a, b, c);
    const ab = points[b].map((v, i) => v - points[a][i]);
    const ac = points[c].map((v, i) => v - points[a][i]);
    const normal = cross(ab, ac);
    for (const index of [a, b, c]) {
      for (let i = 0; i < 3; i++) normals[index][i] += normal[i];
    }
  }

  for (let y = -radius; y < radius; y++) {
    for (let x = -radius; x < radius; x++) {
      const [a, b, c, d] = [at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)];
      const corners = [a, c, d, b].filter((index) => index !== undefined);
      if (corners.length === 4) {
        face(a, c, b);
        face(b, c, d);
      } else if (corners.length === 3) {
        face(...corners);
      }
    }
  }
  samples.forEach(({ dx, dy }, i) => {
    for (const adjacent of [at(dx + 1, dy), at(dx, dy + 1)]) {
      if (adjacent !== undefined) wire.push(...points[i], ...points[adjacent]);
    }
  });

  const vertices = points.flat();
  const measured = [];
  const gaps = [];
  if (bottom && showMeasurements) {
    samples.forEach(({ d }, i) => {
      const [x, , y] = points[i];
      const tip = [x, d * heightScale, y];
      measured.push(...tip);
      if (bottom.cells[i].gap > 1e-6) gaps.push(...points[i], ...tip);
    });
  }
  return {
    vertices, indices, wire, max, measured, gaps,
    normals: normals.flatMap((normal) => normal[1] > 0 ? unit(normal) : [0, 1, 0]),
  };
}

export class SurfaceViewer {
  constructor(canvas, onRendererChange) {
    this.canvas = canvas;
    this.overlay = canvas.parentElement?.querySelector('.tangent-overlay')?.getContext('2d');
    this.onRendererChange = onRendererChange;
    this.gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
    if (!this.gl) throw new Error('WebGL2 is unavailable. The distance measurements are still available.');
    this.initialize();
    this.reset();
    this.attachControls();
    new ResizeObserver(() => this.requestDraw()).observe(canvas);
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.onRendererChange('lost');
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.initialize();
      if (this.latest) this.setNeighborhood(...this.latest);
      this.requestDraw();
    });
  }

  initialize() {
    const gl = this.gl;
    this.hdrAvailable = Boolean(gl.getExtension('EXT_color_buffer_float'));
    this.target = null;
    this.viewport = null;
    this.program = createProgram(gl, vertex, lit);
    this.post = createProgram(gl, screen, finish);
    this.fields = Object.fromEntries(['camera', 'dotSize', 'eye', 'hdr', 'signedRange', 'paint', 'ink']
      .map((name) => [name, gl.getUniformLocation(this.program, name)]));
    const ground = (level) => {
      const grid = baseGrid(level);
      return [createGeometry(gl, grid.minor), createGeometry(gl, grid.border)];
    };
    this.ground = ground(-.055);
    this.signedGround = ground(-.60);
    this.zeroBorder = createGeometry(gl, baseGrid(0).border);
    this.surface = this.wire = this.samples = this.measured = this.gaps = null;
  }

  resize(width, height) {
    const gl = this.gl;
    if (this.viewport?.[0] === width && this.viewport?.[1] === height) return;
    this.viewport = [width, height];
    if (this.target) {
      gl.deleteFramebuffer(this.target.frame);
      gl.deleteTexture(this.target.texture);
      gl.deleteRenderbuffer(this.target.depth);
      this.target = null;
    }
    if (this.hdrAvailable) {
      const frame = gl.createFramebuffer();
      const texture = gl.createTexture();
      const depth = gl.createRenderbuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, width, height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
        this.target = { frame, texture, depth };
      } else {
        gl.deleteFramebuffer(frame);
        gl.deleteTexture(texture);
        gl.deleteRenderbuffer(depth);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    this.onRendererChange(this.target ? 'hdr' : 'sdr');
  }

  setNeighborhood(neighborhood, fixedMaximum) {
    this.latest = [neighborhood, fixedMaximum];
    const gl = this.gl;
    const mesh = makeMesh(neighborhood, fixedMaximum);
    if (!gl.isContextLost()) {
      for (const geom of [this.surface, this.wire, this.samples, this.measured, this.gaps]) deleteGeometry(gl, geom);
      this.surface = mesh.indices.length ? createGeometry(gl, mesh.vertices, mesh.normals, mesh.indices) : null;
      this.wire = mesh.wire.length ? createGeometry(gl, mesh.wire) : null;
      this.samples = mesh.vertices.length ? createGeometry(gl, mesh.vertices) : null;
      this.gaps = mesh.gaps.length ? createGeometry(gl, mesh.gaps) : null;
      this.measured = mesh.measured.length ? createGeometry(gl, mesh.measured) : null;
      this.requestDraw();
    }
    return mesh.max;
  }

  setProbe(probe) {
    this.probe = probe;
    this.requestDraw();
  }

  drawTangents(camera, width, height, pixelRatio) {
    const ctx = this.overlay;
    if (!ctx) return;
    if (ctx.canvas.width !== width) ctx.canvas.width = width;
    if (ctx.canvas.height !== height) ctx.canvas.height = height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!this.latest) return;
    const [{ radius, curvatureModel, rectified, signed, bottom, ridge }, maximum] = this.latest;
    const scale = (signed ? .55 : 1.1) / (maximum || 1);
    ctx.scale(pixelRatio, pixelRatio);
    const length = Math.max(19, Math.min(50, width / pixelRatio * .105));
    function project(x, y, z) {
      const [u, v] = curvatureWarp(x, -y, rectified ? null : curvatureModel);
      const world = [u / radius, z * scale, v / radius, 1];
      const clip = row => world.reduce((sum, w, i) => sum + w * camera[i*4 + row], 0);
      const depth = clip(3);
      if (depth <= .06) return null;
      return [(1 + clip(0) / depth) * width / (2*pixelRatio), (1 - clip(1) / depth) * height / (2*pixelRatio)];
    }
    function tangent(x, y, z, slopeX, slopeY, crest) {
      const origin = project(x, y, z);
      if (!origin) return;
      function heading(point) {
        if (!point) return null;
        const dx = point[0] - origin[0], dy = point[1] - origin[1];
        return Math.hypot(dx, dy) > 1e-5 ? Math.atan2(dy, dx) : null;
      }
      const ax = heading(project(x+.001, y, z+.001*slopeX));
      const ay = crest ? null : heading(project(x, y+.001, z+.001*slopeY));
      drawAxes(ctx, ...origin, ax, ay, length, crest);
    }
    if (bottom && this.probe) {
      const {x, y, value, slopeX, slopeY} = this.probe;
      tangent(x, y, value, slopeX, slopeY, false);
    }
    if (ridge) tangent(0, 0, ridge.z, ridge.dz, 0, true);
  }

  reset() {
    this.yaw = .76;
    this.pitch = .68;
    this.distance = 4.75;
    this.focus = [0, .16, 0];
    this.requestDraw();
  }

  eye() {
    const x = Math.cos(this.pitch) * Math.sin(this.yaw);
    const z = Math.cos(this.pitch) * Math.cos(this.yaw);
    return [x, Math.sin(this.pitch), z].map((v, i) => this.focus[i] + v * this.distance);
  }

  attachControls() {
    const c = this.canvas;
    let drag = null;
    const touches = new Map();
    c.addEventListener('contextmenu', (event) => event.preventDefault());
    c.addEventListener('pointerdown', (event) => {
      if (event.pointerType==='touch') {
        touches.set(event.pointerId,[event.clientX,event.clientY]);
        c.setPointerCapture(event.pointerId);
        if (touches.size > 1) return;
      }
      if (drag || (event.button !== 0 && event.button !== 2)) return;
      drag = { id: event.pointerId, pan: event.button === 2 || event.shiftKey, x: event.clientX, y: event.clientY };
      c.focus({ preventScroll: true });
      c.setPointerCapture(event.pointerId);
    });
    c.addEventListener('pointermove', (event) => {
      if (touches.has(event.pointerId)) {
        const prev = touches.get(event.pointerId);
        touches.set(event.pointerId,[event.clientX,event.clientY]);
        if (touches.size > 1) {
          const other = [...touches].find(([id])=>id!==event.pointerId)[1];
          const d = Math.hypot(prev[0]-other[0],prev[1]-other[1]);
          const now = Math.hypot(event.clientX-other[0],event.clientY-other[1]);
          if (d>0 && now>0) this.distance = Math.max(.85,Math.min(16,this.distance*d/now));
          drag = {id:event.pointerId,pan:true,x:(prev[0]+event.clientX)/2,y:(prev[1]+event.clientY)/2};
        }
      }
      if (!drag || drag.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      drag.x = event.clientX;
      drag.y = event.clientY;
      if (drag.pan) {
        const back = unit(this.eye().map((x, i) => x - this.focus[i]));
        const right = unit(cross([0, 1, 0], back));
        const up = cross(back, right);
        const scale = this.distance * 2 * Math.tan(Math.PI / 10) / c.clientHeight;
        this.focus = this.focus.map((x, i) => x + (-dx * right[i] + dy * up[i]) * scale);
      } else {
        this.yaw -= dx * .009;
        this.pitch = Math.max(-1.43, Math.min(1.43, this.pitch + dy * .009));
      }
      this.requestDraw();
    });
    const release = (event) => {
      if (drag?.id === event.pointerId) drag = null;
      if (touches.delete(event.pointerId) && touches.size===1) {
        const [[id,[x,y]]] = touches;
        drag = {id,x,y,pan:false};
      }
    };
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) c.addEventListener(name, release);
    c.addEventListener('wheel', (event) => {
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 0 ? 1 : event.deltaMode === 1 ? 16 : c.clientHeight);
      this.distance = Math.max(.85, Math.min(16, this.distance * Math.exp(delta * .0013)));
      this.requestDraw();
    }, { passive: false });
    c.addEventListener('keydown', (event) => {
      if (event.key === 'Home') {
        event.preventDefault();
        this.reset();
      }
    });
  }

  requestDraw() {
    if (this.pending) return;
    this.pending = requestAnimationFrame(() => {
      this.pending = null;
      this.draw();
    });
  }

  draw() {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(this.canvas.clientWidth * pixelRatio));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * pixelRatio));
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    this.resize(width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target?.frame ?? null);
    gl.viewport(0, 0, width, height);
    gl.clearColor(...(this.target ? [.013, .024, .041, 1] : [.09, .135, .185, 1]));
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.program);
    const eye = this.eye();
    const camera = multiply(perspective(width / height), lookAt(eye, this.focus));
    gl.uniformMatrix4fv(this.fields.camera, false, camera);
    this.drawTangents(camera, width, height, pixelRatio);
    gl.uniform3fv(this.fields.eye, eye);
    gl.uniform1f(this.fields.dotSize, 5.2 * pixelRatio);
    gl.uniform1i(this.fields.hdr, this.target ? 1 : 0);
    const signed = Boolean(this.latest?.[0].signed);
    gl.uniform1i(this.fields.signedRange, signed ? 1 : 0);
    const draw = (geometry, drawMode, paint, ink = [0, 0, 0, 1]) => {
      if (!geometry) return;
      gl.uniform1i(this.fields.paint, paint);
      gl.uniform4fv(this.fields.ink, ink);
      gl.bindVertexArray(geometry.vao);
      if (geometry.indexed) gl.drawElements(drawMode, geometry.count, gl.UNSIGNED_SHORT, 0);
      else gl.drawArrays(drawMode, 0, geometry.count);
    };
    const [grid, border] = signed ? this.signedGround : this.ground;
    draw(grid, gl.LINES, 1, [.07, .14, .22, .55]);
    draw(border, gl.LINES, 1, [.16, .27, .36, .72]);
    if (signed) draw(this.zeroBorder, gl.LINES, 1, [.28, .34, .47, .60]);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
    draw(this.surface, gl.TRIANGLES, 0);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    draw(this.wire, gl.LINES, 1, [.64, .95, 1.35, .23]);
    if (this.measured) {
      draw(this.gaps, gl.LINES, 1, [.98, .41, .08, .56]);
      draw(this.samples, gl.POINTS, 2, [.09, 1.35, 1.26, 1]);
      gl.uniform1f(this.fields.dotSize, 6.4 * pixelRatio);
      draw(this.measured, gl.POINTS, 2, [1.95, .42, .025, 1]);
    } else {
      draw(this.samples, gl.POINTS, 2, [1.75, 2.40, .89, 1]);
    }
    gl.bindVertexArray(null);
    if (this.target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.useProgram(this.post);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.target.texture);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }
}
