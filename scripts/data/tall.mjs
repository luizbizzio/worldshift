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

// what is no building, or not one that stands
const NOT_A_TOWER = /television|observation|transmitter|mast|communication|lattice|hyperboloid|proposed|unfinished|abandoned|project|construction|destroyed|housing estate|city block|mosque|clock tower/i;
/**
 * The tall buildings Wikidata files under a plainer kind than skyscraper (raw/places/tallbuildings.json), as rows like those of fromOverpass() with
 * the country at the end: only those that are finished, by their year or because Wikidata has them in use.
 */
export function plainer(bindings, known = new Set()) {
  const by = new Map(), now = new Date().getUTCFullYear(), val = (b, k) => b[k]?.value ?? null, year = (v) => (v ? Number(v.slice(0, 4)) : null);
  for (const b of bindings) { const id = val(b, 's'); if (!by.has(id)) by.set(id, []); by.get(id).push(b); }
  const out = [];
  for (const [id, list] of by) {
    const [b] = list, name = val(b, 'sLabel'), at = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(val(b, 'coord') || '');
    if (known.has(id) || !at || !name || /^Q\d+$/.test(name) || list.some((x) => x.gone || NOT_A_TOWER.test(val(x, 'tLabel') || '')) || /cable tower/i.test(name)) continue;
    const state = val(b, 'st')?.split('/').pop(), opened = list.map((x) => year(val(x, 'open'))).filter(Boolean), begun = list.map((x) => year(val(x, 'inc'))).filter(Boolean);
    const when = opened.length ? Math.min(...opened) : begun.length ? Math.min(...begun) : null;
    if ((state && state !== 'Q55654238') || (when ? when > now : !state)) continue; // Q55654238: in use
    const height = Math.round(Math.max(...list.map((x) => Number(val(x, 'h'))))), floors = Math.round(Math.max(...list.map((x) => Number(val(x, 'fl')) || 0)));
    if (floors < 20 || height / floors < 2.2 || height / floors > 9) continue;
    out.push([Number(Number(at[1]).toFixed(4)), Number(Number(at[2]).toFixed(4)), height, floors, when, name, val(b, 'iso')]);
  }
  return out.sort((a, b) => b[2] - a[2]);
}

// Projects that were given up or are not standing yet, which Wikidata records with the height they were meant to have,
// and three records that are not towers of that height.
const NOT_BUILT = new Set(['Phuong Trach Tower', 'Burj Azizi', 'American Commerce Center', '80 South Street', 'Asia Plaza', 'Edgar Towers Skyvoid', 'Suzhou Zhongnan Center',
  'Six Senses Residences', '15 Penn Plaza', '2 World Trade Center', 'Diamond Tower', 'Mercedes Benz Places by Binghatti', 'Kimpese', 'Мемориальные учреждения советского Востока']);
// Finished buildings among the tallest of their country that neither has with a height, as the Council on Tall Buildings gives them.
const MISSING = [[-48.6071, -27.0075, 294, 80, 2023, 'Yachthouse Residence Club', 'BR', null]];
const YEARS = { 'Burj Khalifa': 2010, 'Infinity Coast': 2019 };
/** The records without those not built, and with what is known to be wrong or missing put right. */
export const standing = (rows) => rows.filter((r) => !NOT_BUILT.has(r[5])).map((r) => (YEARS[r[5]] ? [r[0], r[1], r[5] === 'Burj Khalifa' ? 828 : r[2], r[3], YEARS[r[5]], ...r.slice(5)] : r));

/**
 * The records gone through one by one (data/curated/tower-names.json, by "lon lat height"): null for what is no building, was never finished or is in the
 * list twice; otherwise [name in Latin letters, year, height], each null when the record has it right. Names of towers called only "Tower 2" or not named at all come from the
 * named ground they stand on in OpenStreetMap; names in other scripts were translated or written in Latin letters.
 */
export function review(rows, list = read(path.join(ROOT, 'data', 'curated', 'tower-names.json'))) {
  return rows.flatMap((r) => {
    const known = list[`${r[0]} ${r[1]} ${r[2]}`];
    if (known === undefined) return [r];
    return known ? [[r[0], r[1], known[2] ?? r[2], r[3], known[1] ?? r[4], known[0] ?? r[5], ...r.slice(6)]] : [];
  }).sort((a, b) => a[2] - b[2] || String(a[5]).localeCompare(String(b[5])) || a[0] - b[0]);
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
  for (const [lon, lat, height, floors, year, name, iso] of extract) {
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
    } else if (height <= 450) added.push([lon, lat, height, floors, year, name, iso || countryOf(lon, lat), null]);
  }
  return { cols: base.cols, rows: standing([...rows, ...added, ...MISSING.filter((m) => !rows.some((r) => r[5] === m[5]))]).sort((a, b) => a[2] - b[2] || String(a[5]).localeCompare(String(b[5])) || a[0] - b[0]) };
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
  merged.rows = review(merged.rows);
  fs.writeFileSync(layer, JSON.stringify(merged));
  const by = {};
  for (const r of merged.rows) by[r[6]] = (by[r[6]] || 0) + 1;
  console.log(`OpenStreetMap ${extract.length}, Wikidata ${base.rows.length}, together ${merged.rows.length}; unnamed ${merged.rows.filter((r) => !r[5]).length}; no country ${by[''] || 0}`);
  console.log(['BR', 'CN', 'US', 'AE', 'IN', 'AR'].map((c) => `${c} ${by[c] || 0}`).join(', '));
}
