// Any SVG world map of the site as a globe. What the flat map shows (countries, pictures, dots,
// lines, labels) is painted once into a picture in its own Web Mercator projection, reaching 85°
// north and south, and that picture is wrapped on an orthographic globe at every frame. The flat
// map stays in the page underneath, so tooltips, clicks and country cards keep working: a point of
// the globe is turned back into a point of the flat map.
import { mapData } from './data.js';
import { loadLayer } from './maplayers.js';
import { spinner } from './spin.js';
import { tr } from './i18n.js';

const RAD = Math.PI / 180;
const K = 0.75; // pixels of the picture per unit of the map
const EDGE = 85; // the picture reaches this latitude, north and south
const OCEAN = '#0c141f', LAND = '#243040';
const NONSCALING = 1.6; // screen widths of lines and dots, in pixels of the picture
const MAXZOOM = 60; // how many times the ball can be enlarged, unless the map asks for more (`deepest`)
const SMALLEST = 0.5; // how small the ball can be made, 1 being the whole height of its frame
const SKIP = new Set(['defs', 'title', 'clipPath', 'pattern', 'radialGradient', 'linearGradient', 'style', 'desc', 'metadata']);

/** A hatch like the flat map's "no data", made once. */
let hatch = null;
function hatchOf(ctx) {
  if (hatch) return hatch;
  const c = document.createElement('canvas');
  c.width = c.height = 10;
  const x = c.getContext('2d');
  x.fillStyle = '#161b23'; x.fillRect(0, 0, 10, 10);
  x.strokeStyle = '#232a35'; x.lineWidth = 3.5;
  x.beginPath(); x.moveTo(-2, 12); x.lineTo(12, -2); x.moveTo(-2, 2); x.lineTo(2, -2); x.moveTo(8, 12); x.lineTo(12, 8); x.stroke();
  return (hatch = ctx.createPattern(c, 'repeat'));
}

