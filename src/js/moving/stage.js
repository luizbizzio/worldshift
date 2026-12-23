// What moves over a map: a canvas that lies on the flat map or on the globe and follows both as they are moved,
// turned and enlarged. The moving maps (src/js/moving) draw on it in degrees; it turns them into pixels, and can draw
// itself again at any size for the picture the visitor saves.
import { mapData } from '../data.js';
import { h, icon, yearOut, retext } from '../ui.js';
import { project, unproject } from '../map.js';
import { loadLayer } from '../maplayers.js';
import { ringsOf } from '../engine/cartogram.js';
import { tr } from '../i18n.js';

const RAD = Math.PI / 180;
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Turns degrees into pixels of the canvas and back. `spot` and `where` leave their answer in x, y and lon, lat, and say whether there is one. */
export class Lens {
  constructor() { const md = mapData(); this.W = md.width; this.H = md.height; this.x = 0; this.y = 0; this.lon = 0; this.lat = 0; this.globe = false; }
  /** The flat map: `view` is the part of it on screen, in map units, drawn into a box of w × hh pixels at (left, top). */
  flat(view, w, hh, left = 0, top = 0) {
    this.globe = false;
    this.w = w; this.h = hh; this.left = left; this.top = top;
    const s = Math.max(view[2] / w, view[3] / hh);
    this.k = 1 / s; // pixels of a map unit
    this.ox = left - view[0] / s + (w - view[2] / s) / 2;
    this.oy = top - view[1] / s + (hh - view[3] / s) / 2;
    this.view = [-this.ox / this.k + left / this.k, -this.oy / this.k + top / this.k, w / this.k, hh / this.k]; // all that is seen, margins included
    const md = mapData();
    this.R = this.W / (2 * Math.PI);
    this.yN = this.R * Math.log(Math.tan(Math.PI / 4 + (md.latN * RAD) / 2));
    this.per = (this.W / 360) * this.k; // pixels of a degree on the equator
    this.key = `${view.map((v) => v.toFixed(2))} ${w} ${hh}`;
    return this;
  }
  round({ lon, lat, r }, w, hh, left = 0, top = 0) {
    this.globe = true;
    this.w = w; this.h = hh; this.left = left; this.top = top;
    this.r = r; this.lon0 = lon; this.lat0 = lat;
    this.s0 = Math.sin(lat * RAD); this.c0 = Math.cos(lat * RAD);
    this.cx = left + w / 2; this.cy = top + hh / 2;
    this.per = r * RAD;
    this.key = `${lon.toFixed(3)} ${lat.toFixed(3)} ${r.toFixed(1)} ${w} ${hh}`;
    return this;
  }
  spot(lon, lat) {
    if (this.globe) {
      const l = (lon - this.lon0) * RAD, p = lat * RAD, sp = Math.sin(p), cp = Math.cos(p), cl = Math.cos(l);
      if (sp * this.s0 + cp * cl * this.c0 < 0) return false;
      this.x = this.cx + this.r * cp * Math.sin(l);
      this.y = this.cy - this.r * (sp * this.c0 - cp * cl * this.s0);
      return true;
    }
    const [X, Y] = this.flatOf(lon, lat);
    this.x = this.ox + X * this.k;
    this.y = this.oy + Y * this.k;
    return true;
  }
  flatOf(lon, lat) { return project(((((lon + 180) % 360) + 360) % 360) - 180, lat, this.W, this.H); }
  where(px, py) {
    if (this.globe) {
      const a = (px - this.cx) / this.r, b = (this.cy - py) / this.r, r2 = a * a + b * b;
      if (r2 >= 1) return false;
      const z = Math.sqrt(1 - r2);
      this.lat = Math.asin(Math.max(-1, Math.min(1, z * this.s0 + b * this.c0))) / RAD;
      this.lon = ((this.lon0 + Math.atan2(a, z * this.c0 - b * this.s0) / RAD + 540) % 360) - 180;
      return true;
    }
    const X = (px - this.ox) / this.k, Y = (py - this.oy) / this.k;
    if (X < 0 || X >= this.W || Y < 0 || Y > this.H) return false;
    this.lon = (X / this.W) * 360 - 180;
    this.lat = (2 * Math.atan(Math.exp((this.yN - Y) / this.R)) - Math.PI / 2) / RAD;
    return true;
  }
  /** Draws a line of [lon, lat, lon, lat, …] onto the path of `ctx`, lifted at the edge of the map and behind the globe. */
  trace(ctx, pts, from = 0, to = pts.length) {
    const wide = this.globe ? Infinity : (this.W * this.k) / 2;
    let on = false, x0 = 0;
    for (let i = from; i < to; i += 2) {
      if (!this.spot(pts[i], pts[i + 1])) { on = false; continue; }
      if (on && Math.abs(this.x - x0) < wide) ctx.lineTo(this.x, this.y); else ctx.moveTo(this.x, this.y);
      on = true; x0 = this.x;
    }
  }
}

