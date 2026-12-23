// The countries resized by a figure: each keeps its own outline, without the stretching of the flat map, and takes exactly the area its figure asks
// for; then they push one another aside until none lies on another, each staying as near its place as it can.
const RAD = Math.PI / 180;

/** The rings of a path of the map ("M x y l dx dy … z"), as flat lists. */
export function ringsOf(d) {
  const rings = [];
  let ring = null, x = 0, y = 0;
  const to = (nx, ny) => { ring.push(nx, ny); x = nx; y = ny; };
  for (const [, op, rest] of d.matchAll(/([MLlz])([^MLlz]*)/g)) {
    if (op === 'z') { if (ring) [x, y] = ring; continue; }
    const v = rest.match(/-?\d+(?:\.\d+)?/g)?.map(Number) || [];
    let i = 0;
    if (op === 'M') { ring = [v[0], v[1]]; rings.push(ring); x = v[0]; y = v[1]; i = 2; }
    for (; i + 1 < v.length; i += 2) if (op === 'l') to(x + v[i], y + v[i + 1]); else to(v[i], v[i + 1]);
  }
  return rings;
}

/** The area of rings, holes taken away. */
export function areaOf(rings) {
  let sum = 0;
  for (const r of rings) { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; sum += a / 2; }
  return Math.abs(sum);
}

/**
 * The outline of a country as on a map drawn for it alone (Lambert's equal-area projection around its middle): { rings, area, lon, lat }, in
 * kilometres from the middle. `rings` are lists of [lon, lat, …]; parts far away (French Guiana, Hawaii) have no points of their own there: null.
 */
export function trueShape(rings) {
  const len = rings.map((r) => areaOf([r]));
  const main = rings[len.indexOf(Math.max(...len))];
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < main.length; i += 2) { const p = main[i + 1] * RAD, l = main[i] * RAD; a += Math.cos(p) * Math.cos(l); b += Math.cos(p) * Math.sin(l); c += Math.sin(p); }
  const lon0 = Math.atan2(b, a), lat0 = Math.atan2(c, Math.hypot(a, b)), s0 = Math.sin(lat0), c0 = Math.cos(lat0);
  const flat = (r) => {
    const o = new Float64Array(r.length);
    for (let i = 0; i < r.length; i += 2) {
      const l = r[i] * RAD - lon0, p = r[i + 1] * RAD, sp = Math.sin(p), cp = Math.cos(p), k = 6371 * Math.sqrt(2 / Math.max(1e-6, 1 + s0 * sp + c0 * cp * Math.cos(l)));
      o[i] = k * cp * Math.sin(l); o[i + 1] = -k * (c0 * sp - s0 * cp * Math.cos(l));
    }
    return o;
  };
  const all = rings.map(flat), box = boxOf([all[rings.indexOf(main)]]), wide = Math.hypot(box[2] - box[0], box[3] - box[1]);
  const kept = all.map((r) => { const q = boxOf([r]), dx = Math.max(0, q[0] - box[2], box[0] - q[2]), dy = Math.max(0, q[1] - box[3], box[1] - q[3]); return Math.hypot(dx, dy) <= Math.max(120, wide * 0.4) ? r : null; });
  return { rings: kept, area: areaOf(kept.filter(Boolean)), lon: lon0 / RAD, lat: lat0 / RAD };
}
function boxOf(rings) {
  const q = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rings) for (let i = 0; i < r.length; i += 2) { q[0] = Math.min(q[0], r[i]); q[1] = Math.min(q[1], r[i + 1]); q[2] = Math.max(q[2], r[i]); q[3] = Math.max(q[3], r[i + 1]); }
  return q;
}

