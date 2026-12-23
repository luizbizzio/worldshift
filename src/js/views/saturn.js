// Saturn and its rings (/map/saturn). The sizes are those of NASA's fact sheets; how dense the
// rings are along their radius was measured by Cassini's radio occultation; the colours of the rings
// and of the cloud bands are read off a natural colour picture by Cassini (data/processed/layers/saturn.json).
// The fine swirls of the clouds, and the size of the pieces of the rings, are an illustration.
// The globe is found along the line of sight of each pixel; the rings are a great many separate
// pieces, each on its own orbit, so that the inner ones run ahead of the outer ones as they do.
import { h, icon, zoomPad, showTip, hideTip } from '../ui.js';
import { mapScale } from '../mapscale.js';
import { imperial } from '../units.js';
import { number } from '../format.js';
import { loadLayer } from '../maplayers.js';
import { layerTip } from './layermap.js';
import { tr } from '../i18n.js';
import { frame, failed } from './threekit.js';
import { bodyFacts } from './bodyfacts.js';

const EQ = 60268, POLE = 54364; // km
const GM = 37931000; // km³/s²
const DAY = 10.656; // hours Saturn takes to turn once
const HOURS_A_SECOND = 0.1; // one second of the picture is six minutes at Saturn
const FOCAL = 3.73, DIST = 9;
const RAD = Math.PI / 180;
const num = (v) => v.toFixed(4);

const VS = `#version 300 es
void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }`;

const FS = `#version 300 es
precision highp float;
uniform vec2 size; uniform float focal, hours; uniform vec3 eye, right, up, ahead;
uniform vec3 stripe[64]; // the colour of the clouds from the equator to 86 degrees
out vec4 colour;
const float Q = ${num(POLE / EQ)}, KM = ${num(EQ)}, TAU = 6.2831853;
const vec3 SUN = normalize(vec3(-0.55, 0.38, 0.74));
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(float x, float row, float cells) {
  float i = floor(x), f = x - i; f = f * f * (3.0 - 2.0 * f);
  return mix(hash(vec2(mod(i, cells), row)), hash(vec2(mod(i + 1.0, cells), row)), f);
}
// the nearest meeting of a ray with the flattened globe, or -1
float globe(vec3 o, vec3 d) {
  vec3 p = vec3(o.x, o.y / Q, o.z), v = vec3(d.x, d.y / Q, d.z);
  float a = dot(v, v), b = dot(p, v), disc = b * b - a * (dot(p, p) - 1.0);
  if (disc < 0.0) return -1.0;
  float t = (-b - sqrt(disc)) / a;
  return t > 0.001 ? t : -1.0;
}
// soft noise in space: no seam where the longitude wraps round
float grain(vec3 p) {
  vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  float a = 0.0;
  for (int k = 0; k < 8; k++) {
    vec3 o = vec3(float(k & 1), float((k >> 1) & 1), float(k >> 2)), w = mix(1.0 - f, f, o);
    a += w.x * w.y * w.z * fract(sin(dot(i + o, vec3(127.1, 311.7, 74.7))) * 43758.5453);
  }
  return a;
}
float rough(vec3 p) { return 0.55 * grain(p) + 0.3 * grain(p * 2.3) + 0.15 * grain(p * 5.1); }
vec3 measured(float l) {
  float at = clamp(abs(l) / 1.501 * 64.0 - 0.5, 0.0, 63.0);
  int i = int(at);
  return mix(stripe[i], stripe[min(i + 1, 63)], fract(at));
}
vec3 bands(vec3 p) {
  float lat = asin(clamp(p.y / Q, -1.0, 1.0)), turn = -hours / ${num(DAY)} * TAU;
  vec3 q = vec3(cos(turn) * p.x + sin(turn) * p.z, p.y, cos(turn) * p.z - sin(turn) * p.x); // turning with the planet
  // the belts wander and curl: stretched east to west, as the winds draw them
  float curl = rough(q * vec3(7.0, 26.0, 7.0)) - 0.5;
  float l = lat + curl * 0.035 + (rough(q * vec3(16.0, 70.0, 16.0)) - 0.5) * 0.012;
  vec3 c = measured(l);
  c += (c - 0.5 * (measured(l - 0.07) + measured(l + 0.07))) * 1.8; // the measured belts, a little stronger
  float fine = 0.5 * sin(l * 38.0 + 1.7) + 0.3 * sin(l * 83.0) + 0.2 * sin(l * 151.0 + 0.6);
  c *= 1.0 + 0.055 * fine + curl * 0.09;
  c = mix(c, c * vec3(1.05, 0.98, 0.88), smoothstep(0.25, 0.75, grain(vec3(l * 9.0, 2.0, 5.0))) * 0.6);
  // the north pole: a jet stream of six sides with rounded corners, around a bluer cap and a dark eye
  if (p.y > 0.0) {
    float from = 1.5708 - lat; // the angle from the pole
    float round6 = from / (1.0 + 0.038 * cos(6.0 * atan(q.x, q.z))) + (rough(q * 30.0) - 0.5) * 0.008;
    c = mix(c, c * vec3(0.76, 0.83, 0.90), 1.0 - smoothstep(0.19, 0.245, round6));
    c *= 1.0 - 0.17 * exp(-pow((round6 - 0.222) / 0.011, 2.0));
    c *= 1.0 + 0.09 * exp(-pow((round6 - 0.248) / 0.012, 2.0));
    c *= 1.0 + (rough(q * vec3(22.0, 8.0, 22.0)) - 0.5) * 0.16 * (1.0 - smoothstep(0.17, 0.21, round6));
    c *= 1.0 - 0.3 * (1.0 - smoothstep(0.015, 0.05, from));
  }
  return c;
}
void main() {
  vec2 n = (gl_FragCoord.xy * 2.0 - size) / size.y;
  vec3 d = normalize(ahead + (right * n.x + up * n.y) / focal);
  float t = globe(eye, d);
  if (t < 0.0) { colour = vec4(0.0); return; }
  vec3 p = eye + d * t;
  vec3 nor = normalize(vec3(p.x, p.y / (Q * Q), p.z));
  float sun = max(dot(nor, SUN), 0.0), seen = max(dot(nor, -d), 0.0);
  // a ball of gas darkens towards its rim, and a thin haze lies over it
  vec3 c = bands(p) * (0.035 + 1.02 * pow(sun, 0.85)) * (0.58 + 0.42 * pow(seen, 0.4));
  c += vec3(0.20, 0.19, 0.17) * pow(1.0 - seen, 3.0) * sun;
  colour = vec4(c, 1.0);
}`;

