// World-map layers that are not one value per country: points (earthquakes, eruptions, tsunamis,
// airports, power plants, data centers, languages) and pictures (scripts/python/build_layers.py). Written to
// data/processed/layers; the app loads one only when its map is opened.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { compileEnergy, countryLookup } from './energy.mjs';
import { compileIndustry } from './industry.mjs';
import { ROOT, RAW, PROCESSED, readJSON, writeJSON, parseCSV, parseCSVObjects, sig, log } from '../lib/util.mjs';
import { buildPaleo } from './paleo.mjs';
import { mergeTall, plainer, review, countryFinder, EXTRACT } from './tall.mjs';
import { buildSky } from './sky.mjs';
import { buildPlaces, photoOf } from './places.mjs';
import { buildRadio } from './radio.mjs';
import { buildDetail } from './detail.mjs';
import { buildConflicts } from './conflicts.mjs';
import { buildEclipses } from './eclipses.mjs';
import { buildCovid, buildCovidPlaces, buildCovidVaccines } from './covid.mjs';
import { parsePorts } from './ports.mjs';
import { buildHistory } from './history.mjs';
import { buildWaves } from './waves.mjs';
import { buildSigns } from './signs.mjs';
import { periodOf } from '../../src/js/engine/time.js';

const text = (f) => fs.readFileSync(path.join(RAW, f), 'utf8');
const csv = (f) => parseCSVObjects(text(f));
const deg = (v) => Math.round(Number(v) * 100) / 100;
const pages = (name) => fs.readdirSync(path.join(RAW, 'hazards')).filter((f) => new RegExp(`^${name}-\\d+\\.json$`).test(f)).sort((a, b) => parseInt(a.split('-')[1], 10) - parseInt(b.split('-')[1], 10)).flatMap((f) => readJSON(path.join(RAW, 'hazards', f)).items);
const title = (s) => String(s || '').toLowerCase().replace(/(^|[\s\-(/.&,])([a-zà-ÿ])/g, (_, a, b) => a + b.toUpperCase());

function earthquakes() {
  return { cols: ['lon', 'lat', 'mag', 'year', 'depth', 'place'],
    rows: csv('hazards/earthquakes.csv').map((e) => [deg(e.longitude), deg(e.latitude), Number(e.mag), Number(e.time.slice(0, 4)), Math.round(Number(e.depth)), e.place]).sort((a, b) => a[2] - b[2] || a[3] - b[3] || a[0] - b[0]) };
}

/** One row per volcano: its significant eruptions, the largest explosivity index and the deaths recorded. */
function eruptions() {
  const by = {};
  for (const e of pages('eruptions')) {
    if (e.latitude == null || e.longitude == null) continue;
    const v = (by[e.volcanoLocationId] ||= { lon: deg(e.longitude), lat: deg(e.latitude), name: e.name, country: e.country, n: 0, vei: null, last: -9999, deaths: 0 });
    v.n++;
    if (e.vei != null) v.vei = Math.max(v.vei ?? 0, e.vei);
    v.last = Math.max(v.last, e.year);
    v.deaths += e.deathsTotal || e.deaths || 0;
  }
  return { cols: ['lon', 'lat', 'vei', 'n', 'last', 'deaths', 'name', 'country'],
    rows: Object.values(by).map((v) => [v.lon, v.lat, v.vei, v.n, v.last, v.deaths, v.name, title(v.country)]).sort((a, b) => (a[2] ?? -1) - (b[2] ?? -1) || a[6].localeCompare(b[6])) };
}

/** The significant earthquakes with recorded deaths, from antiquity to today. */
function quakedeaths() {
  return { cols: ['lon', 'lat', 'deaths', 'year', 'mag', 'place'],
    rows: pages('quakedeaths').filter((e) => e.latitude != null && e.longitude != null && e.year != null && (e.deathsTotal || e.deaths) > 0)
      .map((e) => [deg(e.longitude), deg(e.latitude), e.deathsTotal || e.deaths, e.year, e.eqMagnitude ?? null, title(String(e.locationName || e.country || '').replace(/\s+/g, ' ').replace(/\s*:\s*/g, ': ').trim())])
      .sort((a, b) => a[2] - b[2] || a[3] - b[3] || a[0] - b[0]) };
}

/** Each significant eruption by itself, for the timeline. */
function eruptionlist() {
  return { cols: ['lon', 'lat', 'vei', 'year', 'deaths', 'name', 'country'],
    rows: pages('eruptions').filter((e) => e.latitude != null && e.longitude != null && e.year != null)
      .map((e) => [deg(e.longitude), deg(e.latitude), e.vei ?? null, e.year, e.deathsTotal || e.deaths || 0, e.name, title(e.country)])
      .sort((a, b) => (a[2] ?? -1) - (b[2] ?? -1) || a[3] - b[3] || a[5].localeCompare(b[5])) };
}

// NCEI's codes for what set a tsunami off
const CAUSE = { 1: 'Earthquake', 2: 'Earthquake', 3: 'Earthquake with a landslide', 4: 'Volcano', 5: 'Volcano', 6: 'Volcano', 7: 'Volcano', 8: 'Landslide', 9: 'Weather', 10: 'Explosion', 11: 'Tide' };

/** Definite and probable tsunamis (validity 3 and 4) since 1800 with a known source. */
export function tsunamis() {
  // those of the weather, all of Brazil's among them, have no place where they began: they stand where the sea was highest
  const coast = new Map();
  for (const r of pages('runups')) if (r.latitude != null && r.longitude != null && !((coast.get(r.tsunamiEventId)?.runupHt ?? -1) >= (r.runupHt ?? 0))) coast.set(r.tsunamiEventId, r);
  return { cols: ['lon', 'lat', 'height', 'year', 'mag', 'deaths', 'place', 'cause', 'total', 'coast'],
    rows: pages('tsunamis').filter((t) => t.eventValidity >= 3 && t.year >= 1800)
      .map((t) => (t.latitude != null && t.longitude != null ? t : coast.has(t.id) ? { ...t, latitude: coast.get(t.id).latitude, longitude: coast.get(t.id).longitude, coast: 1 } : null)).filter(Boolean)
      .map((t) => [deg(t.longitude), deg(t.latitude), t.maxWaterHeight ?? null, t.year, t.eqMagnitude ?? null, t.deaths || 0, title([t.locationName, t.country].filter((x, i, a) => x && (i === 0 || !String(a[0]).toUpperCase().includes(String(x).toUpperCase()))).join(', ')), CAUSE[t.causeCode] || 'Not known', t.deathsTotal || 0, t.coast || 0])
      .sort((a, b) => (a[2] ?? -1) - (b[2] ?? -1) || a[3] - b[3] || a[0] - b[0]) };
}

/** What the great tsunamis did, coast by coast. */
export const waves = () => buildWaves(pages('tsunamis'), pages('runups'), readJSON(path.join(PROCESSED, 'entities.json')));

/** Accidents with radiation (data/curated/nuclear-accidents.json, by hand from the reports named in it), the smallest first. */
export function nuclearaccidents() {
  const { accidents, stories, photos } = readJSON(path.join(ROOT, 'data', 'curated', 'nuclear-accidents.json'));
  const rows = accidents.map((a) => [a.lon, a.lat, a.name, a.country || '', Number(a.date.slice(0, 4)), a.date, a.kind, a.ines, a.deaths, stories[a.story], photos[a.photo] ? photoOf(a.photo) : null]);
  return { cols: ['lon', 'lat', 'name', 'country', 'year', 'date', 'kind', 'ines', 'deaths', 'story', 'photo'], rows: rows.sort((a, b) => (a[7] || 0) - (b[7] || 0) || (a[8] || 0) - (b[8] || 0) || String(a[5]).localeCompare(String(b[5]))) };
}

export function airports() {
  return { cols: ['lon', 'lat', 'large', 'iata', 'name', 'city', 'country', 'elev'],
    rows: csv('ourairports/airports.csv').filter((a) => a.scheduled_service === 'yes' && /^[A-Z]{3}$/.test(a.iata_code) && a.type !== 'closed') // seaplane bases and heliports with scheduled flights too
      .map((a) => [deg(a.longitude_deg), deg(a.latitude_deg), a.type === 'large_airport' ? 1 : 0, a.iata_code, a.name, a.municipality, a.iso_country, a.elevation_ft === '' ? null : Math.round(Number(a.elevation_ft) * 0.3048)]).sort((a, b) => a[2] - b[2] || (a[3] < b[3] ? -1 : 1)) };
}

/** Which country a point lies in (Natural Earth outlines), or ''. */
export function locator() {
  const shapes = readJSON(path.join(RAW, 'naturalearth', 'ne_50m_admin_0_countries.geojson')).features.map((f) => {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    return { id: f.properties.ISO_A2_EH, polys: polys.map((p) => ({ p, box: p[0].reduce(([a, b, c, d], [x, y]) => [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)], [180, 90, -180, -90]) })) };
  });
  const inRing = (ring, x, y) => ring.reduce((odd, [a, b], i) => {
    const [c, d] = ring[(i + ring.length - 1) % ring.length];
    return (b > y) !== (d > y) && x < a + ((y - b) / (d - b)) * (c - a) ? !odd : odd;
  }, false);
  return (x, y) => shapes.find((s) => s.polys.some(({ p, box }) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && p.reduce((odd, ring) => (inRing(ring, x, y) ? !odd : odd), false)))?.id || '';
}

