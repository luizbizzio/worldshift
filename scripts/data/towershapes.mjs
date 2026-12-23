// The true outlines of the tall buildings of the skyscrapers map, from the 3D buildings of OpenStreetMap (ODbL) in the vector tiles of OpenFreeMap:
// how wide each one is and, where its mappers drew its parts with their heights, its silhouette seen from its broadest side.
//   node scripts/data/towershapes.mjs --find  first looks for buildings of 150 m or more around the known ones, and adds them to the layer and to
//                                             data/curated/osm-skyscrapers.json with their names and heights from the API of OpenStreetMap
//   node scripts/data/towershapes.mjs        fetches the tiles that are missing (data/raw/towertiles) and writes data/processed/layers/towershapes.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromOverpass, mergeTall, countryFinder, EXTRACT } from './tall.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RAW = path.join(ROOT, 'data', 'raw', 'towertiles'), LAYERS = path.join(ROOT, 'data', 'processed', 'layers');
const Z = 14, N = 2 ** Z;
const tileX = (lon) => ((lon + 180) / 360) * N, tileY = (lat) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N;

/** The features of the layer `name` of a vector tile (Mapbox Vector Tile 2): [{ rings: [[x, y, …]], tags }], and its extent. */
export function layerOf(buf, name) {
  let p = 0;
  const varint = () => { let v = 0, k = 1; for (;;) { const b = buf[p++]; v += (b & 127) * k; if (b < 128) return v; k *= 128; } };
  const skip = (wire) => { if (wire === 0) varint(); else if (wire === 1) p += 8; else if (wire === 2) { const n = varint(); p += n; } else p += 4; };
  const message = (end, on) => { while (p < end) { const key = varint(), wire = key & 7, field = Math.floor(key / 8); if (!on(field, wire)) skip(wire); } };
  const text = (n) => { const t = buf.toString('utf8', p, p + n); p += n; return t; };
  let found = null;
  message(buf.length, (field) => {
    if (field !== 3) return false;
    const end = varint() + p, start = p;
    let called = '';
    message(end, (f) => { if (f !== 1) return false; called = text(varint()); return true; });
    if (called === name) {
      p = start;
      const keys = [], values = [], raw = [];
      let extent = 4096;
      message(end, (f) => {
        if (f === 3) { keys.push(text(varint())); return true; }
        if (f === 4) {
          const stop = varint() + p;
          let v = null;
          message(stop, (g) => {
            if (g === 1) v = text(varint()); else if (g === 2) { v = buf.readFloatLE(p); p += 4; } else if (g === 3) { v = buf.readDoubleLE(p); p += 8; } else if (g === 6) { const z = varint(); v = z % 2 ? -(z + 1) / 2 : z / 2; } else if (g === 4 || g === 5 || g === 7) v = varint(); else return false;
            return true;
          });
          values.push(v);
          return true;
        }
        if (f === 5) { extent = varint(); return true; }
        if (f !== 2) return false;
        const stop = varint() + p, one = { id: 0, tags: [], shape: [] };
        message(stop, (g) => {
          if (g === 1) { one.id = varint(); return true; }
          if (g !== 2 && g !== 4) return false;
          const last = varint() + p, into = g === 2 ? one.tags : one.shape;
          while (p < last) into.push(varint());
          return true;
        });
        raw.push(one);
        return true;
      });
      const zig = (v) => (v % 2 ? -(v + 1) / 2 : v / 2);
      found = { extent, features: raw.map(({ id, tags, shape }) => {
        const t = {}, rings = [];
        for (let i = 0; i < tags.length; i += 2) t[keys[tags[i]]] = values[tags[i + 1]];
        let x = 0, y = 0, ring = null;
        for (let i = 0; i < shape.length;) {
          const op = shape[i] & 7, n = shape[i++] >> 3;
          if (op === 7) continue;
          for (let k = 0; k < n; k++) { x += zig(shape[i++]); y += zig(shape[i++]); if (op === 1) { ring = [x, y]; rings.push(ring); } else ring.push(x, y); }
        }
        return { id, rings, tags: t };
      }) };
    }
    p = end;
    return true;
  });
  return found;
}