// one piece of the rings: where it is now, hidden behind the globe or dark in its shadow
const ROCK_VS = `#version 300 es
precision highp float;
in vec4 rock; // kilometres from the middle, angle at the start, a number of its own, colour as 0xRRGGBB
uniform vec2 size; uniform float focal, hours, dot_; uniform vec3 eye, right, up, ahead;
out vec3 tint; out float seed;
const float Q = ${num(POLE / EQ)}, TAU = 6.2831853;
const vec3 SUN = normalize(vec3(-0.55, 0.38, 0.74));
bool behind(vec3 o, vec3 d, float reach) {
  vec3 p = vec3(o.x, o.y / Q, o.z), v = vec3(d.x, d.y / Q, d.z);
  float a = dot(v, v), b = dot(p, v), disc = b * b - a * (dot(p, p) - 1.0);
  if (disc < 0.0) return false;
  float t = (-b - sqrt(disc)) / a;
  return t > 0.0 && t < reach;
}
void main() {
  float r = rock.x;
  float a = rock.y + TAU * hours / (TAU * sqrt(r * r * r / ${num(GM)}) / 3600.0);
  seed = rock.z;
  vec3 pos = vec3(sin(a), (fract(seed * 91.7) - 0.5) * 0.004, cos(a)) * (r / ${num(EQ)});
  vec3 rel = pos - eye;
  float depth = dot(rel, ahead);
  gl_Position = vec4(dot(rel, right) * focal / depth * size.y / size.x, dot(rel, up) * focal / depth, 0.0, 1.0);
  gl_PointSize = dot_ * (0.7 + 2.2 * pow(fract(seed * 37.3), 4.0));
  if (behind(eye, rel, 1.0)) gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  vec3 base = vec3(floor(rock.w / 65536.0), mod(floor(rock.w / 256.0), 256.0), mod(rock.w, 256.0)) / 255.0;
  tint = base * (0.8 + 0.4 * fract(seed * 13.1)) * (behind(pos, SUN, 100.0) ? 0.18 : 1.0);
}`;