// operators with enough places to get a colour of their own; their companies' names vary
const OPERATORS = [['Equinix', /equinix/i], ['Digital Realty', /digital realty|interxion/i], ['Amazon', /amazon|\baws\b/i], ['Microsoft', /microsoft/i], ['Google', /google/i], ['Meta', /\bmeta\b|facebook/i], ['NTT', /\bntt\b/i]];
/** Places mapped as data centers in OpenStreetMap; the same name twice within about 200 m is one. */
function datacenters() {
  const where = locator();
  const seen = new Set(), rows = [];
  for (const e of readJSON(path.join(RAW, 'osm', 'datacenters.json')).elements) {
    const t = e.tags || {};
    if (e.lat == null || t.man_made === 'tower') continue;
    const key = `${t.name || t.operator || ''}|${Math.round(e.lat * 500)}|${Math.round(e.lon * 500)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const operator = t.operator || '';
    const group = OPERATORS.find(([, re]) => re.test(`${operator} ${t.name || ''}`))?.[0] || (operator ? 'Another operator' : 'Operator not mapped');
    rows.push([deg(e.lon), deg(e.lat), group, t.name || '', operator, where(e.lon, e.lat)]);
  }
  return { cols: ['lon', 'lat', 'group', 'name', 'operator', 'country'], rows: rows.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[3].localeCompare(b[3])) };
}

/** Living and extinct languages with coordinates; the largest families keep their name. */
export function languages() {
  const all = csv('glottolog/languages.csv');
  const name = Object.fromEntries(all.map((l) => [l.ID, l.Name]));
  const category = {}, status = {};
  for (const v of csv('glottolog/values.csv')) {
    if (v.Parameter_ID === 'category') category[v.Language_ID] = v.Value;
    if (v.Parameter_ID === 'aes') status[v.Language_ID] = v.Value;
  }
  const STATUS = { 1: 'Not endangered', 2: 'Threatened', 3: 'Shifting', 4: 'Moribund', 5: 'Nearly extinct', 6: 'Extinct' };
  const rows = all.filter((l) => l.Level === 'language' && l.Latitude && l.Longitude && ['Spoken_L1_Language', 'Sign_Language'].includes(category[l.ID]))
    .map((l) => [deg(l.Longitude), deg(l.Latitude), category[l.ID] === 'Sign_Language' ? 'Sign languages' : l.Family_ID ? name[l.Family_ID] : 'Isolate', STATUS[status[l.ID]] || status[l.ID]?.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) || '', l.Name]);
  return { cols: ['lon', 'lat', 'family', 'status', 'name'], rows: rows.sort((a, b) => (a[4] < b[4] ? -1 : a[4] > b[4] ? 1 : a[0] - b[0])) };
}

const FOSSILS = { dinosaurs: 'Dinosaurs', pterosaurs: 'Pterosaurs', marine: 'Marine reptiles', trilobites: 'Trilobites', ammonites: 'Ammonites', elephants: 'Mammoths and elephants', cats: 'Sabre-toothed cats', humans: 'Early humans' };
/** Finds of the same group and period within about 50 km (100 km for the two commonest groups) become one point. */
function fossils() {
  const cells = new Map();
  for (const [file, group] of Object.entries(FOSSILS)) {
    const size = ['trilobites', 'ammonites'].includes(file) ? 1 : 0.5;
    for (const r of csv(`fossils/${file}.csv`)) {
      const lon = Number(r.lng), lat = Number(r.lat), old = Number(r.max_ma), young = Number(r.min_ma);
      if (!r.lng || !r.max_ma || !(old >= young)) continue;
      const period = periodOf((old + young) / 2).name;
      const key = `${group}|${period}|${Math.round(lon / size)}|${Math.round(lat / size)}`;
      if (!cells.has(key)) cells.set(key, { group, lon: 0, lat: 0, n: 0, old: 0, young: 1e9, names: {} });
      const c = cells.get(key);
      c.n++; c.lon += lon; c.lat += lat; c.old = Math.max(c.old, old); c.young = Math.min(c.young, young);
      if (['species', 'genus', 'subgenus', 'subspecies'].includes(r.accepted_rank)) { const g = r.accepted_name.split(' ')[0]; c.names[g] = (c.names[g] || 0) + 1; }
    }
  }
  const age = (v) => (v < 10 ? Math.round(v * 100) / 100 : Math.round(v));
  const rows = [...cells.values()].map((c) => [deg(c.lon / c.n), deg(c.lat / c.n), c.group, c.n, age(c.old), age(c.young), Object.entries(c.names).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 2).map(([g]) => g).join(', ')]);
  return { cols: ['lon', 'lat', 'group', 'n', 'old', 'young', 'names'], rows: rows.sort((a, b) => a[3] - b[3] || a[0] - b[0] || a[1] - b[1]) };
}

/** A line of [lon, lat] with the points that change little left out (Douglas–Peucker, in degrees). */
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [x1, y1] = pts[a], [x2, y2] = pts[b];
    const len = Math.hypot(x2 - x1, y2 - y1) || 1e-12;
    let best = -1, far = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((x2 - x1) * (y1 - pts[i][1]) - (x1 - pts[i][0]) * (y2 - y1)) / len;
      if (d > far) { far = d; best = i; }
    }
    if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const flat = (pts, k = 100) => pts.flatMap(([x, y]) => [Math.round(x * k) / k, Math.round(y * k) / k]);

// Saffir–Simpson categories by the highest sustained wind (1-minute, knots)
const CATEGORY = [[137, 5], [113, 4], [96, 3], [83, 2], [64, 1]];
// the storms off Brazil, which the archive leaves without a name (also in scripts/python/build_stories.py)
const OFF_BRAZIL = { '2004086S29318': 'Catarina', '2010067S25317': 'Anita', '2011069S20321': 'Arani' };
/** Tropical cyclones since 1980 that reached hurricane strength: their track every six hours. */
export function cyclones() {
  const lines = text('hazards/ibtracs.csv').split('\n');
  const head = lines[0].split(',');
  const [SID, SEASON, BASIN, NAME, TIME, LAT, LON, WIND, PRES, TRACK] = ['SID', 'SEASON', 'BASIN', 'NAME', 'ISO_TIME', 'LAT', 'LON', 'USA_WIND', 'USA_PRES', 'TRACK_TYPE'].map((k) => head.indexOf(k));
  // the agencies of each ocean, for the storms that have no wind of the U.S. ones
  const others = head.flatMap((k, i) => (/_WIND$/.test(k) && k !== 'USA_WIND' ? [i] : []));
  const storms = new Map();
  for (let i = 2; i < lines.length; i++) {
    const c = lines[i].split(',');
    if (c.length < 30 || !['main', 'PROVISIONAL', 'US-PROVISIONAL'].includes(c[TRACK]) || // the last two seasons are provisional
       !/ (00|06|12|18):00:00$/.test(c[TIME])) continue;
    if (!storms.has(c[SID])) storms.set(c[SID], { season: Number(c[SEASON]), basin: c[BASIN], name: OFF_BRAZIL[c[SID]] || c[NAME], pts: [], wind: 0, pres: null, at: null, local: 0, there: null });
    const s = storms.get(c[SID]);
    const lon = parseFloat(c[LON]), lat = parseFloat(c[LAT]), wind = parseFloat(c[WIND]), pres = parseFloat(c[PRES]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    s.pts.push([lon, lat]);
    if (wind > s.wind) { s.wind = wind; s.at = [lon, lat]; }
    for (const k of others) { const v = parseFloat(c[k]); if (v > s.local) { s.local = v; s.there = [lon, lat]; } }
    if (pres > 850 && (s.pres === null || pres < s.pres)) s.pres = pres;
  }
  const rows = [];
  for (const s of storms.values()) {
    if (!s.wind) { s.wind = s.local; s.at = s.there; }
    const cat = CATEGORY.find(([w]) => s.wind >= w)?.[1];
    if (!cat || s.pts.length < 2) continue;
    rows.push([deg(((s.at[0] + 540) % 360) - 180), deg(s.at[1]), cat, Math.round(s.wind), s.pres, s.season, /^(NOT_|UN)NAMED$/.test(s.name) ? '' : title(s.name.replace(/:/g, '/').replace(/-GU$/, '')), s.basin, flat(s.pts, 10)]);
  }
  return { cols: ['lon', 'lat', 'cat', 'wind', 'pres', 'year', 'name', 'basin', 'line'], rows: rows.sort((a, b) => a[2] - b[2] || a[5] - b[5] || a[0] - b[0]) };
}

/** A closed ring starts and ends on the same point, which simplifying as one line collapses: each half is simplified on its own. */
function closedRing(r, tol) {
  const m = r.length >> 1;
  return [...simplify(r.slice(0, m + 1), tol), ...simplify(r.slice(m), tol).slice(1)];
}

/** The rivers and lakes of Natural Earth's large-scale map; the smallest rivers are left out. */
function rivers() {
  const rows = [];
  for (const f of readJSON(path.join(RAW, 'naturalearth', 'ne_10m_rivers_lake_centerlines.geojson')).features) {
    const p = f.properties;
    if (!f.geometry || p.scalerank > 9) continue;
    const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const part of parts) {
      const line = simplify(part, 0.01);
      if (line.length < 2) continue;
      const mid = line[line.length >> 1];
      rows.push([deg(mid[0]), deg(mid[1]), p.scalerank, p.name_en || p.name || '', flat(line)]);
    }
  }
  const areas = [];
  for (const f of readJSON(path.join(RAW, 'naturalearth', 'ne_10m_lakes.geojson')).features) {
    if (!f.geometry || f.properties.scalerank > 6) continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const [outer] of polys) { const ring = closedRing(outer, 0.01); if (ring.length >= 4) areas.push(flat(ring)); }
  }
  return { cols: ['lon', 'lat', 'rank', 'name', 'line'], rows: rows.sort((a, b) => b[2] - a[2] || a[0] - b[0] || a[1] - b[1]), areas };
}

// ── Natural Earth 1:10m: transport, time zones and the land's large features ──
const NE = (f) => readJSON(path.join(RAW, 'naturalearth', `${f}.geojson`)).features;
const linesOf = (g) => (!g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
const polysOf = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
/** Rows of lines: [lon, lat, ...fields, line] for each part of each kept feature. */
function lineRows(file, pick, tol) {
  const rows = [];
  for (const f of NE(file)) {
    const fields = pick(f.properties);
    if (!fields) continue;
    for (const part of linesOf(f.geometry)) {
      const line = simplify(part, tol);
      if (line.length < 2) continue;
      const mid = line[line.length >> 1];
      rows.push([deg(mid[0]), deg(mid[1]), ...fields, flat(line)]);
    }
  }
  return rows;
}
/** Rows of areas: [lon, lat, ...fields, rings], placed at the middle of the largest ring. */
function areaRows(file, pick, tol) {
  const rows = [];
  for (const f of NE(file)) {
    const fields = pick(f.properties);
    if (!fields) continue;
    const rings = polysOf(f.geometry).map(([outer]) => closedRing(outer, tol)).filter((r) => r.length >= 4);
    if (!rings.length) continue;
    const big = rings.reduce((a, b) => (b.length > a.length ? b : a));
    const xs = big.map((p) => p[0]), ys = big.map((p) => p[1]);
    rows.push([deg((Math.min(...xs) + Math.max(...xs)) / 2), deg((Math.min(...ys) + Math.max(...ys)) / 2), ...fields, rings.map((r) => flat(r))]);
  }
  return rows;
}
function railways() {
  return { cols: ['lon', 'lat', 'rank', 'line'], rows: lineRows('ne_10m_railroads', (p) => (p.featurecla === 'Railroad' ? [p.scalerank] : null), 0.02).sort((a, b) => b[2] - a[2]) };
}
// Natural Earth classes the roads of North America (major and secondary highways); elsewhere most
// are "Road" or "Unknown", ranked only by importance (scalerank, 3 = most important)
const ROAD = { 'Major Highway': 1, Beltway: 1, Bypass: 1, 'Secondary Highway': 2 };
const roadKind = (p) => ROAD[p.type] || (p.type === 'Road' || p.type === 'Unknown' ? (p.scalerank <= 5 ? 1 : p.scalerank <= 8 ? 2 : 0) : 0);
function roads() {
  return { cols: ['lon', 'lat', 'kind', 'name', 'line'], rows: lineRows('ne_10m_roads', (p) => (roadKind(p) ? [roadKind(p), p.name || p.label || ''] : null), 0.02).sort((a, b) => b[2] - a[2]) };
}
// Seaports of Natural Earth, with the containers the busiest ones handle (Wikipedia), placed where
// Wikidata has their article; a busy port Natural Earth does not name nearby gets a point of its own.
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^port of |^port /, '').replace(/ port$/, '').replace(/[^a-z]/g, '');
function busyPorts() {
  const file = (f) => path.join(RAW, 'ports', f);
  if (!fs.existsSync(file('containers.json')) || !fs.existsSync(file('coords.json'))) return [];
  const to = Object.fromEntries(['redirects.json', 'redirects-2.json', 'redirects-3.json'].filter((f) => fs.existsSync(file(f))).flatMap((f) => readJSON(file(f)).query.redirects || []).map((r) => [r.from, r.to]));
  const at = {};
  for (const b of readJSON(file('coords.json')).results.bindings) {
    const m = /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(b.coord.value);
    if (m) at[b.title.value] ||= [Number(m[1]), Number(m[2])];
  }
  return parsePorts(readJSON(file('containers.json')).parse.wikitext).map((p) => ({ ...p, at: at[to[p.title] || p.title] })).filter((p) => p.at);
}
function ports() {
  const rows = NE('ne_10m_ports').map((f) => ({ at: f.geometry.coordinates, rank: f.properties.scalerank, name: f.properties.name || '', teu: null, year: null }));
  const far = (a, b) => Math.hypot((((a[0] - b[0] + 540) % 360) - 180) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]); // degrees
  const placed = [];
  for (const p of busyPorts()) {
    // the same port listed under two names counts once
    if (placed.some((q) => far(q.at, p.at) < 0.3 && plain(q.name) === plain(p.name))) continue;
    const near = rows.filter((r) => !r.teu && far(r.at, p.at) < 0.6).sort((a, b) => far(a.at, p.at) - far(b.at, p.at));
    const same = near.find((r) => plain(r.name) === plain(p.name)) || (near[0] && far(near[0].at, p.at) < 0.2 ? near[0] : null);
    if (same) Object.assign(same, { name: p.name, teu: p.teu, year: p.year });
    else rows.push({ at: p.at, rank: 0, name: p.name, teu: p.teu, year: p.year });
    placed.push(p);
  }
  return { cols: ['lon', 'lat', 'rank', 'name', 'teu', 'year'], rows: rows.map((r) => [deg(r.at[0]), deg(r.at[1]), r.rank, r.name, r.teu, r.year]).sort((a, b) => (a[4] || 0) - (b[4] || 0) || b[2] - a[2]) };
}
const REGION = { Desert: 'Deserts', 'Range/mtn': 'Mountain ranges', Plateau: 'Plateaus' };
function landforms() {
  const rows = areaRows('ne_10m_geography_regions_polys', (p) => (REGION[p.FEATURECLA] ? [REGION[p.FEATURECLA], p.NAME_EN || p.NAME] : null), 0.02);
  return { cols: ['lon', 'lat', 'kind', 'name', 'area'], rows };
}
// Oceans and seas: each named area of Natural Earth's marine polygons, with the ocean it belongs to,
// worked out from where it lies (its middle) and a few exceptions by name.
const BASIN = { 'Caspian Sea': 'Inland', 'Aral Sea': 'Inland', 'Hudson Bay': 'Arctic', 'James Bay': 'Arctic', 'Hudson Strait': 'Arctic',
  'Great Australian Bight': 'Indian', 'Timor Sea': 'Indian', 'Joseph Bonaparte Gulf': 'Indian', 'Shark Bay': 'Indian', 'Geographe Bay': 'Indian', 'Gulf St. Vincent': 'Indian',
  'Golfo de Tehuantepec': 'Pacific', 'Golfo de Panamá': 'Pacific', 'Golfo de Guayaquil': 'Pacific', 'Golfo Corcovado': 'Pacific', 'Golfo de Penas': 'Pacific' };
function basinOf(name, lon, lat) {
  if (BASIN[name]) return BASIN[name];
  if (lat >= 66) return 'Arctic';
  if (lat <= -60) return 'Southern';
  if (lon >= 100 || lon <= -100) return 'Pacific';
  if (lon >= 20 && lat < 31) return 'Indian';
  return 'Atlantic';
}
const PROPER = { 'SOUTHERN OCEAN': 'Southern Ocean', 'INDIAN OCEAN': 'Indian Ocean' };
function seas() {
  const rows = [];
  for (const f of NE('ne_10m_geography_marine_polys')) {
    const p = f.properties;
    if (!f.geometry || !p.name || p.featurecla === 'reef' || p.featurecla === 'river') continue;
    const name = PROPER[p.name] || p.name;
    // the holes of an area (islands) are kept, so the land is not painted; nothing reaches past 85°
    const clamp = (r) => r.map(([x, y]) => [x, Math.max(-85, Math.min(85, y))]);
    const polys = polysOf(f.geometry);
    const rings = polys.flatMap((poly) => poly.map((r) => closedRing(clamp(r), 0.03))).filter((r) => r.length >= 4);
    if (!rings.length) continue;
    const big = polys.map((poly) => poly[0]).reduce((a, b) => (b.length > a.length ? b : a));
    const xs = big.map((q) => q[0]), ys = big.map((q) => q[1]);
    const lon = (Math.min(...xs) + Math.max(...xs)) / 2, lat = Math.max(-85, Math.min(85, (Math.min(...ys) + Math.max(...ys)) / 2));
    const ocean = p.featurecla === 'ocean';
    const basin = ocean ? name.replace(/^(North|South) /, '').replace(/ Ocean$/, '') : basinOf(name, lon, lat);
    rows.push([deg(lon), deg(lat), basin, p.featurecla === 'generic' ? 'water' : p.featurecla, name, rings.map((r) => flat(r))]);
  }
  return { cols: ['lon', 'lat', 'basin', 'kind', 'name', 'area'], rows: rows.sort((a, b) => Number(b[3] === 'ocean') - Number(a[3] === 'ocean') || a[4].localeCompare(b[4])) };
}
function glaciers() {
  return { cols: ['lon', 'lat', 'name', 'area'], rows: areaRows('ne_10m_glaciated_areas', (p) => [p.name || ''], 0.02) };
}
function reefs() {
  return { cols: ['lon', 'lat', 'line'], rows: lineRows('ne_10m_reefs', () => [], 0.01) };
}

// how the two sides of a fault move, by the first word of the type GEM records
const SLIP = [['Subduction', /^subduction/i], ['Spreading ridge', /^spreading/i], ['Normal', /^normal/i], ['Reverse (thrust)', /^(reverse|blind)/i], ['Strike-slip', /^(dextral|sinistral|strike)/i], ['Fold', /^(anticline|syncline)/i]];
/** GEM Global Active Faults: each trace with how it moves and, where measured, how fast (mm a year). */
function faults() {
  const rows = [];
  for (const f of readJSON(path.join(RAW, 'faults', 'gem_active_faults.geojson')).features) {
    const p = f.properties;
    const kind = SLIP.find(([, re]) => re.test(p.slip_type || ''))?.[0] || 'Not recorded';
    const rate = Number(/^\(([\d.]+)/.exec(p.net_slip_rate || '')?.[1] ?? NaN);
    for (const part of linesOf(f.geometry)) {
      const line = simplify(part, 0.015);
      if (line.length < 2) continue;
      const mid = line[line.length >> 1];
      rows.push([deg(mid[0]), deg(mid[1]), kind, p.name || '', Number.isFinite(rate) ? sig(rate, 3) : null, flat(line)]);
    }
  }
  if (rows.length < 12000) throw new Error(`faults: only ${rows.length} read`);
  return { cols: ['lon', 'lat', 'kind', 'name', 'rate', 'line'], rows: rows.sort((a, b) => a[2].localeCompare(b[2]) || a[0] - b[0] || a[1] - b[1]) };
}

function plates() {
  return readJSON(path.join(RAW, 'hazards', 'plates.json')).features.map((f) => f.geometry.coordinates.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]));
}

/** Land outlines near the poles, for the aurora map: rings of [lon, lat] reaching beyond 40°. */
function polar() {
  const gj = readJSON(path.join(RAW, 'naturalearth', 'ne_50m_admin_0_countries.geojson'));
  const out = { north: [], south: [] };
  for (const f of gj.features) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const [outer] of polys) {
      const ring = [];
      for (const [x, y] of outer) {
        const last = ring[ring.length - 1];
        if (!last || Math.hypot((x - last[0]) * Math.cos((y * Math.PI) / 180), y - last[1]) > 0.45) ring.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
      }
      if (ring.length < 4) continue;
      if (ring.some(([, y]) => y > 40)) out.north.push(ring);
      if (ring.some(([, y]) => y < -40)) out.south.push(ring);
    }
  }
  return out;
}

/** USGS Slab2: points along the depth lines of the plates that sink, every 0.2 degrees. */
function slabs() {
  const regions = [], rows = [];
  for (const line of readJSON(path.join(RAW, 'slab2', 'contours.json')).lines) {
    const region = line.region === 'Cental America' ? 'Central America' : line.region; // a slip in the survey's table
    let r = regions.indexOf(region);
    if (r < 0) r = regions.push(region) - 1;
    for (const p of line.paths) {
      for (let i = 1; i < p.length; i++) {
        const [a, b] = [p[i - 1], p[i]];
        let dx = b[0] - a[0];
        if (Math.abs(dx) > 180) dx -= Math.sign(dx) * 360; // across the date line
        const steps = Math.max(1, Math.ceil(Math.hypot(dx * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) / 0.2));
        for (let k = i === 1 ? 0 : 1; k <= steps; k++) {
          const lon = ((((a[0] + (dx * k) / steps + 180) % 360) + 360) % 360) - 180;
          rows.push([Math.round(lon * 100) / 100, Math.round((a[1] + ((b[1] - a[1]) * k) / steps) * 100) / 100, line.depth, r]);
        }
      }
    }
  }
  // points closer than the eye can tell apart are kept once
  const seen = new Set();
  const thin = rows.filter(([lon, lat, depth, r]) => { const key = `${Math.round(lon * 8)},${Math.round(lat * 8)},${depth},${r}`; if (seen.has(key)) return false; seen.add(key); return true; });
  if (thin.length < 5000) throw new Error(`slabs: only ${thin.length} points`);
  return { cols: ['lon', 'lat', 'depth', 'region'], regions, rows: thin.sort((a, b) => a[3] - b[3] || a[2] - b[2] || a[0] - b[0] || a[1] - b[1]) };
}

/** The stars within 25 parsecs (82 light-years) of the Sun, from the HYG database. */
function nearStars() {
  const all = parseCSV(zlib.gunzipSync(fs.readFileSync(path.join(RAW, 'hyg', 'hyg_v44.csv.gz'))).toString('utf8'));
  const at = Object.fromEntries(all[0].map((k, i) => [k, i]));
  const rows = [];
  for (const r of all.slice(1)) {
    const dist = Number(r[at.dist]);
    if (!(dist > 0 && dist <= 25) || r[at.proper] === 'Sol') continue;
    const name = r[at.proper] || r[at.bf].replace(/\s+/g, ' ').trim() || r[at.gl] || (r[at.hip] ? `HIP ${r[at.hip]}` : r[at.hd] ? `HD ${r[at.hd]}` : '');
    const n = (k, d) => (r[at[k]] === '' ? null : Math.round(Number(r[at[k]]) * d) / d);
    rows.push([n('x', 1000), n('y', 1000), n('z', 1000), n('dist', 1000), n('mag', 100), n('absmag', 100), n('ci', 100), name, r[at.spect].slice(0, 12), r[at.con]]);
  }
  if (rows.length < 2000) throw new Error(`stars: only ${rows.length} read`);
  return { cols: ['x', 'y', 'z', 'dist', 'mag', 'absmag', 'ci', 'name', 'spect', 'con'], rows: rows.sort((a, b) => a[3] - b[3] || a[7].localeCompare(b[7])) };
}

/** The layers of Global Energy Monitor: compiled from the files unpacked from its bundle, or, in a
 *  checkout without that hand-downloaded bundle, the ones already compiled. */
function energyLayers(dst) {
  const ids = ['coalmines', 'power', 'pipelines', 'lng', 'oilgas', 'steel', 'cement', 'ironore', 'chemicals'];
  if (!fs.existsSync(path.join(RAW, 'gem-energy', 'chemicals.xlsx'))) return Object.fromEntries(ids.map((id) => [id, readJSON(path.join(dst, `${id}.json`))]));
  const world = readJSON(path.join(RAW, 'naturalearth', 'ne_50m_admin_0_countries.geojson')).features;
  const countryNames = new Map(world.filter((f) => /^[A-Z]{2}$/.test(f.properties.ISO_A2_EH)).flatMap((f) => [f.properties.NAME, f.properties.ADMIN, f.properties.NAME_LONG].map((n) => [n, f.properties.ISO_A2_EH])));
  for (const [n, id] of [['Türkiye', 'TR'], ['Russia', 'RU'], ['Vietnam', 'VN'], ['DR Congo', 'CD'], ['Republic of the Congo', 'CG'], ['Côte d\u2019Ivoire', 'CI'], ["Côte d'Ivoire", 'CI'], ['Czech Republic', 'CZ'], ['South Korea', 'KR'], ['North Korea', 'KP'], ['Bosnia and Herzegovina', 'BA'], ['United States', 'US'], ['Eswatini', 'SZ'], ['Guadeloupe', 'GP'], ['Réunion', 'RE'], ['Timor-Leste', 'TL'], ['Myanmar', 'MM'], ['The Gambia', 'GM'], ['Kosovo', 'XK']]) countryNames.set(n, id);
  const { idOf, missing } = countryLookup(countryNames);
  const { mines, plants, lines, unrouted } = compileEnergy(idOf);
  const industry = compileIndustry(idOf);
  if (mines.length < 2000 || plants.length < 20000 || lines.length < 3000) throw new Error(`energy: ${mines.length} mines, ${plants.length} plant points, ${lines.length} lines`);
  log(`energy: ${mines.length} mines, ${plants.length} plant points, ${lines.length} pipeline lines (${unrouted.gas} gas and ${unrouted.oil} oil without a route); names not matched: ${[...missing].sort().join('; ') || 'none'}`);
  log(`industry: ${Object.entries(industry).map(([k, d]) => `${k} ${d.rows.length}`).join(', ')}`);
  const rows = [];
  for (const l of lines) {
    const line = simplify(l.part, 0.03);
    // a stray piece of a few hundred metres is left out: nothing of it would show
    const [a, b] = [line[0], line[line.length - 1]];
    if (line.length === 2 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.03) continue;
    const mid = line[line.length >> 1];
    rows.push([deg(mid[0]), deg(mid[1]), l.kind, l.status, l.name, l.countries, l.km, l.id, flat(line), l.year, l.owner]);
  }
  return {
    coalmines: { cols: ['lon', 'lat', 'status', 'mtpa', 'made', 'madeYear', 'coal', 'name', 'country', 'year', 'closed', 'depth', 'workers', 'owner'], rows: mines.sort((a, b) => (a[3] || 0) - (b[3] || 0) || a[7].localeCompare(b[7])) },
    power: { cols: ['lon', 'lat', 'mw', 'fuel', 'state', 'units', 'name', 'country', 'year', 'owner'], rows: plants.sort((a, b) => a[2] - b[2] || String(a[6]).localeCompare(String(b[6])) || a[0] - b[0]) },
    pipelines: { cols: ['lon', 'lat', 'kind', 'status', 'name', 'countries', 'km', 'id', 'line', 'year', 'owner'], rows: rows.sort((a, b) => b[3].localeCompare(a[3]) || a[4].localeCompare(b[4]) || a[0] - b[0]) },
    ...industry,
  };
}

export function buildLayers(iso3to2, ids, caps, speakers) {
  const dst = path.join(PROCESSED, 'layers');
  const energy = energyLayers(dst); // read first: without the hand-downloaded file the old ones are kept
  // the photographs of places are made from data/raw/place-photos: without it, the ones already compiled stay
  const keep = path.join(PROCESSED, '.layers-photos');
  const madeHere = fs.existsSync(path.join(RAW, 'place-photos', 'webp'));
  fs.rmSync(keep, { recursive: true, force: true });
  const shapes = fs.readFileSync(path.join(dst, 'towershapes.json')); // from the tiles of OpenFreeMap (scripts/data/towershapes.mjs), run by hand
  if (!madeHere && fs.existsSync(path.join(dst, 'photos'))) fs.renameSync(path.join(dst, 'photos'), keep);
  fs.rmSync(dst, { recursive: true, force: true });
  fs.mkdirSync(dst, { recursive: true });
  fs.writeFileSync(path.join(dst, 'towershapes.json'), shapes);
  buildDetail(dst, ids); // what the maps add as they are enlarged: sharper coasts, state borders, water, roads, railways, cities
  const points = { earthquakes: earthquakes(), eruptions: eruptions(), eruptionlist: eruptionlist(), quakedeaths: quakedeaths(), tsunamis: tsunamis(), nuclearaccidents: nuclearaccidents(), airports: airports(), languages: languages(), fossils: fossils(), datacenters: datacenters(), cyclones: cyclones(), rivers: rivers(),
    railways: railways(), roads: roads(), ports: ports(), landforms: landforms(), glaciers: glaciers(), reefs: reefs(), seas: seas(), faults: faults(), eclipses: buildEclipses(), radio: buildRadio(ids), conflicts: buildConflicts(locator(), ids), ...buildPlaces() };
  writeJSON(path.join(dst, 'paleo.json'), buildPaleo(caps, points.fossils), false); // adds the plate of each fossil place
  writeJSON(path.join(dst, 'sky.json'), buildSky(), false);
  buildHistory(dst);
  writeJSON(path.join(dst, 'tsunamihits.json'), waves(), false);
  for (const [id, data] of Object.entries(points)) writeJSON(path.join(dst, `${id}.json`), data, false);
  let photos = 0;
  fs.mkdirSync(path.join(dst, 'photos'), { recursive: true });
  // with those Wikidata files under another kind, and OpenStreetMap's
  if (fs.existsSync(path.join(RAW, 'places', 'tallbuildings.json'))) points.skyscrapers = mergeTall(points.skyscrapers, plainer(readJSON(path.join(RAW, 'places', 'tallbuildings.json')).results.bindings), countryFinder());
  points.skyscrapers = mergeTall(points.skyscrapers, readJSON(EXTRACT), countryFinder());
  points.skyscrapers.rows = review(points.skyscrapers.rows);
  for (const id of ['heritage', 'stadiums', 'dams', 'skyscrapers', 'nuclearaccidents']) {
    const at = points[id].cols.indexOf('photo');
    for (const r of points[id].rows) {
      const q = r[at]?.[0];
      const from = madeHere ? path.join(RAW, 'place-photos', 'webp', `${q}.webp`) : path.join(keep, `${q}.webp`);
      if (q && fs.existsSync(from) && !fs.existsSync(path.join(dst, 'photos', `${q}.webp`))) { fs.copyFileSync(from, path.join(dst, 'photos', `${q}.webp`)); photos++; }
    }
  }
  fs.rmSync(keep, { recursive: true, force: true });
  log(`place photos: ${photos} on the site`);
  writeJSON(path.join(dst, 'speakers.json'), speakers, false);
  writeJSON(path.join(dst, 'signlanguages.json'), buildSigns(ids), false);
  for (const [id, data] of Object.entries(energy)) writeJSON(path.join(dst, `${id}.json`), data, false);
  writeJSON(path.join(dst, 'plates.json'), plates(), false);
  writeJSON(path.join(dst, 'polar.json'), polar(), false);
  const covid = buildCovid(iso3to2, ids);
  writeJSON(path.join(dst, 'covid.json'), covid, false);
  writeJSON(path.join(dst, 'covid-places.json'), buildCovidPlaces(ids, covid.weeks), false);
  writeJSON(path.join(dst, 'covid-vaccines.json'), buildCovidVaccines(iso3to2, ids, covid.weeks), false);
  const src = path.join(RAW, 'layers', 'out');
  for (const f of fs.readdirSync(src).filter((x) => x.endsWith('.webp')).sort()) fs.copyFileSync(path.join(src, f), path.join(dst, f));
  // the height grids of the 3D maps (scripts/python/build_grids.py, build_planets.py) and the planets' names
  for (const f of ['grids.json', 'planets.json', 'moon-names.json', 'mars-names.json', 'mercury-names.json', 'venus-names.json', 'saturn.json']) fs.copyFileSync(path.join(src, f), path.join(dst, f));
  // the species that the search of the species map answers at once (scripts/fetch-species.mjs)
  for (const f of fs.readdirSync(path.join(RAW, 'gbif', 'out')).sort()) fs.copyFileSync(path.join(RAW, 'gbif', 'out', f), path.join(dst, f));
  // which flags fish in each half-degree square, month by month (scripts/python/build_nc.py)
  for (const f of fs.readdirSync(src).filter((x) => /^fishing-flags-\w+\.json$/.test(x)).sort()) fs.copyFileSync(path.join(src, f), path.join(dst, f));
  // the sharper tiles of the picture maps (scripts/python/build_sharp.py), and which of them there are
  const sharp = {};
  for (const f of fs.readdirSync(path.join(src, 'sharp')).filter((x) => x.endsWith('.json')).sort()) {
    const name = f.slice(0, -5);
    sharp[name] = readJSON(path.join(src, 'sharp', f));
    fs.cpSync(path.join(src, 'sharp', name), path.join(dst, 'sharp', name), { recursive: true });
  }
  writeJSON(path.join(dst, 'sharp.json'), sharp, false);
  // layers compiled from large files by scripts/python/build_world.py
  fs.cpSync(path.join(src, 'hospitals'), path.join(dst, 'hospitals'), { recursive: true });
  for (const f of ['ecoregions.json', 'mining.json', 'currents.json', 'hospitals.json', 'timezones.json']) fs.copyFileSync(path.join(src, f), path.join(dst, f));
  writeJSON(path.join(dst, 'slabs.json'), slabs(), false);
  writeJSON(path.join(dst, 'stars3d.json'), nearStars(), false);
  // the maps that move (scripts/python/build_stories.py, the tides of build_world.py and the companies of build_companies.py)
  for (const f of ['flow-sea.json', 'flow-wind.json', 'seasons.json', 'shadows.json', 'seadepth.json', 'kp.json', 'migration.json', 'citygrowth.json', 'nucleartests.json', 'journeys.json', 'tides.json', 'multinationals.json', 'bourses.json', 'humanity.json', 'knownworld.json']) fs.copyFileSync(path.join(src, f), path.join(dst, f));
  for (const d of ['seasons', 'migration']) fs.cpSync(path.join(src, d), path.join(dst, d), { recursive: true });
  const rasters = readJSON(path.join(src, 'rasters.json'));
  // the pictures of the non-commercial sources (scripts/python/build_nc.py), of the mobile network cells
  // (scripts/python/build_cells.py) and of the large files of scripts/python/build_world.py
  for (const f of ['ookla.json', 'gem.json', 'gfw.json', 'cells.json', 'light.json', 'shipdensity.json', 'solaratlas.json', 'windatlas.json', 'aqueduct.json', 'cropgrids.json', 'landcover.json', 'gami.json', 'soilgrids.json', 'hansen.json', 'etopo.json', 'malaria.json', 'healthaccess.json', 'gaia.json', 'got.json', 'gebco.json', 'gsw.json', 'remote.json', 'groundwater.json', 'tzbb.json', 'glw.json', 'permafrost.json']) Object.assign(rasters, readJSON(path.join(src, f)).rasters);
  // the figures of each country are kept apart: only a map or a country page that shows them asks
  const tables = {};
  for (const [name, r] of Object.entries(rasters)) {
    r.values = r.values.map((v) => sig(v, 4));
    if (!r.countries) continue;
    tables[name] = r.countries;
    delete r.countries;
    r.tables = true;
  }
  writeJSON(path.join(dst, 'country-tables.json'), tables, false);
  log(`map layers: ${Object.entries(points).map(([k, d]) => `${k} ${d.rows.length}`).join(', ')}; ${Object.keys(rasters).length} pictures`);
  return { rasters };
}

// GCAT owner codes → ISO 3166 alpha-2 (organisations such as ESA and the former USSR are not countries here)
const GCAT_STATES = { UK: 'GB', J: 'JP', F: 'FR', D: 'DE', I: 'IT', L: 'LU', E: 'ES', UAE: 'AE', N: 'NO', S: 'SE', T: 'TH', B: 'BE', P: 'PT', BGN: 'BG' };
/** Payloads of every country that are in Earth orbit, working or not. */
export function loadSatellites(store, ids) {
  const lines = text('gcat/satcat.tsv').split('\n').filter((l) => l && !l.startsWith('# '));
  const H = lines[0].slice(1).split('\t').map((x) => x.trim());
  const [T, S, P, O] = ['Type', 'State', 'Primary', 'Status'].map((k) => H.indexOf(k));
  const year = Number(/Updated (\d{4})/.exec(text('gcat/satcat.tsv'))[1]);
  const n = {};
  for (const l of lines.slice(1)) {
    const c = l.split('\t').map((x) => x.trim());
    if (c[T]?.[0] !== 'P' || c[P] !== 'Earth' || c[O] !== 'O') continue;
    const id = GCAT_STATES[c[S]] || c[S];
    if (ids.includes(id)) n[id] = (n[id] || 0) + 1;
  }
  for (const [id, v] of Object.entries(n)) store.set('satellites', id, year, v);
}
