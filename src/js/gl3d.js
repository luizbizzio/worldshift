// The 3D globe of the 3D maps, drawn by the graphics card (WebGL 2): a ball whose surface is
// pushed out or in by a grid of heights and lit from the upper left, with country outlines over it
// on the Earth and, if wanted, points anywhere inside or above it, or points alone. Dragging turns
// it, the wheel and the buttons zoom, the play button spins it like the Earth.
import { h, icon, zoomPad } from './ui.js';
import { spinner } from './spin.js';
import { mapData } from './data.js';
import { loadLayer } from './maplayers.js';
import { tr } from './i18n.js';
import { mapScale, unitScale } from './mapscale.js';

const RAD = Math.PI / 180;
const FOCAL = 3.73, DISTANCE = 5.2, REACH = 1.25; // a ball of radius 1.25 fills nine tenths of the height
const EDGE = 85; // the outlines reach this latitude, north and south

const SURFACE_VS = `#version 300 es
in vec3 dir; in float height; in vec2 grad; in vec3 tint;
uniform mat3 turn; uniform vec2 focal; uniform float distance_, depth, k;
out vec3 vTint; out vec3 vNormal; out vec3 vDir;
void main() {
  float r = 1.0 + k * height;
  float lat = asin(clamp(dir.y, -1.0, 1.0)), lon = atan(dir.x, dir.z);
  vec3 east = vec3(cos(lon), 0.0, -sin(lon));
  vec3 north = vec3(-sin(lat) * sin(lon), cos(lat), -sin(lat) * cos(lon));
  vec3 n = normalize(dir - k * (grad.x * east + grad.y * north) / r);
  vec3 p = turn * (dir * r);
  vNormal = turn * n; vTint = tint; vDir = dir;
  float w = distance_ - p.z;
  gl_Position = vec4(p.x * focal.x, p.y * focal.y, -p.z * depth * w, w);
}`;
const SURFACE_FS = `#version 300 es
precision highp float;
in vec3 vTint; in vec3 vNormal; in vec3 vDir;
uniform sampler2D lines, paint;
uniform float painted, alpha, lineAlpha, yN, Rm, yTop, span, sEdge;
out vec4 color;
void main() {
  vec3 d = normalize(vDir);
  float s = clamp(d.y, -sEdge, sEdge);
  float t = atan(d.x, d.z) / 6.283185307179586 + 0.5;
  // the jump where the picture wraps round must not pick a blurry level of detail
  float u = fract(t), u2 = fract(t + 0.5);
  vec2 dx = vec2(dFdx(u), dFdx(u2)), dy = vec2(dFdy(u), dFdy(u2));
  float gx = abs(dx.x) < abs(dx.y) ? dx.x : dx.y, gy = abs(dy.x) < abs(dy.y) ? dy.x : dy.y;
  float v = (yN - Rm * 0.5 * log((1.0 + s) / (1.0 - s)) - yTop) / span;
  vec4 line = textureGrad(lines, vec2(u, v), vec2(gx, dFdx(v)), vec2(gy, dFdy(v))); // premultiplied
  float lit = max(dot(normalize(vNormal), normalize(vec3(-0.45, 0.55, 0.7))), 0.0);
  // a picture of the whole ball in plain longitude and latitude, if one was given
  float pv = 0.5 - asin(clamp(d.y, -1.0, 1.0)) / 3.141592653589793;
  vec3 skin = textureGrad(paint, vec2(u, pv), vec2(gx, dFdx(pv)), vec2(gy, dFdy(pv))).rgb;
  vec3 c = mix(vTint, skin, painted) * (0.42 + 0.7 * lit) * (1.0 - line.a) + line.rgb;
  float a = max(alpha, line.a * lineAlpha);
  color = vec4(c * a, a);
}`;
const POINT_VS = `#version 300 es
in vec3 pos; in float size; in vec3 tint;
uniform mat3 turn; uniform vec2 focal; uniform float distance_, depth, px;
out vec3 vTint;
void main() {
  vec3 p = turn * pos;
  float w = distance_ - p.z;
  vTint = tint * (0.72 + 0.28 * clamp(p.z + 0.5, 0.0, 1.0));
  gl_Position = vec4(p.x * focal.x, p.y * focal.y, -p.z * depth * w, w);
  gl_PointSize = size * px;
}`;
const POINT_FS = `#version 300 es
precision mediump float;
in vec3 vTint; out vec4 color;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float a = smoothstep(1.0, 0.7, r) * 0.92;
  color = vec4(vTint * a, a);
}`;