const AXES = 12, AX = Array.from({ length: AXES }, (_, i) => [Math.cos((i * Math.PI) / AXES), Math.sin((i * Math.PI) / AXES)]);
/** How far a shape reaches along each of twelve directions, both ways: the hull it is kept apart by. */
export function reach(rings) {
  const lo = new Float64Array(AXES).fill(Infinity), hi = new Float64Array(AXES).fill(-Infinity);
  for (const r of rings) if (r) for (let i = 0; i < r.length; i += 2) for (let k = 0; k < AXES; k++) { const v = r[i] * AX[k][0] + r[i + 1] * AX[k][1]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  return { lo, hi };
}

/**
 * Places the shapes `list` ([{ x, y: where it belongs, s: its scale, lo, hi: its reach }]) so that none lies on another, `gap` apart; writes
 * the places in px, py, starting from those there are, and gives back how much two of them still overlap at most.
 */
export function settle(list, { rounds = 500, gap = 2, pull = 0.06, grow = true } = {}) {
  const n = list.length;
  for (const a of list) { a.px ??= a.x; a.py ??= a.y; a.m = Math.max(1e-3, a.s * (a.hi[0] - a.lo[0]) * a.s * (a.hi[AXES / 2] - a.lo[AXES / 2])); }
  let worst = 0;
  for (let round = 0; round < rounds; round++) {
    const home = pull * Math.max(0, 1 - round / (rounds * 0.75)), size = grow ? Math.min(1, 0.25 + (1.25 * round) / rounds) : 1; // they grow into their places, so that neighbours stay neighbours
    worst = 0;
    for (const a of list) { a.px += (a.x - a.px) * home; a.py += (a.y - a.py) * home; }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = list[i], b = list[j], dx = b.px - a.px, dy = b.py - a.py;
      let least = Infinity, way = 0, sign = 1, apart = false;
      for (let k = 0; k < AXES; k++) {
        const d = dx * AX[k][0] + dy * AX[k][1];
        const up = a.hi[k] * a.s * size + gap - (d + b.lo[k] * b.s * size), down = d + b.hi[k] * b.s * size + gap - a.lo[k] * a.s * size; // to move b forwards, or backwards
        if (up <= 0 || down <= 0) { apart = true; break; }
        if (up < least) { least = up; way = k; sign = 1; }
        if (down < least) { least = down; way = k; sign = -1; }
      }
      if (apart) continue;
      if (least > worst) worst = least;
      const move = least * 0.55 * sign, share = a.m / (a.m + b.m);
      b.px += AX[way][0] * move * share * 1.8; b.py += AX[way][1] * move * share * 1.8;
      a.px -= AX[way][0] * move * (1 - share) * 1.8; a.py -= AX[way][1] * move * (1 - share) * 1.8;
    }
    if (worst < 0.2 && size === 1 && home < pull * 0.1) break;
  }
  return worst;
}

/** Turns a place of the Mercator map (`w` wide, its top at `latN`) into one of the Equal Earth map in the same frame, where land starts at its true size. */
export function evenLand(w, h, latN) {
  const R = w / (2 * Math.PI), top = R * Math.log(Math.tan(Math.PI / 4 + (latN * Math.PI) / 360)), M = Math.sqrt(3) / 2, k = w / 5.4132;
  const A = [1.340264, -0.081106, 0.000893, 0.003796];
  const shape = (lat) => { const t = Math.asin(M * Math.sin(lat)), t2 = t * t, t6 = t2 * t2 * t2; return [Math.cos(t) / (M * (A[0] + 3 * A[1] * t2 + t6 * (7 * A[2] + 9 * A[3] * t2))), t * (A[0] + A[1] * t2 + t6 * (A[2] + A[3] * t2))]; };
  const lat = (y) => 2 * Math.atan(Math.exp((top - y) / R)) - Math.PI / 2;
  const middle = (shape(lat(0))[1] + shape(lat(h))[1]) / 2;
  return (x, y) => { const [a, b] = shape(lat(y)); return [w / 2 + ((x / w) * 2 * Math.PI - Math.PI) * a * k, h / 2 - (b - middle) * k]; };
}
