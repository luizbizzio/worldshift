// Colours the sea from a grid of figures on the graphics card, at the full sharpness of the screen, so that it can change many times a
// second and on a turning globe. Where the browser has no WebGL 2, null comes back and the maps use shader() of stage.js instead.
import { landMask, landSheet } from './stage.js';

const VERT = '#version 300 es\nin vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }';
/** What every field shares: the place of a pixel, on the flat map or the globe, and the figures there, smooth between squares. */
const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
out vec4 colour;
uniform vec2 size, corner;            // of the picture, in its own pixels; its corner, in pixels of the page
uniform float dots;                   // its pixels to one of the page
uniform bool globe;
uniform vec4 ball;                    // the globe: middle, radius; the longitude it faces
uniform vec2 tilt;                    // sine and cosine of the latitude it faces
uniform vec4 flat_;                   // the flat map: its corner, pixels of a unit, width
uniform vec2 merc;                    // radius and top of its projection
uniform sampler2D land, earth;        // the land in sight, sharp; that of the whole world, by longitude and latitude, for a map that is moving
uniform vec3 rough;                   // whether to use the second, how far to blur it, how much larger it is shown
uniform vec4 grid;                    // the first longitude and latitude, the step, unused
uniform vec2 cells;
const float PI = 3.141592653589793;
bool place(out vec2 ll) {
  vec2 q = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / dots + corner;
  if (globe) {
    vec2 v = vec2(q.x - ball.x, ball.y - q.y) / ball.z;
    float r = length(v);
    if (r > 1. + 1.5 / ball.z) return false;
    if (r > .9995) v *= .9995 / r;    // the edge takes the colour just inside it
    float z = sqrt(1. - dot(v, v));
    ll = vec2(ball.w + atan(v.x, z * tilt.y - v.y * tilt.x) * 180. / PI, asin(clamp(z * tilt.x + v.y * tilt.y, -1., 1.)) * 180. / PI);
    return true;
  }
  vec2 m = (q - flat_.xy) / flat_.z;
  if (m.x < 0. || m.x >= flat_.w || m.y < 0.) return false;
  ll = vec2(m.x / flat_.w * 360. - 180., (2. * atan(exp((merc.y - m.y) / merc.x)) - PI / 2.) * 180. / PI);
  return true;
}
vec4 smooth4(sampler2D t, vec2 ll) {
  vec2 at = vec2((ll.x - grid.x) / grid.z, (grid.y - ll.y) / grid.z), i = floor(at), f = at - i, g = 1. - f;
  vec2 w0 = g * g * g / 6., w1 = (4. - 6. * f * f + 3. * f * f * f) / 6., w3 = f * f * f / 6., w2 = 1. - w0 - w1 - w3;
  vec2 a = w0 + w1, b = w2 + w3, p = (i - .5 + w1 / a) / cells, q = (i + 1.5 + w3 / b) / cells;
  return a.y * (a.x * texture(t, p) + b.x * texture(t, vec2(q.x, p.y))) + b.y * (a.x * texture(t, vec2(p.x, q.y)) + b.x * texture(t, q));
}
`;

/**
 * `layers`: up to four grids of four figures a square (Float32Array, w × h × 4, from the north), read in `shade` as smooth4(g0, ll) … ;
 * `shade` is the body of `vec4 shade(vec2 ll)` (a colour from 0 to 1 and how solid it is); `extra` declares its own uniforms.
 * `dryLand` colours the land instead of the sea.
 * Returns { fill(ctx, lens, values), load(n, data), bytes(n, data, width, height, figures), stop() }.
 */
export function glField({ w, h, lon0 = 0, lat0 = 0, step = 1, layers, extra = '', shade, dryLand = false }) {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader'); return s; };
  const prog = gl.createProgram();
  try {
    gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, make(gl.FRAGMENT_SHADER, `${HEAD}${layers.map((_, n) => `uniform sampler2D g${n};`).join('')}\n${extra}\nvec4 shade(vec2 ll) {${shade}}