const ROCK_FS = `#version 300 es
precision highp float;
in vec3 tint; in float seed; out vec4 colour;
void main() {
  // an uneven outline, different for each piece
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float a = atan(q.y, q.x), edge = 0.8 + 0.2 * sin(a * 3.0 + seed * 40.0) * sin(a * 5.0 + seed * 70.0);
  float alpha = 0.92 * (1.0 - smoothstep(edge - 0.3, edge, length(q)));
  if (alpha <= 0.01) discard;
  float lit = 1.0 - 0.3 * clamp(q.x * 0.6 + q.y * 0.8, 0.0, 1.0);
  colour = vec4(tint * lit * alpha, alpha);
}`;

/** The pieces of the rings, the same at every visit: more where Cassini found the ring denser. */
function rocks(count, data) {
  let seed = 7;
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const step = (data.to - data.from) / data.opacity.length;
  // a dense ring is packed far tighter than a thin one, and by its area
  const weight = data.opacity.map((o, i) => (o > 3 ? (o / 255) ** 1.3 * (data.from + i * step) : 0));
  const total = weight.reduce((x, y) => x + y, 0);
  const out = new Float32Array(count * 4);
  let i = 0;
  weight.forEach((much, k) => {
    const many = Math.min(count - i, Math.round((much / total) * count));
    const rgb = [0, 2, 4].map((j) => parseInt(data.colours.substr(k * 6 + j, 2), 16));
    // the thin rings look dark in the picture because one sees through them: the pieces themselves are lit
    const lum = Math.max(8, (rgb[0] + rgb[1] + rgb[2]) / 3), lift = Math.min(4, Math.max(1, (165 / lum) ** 0.75));
    const [red, green, blue] = rgb.map((v) => Math.round(Math.min(255, v * lift)));
    for (let n = 0; n < many; n++, i++) out.set([data.from + (k + next()) * step, next() * 2 * Math.PI, next(), red * 65536 + green * 256 + blue], i * 4);
  });
  return out.subarray(0, i * 4);
}

// the parts of the rings, inner edge to outer (km), for the pointer
const PARTS = [
  [66900, 74510, tr('D ring')], [74658, 91975, tr('C ring')], [91975, 117507, tr('B ring')], [117507, 122340, tr('Cassini Division')],
  [122340, 133250, tr('A ring')], [133250, 133580, tr('Encke Gap')], [133580, 136780, tr('A ring')], [139900, 140500, tr('F ring')],
];
// the two small moons that keep gaps open: orbit (km), size across (km)
const MOONS = [[133584, 28, tr('Pan (moon)')], [136505, 8, tr('Daphnis (moon)')]];
/** A length in the unit of distance chosen. */
const long = (km) => (imperial('dist') ? `${number(Math.round(km / 1.609344))} mi` : `${number(Math.round(km))} km`);
/** Hours a thing takes to go once round at r kilometres from the middle. */
const period = (r) => (2 * Math.PI * Math.sqrt((r * r * r) / GM)) / 3600;