/** The land of the world as one path, in the units of the map. */
let landPath = null;
function land() {
  if (!landPath) {
    const md = mapData();
    landPath = new Path2D();
    for (const s of [...Object.values(md.shapes), ...md.background]) landPath.addPath(new Path2D(s.d));
  }
  return landPath;
}

/** The land as rings of points on a ball of radius 1 (x, y, z, x, …), with the land past the edges of the flat map once it has come. */
let ball = null;
function landBall() {
  if (!ball) {
    const md = mapData(), k = md.res || 1;
    const up = (ring) => { const o = new Float32Array((ring.length / 2) * 3); for (let i = 0, n = 0; i < ring.length; i += 2) { const l = ring[i] * RAD, p = ring[i + 1] * RAD; o[n++] = Math.cos(p) * Math.cos(l); o[n++] = Math.cos(p) * Math.sin(l); o[n++] = Math.sin(p); } return o; };
    ball = [...Object.values(md.shapes), ...md.background].flatMap((s) => ringsOf(s.d)).map((r) => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(...unproject(r[i] / k, r[i + 1] / k, md.width, md.height)); return up(o); });
    loadLayer('polar').then((p) => { ball = [...ball, ...[...p.north, ...p.south].map((r) => up(r.flat()))]; ball.done = true; }).catch(() => {});
  }
  return ball;
}
/** Draws the land of the side of the globe that faces us onto the path of `ctx`, in pixels of the lens. */
function traceLand(ctx, lens) {
  const cl = Math.cos(lens.lon0 * RAD), sl = Math.sin(lens.lon0 * RAD), { s0, c0, cx, cy, r } = lens;
  for (const ring of landBall()) {
    let any = false;
    for (let i = 0; i < ring.length && !any; i += 3) any = (ring[i] * cl + ring[i + 1] * sl) * c0 + ring[i + 2] * s0 > 0;
    if (!any) continue;
    for (let i = 0; i < ring.length; i += 3) {
      const f = ring[i] * cl + ring[i + 1] * sl, x = ring[i + 1] * cl - ring[i] * sl, y = ring[i + 2] * c0 - f * s0;
      // what lies behind is brought to just outside the edge
      const k = f * c0 + ring[i + 2] * s0 < 0 ? (r * 1.05) / (Math.hypot(x, y) || 1) : r;
      if (i) ctx.lineTo(cx + x * k, cy - y * k); else ctx.moveTo(cx + x * k, cy - y * k);
    }
    ctx.closePath();
  }
}

