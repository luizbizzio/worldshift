// Tall buildings of OpenStreetMap, added to those of Wikidata on the skyscrapers map.
// The extract is data/curated/osm-skyscrapers.json (ODbL): buildings tagged with a height of 150 m or more.
//   node scripts/data/tall.mjs <overpass answer .json>   writes the extract and merges it into the built layer
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
export const EXTRACT = path.join(ROOT, 'data', 'curated', 'osm-skyscrapers.json');

const km = (a, b) => Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]) * 111;

/** The elements of an Overpass answer ("out tags center") as rows [lon, lat, height, floors, year, name]. */
export function fromOverpass(elements) {
  const rows = [];
  for (const e of elements) {
    const t = e.tags || {}, c = e.center || e;
    const height = Math.round(parseFloat(String(t.height).replace(',', '.')));
    // masts and chimneys are not buildings people use; nothing is taller than 830 m
    if (!(height >= 150 && height <= 830) || t.man_made || /construction|proposed|chimney|mast|silo/.test(t.building || '') || c.lon == null) continue;
    const floors = Number(t['building:levels']);
    const year = Number(/^(1[89]\d\d|20[0-2]\d)/.exec(t.start_date || '')?.[1]) || null;
    // typing mistakes: a height that the number of floors cannot give, or a giant with no floors recorded
    if (floors > 0 ? height / floors < 2.2 || height / floors > 9 : height > 350) continue;
    const name = String(t['name:en'] || t.int_name || t.name || '').slice(0, 120);
    rows.push([Math.round(c.lon * 1e4) / 1e4, Math.round(c.lat * 1e4) / 1e4, height, floors > 0 && floors <= 170 ? Math.round(floors) : null, year, name]);
  }
  // one building drawn twice (an outline and a relation) counts once
  const out = [];
  for (const r of rows.sort((a, b) => b[2] - a[2] || a[0] - b[0] || a[1] - b[1])) if (!out.some((o) => km(o, r) < 0.08 && Math.abs(o[2] - r[2]) < 12)) out.push(r);
  return out;
}

/**
 * `base` is the layer of Wikidata ({cols, rows}); a building of the extract that is already there (close by and about
 * as tall) only fills in what Wikidata lacks, and the others are added. `countryOf(lon, lat)` names their country.
 */
export function mergeTall(base, extract, countryOf) {
  // a height its floors cannot give is a mistake in Wikidata (a 240 m tower recorded as 890 m)
  const rows = base.rows.filter((r) => !(r[2] > 450 && r[3] && r[2] / r[3] > 10)).map((r) => [...r]);
  const taken = new Set();
  const added = [];
  for (const [lon, lat, height, floors, year, name] of extract) {
    let best = -1, near = Infinity;
    rows.forEach((r, i) => {
      if (taken.has(i)) return;
      const d = km([lon, lat], r);
      // Wikidata may give the height with the spire and a point a block away
      if (d < near && (d < 0.06 || (d < 0.3 && Math.abs(r[2] - height) <= Math.max(25, height * 0.12)) || (d < 1 && name && r[5].toLowerCase() === name.toLowerCase()))) { best = i; near = d; }
    });
    if (best >= 0) {
      taken.add(best);
      const r = rows[best];
      r[3] ||= floors; r[4] ||= year; r[5] ||= name;
    // the few buildings above 450 m are all in Wikidata: one only OpenStreetMap has is a mistake
    } else if (height <= 450) added.push([lon, lat, height, floors, year, name, countryOf(lon, lat), null]);
  }
  return { cols: base.cols, rows: [...rows, ...added].sort((a, b) => a[2] - b[2] || String(a[5]).localeCompare(String(b[5])) || a[0] - b[0]) };
}

/** A function from a point to the ISO code of the country it is in ('' at sea), from Natural Earth. */
export function countryFinder() {
  const shapes = read(path.join(ROOT, 'data', 'raw', 'naturalearth', 'ne_10m_admin_0_countries.geojson')).features.flatMap((f) => {
    const id = [f.properties.ISO_A2_EH, f.properties.ISO_A2].find((c) => /^[A-Z]{2}$/.test(c));
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    return id ? polys.map((rings) => {
      const xs = rings[0].map((p) => p[0]), ys = rings[0].map((p) => p[1]);
      return { id, rings, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    }) : [];
  });
  const inside = (x, y, ring) => {
    let on = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x1, y1] = ring[i], [x2, y2] = ring[j];
      if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) on = !on;
    }
    return on;
  };
  const find = (x, y) => shapes.find((s) => x >= s.box[0] && x <= s.box[2] && y >= s.box[1] && y <= s.box[3] && s.rings.reduce((on, r) => on !== inside(x, y, r), false))?.id;
  // a tower on reclaimed land may fall just outside the drawn coast: look a little around it
  return (x, y) => find(x, y) || [[0.02, 0], [-0.02, 0], [0, 0.02], [0, -0.02], [0.05, 0.05], [-0.05, -0.05]].map(([dx, dy]) => find(x + dx, y + dy)).find(Boolean) || '';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const extract = fromOverpass(read(process.argv[2]).elements);
  fs.writeFileSync(EXTRACT, `${JSON.stringify(extract)}\n`);
  const layer = path.join(ROOT, 'data', 'processed', 'layers', 'skyscrapers.json');
  const base = read(layer);
  const merged = mergeTall(base, extract, countryFinder());
  fs.writeFileSync(layer, JSON.stringify(merged));
  const by = {};
  for (const r of merged.rows) by[r[6]] = (by[r[6]] || 0) + 1;
  console.log(`OpenStreetMap ${extract.length}, Wikidata ${base.rows.length}, together ${merged.rows.length}; unnamed ${merged.rows.filter((r) => !r[5]).length}; no country ${by[''] || 0}`);
  console.log(['BR', 'CN', 'US', 'AE', 'IN', 'AR'].map((c) => `${c} ${by[c] || 0}`).join(', '));
}