function build(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

export function saturn(page, route, m) {
  const { box, state } = frame(page, m, [], h('div'));
  page.querySelector('.ml-controls').hidden = true; // nothing to choose
  state.after(bodyFacts('saturn'));
  state.textContent = ''; // drawn in a moment: only a failure is worth a line
  const canvas = h('canvas.td-canvas', { tabindex: '0', role: 'img', 'aria-label': tr('{label}. Drag to turn it, or use the arrow keys.', { label: tr('Saturn and its rings in 3D') }) });
  const gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) {
    box.append(h('p.td-none', tr('This view needs the 3D graphics of the browser (WebGL 2), which is not available here.')));
    state.textContent = '';
    return () => {};
  }
  const program = build(gl, VS, FS), pieces = build(gl, ROCK_VS, ROCK_FS);
  const uniforms = (p) => Object.fromEntries(['size', 'focal', 'hours', 'dot_', 'eye', 'right', 'up', 'ahead', 'stripe'].map((n) => [n, gl.getUniformLocation(p, n)]));
  const u = uniforms(program), v = uniforms(pieces);
  let stones = null;
  const bare = gl.createVertexArray(), strewn = gl.createVertexArray();
  box.append(canvas);
  const layer = h('div.td-labels', { 'aria-hidden': 'true' });
  box.append(layer);
  const START = [20, 18], OPEN = 1.3;
  let [lon, lat] = START, zoom = OPEN, hours = 0, gone = false, request = 0, last = 0;
  let moving = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ruler = mapScale(box);
  // each with its angle from the side facing the viewer, so that the names do not sit on one another
  const names = [[tr('F ring'), 140180, -92], [tr('C ring'), 83000, -55], [tr('B ring'), 104500, -18], [tr('A ring'), 128000, 20], [tr('Cassini Division'), 119900, 52], [tr('Encke Gap'), 133410, 92]];
  const tags = names.map(([text, km, turned]) => ({ km, turned, node: h('span.td-label', text) }));
  const moons = MOONS.map(([km, across, name], i) => ({ km, across, name, start: 1.2 + i * 2.6, node: h('span.td-label', name), dot: h('span.sat-moon') }));
  const pole = h('span.td-label', tr('Hexagon'));
  layer.append(...tags.map((t) => t.node), ...moons.flatMap((x) => [x.dot, x.node]), pole);

  function camera() {
    const cl = Math.cos(lon * RAD), sl = Math.sin(lon * RAD), cp = Math.cos(lat * RAD), sp = Math.sin(lat * RAD);
    const back = [cp * sl, sp, cp * cl];
    return { eye: back.map((v) => v * DIST), ahead: back.map((v) => -v), right: [cl, 0, -sl], up: [-sp * sl, cp, -sp * cl] };
  }
  const lens = () => FOCAL * zoom * Math.min(1, (canvas.clientWidth || 1) / (canvas.clientHeight || 1) / 1.42);
  function render() {
    request = 0;
    if (gone || !stones) return;
    const dpr = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, height = canvas.clientHeight;
    if (!w || !height) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(height * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(height * dpr); }
    const c = camera(), f = lens();
    gl.viewport(0, 0, canvas.width, canvas.height);
    for (const [p, where, list] of [[program, u, bare], [pieces, v, strewn]]) {
      gl.useProgram(p);
      gl.bindVertexArray(list);
      gl.uniform2f(where.size, canvas.width, canvas.height);
      gl.uniform1f(where.focal, f);
      gl.uniform1f(where.hours, hours);
      for (const k of ['eye', 'right', 'up', 'ahead']) gl.uniform3fv(where[k], c[k]);
      if (list === bare) { gl.uniform3fv(where.stripe, stripes); gl.disable(gl.BLEND); gl.drawArrays(gl.TRIANGLES, 0, 3); continue; }
      // a piece grows as the visitor comes near it
      gl.uniform1f(where.dot_, dpr * Math.min(5, zoom ** 0.9) * Math.max(0.7, height / 420));
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.POINTS, 0, stones.length / 4);
    }
    ruler.set((EQ * DIST) / ((f * height) / 2));
    const show = (node, at) => {
      const rel = at.map((v, i) => v - c.eye[i]), dot = (a) => a[0] * rel[0] + a[1] * rel[1] + a[2] * rel[2];
      const depth = dot(c.ahead), k = ((f / depth) * height) / 2;
      node.style.transform = `translate(${(w / 2 + dot(c.right) * k).toFixed(1)}px, ${(height / 2 - dot(c.up) * k).toFixed(1)}px)`;
    };
    // the names lie on the side of the rings nearest to the viewer
    tags.forEach((t) => {
      const a = (lon + t.turned) * RAD, r = t.km / EQ;
      show(t.node, [Math.sin(a) * r, 0, Math.cos(a) * r]);
    });
    moons.forEach((x) => {
      const a = x.start + (2 * Math.PI * hours) / period(x.km), at = [(Math.sin(a) * x.km) / EQ, 0, (Math.cos(a) * x.km) / EQ];
      show(x.node, at);
      show(x.dot, at);
      x.node.hidden = x.dot.hidden = hiddenByGlobe(c.eye, at);
    });
    const north = [0, POLE / EQ, 0];
    show(pole, north);
    pole.hidden = c.eye[1] < 2.5; // seen only from well above
  }
  /** Whether the globe stands between the eye and a place. */
  function hiddenByGlobe(eye, at) {
    const q = POLE / EQ, o = [eye[0], eye[1] / q, eye[2]], d = [at[0] - eye[0], (at[1] - eye[1]) / q, at[2] - eye[2]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], a = dot(d, d), b = dot(o, d), disc = b * b - a * (dot(o, o) - 1);
    return disc > 0 && (-b - Math.sqrt(disc)) / a < 0.999;
  }
  /** What lies under the pointer: a part of the rings, or the planet. */
  function read(e) {
    const at = canvas.getBoundingClientRect(), c = camera(), f = lens();
    const nx = ((e.clientX - at.left) * 2 - at.width) / at.height, ny = (at.height - (e.clientY - at.top) * 2) / at.height;
    const d = c.ahead.map((v, i) => v + (c.right[i] * nx + c.up[i] * ny) / f);
    const t = d[1] ? -c.eye[1] / d[1] : -1;
    const p = c.eye.map((v, i) => v + d[i] * t), km = Math.hypot(p[0], p[2]) * EQ;
    const part = t > 0 && !hiddenByGlobe(c.eye, p) && PARTS.find(([a, b]) => km >= a && km <= b);
    if (part) {
      const [a, b, name] = part;
      return showTip(layerTip({ title: name, lines: [tr('{d} wide', { d: long(b - a) }), tr('{d} from the middle of Saturn', { d: long(km) }), tr('One turn here takes {h} hours', { h: number(period(km), 1) })] }), e.clientX, e.clientY);
    }
    const far = c.eye.map((v, i) => v + d[i] * 100);
    if (hiddenByGlobe(c.eye, far)) return showTip(layerTip({ title: tr('Saturn'), lines: [tr('{d} across at the equator', { d: long(EQ * 2) }), tr('Turns once in {h} hours', { h: number(DAY, 1) })] }), e.clientX, e.clientY);
    hideTip();
  }
  const draw = () => { request ||= requestAnimationFrame(render); };
  function loop(now) {
    if (gone || !moving) { last = 0; return; }
    if (last) hours += Math.min(0.1, (now - last) / 1000) * HOURS_A_SECOND;
    last = now;
    render();
    requestAnimationFrame(loop);
  }

  const button = (label, ic, onclick) => h('button.btn.btn-icon.btn-sm', { type: 'button', 'aria-label': label, title: label, html: icon(ic), onclick });
  const play = button('', 'play', () => { moving = !moving; paint(); if (moving && stones) requestAnimationFrame(loop); });
  function paint() {
    const label = moving ? tr('Stop the rings') : tr('Set the rings moving');
    play.setAttribute('aria-label', label);
    play.setAttribute('aria-pressed', String(moving));
    play.title = label;
    play.innerHTML = icon(moving ? 'pause' : 'play');
  }
  paint();
  const zoomBy = (f) => { zoom = Math.max(0.6, Math.min(12, zoom * f)); draw(); };
  const turn = (dx, dy) => { lon += dx; lat = Math.max(-89, Math.min(89, lat + dy)); draw(); };
  box.append(h('div.map-controls', button(tr('Reset view'), 'reset', () => { [lon, lat] = START; zoom = OPEN; draw(); }), play), zoomPad(() => zoomBy(1.4), () => zoomBy(1 / 1.4)));

  const pointers = new Map();
  let pinch = 0;
  const gap = () => { const [p, q] = [...pointers.values()]; return Math.hypot(p[0] - q[0], p[1] - q[1]); };
  canvas.addEventListener('pointerdown', (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer knows */ }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) pinch = gap();
  });
  canvas.addEventListener('pointermove', (e) => {
    const was = pointers.get(e.pointerId);
    if (!was) { if (e.pointerType !== 'touch') read(e); return; }
    hideTip();
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) { const d = gap(); if (pinch) zoomBy(d / pinch); pinch = d; return; }
    const per = (180 / Math.max(200, canvas.clientHeight)) * 0.75;
    turn(-(e.clientX - was[0]) * per, (e.clientY - was[1]) * per);
  });
  const end = (e) => { pointers.delete(e.pointerId); pinch = 0; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', hideTip);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(e.deltaY > 0 ? 1 / 1.12 : 1.12); }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
    if (d) { e.preventDefault(); turn(...d); } else if (e.key === '+' || e.key === '=') zoomBy(1.2); else if (e.key === '-') zoomBy(1 / 1.2);
  });
  const ro = new ResizeObserver(draw);
  ro.observe(box);
  const stripes = new Float32Array(64 * 3);
  loadLayer('saturn').then((data) => {
    if (gone) return;
    for (let i = 0; i < stripes.length; i++) stripes[i] = parseInt(data.bands.substr(i * 2, 2), 16) / 255;
    stones = rocks(matchMedia('(max-width: 900px)').matches ? 90000 : 320000, data);
    gl.bindVertexArray(strewn);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, stones, gl.STATIC_DRAW);
    const at = gl.getAttribLocation(pieces, 'rock');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 4, gl.FLOAT, false, 0, 0);
    state.textContent = '';
    draw();
    if (moving) requestAnimationFrame(loop);
  }).catch(() => { if (!gone) failed(state)(); });
  return () => { gone = true; hideTip(); cancelAnimationFrame(request); ro.disconnect(); gl.getExtension('WEBGL_lose_context')?.loseContext(); };
}