/** The land in sight drawn solid on `canvas` (W × H pixels, `m` of them to one of the page), for the maps that colour the sea alone. */
export function landMask(canvas, lens, m, W, H) {
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const f = canvas.getContext('2d');
  f.setTransform(1, 0, 0, 1, 0, 0);
  f.clearRect(0, 0, W, H);
  if (lens.globe) {
    f.setTransform(m, 0, 0, m, -lens.left * m, -lens.top * m);
    f.beginPath();
    traceLand(f, lens);
    f.fill();
  } else {
    const k = (lens.k * m) / (mapData().res || 1);
    f.setTransform(k, 0, 0, k, (lens.ox - lens.left) * m, (lens.oy - lens.top) * m);
    f.fill(land(), 'evenodd');
  }
}
/** The land of the whole world, white on black, by longitude and latitude, on a canvas `w` pixels wide. */
export function landSheet(w) {
  const c = document.createElement('canvas'), k = w / 360;
  c.width = w; c.height = w / 2;
  const f = c.getContext('2d', { willReadFrequently: true });
  f.fillRect(0, 0, w, w / 2);
  f.fillStyle = '#fff';
  for (const ring of landBall()) {
    f.beginPath();
    let last = null, turn = 0;
    for (let i = 0; i < ring.length; i += 3) {
      const lon = Math.atan2(ring[i + 1], ring[i]) / RAD, lat = Math.asin(Math.max(-1, Math.min(1, ring[i + 2]))) / RAD;
      if (last !== null && Math.abs(lat) < 89.9 && Math.abs(lon - last) > 180) turn += lon < last ? 360 : -360;
      if (Math.abs(lat) < 89.9) last = lon;
      const x = (lon + turn + 180) * k, y = (90 - lat) * k;
      if (i) f.lineTo(x, y); else f.moveTo(x, y);
    }
    // round the pole: closed along the edge of the sheet
    if (turn) { const south = ring[2] < 0 ? w / 2 : 0, x0 = (Math.atan2(ring[1], ring[0]) / RAD + 180) * k; f.lineTo((last + turn + 180) * k, south); f.lineTo(x0, south); }
    f.closePath();
    f.fill();
    if (turn) { f.translate(turn > 0 ? -w : w, 0); f.fill(); f.setTransform(1, 0, 0, 1, 0, 0); }
  }
  return c;
}
/** Whether the land around the poles has come: the globe is drawn again then. */
landMask.done = () => !!ball?.done;

/** Whether a place is land, from the land drawn once on a small canvas. */
let landGrid = null;
export function isLand(lon, lat) {
  const md = mapData(), w = 2000, k = w / md.width, hh = Math.round(md.height * k);
  if (!landGrid) {
    const c = document.createElement('canvas');
    c.width = w; c.height = hh;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.scale(k / (md.res || 1), k / (md.res || 1));
    ctx.fill(land(), 'evenodd');
    const px = ctx.getImageData(0, 0, w, hh).data;
    landGrid = new Uint8Array(w * hh);
    for (let i = 0; i < landGrid.length; i++) landGrid[i] = px[i * 4 + 3] > 100 ? 1 : 0;
  }
  const [x, y] = project(((((lon + 180) % 360) + 360) % 360) - 180, lat, md.width, md.height);
  const j = Math.min(hh - 1, Math.max(0, Math.floor(y * k)));
  return landGrid[j * w + Math.min(w - 1, Math.floor(x * k))] === 1;
}

/**
 * Puts a canvas over `map`. `draw(ctx, lens, size)` paints one picture (`size` is 1 on screen, larger in a saved picture: widths and
 * letters are multiplied by it); `step(seconds)` moves things on and says whether the picture changed. It is drawn again only then,
 * or when the map moves. Returns { redraw(), stop(), lens }.
 */
export function stage(map, { draw, step = () => false, rate = 30, free = false }) {
  const canvas = h('canvas.map-stage', { 'aria-hidden': 'true' });
  const svg = map.el.querySelector('.map-svg');
  map.el.append(canvas);
  const ctx = canvas.getContext('2d');
  const lens = new Lens();
  let raf = 0, last = 0, seen = '', dirty = true, over = false;

  /** The lens of what is on screen. */
  function aim(l) {
    const sphere = map.sphere();
    if (sphere) {
      if (canvas.nextElementSibling) map.el.append(canvas); // over the globe, whose canvas may come later
      const r = map.el.getBoundingClientRect();
      return l.round(sphere, r.width, r.height);
    }
    const a = svg.getBoundingClientRect(), b = map.el.getBoundingClientRect();
    return l.flat(map.getView(), a.width, a.height, a.left - b.left, a.top - b.top);
  }
  function paint() {
    const w = map.el.clientWidth, hh = map.el.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hh * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hh);
    ctx.save();
    if (!free || !lens.globe) clip(ctx, lens); // what stands on the ball may rise past its edge
    draw(ctx, lens, 1);
    ctx.restore();
  }
  function tick(now) {
    if (over) return;
    raf = requestAnimationFrame(tick);
    if (document.hidden || now - last < 1000 / rate - 4) return;
    const box = map.el.getBoundingClientRect();
    if (!box.width || box.bottom < 0 || box.top > innerHeight) { last = now; return; }
    aim(lens); // before anything is written to the page, so that its layout is not worked out twice
    const changed = step(Math.min(0.1, (now - last) / 1000));
    last = now;
    if (!changed && !dirty && lens.key === seen) return;
    seen = lens.key;
    dirty = false;
    paint();
  }
  raf = requestAnimationFrame(tick);
  const me = {
    lens,
    redraw() { dirty = true; },
    stop() { over = true; cancelAnimationFrame(raf); canvas.remove(); map.stages.splice(map.stages.indexOf(me) >>> 0, 1); },
    /** The same picture on a canvas `w` pixels wide, covering the flat map or the globe alone. */
    snapshot(w, size) {
      const out = document.createElement('canvas'), l = new Lens(), sphere = map.sphere();
      const r = (sphere ? map.el : svg).getBoundingClientRect(), k = w / r.width;
      out.width = Math.round(w); out.height = Math.round(r.height * k);
      if (sphere) l.round({ ...sphere, r: sphere.r * k }, out.width, out.height); else l.flat(map.getView(), out.width, out.height);
      const c = out.getContext('2d');
      if (!free || !l.globe) clip(c, l);
      draw(c, l, Math.max(1, size));
      return out;
    },
  };
  map.stages.push(me);
  return me;
}