void main() { vec2 ll; if (!place(ll)) { colour = vec4(0.); return; } vec4 c = shade(ll); float dry = rough.x > 0. ? clamp((textureLod(earth, vec2(ll.x / 360. + .5, .5 - ll.y / 180.), rough.y).r - .5) * rough.z + .5, 0., 1.) : texture(land, gl_FragCoord.xy / size).a, a = c.a * ${dryLand ? 'min(1., dry * 2.)' : '(1. - dry)'}; colour = vec4(c.rgb * a, a); }`));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link');
  } catch (err) { console.warn(err); return null; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const places = {}, u = (name) => (places[name] ??= gl.getUniformLocation(prog, name));
  const texture = (unit, wrap) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
  texture(0, gl.CLAMP_TO_EDGE);
  gl.uniform1i(u('land'), 0);
  texture(5, gl.REPEAT);
  gl.uniform1i(u('earth'), 5);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const wide = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), innerWidth > 900 ? 8192 : 4096);
  let sheet = null; // which land the whole world was drawn with
  function world() {
    const now = landMask.done();
    if (sheet === now) return;
    sheet = now;
    gl.activeTexture(gl.TEXTURE5);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, landSheet(wide));
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  layers.forEach((data, n) => { texture(n + 1, gl.REPEAT); gl.uniform1i(u(`g${n}`), n + 1); if (data) load(n, data); });
  function load(n, data) {
    gl.activeTexture(gl.TEXTURE1 + n);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, data);
  }
  /** Whole numbers from 0 to 255, two or four to a square, read one by one with texelFetch. */
  function bytes(n, data, wide_, high, figures) {
    gl.activeTexture(gl.TEXTURE1 + n);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, figures === 2 ? gl.RG8 : gl.RGBA8, wide_, high, 0, figures === 2 ? gl.RG : gl.RGBA, gl.UNSIGNED_BYTE, data);
  }
  gl.uniform4f(u('grid'), lon0, lat0, step, 0);
  gl.uniform2f(u('cells'), w, h);
  let held = '', drawn = '';
  let near = true; // whether the drawing of the whole world is sharp enough
  const mask = document.createElement('canvas');
  return {
    load, bytes,
    fill(ctx, lens, values = {}) {
      const m = Math.min(ctx.getTransform().a, 8192 / Math.max(lens.w, lens.h)), W = Math.ceil(lens.w * m), H = Math.ceil(lens.h * m), key = `${lens.key} ${W} ${lens.left} ${lens.top} ${landMask.done()}`;
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      gl.viewport(0, 0, W, H);
      if (key !== held) {
        held = key;
        world();
        const larger = (lens.per * m) / (wide / 360);
        gl.uniform3f(u('rough'), 1, Math.max(0, -Math.log2(larger)), Math.max(1, larger));
        near = lens.globe && larger < 0.9; // the flat map stretches the far north and south far past the drawing
        gl.uniform2f(u('size'), W, H);
        gl.uniform1f(u('dots'), m);
        gl.uniform2f(u('corner'), lens.left, lens.top);
        gl.uniform1i(u('globe'), lens.globe ? 1 : 0);
        if (lens.globe) { gl.uniform4f(u('ball'), lens.cx, lens.cy, lens.r, lens.lon0); gl.uniform2f(u('tilt'), lens.s0, lens.c0); } else { gl.uniform4f(u('flat_'), lens.ox, lens.oy, lens.k, lens.W); gl.uniform2f(u('merc'), lens.R, lens.yN); }
      }
      else if (!near && drawn !== key) {
        // at rest and close up: the coasts along their true outline
        drawn = key;
        landMask(mask, lens, m, W, H);
        gl.activeTexture(gl.TEXTURE0);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask);
        gl.uniform3f(u('rough'), 0, 0, 1);
      }
      for (const [name, v] of Object.entries(values)) if (typeof v === 'number') gl.uniform1f(u(name), v); else gl.uniform1fv(u(name), v);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      ctx.drawImage(canvas, lens.left, lens.top, W / m, H / m);
    },
    stop() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

/** A grid carried `times` squares into the squares without a figure, so that its colours reach every coast. `known(i)` says which have one; `size` figures a square; none reaches the squares `never(x, y)` names. */
export function spread(data, w, h, size, known, times, never = () => false) {
  const on = new Uint8Array(w * h);
  for (let i = 0; i < on.length; i++) on[i] = known(i) ? 1 : 0;
  for (let t = 0; t < times; t++) {
    const old = on.slice();
    for (let i = 0; i < on.length; i++) {
      if (old[i]) continue;
      const x = i % w, y = (i - x) / w, sum = new Float64Array(size);
      if (never(x, y)) continue;
      let n = 0;
      for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
        const k = (y + q) * w + ((x + p + w) % w);
        if (y + q < 0 || y + q >= h || !old[k]) continue;
        for (let c = 0; c < size; c++) sum[c] += data[k * size + c];
        n++;
      }
      if (n) { for (let c = 0; c < size; c++) data[i * size + c] = sum[c] / n; on[i] = 1; }
    }
  }
  return data;
}