function program(gl, vs, fs, attributes) {
  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const p = gl.createProgram();
  gl.attachShader(p, make(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
  attributes.forEach((name, i) => gl.bindAttribLocation(p, i, name));
  gl.linkProgram(p);
  return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
}
const uniforms = (gl, p, names) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));

/** The unit vector of a place: x towards 90° E, y north, z towards 0° E. */
export const direction = (lat, lon) => [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)];

/**
 * scene3d(box, options) draws into `box` and returns { surface(grid, heights, colours), picture(img),
 * scale(k),
 * points(list), frame(radius), turnTo(lon, lat), pick(event), screen(position), render(),
 * destroy() }, or null where
 * WebGL 2 is missing. Options: translucent, start [lon, lat], onPoint(event), onLeave, onRender();
 * earth: false for a ball without the countries (or no ball at all); land: a colour the countries
 * are filled with; label: what the picture is, for screen readers.
 */
export function scene3d(box, { translucent = false, start = [-20, 20], onPoint = null, onLeave = null, onRender = null, onClose = null, span = null, maxZoom = 5, earth = true, radius: bodyKm = earth ? 6371 : 0, land = '', label = tr('The Earth in 3D') } = {}) {
  const canvas = h('canvas.td-canvas', { tabindex: '0', role: 'img', 'aria-label': tr('{label}. Drag to turn it, or use the arrow keys.', { label }) });
  let gl = null;
  try { gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true }); } catch { gl = null; }
  if (!gl) {
    box.append(h('p.td-none', tr('This view needs the 3D graphics of the browser (WebGL 2), which is not available here.')));
    return null;
  }
  box.append(canvas);
  const surfaceP = program(gl, SURFACE_VS, SURFACE_FS, ['dir', 'height', 'grad', 'tint']);
  const pointP = program(gl, POINT_VS, POINT_FS, ['pos', 'size', 'tint']);
  const su = uniforms(gl, surfaceP, ['turn', 'focal', 'distance_', 'depth', 'k', 'lines', 'paint', 'painted', 'alpha', 'lineAlpha', 'yN', 'Rm', 'yTop', 'span', 'sEdge']);
  const pu = uniforms(gl, pointP, ['turn', 'focal', 'distance_', 'depth', 'px']);
  let [lon0, lat0] = start, zoom = 1, k = 0, gone = false, frame = 0;
  let reach = REACH; // the radius that fills the view: the camera stands back in proportion
  const distance = () => (DISTANCE * reach) / REACH;
  let mesh = null, dots = null, dotCount = 0;

  // ── the country outlines, painted once in the site's own Web Mercator ──
  const md = mapData(), W = md.width, K = 3072 / W, Rm = W / (2 * Math.PI);
  const yN = Rm * Math.log(Math.tan(Math.PI / 4 + (md.latN * Math.PI) / 360));
  const yOf = (lat) => yN - Rm * Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
  const yTop = yOf(EDGE), yBottom = yOf(-EDGE);
  const sheet = document.createElement('canvas');
  sheet.width = 3072; sheet.height = Math.round((yBottom - yTop) * K);
  const texture = gl.createTexture();
  function upload() {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    const ext = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  function outlines(polar) {
    const c = sheet.getContext('2d');
    c.clearRect(0, 0, sheet.width, sheet.height);
    c.strokeStyle = translucent ? 'rgba(170, 196, 230, .85)' : 'rgba(8, 12, 20, .62)';
    c.lineJoin = 'round';
    const res = md.res || 1;
    c.setTransform(K / res, 0, 0, K / res, 0, -yTop * K);
    c.lineWidth = (1.9 * res) / K;
    const shapes = [...Object.values(md.shapes), ...md.background].map((s) => new Path2D(s.d));
    if (land) { c.fillStyle = land; for (const s of shapes) c.fill(s); }
    for (const s of shapes) c.stroke(s);
    if (polar) {
      c.setTransform(K, 0, 0, K, 0, -yTop * K);
      c.lineWidth = 1.9 / K;
      for (const ring of [...polar.north, ...polar.south]) {
        c.beginPath();
        ring.forEach(([lon, lat], i) => { const x = ((lon + 180) / 360) * W, y = yOf(Math.max(-EDGE, Math.min(EDGE, lat))); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
        c.stroke();
      }
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    upload();
  }
  if (earth) {
    outlines(null);
    loadLayer('polar').then((p) => { if (!gone) { outlines(p); later(); } }).catch(() => {});
  } else {
    sheet.width = sheet.height = 1;
    upload();
  }

  // ── a picture over the surface ──
  let skin = null;
  /** Lays a picture of the whole ball (plain longitude and latitude, 180° W at the left) over the
   *  surface, in place of the colours of its nodes; null takes it away. */
  function picture(img) {
    if (skin) { gl.deleteTexture(skin); skin = null; }
    if (img) {
      const most = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      let source = img;
      if (img.width > most) {
        source = document.createElement('canvas');
        source.width = most; source.height = Math.round((img.height * most) / img.width);
        source.getContext('2d').drawImage(img, 0, 0, source.width, source.height);
      }
      skin = gl.createTexture();
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, skin);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      const ext = gl.getExtension('EXT_texture_filter_anisotropic');
      if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.activeTexture(gl.TEXTURE0);
    }
    later();
  }

  // ── drawing ──
  function matrix() {
    const cl = Math.cos(lon0 * RAD), sl = Math.sin(lon0 * RAD), cp = Math.cos(lat0 * RAD), sp = Math.sin(lat0 * RAD);
    // turn the place at (lon0, lat0) to face the viewer; rows of the matrix
    return [[cl, 0, -sl], [-sp * sl, cp, -sp * cl], [cp * sl, sp, cp * cl]];
  }
  const columns = (m) => new Float32Array([m[0][0], m[1][0], m[2][0], m[0][1], m[1][1], m[2][1], m[0][2], m[1][2], m[2][2]]);
  function lens() {
    const aspect = (canvas.clientWidth || 1) / (canvas.clientHeight || 1);
    const fy = FOCAL * zoom * Math.min(1, aspect);
    return [fy / aspect, fy];
  }
  // the scale and the coordinates of the pointer, in the lower left corner: only where the ball is a body with a size
  const ruler = bodyKm ? mapScale(box) : null;
  // or a scale of points in space: span = { per: units in one unit of the picture, pick(longest) }
  const measure = span ? unitScale(box, span.pick) : null;
  function render() {
    if (gone) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), ht = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== ht) { canvas.width = w; canvas.height = ht; }
    gl.viewport(0, 0, w, ht);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!mesh && !dots) return;
    const turn = columns(matrix()), focal = lens(), depth = (0.4 * REACH) / reach;
    const surface = (alpha, lineAlpha) => {
      if (!mesh) return;
      gl.useProgram(surfaceP);
      gl.bindVertexArray(mesh.vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniformMatrix3fv(su.turn, false, turn);
      gl.uniform2f(su.focal, focal[0], focal[1]);
      gl.uniform1f(su.distance_, distance());
      gl.uniform1f(su.depth, depth);
      gl.uniform1f(su.k, k);
      gl.uniform1i(su.lines, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, skin);
      gl.uniform1i(su.paint, 1);
      gl.uniform1f(su.painted, skin ? 1 : 0);
      gl.uniform1f(su.alpha, alpha);
      gl.uniform1f(su.lineAlpha, lineAlpha);
      gl.uniform1f(su.yN, yN); gl.uniform1f(su.Rm, Rm); gl.uniform1f(su.yTop, yTop); gl.uniform1f(su.span, yBottom - yTop); gl.uniform1f(su.sEdge, Math.sin(EDGE * RAD));
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
    };
    const drawPoints = () => {
      if (!dots) return;
      gl.useProgram(pointP);
      gl.bindVertexArray(dots);
      gl.uniformMatrix3fv(pu.turn, false, turn);
      gl.uniform2f(pu.focal, focal[0], focal[1]);
      gl.uniform1f(pu.distance_, distance());
      gl.uniform1f(pu.depth, depth);
      gl.uniform1f(pu.px, dpr * Math.min(2.2, zoom ** 0.6) * Math.max(0.6, Math.min(1, canvas.clientHeight / 480)));
      gl.drawArrays(gl.POINTS, 0, dotCount);
    };
    gl.enable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (translucent) {
      // the far side first, faint, then what lies inside, then the near side over it
      gl.disable(gl.DEPTH_TEST);
      gl.cullFace(gl.FRONT);
      surface(0.1, 0.3);
      drawPoints();
      gl.cullFace(gl.BACK);
      surface(0.1, 0.85);
    } else {
      gl.enable(gl.DEPTH_TEST);
      gl.cullFace(gl.BACK);
      surface(1, 1);
      drawPoints();
    }
    gl.bindVertexArray(null);
    // the scale where the ball faces the reader: kilometres of the body to a pixel of the screen
    if (ruler) ruler.set((bodyKm * (distance() - 1)) / ((lens()[0] * canvas.clientWidth) / 2));
    // measured at the middle of the picture, where the points turn about
    if (measure) measure.set((span.per * distance()) / ((lens()[0] * canvas.clientWidth) / 2));
    // the first time the visitor comes close, whoever asked for the picture can bring a sharper one
    if (onClose && zoom > 1.6) { const tell = onClose; onClose = null; tell(gl.getParameter(gl.MAX_TEXTURE_SIZE)); }
    onRender?.();
  }
  const later = () => { frame ||= requestAnimationFrame(() => { frame = 0; render(); }); };

  function attribute(i, data, size, type = gl.FLOAT, normalised = false) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, type, normalised, 0, 0);
    return buffer;
  }
  function release(part) {
    if (!part) return;
    for (const b of part.buffers) gl.deleteBuffer(b);
    gl.deleteVertexArray(part.vao);
  }
  /**
   * The surface: a grid of w × h nodes (from 90° N to 90° S, from 180° W), each with a height (any
   * unit: `scale` says how far one pushes the surface, in Earth radii) and a colour [r, g, b].
   */
  function surface({ w, h: hh }, heights, colours) {
    release(mesh);
    const n = (w + 1) * hh;
    const dir = new Float32Array(n * 3), height = new Float32Array(n), grad = new Float32Array(n * 2), tint = new Uint8Array(n * 3);
    const stepLon = 360 / w, stepLat = 180 / (hh - 1);
    const at = (i, j) => heights[Math.max(0, Math.min(hh - 1, j)) * w + ((i % w) + w) % w];
    for (let j = 0, v = 0; j < hh; j++) {
      const lat = 90 - j * stepLat, cos = Math.max(0.06, Math.cos(lat * RAD));
      for (let i = 0; i <= w; i++, v++) {
        dir.set(direction(lat, -180 + i * stepLon), v * 3);
        height[v] = at(i, j);
        grad[v * 2] = (at(i + 1, j) - at(i - 1, j)) / (2 * stepLon * RAD * cos);
        grad[v * 2 + 1] = (at(i, j - 1) - at(i, j + 1)) / (2 * stepLat * RAD);
        const c = (j * w + (i % w)) * 3;
        tint[v * 3] = colours[c]; tint[v * 3 + 1] = colours[c + 1]; tint[v * 3 + 2] = colours[c + 2];
      }
    }
    const index = new Uint32Array(w * (hh - 1) * 6);
    for (let j = 0, v = 0; j < hh - 1; j++) {
      for (let i = 0; i < w; i++, v += 6) {
        const a = j * (w + 1) + i, c = a + w + 1;
        index.set([a, c, a + 1, a + 1, c, c + 1], v);
      }
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffers = [attribute(0, dir, 3), attribute(1, height, 1), attribute(2, grad, 2), attribute(3, tint, 3, gl.UNSIGNED_BYTE, true)];
    const elements = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    mesh = { vao, count: index.length, buffers: [...buffers, elements] };
    later();
  }
  /** Points: [{ at: [x, y, z], size (pixels), colour: [r, g, b] }]. */
  let dotPart = null;
  function points(list) {
    release(dotPart);
    const pos = new Float32Array(list.length * 3), size = new Float32Array(list.length), tint = new Uint8Array(list.length * 3);
    list.forEach((p, i) => { pos.set(p.at, i * 3); size[i] = p.size; tint.set(p.colour, i * 3); });
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    dotPart = { vao, buffers: [attribute(0, pos, 3), attribute(1, size, 1), attribute(2, tint, 3, gl.UNSIGNED_BYTE, true)] };
    gl.bindVertexArray(null);
    dots = vao; dotCount = list.length;
    later();
  }

  /** Where a position shows on the canvas: [x, y] in CSS pixels and its depth towards the viewer. */
  function screen(p) {
    const m = matrix(), q = m.map((row) => row[0] * p[0] + row[1] * p[1] + row[2] * p[2]), f = lens(), w = distance() - q[2];
    return [((q[0] * f[0]) / w / 2 + 0.5) * canvas.clientWidth, (0.5 - (q[1] * f[1]) / w / 2) * canvas.clientHeight, q[2]];
  }
  /** The place of the ball of radius `r` under the pointer: { lat, lon, x, y }, or null. */
  function pick(e, r = 1) {
    const box2 = canvas.getBoundingClientRect(), x = e.clientX - box2.left, y = e.clientY - box2.top, f = lens();
    const dx = ((x / box2.width) * 2 - 1) / f[0], dy = (1 - (y / box2.height) * 2) / f[1];
    const D = distance(), a = dx * dx + dy * dy + 1, disc = D * D - a * (D * D - r * r);
    if (disc < 0) return null;
    const t = (D - Math.sqrt(disc)) / a, p = [t * dx, t * dy, D - t], m = matrix();
    const d = [0, 1, 2].map((c) => (m[0][c] * p[0] + m[1][c] * p[1] + m[2][c] * p[2]) / r);
    return { lat: Math.asin(Math.max(-1, Math.min(1, d[1]))) / RAD, lon: Math.atan2(d[0], d[2]) / RAD, x, y };
  }

  // ── turning and zooming ──
  const spin = spinner((d) => { lon0 += d; render(); });
  let flight = 0;
  const land_ = () => { cancelAnimationFrame(flight); flight = 0; };
  const clamp = (z) => Math.max(0.7, Math.min(maxZoom, z));
  // a scene that goes very deep (from the stars down to the Earth) takes longer steps
  const deep = maxZoom > 100;
  const zoomBy = (f) => { land_(); zoom = clamp(zoom * f); spin.hold(); later(); };
  /** Glides to a zoom, by equal ratios in equal times, so that no part of a long way rushes past. */
  function zoomTo(target) {
    land_();
    spin.hold();
    const from = Math.log(zoom), to = Math.log(clamp(target)), began = performance.now();
    const time = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 900 + 320 * Math.abs(to - from);
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - began) / time));
      zoom = Math.exp(from + (to - from) * t * t * (3 - 2 * t));
      later();
      flight = t < 1 ? requestAnimationFrame(step) : 0;
    };
    flight = requestAnimationFrame(step);
  }
  const reset = () => { land_(); [lon0, lat0] = start; zoom = 1; spin.hold(); later(); };
  const button = (label, ic, onclick) => h('button.btn.btn-icon.btn-sm', { type: 'button', 'aria-label': label, html: icon(ic), onclick });
  box.append(h('div.map-controls', button(tr('Reset view'), 'reset', reset), spin.button), zoomPad(() => zoomBy(deep ? 2.5 : 1.4), () => zoomBy(deep ? 1 / 2.5 : 1 / 1.4)));
  const pointers = new Map();
  let drag = null, pinch = null;
  canvas.addEventListener('pointerdown', (e) => {
    spin.grab();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer knows */ }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    drag = { x: e.clientX, y: e.clientY, lon: lon0, lat: lat0, moved: false };
    if (pointers.size === 2) { const [p, q] = [...pointers.values()]; pinch = { d: Math.hypot(p[0] - q[0], p[1] - q[1]), zoom }; }
    onLeave?.();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) {
      if (ruler && e.pointerType !== 'touch') { const at = pick(e); if (at) ruler.coords.set(at.lat, at.lon); else ruler.coords.clear(); }
      onPoint?.(e);
      return;
    }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && pointers.size === 2) {
      const [p, q] = [...pointers.values()];
      land_();
      zoom = clamp(pinch.zoom * (Math.hypot(p[0] - q[0], p[1] - q[1]) / Math.max(1, pinch.d)) ** (deep ? 4 : 1));
      later();
      return;
    }
    const per = (180 / Math.max(200, canvas.clientHeight)) * (0.75 / (deep ? 1 : zoom));
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    lon0 = drag.lon - dx * per;
    lat0 = Math.max(-89, Math.min(89, drag.lat + dy * per));
    later();
  });
  const end = (e) => {
    const was = pointers.delete(e.pointerId);
    if (!pointers.size) spin.release();
    if (pointers.size < 2) pinch = null;
    if (was && drag && !drag.moved && e.type === 'pointerup') onPoint?.(e);
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { ruler?.coords.clear(); onLeave?.(); });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const f = deep ? 1.3 : 1.12; zoomBy(e.deltaY > 0 ? 1 / f : f); }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
    if (!d) { if (e.key === '+' || e.key === '=') zoomBy(1.2); else if (e.key === '-') zoomBy(1 / 1.2); return; }
    e.preventDefault();
    spin.hold();
    lon0 += d[0]; lat0 = Math.max(-89, Math.min(89, lat0 + d[1]));
    later();
  });
  const ro = new ResizeObserver(() => later());
  ro.observe(box);

  return {
    surface,
    picture,
    points,
    scale(v) { k = v; later(); },
    frame(radius) { reach = Math.max(REACH, radius); later(); },
    zoomTo,
    get zoom() { return zoom; },
    turnTo(lon, lat) { [lon0, lat0] = [lon, Math.max(-89, Math.min(89, lat))]; spin.hold(); later(); },
    screen,
    pick,
    render: later,
    destroy() {
      gone = true;
      cancelAnimationFrame(frame);
      land_();
      ro.disconnect();
      spin.stop();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