/** Nothing is drawn off the ball, nor past the edges of the flat map. */
function clip(ctx, lens) {
  ctx.beginPath();
  if (lens.globe) ctx.arc(lens.cx, lens.cy, lens.r, 0, 2 * Math.PI);
  else ctx.rect(Math.max(lens.left, lens.ox), Math.max(lens.top, lens.oy), Math.min(lens.w, lens.W * lens.k), Math.min(lens.h, lens.H * lens.k));
  ctx.clip();
}

/**
 * Colours every place on screen by `colour(lon, lat, out)`, which fills out[0..3] (0 to 255) or leaves out[3] at 0. Worked out for squares of
 * `cell` pixels and drawn smoothly. `sea` leaves the land as it is.
 */
export function shader({ cell = 2.5, sea = false } = {}) {
  const small = document.createElement('canvas'), full = document.createElement('canvas'), coast = document.createElement('canvas');
  const out = new Uint8ClampedArray(4);
  let img = null, places = null, held = '', cut = '';
  return (ctx, lens, colour, size = 1) => {
    // on a large screen the squares grow a little, so that it stays quick
    const c = Math.max(cell * size, Math.sqrt((lens.w * lens.h) / (size > 1 ? 500000 : 130000))), w = Math.max(1, Math.ceil(lens.w / c)), hh = Math.max(1, Math.ceil(lens.h / c));
    const key = `${lens.key} ${c}`;
    if (key !== held) {
      // the place of each square stays the same while the map does not move
      held = key;
      if (small.width !== w || small.height !== hh || !img) { small.width = w; small.height = hh; img = small.getContext('2d').createImageData(w, hh); }
      places = new Float32Array(w * hh * 2);
      for (let j = 0, n = 0; j < hh; j++) for (let i = 0; i < w; i++, n += 2) {
        let x = lens.left + (i + 0.5) * c, y = lens.top + (j + 0.5) * c;
        // the squares on the edge of the globe take the colour just inside it, so that the edge stays clean
        if (lens.globe) { const d = Math.hypot(x - lens.cx, y - lens.cy) / lens.r; if (d > 0.998 && d < 1 + (2 * c) / lens.r) { x = lens.cx + ((x - lens.cx) / d) * 0.998; y = lens.cy + ((y - lens.cy) / d) * 0.998; } }
        const on = lens.where(x, y);
        places[n] = on ? lens.lon : NaN;
        places[n + 1] = lens.lat;
      }
    }
    const px = img.data;
    for (let n = 0, p = 0; p < px.length; n += 2, p += 4) {
      out[3] = 0;
      if (places[n] === places[n]) colour(places[n], places[n + 1], out); // false for NaN alone, off the map
      px[p] = out[0]; px[p + 1] = out[1]; px[p + 2] = out[2]; px[p + 3] = out[3];
    }
    small.getContext('2d').putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (!sea) { ctx.drawImage(small, lens.left, lens.top, w * c, hh * c); return; }
    // the land is cut out along its real outline
    const m = ctx.getTransform().a;
    full.width = Math.ceil(lens.w * m); full.height = Math.ceil(lens.h * m);
    const f = full.getContext('2d');
    f.imageSmoothingQuality = 'high';
    f.drawImage(small, 0, 0, w * c * m, hh * c * m);
    f.globalCompositeOperation = 'destination-out';
    const now = `${key} ${m} ${landMask.done()}`;
    if (now !== cut) { cut = now; landMask(coast, lens, m, full.width, full.height); }
    f.drawImage(coast, 0, 0);
    f.globalCompositeOperation = 'source-over';
    ctx.drawImage(full, lens.left, lens.top, lens.w, lens.h);
  };
}