// The ball drawn by the graphics card (WebGL 2): every pixel of the screen is turned back into a
// point of the picture, which is read smoothly (mipmaps), with a soft edge, the glow of the air and a
// thin rim. Returns null where WebGL 2 is missing, and the processor draws the ball instead.
const VERT = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D tex, near;
uniform vec2 size;
uniform vec4 box; // the sharper picture in the coordinates of the whole one: left, top, width, height
uniform float R, s0, c0, shift, sEdge, yN, Rm, yTop, span, dpr;
out vec4 color;
const float TAU = 6.283185307179586;
void main() {
  vec2 q = (gl_FragCoord.xy - size * 0.5) / R;
  float r = length(q);
  float px = 1.0 / R;
  vec4 glow = vec4(110.0, 170.0, 255.0, 255.0) / 255.0 * 0.28 * clamp(1.0 - (r - 0.98) / 0.10, 0.0, 1.0);
  float inside = clamp((1.0 - r) / px + 0.5, 0.0, 1.0);
  vec4 ball = vec4(0.0);
  if (inside > 0.0) {
    float z = sqrt(max(0.0, 1.0 - min(r * r, 1.0)));
    float s = clamp(z * s0 + q.y * c0, -sEdge, sEdge);
    float t = shift + atan(q.x, z * c0 - q.y * s0) / TAU;
    float u = fract(t);
    // the jump where the picture wraps round must not pick a blurry level of detail
    float u2 = fract(t + 0.5);
    vec2 dx = vec2(dFdx(u), dFdx(u2)), dy = vec2(dFdy(u), dFdy(u2));
    float gx = abs(dx.x) < abs(dx.y) ? dx.x : dx.y, gy = abs(dy.x) < abs(dy.y) ? dy.x : dy.y;
    float v = (yN - Rm * 0.5 * log((1.0 + s) / (1.0 - s)) - yTop) / span;
    vec3 c = textureGrad(tex, vec2(u, v), vec2(gx, dFdx(v)), vec2(gy, dFdy(v))).rgb;
    if (box.z > 0.0) {
      vec2 n = vec2(fract(u - box.x) / box.z, (v - box.y) / box.w);
      // blended in over its outer hundredth, so its edge does not show
      vec2 e = min(n, 1.0 - n);
      float in_ = clamp(min(e.x, e.y) * 100.0, 0.0, 1.0);
      c = mix(c, textureLod(near, n, 0.0).rgb, in_);
    }
    ball = vec4(c * (0.7 + 0.3 * z), 1.0);
  }
  vec4 o = ball * inside + glow * (1.0 - inside);
  float rim = 0.45 * clamp(0.6 * dpr + 0.5 - abs(r - 1.0) / px, 0.0, 1.0);
  color = vec4(160.0, 185.0, 215.0, 255.0) / 255.0 * rim + o * (1.0 - rim);
}`;
const DOT_VERT = `#version 300 es
in vec4 v; // sine and cosine of the latitude, sine and cosine of the longitude
uniform vec2 size;
uniform vec4 turn; // the same of the place the ball faces
uniform float R, r;
out vec2 q;
void main() {
  float cd = v.w * turn.w + v.z * turn.z, sd = v.z * turn.w - v.w * turn.z;
  if (v.x * turn.x + v.y * cd * turn.y <= 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } // on the far side
  q = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0) * (r + 1.0);
  gl_Position = vec4((vec2(v.y * sd, v.x * turn.y - v.y * cd * turn.x) * R + q) * 2.0 / size, 0.0, 1.0);
}`;
const DOT_FRAG = `#version 300 es
precision highp float;
in vec2 q;
uniform float r;
uniform vec4 tint;
out vec4 color;
void main() { color = tint * clamp(r - length(q) + 0.5, 0.0, 1.0); }`;
const SHEET_VERT = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;
const SHEET_FRAG = `#version 300 es
precision highp float;
uniform sampler2D sheet;
uniform float alpha;
out vec4 color;
void main() { color = texelFetch(sheet, ivec2(gl_FragCoord.xy), 0) * alpha; }`;
/** A shader program drawing over the whole canvas (a strip of two triangles, attribute `p`; or another at place 0, `at0`), or null. */
function program(gl, vert, frag, at0 = '') {
  const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, vert));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, frag));
  if (at0) gl.bindAttribLocation(prog, 0, at0);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  if (at0 !== '') return prog; // with points of its own, or none
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  return prog;
}
function gpuGlobe(canvas, TW, TH) {
  let gl;
  // the picture is kept after it is shown, so that it can be saved as an image
  try { gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: true, alpha: true, preserveDrawingBuffer: true }); } catch { gl = null; }
  if (!gl || gl.getParameter(gl.MAX_TEXTURE_SIZE) < Math.max(TW, TH)) return null;
  const prog = program(gl, VERT, FRAG);
  if (!prog) return null;
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const ext = gl.getExtension('EXT_texture_filter_anisotropic');
  if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  const u = Object.fromEntries(['tex', 'near', 'box', 'size', 'R', 's0', 'c0', 'shift', 'sEdge', 'yN', 'Rm', 'yTop', 'span', 'dpr'].map((k) => [k, gl.getUniformLocation(prog, k)]));
  gl.uniform1i(u.tex, 0);
  gl.uniform1i(u.near, 1);
  // the dots: a square for each, its place worked out by the card; those of a group that is see-through are drawn solid on a sheet of their
  // own first, so that where they overlap they are no darker
  const ballV = gl.createVertexArray();
  gl.bindVertexArray(ballV);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const pAt = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(pAt);
  gl.vertexAttribPointer(pAt, 2, gl.FLOAT, false, 0, 0);
  const dotP = program(gl, DOT_VERT, DOT_FRAG, 'v'), sheetP = program(gl, SHEET_VERT, SHEET_FRAG, null);
  const du = dotP && Object.fromEntries(['size', 'R', 'turn', 'r', 'tint'].map((k) => [k, gl.getUniformLocation(dotP, k)])), sheetU = sheetP && gl.getUniformLocation(sheetP, 'alpha');
  const bufs = new Map(); // the places of a group → { vao, buf, n }
  let sheet = null;
  function sheetOf(w, h) {
    if (!sheet) sheet = { t: gl.createTexture(), f: gl.createFramebuffer(), w: 0, h: 0 };
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, sheet.t);
    if (sheet.w !== w || sheet.h !== h) {
      sheet.w = w; sheet.h = h;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sheet.t, 0);
    }
    gl.activeTexture(gl.TEXTURE0);
    return sheet;
  }
  gl.useProgram(prog);
  const close = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, close);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.activeTexture(gl.TEXTURE0);
  return {
    /** The sharper picture of a part of the world, drawn over the whole one where `box` says. */
    uploadNear(source) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, close);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.activeTexture(gl.TEXTURE0);
    },
    upload(source) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
    },
    /** Whether the card can draw the dots. */
    dots: !!(dotP && sheetP),
    /** Groups of dots ({ v: Float32Array of [sin, cos of the latitude, sin, cos of the longitude], rgb, alpha, r: radius in pixels }) over the ball just drawn. */
    drawDots(groups, { w, h, R, lat0, lon0 }) {
      for (const [v, b] of bufs) if (!groups.some((g) => g.v === v)) { gl.deleteBuffer(b.buf); gl.deleteVertexArray(b.vao); bufs.delete(v); }
      if (!groups.length) return;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const g of groups) {
        let b = bufs.get(g.v);
        if (!b) {
          bufs.set(g.v, b = { vao: gl.createVertexArray(), buf: gl.createBuffer(), n: g.v.length / 4 });
          gl.bindVertexArray(b.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, b.buf);
          gl.bufferData(gl.ARRAY_BUFFER, g.v, gl.STATIC_DRAW);
          gl.enableVertexAttribArray(0);
          gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
          gl.vertexAttribDivisor(0, 1);
        }
        const apart = g.alpha < 0.999;
        if (apart) { sheetOf(w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
        gl.useProgram(dotP);
        gl.bindVertexArray(b.vao);
        gl.uniform2f(du.size, w, h);
        gl.uniform1f(du.R, R);
        gl.uniform4f(du.turn, Math.sin(lat0 * RAD), Math.cos(lat0 * RAD), Math.sin(lon0 * RAD), Math.cos(lon0 * RAD));
        gl.uniform1f(du.r, g.r);
        gl.uniform4f(du.tint, ...g.rgb);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.n);
        if (apart) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.useProgram(sheetP);
          gl.uniform1i(gl.getUniformLocation(sheetP, 'sheet'), 2);
          gl.uniform1f(sheetU, g.alpha);
          gl.bindVertexArray(ballV);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
      }
      gl.disable(gl.BLEND);
    },
    draw({ w, h, R, lat0, lon0, dpr, ready, yN, Rm, yTop, span, sEdge, box }) {
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!ready) return;
      gl.useProgram(prog);
      gl.bindVertexArray(ballV);
      gl.uniform2f(u.size, w, h);
      gl.uniform4f(u.box, ...(box || [0, 0, 0, 0]));
      gl.uniform1f(u.R, R);
      gl.uniform1f(u.s0, Math.sin(lat0 * RAD));
      gl.uniform1f(u.c0, Math.cos(lat0 * RAD));
      gl.uniform1f(u.shift, (lon0 + 180) / 360);
      gl.uniform1f(u.sEdge, sEdge);
      gl.uniform1f(u.yN, yN);
      gl.uniform1f(u.Rm, Rm);
      gl.uniform1f(u.yTop, yTop);
      gl.uniform1f(u.span, span);
      gl.uniform1f(u.dpr, dpr);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    destroy() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

// A ball of a longitude/latitude picture (180°W to 180°E, 90°N to 90°S) drawn by the graphics card,
// or the flat map of the whole Earth (Equal Earth) of such a picture, mixing two pictures; used by
// the continents through time. Null where WebGL 2 is missing.
const PICTURE = `#version 300 es
precision highp float;
uniform sampler2D a, b;
uniform vec2 size;
uniform float R, s0, c0, lon0, f, S, M;
out vec4 color;
const float PI = 3.141592653589793;
const vec3 empty = vec3(9.0, 13.0, 19.0) / 255.0;
vec3 look(float lon, float lat) {
  vec2 uv = vec2(fract(lon / (2.0 * PI) + 0.5), 0.5 - lat / PI);
  return mix(textureLod(a, uv, 0.0).rgb, textureLod(b, uv, 0.0).rgb, f);
}
// Equal Earth, S pixels to a unit
void flatMap() {
  vec2 p = (gl_FragCoord.xy - size * 0.5) / S;
  float Y = clamp(p.y, -1.3173627, 1.3173627), t = Y, d = 1.0;
  for (int i = 0; i < 7; i++) {
    float t2 = t * t, t6 = t2 * t2 * t2;
    d = 1.340264 - 0.243318 * t2 + t6 * (0.006251 + 0.034164 * t2);
    t -= (t * (1.340264 - 0.081106 * t2 + t6 * (0.000893 + 0.003796 * t2)) - Y) / d;
  }
  float k = 0.8660254 * d / cos(t), lon = p.x * k;
  float inside = clamp((PI - abs(lon)) / k * S + 0.5, 0.0, 1.0) * clamp((1.3173627 - abs(p.y)) * S + 0.5, 0.0, 1.0);
  color = vec4(mix(empty, look(clamp(lon, -PI, PI), asin(clamp(sin(t) / 0.8660254, -1.0, 1.0))), inside), 1.0);
}
// Mercator as far as 80 degrees, S pixels to a radian
void mercator() {
  vec2 p = (gl_FragCoord.xy - size * 0.5) / S;
  float inside = clamp((PI - abs(p.x)) * S + 0.5, 0.0, 1.0) * clamp((2.4362461 - abs(p.y)) * S + 0.5, 0.0, 1.0);
  color = vec4(mix(empty, look(clamp(p.x, -PI, PI), 2.0 * atan(exp(p.y)) - PI * 0.5), inside), 1.0);
}
void main() {
  if (M > 0.0) { mercator(); return; }
  if (S > 0.0) { flatMap(); return; }
  vec2 q = (gl_FragCoord.xy - size * 0.5) / R;
  float r = length(q);
  float inside = clamp((1.0 - r) * R + 0.5, 0.0, 1.0);
  float z = sqrt(max(0.0, 1.0 - min(r * r, 1.0)));
  float lon = lon0 + atan(q.x, z * c0 - q.y * s0);
  float lat = asin(clamp(z * s0 + q.y * c0, -1.0, 1.0));
  color = vec4(mix(empty, look(lon, lat), inside), 1.0);
}`;
export function gpuSphere(w, h, TW, TH) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  let gl;
  try { gl = canvas.getContext('webgl2', { antialias: false }); } catch { gl = null; }
  if (!gl || gl.getParameter(gl.MAX_TEXTURE_SIZE) < Math.max(TW, TH)) return null;
  const prog = program(gl, VERT, PICTURE);
  if (!prog) return null;
  // the last pictures shown stay in the memory of the graphics card: { t, img, used }
  const held = Array.from({ length: 6 }, () => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { t, img: null, used: 0 };
  });
  let turnOf = 0;
  const u = Object.fromEntries(['a', 'b', 'size', 'R', 's0', 'c0', 'lon0', 'f', 'S', 'M'].map((k) => [k, gl.getUniformLocation(prog, k)]));
  gl.uniform1i(u.a, 0);
  gl.uniform1i(u.b, 1);
  const put = (unit, img) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    let slot = held.find((s) => s.img === img);
    const fresh = !slot;
    slot ||= held.reduce((x, y) => (y.used < x.used ? y : x));
    slot.used = ++turnOf;
    gl.bindTexture(gl.TEXTURE_2D, slot.t);
    if (fresh) { slot.img = img; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); }
  };
  return {
    /** The canvas with pictures `a` and `b` mixed by `f`: a ball with `turn` [lon, lat] in the middle, or flat (`scale` pixels to a unit of Equal Earth, or of Mercator). */
    draw(a, b, f, [lon0, lat0], scale = 0, mercator = false) {
      put(0, a); put(1, b);
      gl.uniform1f(u.S, scale);
      gl.uniform1f(u.M, mercator ? 1 : 0);
      gl.viewport(0, 0, w, h);
      gl.uniform2f(u.size, w, h);
      gl.uniform1f(u.R, h * 0.48);
      gl.uniform1f(u.s0, Math.sin(lat0 * RAD));
      gl.uniform1f(u.c0, Math.cos(lat0 * RAD));
      gl.uniform1f(u.lon0, lon0 * RAD);
      gl.uniform1f(u.f, f);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return canvas;
    },
    destroy() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

/**
 * globeView(box, svg, { hit, view0 }) puts a globe over the SVG map in `box`.
 * hit: { probe(x, y, unitsPerPixel, clientX, clientY), point(x, y, unitsPerPixel, pointerType), leave() } in map units.
 * Returns { zoomBy(f), zoomTo(bbox), reset(), turnBy(dlon, dlat), center(), destroy() }.
 */
export function globeView(box, svg, { hit, start = [0, 15], onFocus, onScale, deepest = MAXZOOM }) {
  const md = mapData(), W = md.width;
  const Rm = W / (2 * Math.PI);
  const yN = Rm * Math.log(Math.tan(Math.PI / 4 + (md.latN * Math.PI) / 360));
  const yOf = (lat) => yN - Rm * Math.log(Math.tan(Math.PI / 4 + (Math.max(-EDGE, Math.min(EDGE, lat)) * RAD) / 2));
  const yTop = yOf(EDGE), yBottom = yOf(-EDGE);
  const TW = Math.round(W * K), TH = Math.round((yBottom - yTop) * K);
  const canvas = document.createElement('canvas');
  canvas.className = 'globe-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', tr('The map as a globe. Drag to turn it.'));
  box.appendChild(canvas);
  // dots (data-gdot) are not painted into the picture, which would blur them: they are drawn over the ball, at the
  // size of the screen, from their places on the sphere
  const dotsCanvas = document.createElement('canvas');
  dotsCanvas.className = 'globe-dots';
  dotsCanvas.setAttribute('aria-hidden', 'true');
  box.appendChild(dotsCanvas);
  let dotGroups = [];
  const dotCache = new WeakMap(); // element → { d, v: [sin lat, cos lat, sin lon, cos lon] of each dot }
  box.classList.add('as-globe');
  // the graphics card draws the ball where it can (smooth at every size); otherwise the processor does
  const gpu = gpuGlobe(canvas, TW, TH);
  const tex = document.createElement('canvas');
  tex.width = TW; tex.height = TH;
  const whole = tex.getContext('2d', { willReadFrequently: !gpu });
  // when the globe is enlarged past what the whole picture holds, the part faced is painted again,
  // sharper, into a second picture (only with the graphics card)
  const patch = document.createElement('canvas');
  let patchAt = null; // { x, y, w, h (map units), px (pixels across) }
  let patchBox = null; // where the patch on the card lies, for the shader
  // what is being painted: the context, map units → its pixels, and how wide lines of a fixed width are
  let tc = whole, base = new DOMMatrix([K, 0, 0, K, 0, -yTop * K]), fat = NONSCALING, sharp = false;
  let pixels = null, polar = null, gone = false;

  const ctx = gpu ? null : canvas.getContext('2d');
  const ball = document.createElement('canvas');
  const bc = gpu ? null : ball.getContext('2d');

  let [lon0, lat0] = start, zoom = 1, rough = false, anim = 0;

  // ── the picture ──
  const images = new Map(); // address → Image, or null while it loads or after it failed
  const paths = new WeakMap(); // element → [d, Path2D]
  function pathOf(el) {
    const d = el.getAttribute('d') || '';
    const held = paths.get(el);
    if (held && held[0] === d) return held[1];
    // a dot is drawn as a line of no length with round ends, which a canvas leaves out
    const p = new Path2D(d.replace(/h0(?![.\d])/g, 'h0.01'));
    paths.set(el, [d, p]);
    return p;
  }
  function paintOf(value) {
    if (!value || value === 'none') return null;
    if (value.startsWith('url(')) return /hatch|gap/.test(value) ? hatchOf(tc) : /ocean/.test(value) ? OCEAN : LAND;
    return value;
  }
  function draw(el, cs, alpha, m, shape) {
    const full = base.multiply(m);
    tc.setTransform(full);
    const scale = Math.sqrt(Math.abs(full.a * full.d - full.b * full.c)) || 1;
    const fill = paintOf(cs.fill), stroke = paintOf(cs.stroke);
    const order = cs.paintOrder.startsWith('stroke') ? ['stroke', 'fill'] : ['fill', 'stroke'];
    for (const step of order) {
      if (step === 'fill' && fill) {
        tc.globalAlpha = alpha * Number(cs.fillOpacity);
        tc.fillStyle = fill;
        shape('fill', cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero');
      }
      if (step === 'stroke' && stroke) {
        const width = parseFloat(cs.strokeWidth) || 0;
        if (!width) continue;
        const fixed = cs.vectorEffect === 'non-scaling-stroke';
        tc.globalAlpha = alpha * Number(cs.strokeOpacity);
        tc.strokeStyle = stroke;
        tc.lineWidth = fixed ? (width * fat) / scale : width;
        tc.lineCap = cs.strokeLinecap;
        tc.lineJoin = cs.strokeLinejoin;
        const dash = cs.strokeDasharray === 'none' ? [] : cs.strokeDasharray.split(/[ ,]+/).map(parseFloat).filter(Number.isFinite);
        tc.setLineDash(fixed ? dash.map((v) => (v * fat) / scale) : dash);
        shape('stroke');
      }
    }
    tc.setLineDash([]);
  }
  const num = (el, k) => Number(el.getAttribute(k)) || 0;
  function walk(parent, alpha, rootInv) {
    for (const el of parent.children) {
      const tag = el.tagName;
      if (SKIP.has(tag) || el === canvas) continue;
      // a picture with sharper tiles (class coarse, tiles in sharp-tiles): the whole globe wears the
      // picture, whose tiles cover only a part, and the sharper patch wears the tiles where they are in
      if (el.classList.contains(sharp && svg.classList.contains('sharp-ready') ? 'coarse' : 'sharp-tiles') && (!sharp || svg.classList.contains('sharp-ready'))) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const a = alpha * Number(cs.opacity);
      if (a <= 0.001) continue;
      if (el.hasAttribute('data-gdot')) { if (tc === whole) takeDots(el, cs, a); continue; }
      if (tag === 'g' || tag === 'a') {
        // a group drawn through an SVG filter (e.g. only some colours of a picture) keeps it here
        const f = el.getAttribute('filter');
        const was = tc.globalCompositeOperation;
        if (cs.mixBlendMode === 'lighten') tc.globalCompositeOperation = 'lighten';
        if (f && 'filter' in tc) { const before = tc.filter; tc.filter = f; walk(el, a, rootInv); tc.filter = before; } else walk(el, a, rootInv);
        tc.globalCompositeOperation = was;
        continue;
      }
      const ctm = el.getScreenCTM?.();
      if (!ctm) continue;
      const m = rootInv.multiply(ctm);
      if (tag === 'path') {
        if (!el.getAttribute('d')) continue;
        const p = pathOf(el);
        draw(el, cs, a, m, (how, rule) => (how === 'fill' ? tc.fill(p, rule) : tc.stroke(p)));
      } else if (tag === 'circle') {
        const p = new Path2D();
        p.arc(num(el, 'cx'), num(el, 'cy'), parseFloat(cs.r) || num(el, 'r'), 0, 2 * Math.PI);
        draw(el, cs, a, m, (how) => (how === 'fill' ? tc.fill(p) : tc.stroke(p)));
      } else if (tag === 'rect') {
        const p = new Path2D();
        p.rect(num(el, 'x'), num(el, 'y'), num(el, 'width'), num(el, 'height'));
        draw(el, cs, a, m, (how) => (how === 'fill' ? tc.fill(p) : tc.stroke(p)));
      } else if (tag === 'image') {
        const src = el.getAttribute('href');
        if (!src) continue;
        const img = picture(src);
        if (!img) continue;
        tc.setTransform(base.multiply(m));
        tc.globalAlpha = a;
        tc.drawImage(img, num(el, 'x'), num(el, 'y'), num(el, 'width'), num(el, 'height'));
      } else if (tag === 'text') {
        const anchor = cs.textAnchor;
        tc.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        tc.textAlign = anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left';
        const text = el.textContent;
        draw(el, cs, a, m, (how) => (how === 'fill' ? tc.fillText(text, num(el, 'x'), num(el, 'y')) : tc.strokeText(text, num(el, 'x'), num(el, 'y'))));
      } else if (tag === 'svg') {
        walk(el, a, rootInv);
      }
    }
  }
  /** A path of dots ("M x y h0" for each): kept as places on the sphere, for drawDots. */
  function takeDots(el, cs, a) {
    const d = el.getAttribute('d') || '';
    let held = dotCache.get(el);
    if (!held || held.d !== d) {
      const v = [];
      for (const m of d.matchAll(/M([-\d.]+) ([-\d.]+)h0/g)) {
        const lon = (Number(m[1]) / W) * 2 * Math.PI - Math.PI, lat = latOf(Number(m[2])) * RAD;
        v.push(Math.sin(lat), Math.cos(lat), Math.sin(lon), Math.cos(lon));
      }
      held = { d, v: Float32Array.from(v) };
      dotCache.set(el, held);
    }
    const color = paintOf(cs.stroke);
    if (color) dotGroups.push({ v: held.v, color, alpha: a * Number(cs.strokeOpacity), s: parseFloat(el.style.getPropertyValue('--s')) || 3, edge: el.classList.contains('ml-dot-edge') });
  }
  const tints = new Map(); // a colour of the page → its parts from 0 to 1, multiplied by how solid it is
  function tintOf(colour) {
    if (!tints.has(colour)) {
      const c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
      c.fillStyle = colour; c.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
      tints.set(colour, [r, g, b, 255].map((v) => (v * a) / 65025));
    }
    return tints.get(colour);
  }
  /** The dots over the ball, in the order they were painted, as large as on the flat map at this enlargement (layermap.js sets --dot the same way). */
  function drawDots(dpr) {
    const w = canvas.width, h = canvas.height;
    const wide = Math.min(3.6, zoom ** 0.42) * Math.max(0.55, Math.min(1, (box.clientWidth || 820) / 760));
    if (gpu?.dots) {
      gpu.drawDots(dotGroups.map((g) => ({ v: g.v, rgb: tintOf(g.color), alpha: g.alpha, r: ((g.s * wide) / 2 + (g.edge ? 0.8 : 0)) * dpr })), { w, h, R: radius(), lat0, lon0 });
      return;
    }
    if (dotsCanvas.width !== w || dotsCanvas.height !== h) { dotsCanvas.width = w; dotsCanvas.height = h; }
    const g = dotsCanvas.getContext('2d');
    g.clearRect(0, 0, w, h);
    if (!dotGroups.length) return;
    const R = radius(), s0 = Math.sin(lat0 * RAD), c0 = Math.cos(lat0 * RAD), sl0 = Math.sin(lon0 * RAD), cl0 = Math.cos(lon0 * RAD);
    for (const grp of dotGroups) {
      const r = ((grp.s * wide) / 2 + (grp.edge ? 0.8 : 0)) * dpr, v = grp.v;
      g.globalAlpha = grp.alpha;
      g.fillStyle = grp.color;
      g.beginPath();
      for (let i = 0; i < v.length; i += 4) {
        const cd = v[i + 3] * cl0 + v[i + 2] * sl0, sd = v[i + 2] * cl0 - v[i + 3] * sl0;
        if (v[i] * s0 + v[i + 1] * cd * c0 <= 0.02) continue; // on the far side
        const X = w / 2 + v[i + 1] * sd * R, Y = h / 2 - (v[i] * c0 - v[i + 1] * cd * s0) * R;
        if (X < -r || Y < -r || X > w + r || Y > h + r) continue;
        g.moveTo(X + r, Y);
        g.arc(X, Y, r, 0, 2 * Math.PI);
      }
      g.fill();
    }
    g.globalAlpha = 1;
  }
  let missing = 0, heldSince = 0, holdEnd = 0; // pictures of the map not yet in, while painting
  function picture(src) {
    if (images.has(src)) { if (images.get(src) === null) missing++; return images.get(src) || null; }
    images.set(src, null);
    missing++;
    // maps that draw a picture for each year: the oldest ones are let go
    if (src.startsWith('blob:')) [...images.keys()].filter((k) => k.startsWith('blob:')).slice(0, -6).forEach((k) => images.delete(k));
    const img = new Image();
    if (/^https?:/.test(src)) img.crossOrigin = 'anonymous';
    img.onload = () => { images.set(src, img); repaint(); };
    img.onerror = () => { images.set(src, false); repaint(); };
    img.src = src;
    return null;
  }
  /** Paints the flat map into the context set up in `tc` and `base`: ocean, polar land, the map. */
  function paintMap(width, height, shifts) {
    tc.setTransform(1, 0, 0, 1, 0, 0);
    tc.globalAlpha = 1;
    tc.fillStyle = OCEAN;
    tc.fillRect(0, 0, width, height);
    const root = svg.getScreenCTM();
    const from = base;
    for (const shift of shifts) {
      base = from.translate(shift, 0);
      // the land beyond the flat map's edges (Antarctica, the far north), plain
      if (polar) {
        tc.setTransform(base);
        tc.beginPath();
        for (const ring of [...polar.north, ...polar.south]) {
          ring.forEach(([lon, lat], i) => { const x = ((lon + 180) / 360) * W, y = yOf(lat); if (i) tc.lineTo(x, y); else tc.moveTo(x, y); });
          tc.closePath();
        }
        tc.fillStyle = LAND;
        tc.fill();
      }
      if (root) {
        try {
          walk(svg, 1, root.inverse());
        } catch { /* a picture refused by its server: drawn without it */ }
      }
    }
    base = from;
    tc.setTransform(1, 0, 0, 1, 0, 0);
    tc.globalAlpha = 1;
  }
  /** Paints the flat map into the picture. */
  function paintPicture() {
    missing = 0;
    dotGroups = [];
    tc = whole; base = new DOMMatrix([K, 0, 0, K, 0, -yTop * K]); fat = NONSCALING; sharp = false;
    paintMap(TW, TH, [0]);
    // when a new layer replaces one on the ball (another day, another year), the ball keeps what it
    // shows until the new pictures are in, for a few seconds at most, rather than blink
    clearTimeout(holdEnd);
    if (missing && pixels) {
      heldSince ||= performance.now();
      if (performance.now() - heldSince < 5000) { holdEnd = setTimeout(repaint, 5100); return; }
    }
    heldSince = 0;
    try {
      if (gpu) { gpu.upload(tex); pixels = true; } else pixels = new Uint32Array(tc.getImageData(0, 0, TW, TH).data.buffer);
    } catch {
      // a picture from another server without permission to read it: drop the pictures and paint again
      for (const [k, v] of images) if (v && /^https?:/.test(k)) images.set(k, null);
      pixels = null;
    }
    paintPatch();
  }
  /** Paints the part faced into the sharper picture, if one is wanted. */
  function paintPatch() {
    patchBox = null;
    if (!gpu || !patchAt) return;
    const { x, y, w, h, px } = patchAt, k = px / w;
    patch.width = Math.round(px);
    patch.height = Math.max(1, Math.round(h * k));
    tc = patch.getContext('2d'); base = new DOMMatrix([k, 0, 0, k, -x * k, -y * k]);
    fat = Math.min(2, devicePixelRatio || 1); sharp = true;
    // a part across the date line takes a piece of the next copy of the world too
    paintMap(patch.width, patch.height, [0, ...(x < 0 ? [-W] : []), ...(x + w > W ? [W] : [])]);
    tc = whole; sharp = false;
    try {
      gpu.uploadNear(patch);
      patchBox = [(((x / W) % 1) + 1) % 1, (y - yTop) / (yBottom - yTop), w / W, h / (yBottom - yTop)];
    } catch { /* a picture without permission to read it: the whole picture alone */ }
  }
  /** After the globe has come to rest: which part of the map is on screen, and how finely. Layers
   *  that draw by the part in view read it from the map (data-focus) instead of the flat view. */
  let resting = 0, told = '';
  function focusSoon() { clearTimeout(resting); resting = setTimeout(focusNow, 250); }
  function focusNow() {
    if (gone || rough) return;
    const dpr = Math.min(2, devicePixelRatio || 1), r = canvas.getBoundingClientRect();
    const perUnit = (radius() * Math.cos(lat0 * RAD)) / Rm; // screen pixels to a map unit in the middle
    let next = null;
    if (gpu && r.width && perUnit > K * 1.3) {
      const cx = ((lon0 + 180) / 360) * W;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i <= 12; i++) {
        for (let j = 0; j <= 12; j++) {
          const at = lonLatAt((r.width * i) / 12, (r.height * j) / 12);
          if (!at) continue;
          const x = cx + ((((at[0] - lon0) % 360) + 540) % 360 - 180) * (W / 360), y = Math.max(yTop, Math.min(yBottom, yOf(at[1])));
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
      }
      const w = x1 - x0, h = y1 - y0;
      if (w > 1 && h > 1 && w < W * 0.6) next = { x: x0, y: y0, w, h, px: Math.min(w * perUnit, 4096, (4096 * w) / h) };
    }
    const key = next ? [next.x, next.y, next.w, next.h, next.px].map((v) => v.toFixed(0)).join(' ') : `0 0 ${W} ${md.height} 1000 ${Math.round(zoom * 2)}`;
    if (key === told) return;
    told = key;
    patchAt = next;
    if (!next) patchBox = null;
    svg.dataset.focus = key;
    onFocus?.({ zoom, at: next, u: perUnit > 0 ? dpr / perUnit : 1 });
    repaint();
    later();
  }
  // painting the picture costs more on maps with many shapes: the busier the map, the longer the
  // wait between two paintings, so hovering or a timeline never blocks the page
  let waiting = 0, last = 0, cost = 0, again = 0;
  function repaint() {
    if (gone || waiting) return;
    waiting = requestAnimationFrame(() => {
      waiting = 0;
      const now = performance.now(), gap = Math.max(80, cost * 3);
      if (now - last < gap) { clearTimeout(again); again = setTimeout(repaint, gap - (now - last)); return; }
      paintPicture();
      cost = performance.now() - now;
      last = performance.now();
      render();
    });
  }
  // colours of the flat map fade in over a quarter of a second: paint again once they have
  let settle = 0;
  const watch = new MutationObserver((list) => {
    if (!list.some((r) => r.target !== svg)) return;
    repaint();
    clearTimeout(settle);
    settle = setTimeout(repaint, 350);
  });
  watch.observe(svg, { subtree: true, childList: true, attributes: true, characterData: true, attributeFilter: ['d', 'style', 'class', 'href', 'transform', 'opacity', 'x', 'y', 'width', 'height', 'r', 'cx', 'cy'] });
  loadLayer('polar').then((p) => { polar = p; repaint(); }).catch(() => {});

  // ── the globe ──
  function size() {
    const r = box.getBoundingClientRect();
    const k = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * k)), h = Math.max(1, Math.round(r.height * k));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return k;
  }
  const radius = () => Math.min(canvas.width, canvas.height) * 0.46 * zoom;
  let faced = '', scaled = '';
  function render() {
    if (gone) return;
    const now = `${lon0.toFixed(2)} ${lat0.toFixed(2)} ${zoom.toFixed(3)} ${rough}`;
    if (now !== faced) { faced = now; if (!rough) focusSoon(); }
    const dpr = size();
    // the scale in the middle of the ball, where the sphere is seen square on: kilometres to a pixel of the screen
    if (scaled !== now) { scaled = now; onScale?.(6371 / (radius() / dpr)); }
    const w = canvas.width, h = canvas.height;
    if (gpu) {
      gpu.draw({ w, h, R: radius(), lat0, lon0, dpr, ready: !!pixels, yN, Rm, yTop, span: yBottom - yTop, sEdge: Math.sin(EDGE * RAD), box: patchBox });
      drawDots(dpr);
      return;
    }
    ctx.clearRect(0, 0, w, h);
    drawDots(dpr);
    if (!pixels) return;
    // while the globe moves, half the pixels
    const k = rough ? 0.5 : 1;
    const bw = Math.max(1, Math.round(w * k)), bh = Math.max(1, Math.round(h * k));
    if (ball.width !== bw || ball.height !== bh) { ball.width = bw; ball.height = bh; }
    const R = radius() * k, cx = bw / 2, cy = bh / 2;
    const out = bc.createImageData(bw, bh);
    const o32 = new Uint32Array(out.data.buffer);
    const s0 = Math.sin(lat0 * RAD), c0 = Math.cos(lat0 * RAD);
    const sEdge = Math.sin(EDGE * RAD);
    const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(bw, Math.ceil(cx + R));
    const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(bh, Math.ceil(cy + R));
    const lonShift = (lon0 + 180) / 360;
    for (let j = y0; j < y1; j++) {
      const b = (cy - j - 0.5) / R;
      for (let i = x0; i < x1; i++) {
        const a = (i + 0.5 - cx) / R, r2 = a * a + b * b;
        if (r2 > 1) continue;
        const z = Math.sqrt(1 - r2);
        let s = z * s0 + b * c0;
        if (s > sEdge) s = sEdge; else if (s < -sEdge) s = -sEdge;
        let u = lonShift + Math.atan2(a, z * c0 - b * s0) / (2 * Math.PI);
        u -= Math.floor(u);
        const ty = Math.min(TH - 1, Math.max(0, Math.floor((yN - Rm * 0.5 * Math.log((1 + s) / (1 - s)) - yTop) * K)));
        const p = pixels[ty * TW + Math.min(TW - 1, Math.floor(u * TW))];
        // a little darker towards the edge, so it reads as a ball
        const l = 0.7 + 0.3 * z;
        o32[j * bw + i] = 0xff000000 | (((p >>> 16) & 255) * l) << 16 | (((p >>> 8) & 255) * l) << 8 | ((p & 255) * l);
      }
    }
    bc.putImageData(out, 0, 0);
    const Rf = radius();
    // a thin glow of air around the globe
    const glow = ctx.createRadialGradient(w / 2, h / 2, Rf * 0.98, w / 2, h / 2, Rf * 1.08);
    glow.addColorStop(0, 'rgba(110, 170, 255, .28)');
    glow.addColorStop(1, 'rgba(110, 170, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(w / 2, h / 2, Rf * 1.08, 0, 2 * Math.PI); ctx.fill();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(ball, 0, 0, w, h);
    ctx.beginPath(); ctx.arc(w / 2, h / 2, Rf, 0, 2 * Math.PI);
    ctx.strokeStyle = 'rgba(160, 185, 215, .45)';
    ctx.lineWidth = 1.2 * Math.min(2, devicePixelRatio || 1);
    ctx.stroke();
  }
  let frame = 0;
  const later = () => { frame ||= requestAnimationFrame(() => { frame = 0; render(); }); };

  /** A point of the canvas (CSS pixels from its corner) → [lon, lat], or null off the globe. */
  function lonLatAt(px, py) {
    const k = Math.min(2, devicePixelRatio || 1);
    const R = radius() / k, r = canvas.getBoundingClientRect();
    const a = (px - r.width / 2) / R, b = (r.height / 2 - py) / R, r2 = a * a + b * b;
    if (r2 > 1) return null;
    const z = Math.sqrt(1 - r2), s0 = Math.sin(lat0 * RAD), c0 = Math.cos(lat0 * RAD);
    const lon = lon0 + Math.atan2(a, z * c0 - b * s0) / RAD;
    return [((((lon + 180) % 360) + 360) % 360) - 180, Math.asin(Math.max(-1, Math.min(1, z * s0 + b * c0))) / RAD];
  }
  /** The point of the flat map under the pointer, with the map units one screen pixel covers there. */
  function mapAt(e) {
    const r = canvas.getBoundingClientRect();
    const p = lonLatAt(e.clientX - r.left, e.clientY - r.top);
    if (!p) return null;
    const k = Math.min(2, devicePixelRatio || 1);
    const per = Rm / (Math.max(0.05, Math.cos(p[1] * RAD)) * (radius() / k));
    return [((p[0] + 180) / 360) * W, yOf(p[1]), per];
  }

  // ── turning and zooming ──
  const pointers = new Map();
  let drag = null, moved = false, pinch = null;
  // the play button, under the zoom buttons (only a globe has it)
  const spin = spinner((d) => {
    if (zoom > 4) return; // from close up the ground would run away
    lon0 += d;
    const was = rough;
    rough = true; // the processor draws fewer pixels while the globe turns
    render();
    rough = was;
  });
  box.querySelector('.map-controls')?.appendChild(spin.button);
  canvas.addEventListener('pointerdown', (e) => {
    spin.grab();
    cancelAnimationFrame(anim);
    try { canvas.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer knows */ }
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    drag = { x: e.clientX, y: e.clientY, lon: lon0, lat: lat0 };
    moved = false;
    if (pointers.size === 2) { const [p, q] = [...pointers.values()]; pinch = { d: Math.hypot(p[0] - q[0], p[1] - q[1]), zoom }; }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) {
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pointers.size === 2) {
        const [p, q] = [...pointers.values()];
        zoom = Math.max(SMALLEST, Math.min(deepest, (pinch.zoom * Math.hypot(p[0] - q[0], p[1] - q[1])) / Math.max(1, pinch.d)));
        if (!moved) hit.leave();
        moved = true; rough = true; later();
        return;
      }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      // a press that hardly moves is a click: what is said of the place stays as it is
      if (!moved && Math.abs(dx) + Math.abs(dy) <= 4) return;
      if (!moved) { moved = true; hit.leave(); }
      {
        const k = Math.min(2, devicePixelRatio || 1), per = 1 / (radius() / k) / RAD;
        lon0 = drag.lon - dx * per;
        lat0 = Math.max(-85, Math.min(85, drag.lat + dy * per));
        rough = true;
        later();
        return;
      }
    }
    const at = mapAt(e);
    if (at) hit.probe(at[0], at[1], at[2], e.clientX, e.clientY); else hit.leave();
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (!pointers.size) spin.release();
    if (pointers.size < 2) pinch = null;
    if (rough) { rough = false; later(); }
    if (moved || e.type !== 'pointerup') return;
    const at = mapAt(e);
    if (at) hit.point(at[0], at[1], at[2], e.pointerType, e.clientX, e.clientY);
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => hit.leave());
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); spin.hold(); zoomBy(e.deltaY > 0 ? 1 / 1.15 : 1.15, false); }, { passive: false });

  function glide(lon, lat, z, ms = 450) {
    spin.hold();
    cancelAnimationFrame(anim);
    const from = [lon0, lat0, zoom], t0 = performance.now();
    // the short way round
    const dl = ((((lon - from[0]) % 360) + 540) % 360) - 180;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms), e = 1 - (1 - t) ** 3;
      lon0 = from[0] + dl * e; lat0 = from[1] + (lat - from[1]) * e; zoom = from[2] + (z - from[2]) * e;
      rough = t < 1;
      render();
      if (t < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  function zoomBy(f, smooth = true) {
    const z = Math.max(SMALLEST, Math.min(deepest, zoom * f));
    if (smooth) glide(lon0, lat0, z, 250); else { zoom = z; later(); }
  }
  const lonOf = (x) => (x / W) * 360 - 180;
  const latOf = (y) => (2 * Math.atan(Math.exp((yN - y) / Rm)) - Math.PI / 2) / RAD;
  function zoomTo(b) {
    spin.settle();
    const lon = lonOf((b[0] + b[2]) / 2), lat = latOf((b[1] + b[3]) / 2);
    const wide = Math.max(((b[2] - b[0]) / W) * 360 * Math.cos(lat * RAD), latOf(b[1]) - latOf(b[3]));
    glide(lon, Math.max(-70, Math.min(70, lat)), deepest > MAXZOOM ? Math.min(deepest, 140 / wide) : Math.max(1, Math.min(8, 60 / Math.max(1, wide))));
  }
  const ro = new ResizeObserver(() => later());
  ro.observe(box);
  repaint();
  return {
    zoomBy,
    zoomTo,
    reset: () => glide(lon0, 15, 1),
    /** The ball and its dots, as they are on screen. */
    snapshot() { return [canvas, dotsCanvas]; },
    turnBy: (dlon, dlat) => glide(lon0 + dlon, Math.max(-85, Math.min(85, lat0 + dlat)), zoom, 250),
    turnTo: (lon, lat) => { spin.settle(); glide(lon, Math.max(-85, Math.min(85, lat)), zoom); },
    center: () => [lon0, lat0],
    /** The ball on screen: the place it faces and its radius in pixels of the page. */
    sphere: () => ({ lon: lon0, lat: lat0, r: radius() / Math.min(2, devicePixelRatio || 1) }),
    destroy() {
      gone = true;
      clearTimeout(settle); clearTimeout(again); clearTimeout(holdEnd); clearTimeout(resting);
      delete svg.dataset.focus;
      spin.stop();
      gpu?.destroy();
      watch.disconnect();
      ro.disconnect();
      cancelAnimationFrame(anim); cancelAnimationFrame(frame); cancelAnimationFrame(waiting);
      canvas.remove();
      dotsCanvas.remove();
      box.classList.remove('as-globe');
    },
  };
}