const inside = (x, y, r) => { let on = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) on = !on; return on; };
const middle = (r) => { let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; } return [(x * 2) / r.length, (y * 2) / r.length]; };
const across = (r, c, s) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < r.length; i += 2) { const v = r[i] * c + r[i + 1] * s; if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; };
const areaOf = (r) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a / 2); };
/** The direction, as [cosine, sine], along which a ring is longest once it is boxed as tightly as can be: its broad side. */
function broad(r) {
  let best = Infinity, way = [1, 0];
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const dx = r[i] - r[j], dy = r[i + 1] - r[j + 1], n = Math.hypot(dx, dy);
    if (n < 3) continue;
    const a = across(r, dx / n, dy / n), b = across(r, -dy / n, dx / n), w = a[1] - a[0], h = b[1] - b[0];
    if (w * h < best) { best = w * h; way = w >= h ? [dx / n, dy / n] : [-dy / n, dx / n]; }
  }
  return way;
}

/** The outline of boxes [[from, to, bottom, top]] put together, as SVG path data with heights going up as negative numbers. */
export function outline(boxes) {
  const xs = [...new Set(boxes.flatMap((b) => [b[0], b[1]]))].sort((a, b) => a - b), ys = [...new Set(boxes.flatMap((b) => [b[2], b[3]]))].sort((a, b) => a - b), w = xs.length + 1;
  const on = new Set();
  for (const [a, b, c, d] of boxes) for (let j = ys.indexOf(c); ys[j] < d; j++) for (let i = xs.indexOf(a); xs[i] < b; i++) on.add(j * w + i);
  // the sides between a cell that is filled and one that is not, walked with the filled one on the left
  const next = new Map(), put = (a, b) => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
  for (const q of on) {
    const i = q % w, j = (q - i) / w;
    const has = (x, y) => x >= 0 && y >= 0 && on.has(y * w + x);
    if (!has(i, j - 1)) put(j * w + i, j * w + i + 1);
    if (!has(i + 1, j)) put(j * w + i + 1, (j + 1) * w + i + 1);
    if (!has(i, j + 1)) put((j + 1) * w + i + 1, (j + 1) * w + i);
    if (!has(i - 1, j)) put((j + 1) * w + i, j * w + i);
  }
  let d = '';
  while (next.size) {
    const first = next.keys().next().value, walk = [];
    let at = first;
    do { walk.push(at); const l = next.get(at), to = l.pop(); if (!l.length) next.delete(at); at = to; } while (at !== first && next.has(at));
    const pts = walk.map((q) => [xs[q % w], -ys[(q - (q % w)) / w]]);
    const kept = pts.filter((p, i) => { const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length]; return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1])); });
    let [x] = kept[0];
    d += `M${kept[0].join(' ')}`;
    for (const [X, Y] of kept.slice(1)) { d += X === x ? `V${Y}` : `H${X}`; x = X; }
    d += 'Z';
  }
  return d;
}