/** Bytes written as text (scripts/python/build_stories.py). */
export function unpack(text, signed = false) {
  const raw = atob(text), out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return signed ? new Int8Array(out.buffer) : out;
}

/**
 * A time line that runs smoothly: { el, tick(seconds) → whether it moved, set(v), value, play(on) }. `pace` is how far it goes in a second;
 * `text(v)` is what it reads; `onChange(v)` is told each new place, `onRest(v)` when the visitor lets go or it stops.
 */
export function playbar({ min = 0, max, step = 1, value = min, pace, text, label, onChange = () => {}, onRest = () => {}, loop = true, start = true }) {
  let at = value, on = start && !calm(), shown = '', lo = min, hi = max, speed = pace, wait = 0, moved = true; // moved: there is something new to draw
  const range = h('input.mv-range', { type: 'range', min: String(lo), max: String(hi), step: String(step), value: String(at), 'aria-label': label });
  const out = yearOut('', '', Array.from({ length: 25 }, (_, i) => text(min + ((max - min) * i) / 24)));
  const button = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', onclick: () => play(!on) });
  const el = h('div.ml-timeline.ml-time', h('div.mv-years.ml-months.mv-run', button, range, out));
  function face() {
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', on ? tr('Pause') : tr('Play'));
    button.innerHTML = icon(on ? 'pause' : 'play');
  }
  function say() {
    moved = true;
    range.value = String(at);
    const t = text(at);
    if (t !== shown) { shown = t; retext(out, t); range.setAttribute('aria-valuetext', t); }
  }
  function play(v) {
    if (v && at >= hi - 1e-9) at = lo;
    on = v;
    face();
    say();
    if (!on) onRest(at);
  }
  range.addEventListener('input', () => { if (on) { on = false; face(); } at = Number(range.value); say(); onChange(at); });
  range.addEventListener('change', () => onRest(at));
  face();
  say();
  return {
    el, play,
    get value() { return at; },
    get on() { return on; },
    set(v) { at = Math.max(lo, Math.min(hi, v)); say(); onChange(at); },
    /** Another span for the same bar (another year, another eclipse). */
    span(a, b, p = speed) { lo = a; hi = b; speed = p; range.min = String(a); range.max = String(b); at = Math.max(lo, Math.min(hi, at)); shown = ''; say(); },
    tick(dt) {
      const was = moved;
      moved = false;
      if (!on) return was;
      if (wait > 0) { wait -= dt; return was; }
      at += speed * dt;
      if (at >= hi) { if (loop) { at = lo; } else { at = hi; play(false); } } else if (loop && at + speed * dt >= hi) wait = 1.2; // a moment at the end before it starts again
      say();
      onChange(at);
      return true;
    },
  };
}

/** A field of arrows read from its file (flow-*.json): at(lon, lat, frame) leaves metres a second in u, v, and says whether there is one. */
export class Field {
  constructor(d) {
    Object.assign(this, { w: d.w, h: d.h, lat0: d.lat0, lon0: d.lon0, step: d.step, unit: d.unit });
    this.frames = d.frames.map((f) => unpack(f, true));
    this.u = 0; this.v = 0;
  }
  at(lon, lat, frame = 0) {
    const { w, h: hh } = this, d = this.frames[frame], n = w * hh;
    const fx = ((((lon - this.lon0) % 360) + 360) % 360) / this.step, fy = Math.max(0, Math.min(hh - 1.001, (this.lat0 - lat) / this.step));
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    let u = 0, v = 0, sum = 0;
    for (let c = 0; c < 4; c++) {
      const k = (j + (c >> 1)) * w + ((i + (c & 1)) % w);
      if (d[k] === -128) continue;
      const q = (c & 1 ? tx : 1 - tx) * (c >> 1 ? ty : 1 - ty);
      u += d[k] * q; v += d[n + k] * q; sum += q;
    }
    if (sum < 0.5) return false;
    this.u = (u / sum) * this.unit; this.v = (v / sum) * this.unit;
    return true;
  }
}
