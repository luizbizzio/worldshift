// The detail drawn on the maps as they are enlarged (Natural Earth 1:10m, public domain): sharper countries
// and coasts, borders of states and provinces, lakes and rivers, roads, railways and the names of cities.
// Paths are in the frame of the map, stored at RES times its size (the app draws them scaled by 1/RES), with
// integer coordinates and relative commands, and written to data/processed/layers/detail/.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, log, writeJSON } from '../lib/util.mjs';
import { project, simplify, ringArea } from './geo.mjs';

export const DETAIL_RES = 8;
const read = (f) => {
  const file = path.join(RAW, 'naturalearth', `${f}.geojson`);
  if (!fs.existsSync(file)) throw new Error(`detail: ${f}.geojson is missing (run \`npm run fetch naturalearth\` and \`npm run fetch rivers\`)`);
  return JSON.parse(fs.readFileSync(file, 'utf8')).features;
};
const polysOf = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
const linesOf = (g) => (!g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
const toMap = (ring) => ring.map(([lon, lat]) => project(lon, lat));

/** Points → "M x y l dx dy …" with integer coordinates; `close` ends the shape (areas), lines stay open. */
function encode(shapes, close) {
  let d = '';
  for (const s of shapes) {
    const r = s.map(([x, y]) => [Math.round(x * DETAIL_RES), Math.round(y * DETAIL_RES)]);
    let px = r[0][0], py = r[0][1], seg = '', n = 0;
    for (let i = 1; i < r.length; i++) {
      const dx = r[i][0] - px, dy = r[i][1] - py;
      if (dx === 0 && dy === 0) continue;
      seg += (dx < 0 ? '' : seg ? ' ' : '') + dx + (dy < 0 ? '' : ' ') + dy;
      px = r[i][0]; py = r[i][1]; n++;
    }
    if (n >= (close ? 2 : 1)) d += `M${r[0][0]} ${r[0][1]}l${seg}${close ? 'z' : ''}`;
  }
  return d;
}

// A browser draws only the paths that reach the screen: lines are cut into pieces and the pieces gathered by
// square of the map, so that a path is small and the ones out of view cost nothing.
const CELL = 200, PIECE = 48;
function cells(shapes, close) {
  const by = new Map();
  for (const s of shapes) {
    const parts = [];
    if (close || s.length <= PIECE) parts.push(s);
    else for (let i = 0; i < s.length - 1; i += PIECE - 1) parts.push(s.slice(i, i + PIECE));
    for (const p of parts) {
      const [x, y] = p[p.length >> 1];
      const key = `${Math.floor(x / CELL)}_${Math.floor(y / CELL)}`;
      if (!by.has(key)) by.set(key, []);
      by.get(key).push(p);
    }
  }
  return [...by.values()].map((g) => encode(g, close)).filter(Boolean);
}

const EPS = 0.08; // map units: about a kilometre
/** Lines of a layer, simplified, as one path. `pick(properties)` says whether to keep a feature. */
function lines(file, pick, eps = EPS) {
  const out = [];
  for (const f of read(file)) {
    if (!pick(f.properties)) continue;
    for (const part of linesOf(f.geometry)) {
      const l = simplify(toMap(part), eps);
      if (l.length >= 2) out.push(l);
    }
  }
  return out;
}
/** The rings of areas, simplified; small ones are left out. */
function rings(feature, minArea, eps = EPS) {
  const out = [];
  for (const poly of polysOf(feature.geometry)) {
    for (const [k, ring] of poly.entries()) {
      const pts = toMap(ring);
      if (k === 0 && ringArea(pts) < minArea) continue;
      const s = simplify(pts, eps);
      if (s.length >= 4) out.push(s);
    }
  }
  return out;
}

function countries(wanted) {
  const have = new Map(), other = [];
  for (const f of read('ne_10m_admin_0_countries')) {
    const code = f.properties.ISO_A2_EH;
    if (code === 'AQ' || /antarc/i.test(f.properties.NAME)) continue;
    const r = rings(f, 0.02);
    if (wanted.has(code)) have.set(code, [...(have.get(code) || []), ...r]);
    else if (r.length) other.push({ name: f.properties.NAME, rings: r });
  }
  // a country the 1:10m file lacks keeps its 1:50m outline
  for (const f of read('ne_50m_admin_0_countries')) {
    const code = f.properties.ISO_A2_EH;
    if (wanted.has(code) && !have.has(code)) have.set(code, rings(f, 0.02, 0.2));
  }
  const shapes = {};
  for (const [code, r] of have) { const d = encode(r, true); if (d) shapes[code] = d; }
  const background = other.map((o) => ({ name: o.name, d: encode(o.rings.filter((r) => ringArea(r) >= 0.2), true) })).filter((b) => b.d);
  return { res: DETAIL_RES, shapes, background };
}

// Natural Earth classes the roads of North America (major and secondary highways); elsewhere most
// are "Road" or "Unknown", ranked only by importance (scalerank, 3 = most important)
const ROAD = { 'Major Highway': 1, Beltway: 1, Bypass: 1, 'Secondary Highway': 2 };
const roadKind = (p) => ROAD[p.type] || (p.type === 'Road' || p.type === 'Unknown' ? (p.scalerank <= 5 ? 1 : p.scalerank <= 8 ? 2 : 0) : 0);

export function buildDetail(dst, entityIds) {
  const out = path.join(dst, 'detail');
  fs.mkdirSync(out, { recursive: true });
  const wanted = new Set(entityIds);
  const sizes = {};
  const put = (name, data) => { writeJSON(path.join(out, `${name}.json`), data, false); sizes[name] = Math.round(fs.statSync(path.join(out, `${name}.json`)).size / 1024); };

  put('countries', countries(wanted));

  // borders inside countries: the lines Natural Earth marks as boundaries of states, provinces and regions
  // (Natural Earth's own zoom levels are for web maps that go much deeper: the larger divisions go in the first path, the finer in the second)
  // ("statistical meta bounds" are borders of states too, where two groups of states meet: Colorado and Kansas, half the provinces of China)
  const inner = (p) => !/indicator/i.test(String(p.FEATURECLA || ''));
  const near = (p) => (Number(p.MIN_ZOOM) || 0) <= 6.7;
  put('regions', { res: DETAIL_RES, main: cells(lines('ne_10m_admin_1_states_provinces_lines', (p) => inner(p) && near(p)), false), fine: cells(lines('ne_10m_admin_1_states_provinces_lines', (p) => inner(p) && !near(p)), false) });

  const lakes = [];
  for (const f of read('ne_10m_lakes')) lakes.push(...rings(f, 0.05));
  const river = (min, max) => (p) => p.featurecla === 'River' && p.scalerank >= min && p.scalerank <= max;
  put('water', { res: DETAIL_RES, lakes: cells(lakes, true), main: cells(lines('ne_10m_rivers_lake_centerlines', river(0, 5)), false), fine: cells(lines('ne_10m_rivers_lake_centerlines', river(6, 99)), false) });

  put('roads', { res: DETAIL_RES, main: cells(lines('ne_10m_roads', (p) => roadKind(p) === 1, 0.15), false), fine: cells(lines('ne_10m_roads', (p) => roadKind(p) === 2, 0.15), false) });
  put('rail', { res: DETAIL_RES, main: cells(lines('ne_10m_railroads', (p) => p.featurecla === 'Railroad' && p.scalerank <= 7, 0.15), false), fine: cells(lines('ne_10m_railroads', (p) => p.featurecla === 'Railroad' && p.scalerank > 7, 0.15), false) });

  // cities and towns: [lon, lat, name, people, capital], the biggest first
  const places = read('ne_10m_populated_places').map((f) => ({ f: f.properties, at: f.geometry?.coordinates })).filter((p) => p.at && p.f.NAME)
    .map((p) => [Math.round(p.at[0] * 100) / 100, Math.round(p.at[1] * 100) / 100, String(p.f.NAME).slice(0, 40), Math.round(Number(p.f.POP_MAX) || 0), p.f.ADM0CAP === 1 ? 1 : 0])
    .sort((a, b) => b[3] - a[3] || a[2].localeCompare(b[2]));
  if (places.length < 5000) throw new Error(`detail: only ${places.length} places`);
  put('places', { cols: ['lon', 'lat', 'name', 'people', 'capital'], rows: places });
  log(`detail: ${Object.entries(sizes).map(([k, v]) => `${k} ${v} KiB`).join(', ')}`);
}