/** The outline of the building at `at` (metres from a corner) of about `height` metres among `list` ([{ ring, top, foot, whole }]): { w, h, d } or null. */
export function shapeAt(list, at, height) {
  const half = (v) => Math.round(v * 2) / 2;
  const near = list.filter((f) => { const [a, b] = across(f.ring, 1, 0), [c, e] = across(f.ring, 0, 1); return a < at[0] + 90 && b > at[0] - 90 && c < at[1] + 90 && e > at[1] - 90; });
  const fits = (f) => f.top > height * 0.72 && f.top < height * 1.2;
  const far = (f) => { if (inside(at[0], at[1], f.ring)) return 0; let d = Infinity; const r = f.ring; for (let i = 0; i < r.length; i += 2) d = Math.min(d, Math.hypot(r[i] - at[0], r[i + 1] - at[1])); return d; };
  // the tall thing nearest to the point is the tower, or a part of it
  const tall = near.filter(fits).map((f) => [far(f), f]).sort((a, b) => a[0] - b[0] || areaOf(b[1].ring) - areaOf(a[1].ring))[0];
  const under = near.filter((f) => f.foot < 3 && inside(at[0], at[1], f.ring)).sort((a, b) => areaOf(a.ring) - areaOf(b.ring))[0];
  const seed = tall && tall[0] < 80 ? tall[1] : null;
  if (!seed) return under && wide(under) ? { ...wide(under), only: true } : null;
  const heart = middle(seed.ring);
  // what stands on the same ground: the outline that holds the tall part, where there is one no larger than a block
  const block = near.filter((f) => f !== seed && areaOf(f.ring) > areaOf(seed.ring) * 1.02 && areaOf(f.ring) < 14000 && inside(heart[0], heart[1], f.ring)).sort((a, b) => areaOf(b.ring) - areaOf(a.ring))[0] || seed;
  const all = near.filter((f) => { const m = middle(f.ring); return f === seed || f === block || inside(m[0], m[1], block.ring); });
  const parts = all.filter((f) => !f.whole && f.top - f.foot > 0.5), [c, s] = broad(seed === block ? seed.ring : block.ring);
  const [lo, hi] = across(seed.ring, c, s), mid = (lo + hi) / 2, k = height / Math.max(...parts.map((f) => f.top), 1);
  if (parts.length < 2) return wide(seed);
  const boxes = parts.map((f) => { const [a, b] = across(f.ring, c, s); return [half(a - mid), half(b - mid), Math.round(f.foot * k), Math.round(f.top * k)]; }).filter((b) => b[1] > b[0] && b[3] > b[2]);
  const w = half(hi - lo), from = Math.min(...boxes.map((b) => b[0])), to = Math.max(...boxes.map((b) => b[1]));
  if (w < 8) return null; // a mast
  if (new Set(boxes.map((b) => b[3])).size < 2 || to - from > 170 || !boxes.some((b) => b[2] === 0)) return wide(seed);
  const d = outline(boxes);
  return d.length > 900 ? wide(seed) : { w, d, from, to };
  function wide(f) { const [cc, ss] = broad(f.ring), [a, b] = across(f.ring, cc, ss), v = half(b - a); return v >= 8 && v <= 160 ? { w: v } : null; }
}

async function tile(x, y, url) {
  const f = path.join(RAW, `${x}-${y}.pbf`);
  if (fs.existsSync(f)) return fs.readFileSync(f);
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url.replace('{z}', Z).replace('{x}', x).replace('{y}', y), { headers: { 'User-Agent': 'WorldShift-data-pipeline/1.0' }, signal: AbortSignal.timeout(20000) });
      if (r.status === 404 || r.status === 204) { fs.writeFileSync(f, ''); return Buffer.alloc(0); }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      fs.writeFileSync(f, buf);
      return buf;
    } catch (err) { if (i === 3) throw err; await new Promise((r) => setTimeout(r, 800 * 2 ** i)); }
  }
  return null;
}

/** The buildings of 150 m or more in the tiles around those already known, as elements like those of Overpass. */
export async function find({ log = console.log } = {}) {
  const { rows } = JSON.parse(fs.readFileSync(path.join(LAYERS, 'skyscrapers.json'), 'utf8')), tiles = new Set(), ids = new Map();
  fs.mkdirSync(RAW, { recursive: true });
  const [url] = (await (await fetch('https://tiles.openfreemap.org/planet')).json()).tiles;
  for (const r of rows) { const x = Math.floor(tileX(r[0])), y = Math.floor(tileY(r[1])); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) tiles.add(`${x + a} ${y + b}`); }
  const list = [...tiles];
  let done = 0;
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (list.length) {
      const [x, y] = list.pop().split(' ').map(Number), buf = await tile(x, y, url), layer = buf.length ? layerOf(buf, 'building') : null;
      if (++done % 1000 === 0) log(`${done} of ${tiles.size} tiles`);
      for (const f of layer?.features || []) {
        if (!(f.tags.render_height >= 150) || !f.id) continue;
        const [mx, my] = middle(f.rings[0]), Y = Math.PI * (1 - (2 * (y + my / layer.extent)) / N);
        ids.set(f.id, { lon: ((x + mx / layer.extent) / N) * 360 - 180, lat: (Math.atan(Math.sinh(Y)) * 180) / Math.PI });
      }
    }
  }));
  // the number of a feature is that of OpenStreetMap times ten, and its kind: 2 a way, 3 a relation
  const out = [];
  for (const [kind, end] of [['ways', 2], ['relations', 3]]) {
    const wanted = [...ids].filter(([id]) => id % 10 === end).map(([id, at]) => [Math.floor(id / 10), at]), at = new Map(wanted);
    log(`${wanted.length} ${kind} to ask for`);
    for (let i = 0; i < wanted.length; i += 400) {
      const r = await fetch(`https://api.openstreetmap.org/api/0.6/${kind}.json?${kind}=${wanted.slice(i, i + 400).map(([id]) => id).join(',')}`, { headers: { 'User-Agent': 'WorldShift-data-pipeline/1.0' } });
      if (!r.ok) { log(`${kind} ${i}: HTTP ${r.status}`); continue; }
      for (const e of (await r.json()).elements) if (e.tags?.building) out.push({ tags: e.tags, center: at.get(e.id) });
    }
  }
  return out;
}

