// States and civilizations since 3400 BCE (Cliopatria, Seshat project, CC BY 4.0): outlines
// simplified for a map of the world and cut into files by period; a flag only where Wikidata
// dates it to the year shown (see fetch.mjs histflags).
import fs from 'node:fs';
import path from 'node:path';
import { RAW, readJSON, writeJSON, log } from '../lib/util.mjs';
import { openZip } from '../lib/zip.mjs';

/** First year of each file; the last one ends with the data. */
export const ERAS = [-3400, -800, 1, 600, 1000, 1300, 1500, 1650, 1750, 1825, 1880, 1920, 1946, 1992];
const UNIT = 20; // coordinates are kept in twentieths of a degree
const TOLERANCE = 0.14; // degrees
const SMALL = 0.08; // square degrees under which an island or exclave is left out

/** Douglas–Peucker, without recursion. */
function simplify(points, tolerance) {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [x1, y1] = points[a], [x2, y2] = points[b], dx = x2 - x1, dy = y2 - y1, len = dx * dx + dy * dy;
    let far = 0, best = tolerance * tolerance;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = points[i];
      const t = len ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len)) : 0;
      const d = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2;
      if (d > best) { best = d; far = i; }
    }
    if (far) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return points.filter((_, i) => keep[i]);
}
const area = (ring) => Math.abs(ring.reduce((s, [x, y], i) => { const [a, b] = ring[(i + 1) % ring.length]; return s + x * b - a * y; }, 0) / 2);

/** Rings as steps from the point before, in the unit above; and a point inside the largest one. */
function outline(geometry) {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const sized = polys.map((p) => ({ p, a: area(p[0]) })).sort((x, y) => y.a - x.a);
  const rings = [];
  sized.forEach(({ p, a }, k) => {
    if (k && a < SMALL) return;
    p.forEach((ring, r) => {
      if (r && area(ring) < SMALL * 4) return;
      const kept = [];
      let px = 0, py = 0;
      for (const [x, y] of simplify(ring, k || a > SMALL ? TOLERANCE : TOLERANCE / 4)) {
        const ix = Math.round(x * UNIT), iy = Math.round(y * UNIT);
        if (kept.length && ix === px && iy === py) continue;
        kept.push(ix - px, iy - py);
        px = ix; py = iy;
      }
      if (kept.length >= 6) rings.push(kept);
    });
  });
  return { rings, at: inside(sized[0].p) };
}
/** The middle of the widest stretch of a polygon along its middle latitude. */
function inside(poly) {
  const ys = poly[0].map((p) => p[1]), y = (Math.min(...ys) + Math.max(...ys)) / 2 + 1e-6;
  const cuts = poly.flatMap((ring) => ring.flatMap(([x1, y1], i) => { const [x2, y2] = ring[(i + 1) % ring.length]; return (y1 > y) !== (y2 > y) ? [x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)] : []; })).sort((a, b) => a - b);
  let best = [poly[0][0][0], y], wide = -1;
  for (let i = 0; i + 1 < cuts.length; i += 2) if (cuts[i + 1] - cuts[i] > wide) { wide = cuts[i + 1] - cuts[i]; best = [(cuts[i] + cuts[i + 1]) / 2, y]; }
  return [Math.round(best[0] * 10) / 10, Math.round(best[1] * 10) / 10];
}

/** Flags of the polities: { qid: [[file, first year or null, last year or null]] }, kept files only. */
function flagsByItem() {
  const f = path.join(RAW, 'histflags', 'flags.json');
  return fs.existsSync(f) ? readJSON(f) : {};
}

/** history/index.json and one file per era. Returns how many records and flags there are. */
export function buildHistory(dst) {
  const zip = openZip(path.join(RAW, 'cliopatria', 'cliopatria.geojson.zip'));
  const features = JSON.parse(zip.read('cliopatria.geojson').toString('utf8')).features;
  const flags = flagsByItem();
  // names in brackets are groupings drawn over their own members
  const records = features.filter((f) => f.properties.Type === 'POLITY' && !f.properties.Name.startsWith('('));
  records.sort((a, b) => a.properties.FromYear - b.properties.FromYear || a.properties.Name.localeCompare(b.properties.Name));
  const last = Math.max(...records.map((f) => f.properties.ToYear));
  const done = new Map();
  const shape = (f) => { if (!done.has(f)) done.set(f, outline(f.geometry)); return done.get(f); };
  const used = new Set();
  // one state is a name with its Wikidata item: several share a name (the Chinese states Wei and Yan)
  const key = (p) => `${p.Name}|${p.Wikidata}`;
  const span = new Map();
  for (const f of records) {
    const p = f.properties, s = span.get(key(p));
    if (s) { s[0] = Math.min(s[0], p.FromYear); s[1] = Math.max(s[1], p.ToYear); } else span.set(key(p), [p.FromYear, p.ToYear]);
  }
  const textFile = path.join(RAW, 'histtexts', 'texts.json');
  const texts = fs.existsSync(textFile) ? readJSON(textFile) : {};
  const about = {};
  fs.mkdirSync(dst, { recursive: true });
  ERAS.forEach((from, k) => {
    const to = k + 1 < ERAS.length ? ERAS[k + 1] - 1 : last;
    const names = [], index = new Map(), rows = [];
    for (const f of records) {
      const p = f.properties;
      if (p.FromYear > to || p.ToYear < from) continue;
      if (!index.has(key(p))) {
        const own = flags[p.Wikidata] || [];
        own.forEach(([file]) => used.add(file));
        index.set(key(p), names.length);
        names.push([p.Name, p.Wikipedia || '', own, ...span.get(key(p))]);
        if (texts[p.Wikipedia]) about[p.Wikipedia] = texts[p.Wikipedia];
      }
      const s = shape(f);
      if (s.rings.length) rows.push([index.get(key(p)), p.FromYear, p.ToYear, Math.round(p.Area), s.at, s.rings]);
    }
    writeJSON(path.join(dst, `history-${k}.json`), { from, to, unit: UNIT, names, rows }, false);
  });
  writeJSON(path.join(dst, 'history.json'), { eras: ERAS, first: ERAS[0], last }, false);
  writeJSON(path.join(dst, 'history-about.json'), about, false);
  const src = path.join(RAW, 'histflags', 'png');
  for (const file of used) fs.copyFileSync(path.join(src, file), path.join(dst, file));
  log(`history: ${records.length} outlines of ${span.size} states, ${used.size} flags, ${Object.keys(about).length} texts`);
}
