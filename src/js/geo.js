// Geometry helpers: country outlines (true shape, orthographic view) and the projections used
// by the true-size tool. Outlines come from scripts/data/geo.mjs (map.json → outlines).
import { mapData } from './data.js';
import { tr } from './i18n.js';
// not imported from ui.js: that module needs the browser's document, and this one is also used by the tests
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const RAD = Math.PI / 180;

/** Parses "Mx yl dx dy dx dy…z" paths (absolute start, relative steps) into rings. */
export function decodePath(d) {
  const rings = [];
  for (const part of d.split('M').filter(Boolean)) {
    const [start, rest = ''] = part.replace(/z$/i, '').split('l');
    const [x0, y0] = start.trim().split(/[ ,]+|(?=-)/).map(Number);
    const nums = (rest.match(/-?\d*\.?\d+(?:e-?\d+)?/g) || []).map(Number);
    const ring = [[x0, y0]];
    let x = x0, y = y0;
    for (let i = 0; i + 1 < nums.length; i += 2) { x += nums[i]; y += nums[i + 1]; ring.push([x, y]); }
    rings.push(ring);
  }
  return rings;
}

export const outlineOf = (id) => mapData().outlines?.[id] || null;

/** An outline turned back into [lon, lat] rings (inverse orthographic projection). */
export function outlineLonLat(id) {
  const o = outlineOf(id);
  if (!o) return null;
  const [lon0, lat0, minX, maxY, S] = o.o;
  const sp0 = Math.sin(lat0 * RAD), cp0 = Math.cos(lat0 * RAD);
  return decodePath(o.d).map((ring) => ring.map(([X, Y]) => {
    const x = X / S + minX, y = maxY - Y / S;
    const rho = Math.hypot(x, y);
    if (rho < 1e-12) return [lon0, lat0];
    const c = Math.asin(Math.min(1, rho));
    const lat = Math.asin(Math.cos(c) * sp0 + (y * Math.sin(c) * cp0) / rho) / RAD;
    const lon = lon0 + Math.atan2(x * Math.sin(c), rho * cp0 * Math.cos(c) - y * sp0 * Math.sin(c)) / RAD;
    return [lon, lat];
  }));
}

// ── Sphere rotation (moves a shape across the globe without changing its true shape) ──
const toVec = ([lon, lat]) => { const l = lon * RAD, p = lat * RAD; return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)]; };
const toLL = ([x, y, z]) => [Math.atan2(y, x) / RAD, Math.asin(Math.max(-1, Math.min(1, z))) / RAD];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Rotates [lon, lat] rings so that `from` moves to `to` (along the great circle between them). */
export function moveOnSphere(rings, from, to) {
  const a = toVec(from), b = toVec(to);
  let k = cross(a, b);
  const s = Math.hypot(...k), c = dot(a, b);
  if (s < 1e-12) return rings;
  k = k.map((v) => v / s);
  const rot = (v) => { // Rodrigues' rotation formula
    const kxv = cross(k, v), kv = dot(k, v);
    return [0, 1, 2].map((i) => v[i] * c + kxv[i] * s + k[i] * kv * (1 - c));
  };
  return rings.map((r) => r.map((p) => toLL(rot(toVec(p)))));
}

// ── Web Mercator (the projection of most online maps, which inflates high latitudes) ──
export const MERC_LAT = 82;
export function mercator([lon, lat], W) {
  const p = Math.max(-MERC_LAT, Math.min(MERC_LAT, lat)) * RAD;
  return [((lon + 180) / 360) * W, W / 2 - (W / (2 * Math.PI)) * Math.log(Math.tan(Math.PI / 4 + p / 2))];
}
export function inverseMercator([x, y], W) {
  return [(x / W) * 360 - 180, (2 * Math.atan(Math.exp(((W / 2 - y) * 2 * Math.PI) / W)) - Math.PI / 2) / RAD];
}

// ── Inverse Equal Earth (to redraw the world map in Mercator) ──
const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, M = Math.sqrt(3) / 2;
export function inverseEqualEarth(px, py, W, H) {
  const XMAX = 2.7066297319215575;
  const scale = W / 2 / XMAX;
  const x = (px - W / 2) / scale, y = (H / 2 - py) / scale;
  let t = y / A1;
  for (let i = 0; i < 12; i++) {
    const t2 = t * t, t6 = t2 * t2 * t2;
    const fy = t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)) - y;
    const fpy = A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2);
    const dt = fy / fpy;
    t -= dt;
    if (Math.abs(dt) < 1e-9) break;
  }
  const t2 = t * t, t6 = t2 * t2 * t2;
  const lon = (M * x * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))) / Math.cos(t);
  return [lon / RAD, Math.asin(Math.sin(t) / M) / RAD];
}

/**
 * Rings → SVG path data (absolute, rounded) on a map `W` wide. A ring that crosses the edge of the
 * map is followed past it and drawn again one world to the side, so both pieces are cut by the
 * edge itself; a ring around a pole is closed along that side of the map.
 */
export function ringsToPath(rings, project, W) {
  let d = '';
  for (const r of rings) {
    const pts = [];
    for (const p of r) {
      let [x, y] = project(p);
      const last = pts[pts.length - 1];
      if (W && last) { while (x - last[0] > W / 2) x -= W; while (x - last[0] < -W / 2) x += W; }
      pts.push([x, y]);
    }
    if (!pts.length) continue;
    const first = pts[0], end = pts[pts.length - 1];
    if (W && Math.abs(end[0] - first[0]) > W / 2) {
      const north = r.reduce((s, p) => s + p[1], 0) > 0;
      const edge = project([0, north ? 90 : -90])[1];
      pts.push([end[0], edge], [first[0], edge]);
    }
    const xs = pts.map((p) => p[0]);
    const shifts = [0];
    if (W && Math.min(...xs) < 0) shifts.push(W);
    if (W && Math.max(...xs) > W) shifts.push(-W);
    for (const s of shifts) d += `M${pts.map(([x, y]) => `${(x + s).toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
  }
  return d;
}

/** The country's true outline as an <svg> string (for infoboxes, quiz cards, thumbnails). */
export function shapeSVG(id, { cls = 'shape', pad = 24 } = {}) {
  const o = outlineOf(id);
  if (!o) return '';
  const vb = `${-pad} ${-pad} ${o.w + pad * 2} ${o.h + pad * 2}`;
  return `<svg class="${cls}" viewBox="${vb}" role="img" aria-label="${esc(tr('Outline of the country'))}" preserveAspectRatio="xMidYMid meet"><path d="${o.d}" fill-rule="evenodd"/></svg>`;
}

/** Position of a [lon, lat] point inside a country's outline box (null when on the far side). */
export function outlinePoint(id, lon, lat) {
  const o = outlineOf(id);
  if (!o) return null;
  const [lon0, lat0, minX, maxY, S] = o.o;
  const dl = (lon - lon0) * RAD, p = lat * RAD, p0 = lat0 * RAD;
  if (Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(dl) < 0) return null;
  const x = Math.cos(p) * Math.sin(dl), y = Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(dl);
  return [(x - minX) * S, (maxY - y) * S];
}

/** Kilometres per outline unit (for scale bars). */
export const kmPerUnit = (id) => { const o = outlineOf(id); return o ? 6371 / o.o[4] : null; };

/** A round scale-bar length (km) about a quarter of `widthKm`. */
export function niceKm(widthKm) {
  const target = widthKm / 4;
  const p = 10 ** Math.floor(Math.log10(target));
  return [1, 2, 5, 10].map((m) => m * p).reduce((best, v) => (Math.abs(v - target) < Math.abs(best - target) ? v : best));
}