export async function build({ log = console.log } = {}) {
  const { rows } = JSON.parse(fs.readFileSync(path.join(LAYERS, 'skyscrapers.json'), 'utf8'));
  fs.mkdirSync(RAW, { recursive: true });
  const [url] = (await (await fetch('https://tiles.openfreemap.org/planet')).json()).tiles;
  // the buildings by the tiles they and their surroundings lie in
  const jobs = new Map();
  rows.forEach((r, i) => { const x = Math.floor(tileX(r[0])), y = Math.floor(tileY(r[1])), k = `${x} ${y}`; if (!jobs.has(k)) jobs.set(k, []); jobs.get(k).push(i); });
  const list = [...jobs], out = {};
  let done = 0, drawn = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (list.length) {
      const [key, those] = list.pop(), [x, y] = key.split(' ').map(Number);
      const buf = await tile(x, y, url), layer = buf.length ? layerOf(buf, 'building') : null;
      done++;
      if (done % 200 === 0) log(`${done} of ${jobs.size} tiles`);
      if (!layer) continue;
      const m = (40075016.7 * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / N))))) / N / layer.extent; // metres of a unit
      const features = layer.features.flatMap((f) => f.rings.filter((r) => r.length >= 6).map((r) => ({ ring: r.map((v) => v * m), top: Number(f.tags.render_height) || 0, foot: Number(f.tags.render_min_height) || 0, whole: !!f.tags.hide_3d })));
      for (const i of those) {
        const r = rows[i], s = shapeAt(features, [(tileX(r[0]) - x) * layer.extent * m, (tileY(r[1]) - y) * layer.extent * m], r[2]);
        if (s) { out[`${r[0]} ${r[1]} ${r[2]}`] = s.d ? [s.w, s.d] : s.only ? [s.w, 0] : [s.w]; if (s.d) drawn++; } // 0: a building of another height, or of none, is mapped there
      }
    }
  }));
  const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
  fs.writeFileSync(path.join(LAYERS, 'towershapes.json'), JSON.stringify(sorted));
  log(`${rows.length} buildings, ${Object.keys(out).length} measured, ${drawn} drawn from their parts`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--find')) {
    const layer = path.join(LAYERS, 'skyscrapers.json'), base = JSON.parse(fs.readFileSync(layer, 'utf8')), old = JSON.parse(fs.readFileSync(EXTRACT, 'utf8'));
    const got = fromOverpass(await find()), near = (a, b) => Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]) * 111 < 0.06;
    const fresh = got.filter((r) => !old.some((o) => near(o, r)));
    fs.writeFileSync(EXTRACT, `${JSON.stringify([...old, ...fresh].sort((a, b) => b[2] - a[2] || a[0] - b[0] || a[1] - b[1]))}\n`);
    const all = mergeTall(base, fresh, countryFinder());
    fs.writeFileSync(layer, JSON.stringify(all));
    console.log(`${got.length} found, ${fresh.length} not in the extract, the layer goes from ${base.rows.length} to ${all.rows.length}`);
  }
  await build();
}
