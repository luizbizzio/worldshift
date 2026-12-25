// Static data API for the website: plain JSON and CSV files under /api/v1/, generated at build
// time from data/processed. No server is involved, so every URL is a file that can be cached.
//
//   /api/v1/index.json                  list of endpoints, dataset version, licence notes
//   /api/v1/countries.json | .csv       countries and territories
//   /api/v1/indicators.json | .csv      indicator definitions, units, sources and licences
//   /api/v1/indicators/{id}.json | .csv latest value per country (+ yearly history in JSON)
//   /api/v1/countries/{ISO2}.json       every indicator for one country (latest values)
//   /api/v1/values.csv                  all latest values in one long table
//   /api/v1/sources.json                data sources, versions, licences and required attributions
//   /api/v1/maps.json                   the maps of the website that may be shared, with their source and licence
//   /api/v1/maps/{id}.json | .csv       the places of a map of points (airports, power plants, dams, ...)
//   /api/v1/SHA256SUMS                  SHA-256 of every file above
//
// Sources flagged `nc` (non-commercial licences) are shown on the website only: none of their
// values is written here, and index.json and sources.json list what was left out and why.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, PROCESSED, readJSON } from './lib/util.mjs';
import { sumLines } from './checksums.mjs';
import { MAPS, GROUPS } from '../src/js/maplayers.js';

// Maps of single places (one row each), offered as data. Maps whose substance is a line or an area (rivers, railways, roads,
// faults, pipelines, currents, reefs, storm tracks, ecoregions) or a count per cell (hospitals, mines) are not: their drawing is not in a table.
const POINT_MAPS = new Set(['eruptions', 'tsunamis', 'eclipses', 'meteorites', 'airports', 'power', 'coalmines', 'lng', 'oilgas', 'steel', 'cement', 'ironore', 'chemicals', 'datacenters', 'ports', 'caves', 'dams', 'skyscrapers', 'metros', 'heritage', 'stadiums', 'lighthouses', 'languages', 'fossils', 'observatories', 'launchsites', 'conflicts', 'nuclearaccidents']);
const DROPPED = new Set(['line', 'photo', 'url', 'hls', 'site']); // drawings and pictures of the website, not data
const P = (f) => readJSON(path.join(PROCESSED, f));
const csvCell = (s) => (s === null || s === undefined ? '' : /[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
const csv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';

export function buildApi(out, site) {
  const dir = path.join(out, 'api', 'v1');
  fs.rmSync(path.join(out, 'api'), { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'indicators'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'countries'), { recursive: true });
  const meta = P('meta.json'), entities = P('entities.json'), all = P('indicators.json'), values = P('values.json'), series = P('series.json'), sources = P('sources.json');
  const nc = (k) => !!sources[k]?.nc;
  const indicators = all.filter((i) => !nc(i.src));
  const write = (f, data) => fs.writeFileSync(path.join(dir, f), typeof data === 'string' ? data : JSON.stringify(data));
  let files = 0;
  const w = (f, d) => { write(f, d); files++; };
  const notice = {
    dataset: meta.datasetVersion,
    schemaVersion: meta.schemaVersion,
    license: 'Each value keeps the licence of its source (see sources.json): mostly CC BY 4.0, CC BY 3.0 IGO and public domain. Credit the source named for each indicator.',
    shareAlike: 'Values whose source is under CC BY-SA 4.0 or ODbL 1.0 (the license field of each indicator says so) must be shared under that same licence when you publish them again or a database built from them.',
    nonCommercial: 'Data under non-commercial licences is shown on the website only. None of it is part of this API; index.json lists what is left out.',
    documentation: `${site}/data`,
  };
  const src = (k) => ({ id: k, name: sources[k]?.name, dataset: sources[k]?.dataset, version: sources[k]?.version, retrieved: sources[k]?.retrieved, license: sources[k]?.license, licenseUrl: sources[k]?.licenseUrl, attribution: sources[k]?.attribution });

  const countries = entities.map((e) => ({ id: e.id, iso3: e.iso3, name: e.name, status: e.status, continent: e.continent, subregion: e.subregion, incomeGroup: e.incomeGroup || null }));
  w('countries.json', { ...notice, count: countries.length, countries });
  w('countries.csv', csv([['id', 'iso3', 'name', 'status', 'continent', 'subregion', 'income_group'], ...countries.map((c) => [c.id, c.iso3, c.name, c.status, c.continent, c.subregion, c.incomeGroup])]));

  const indMeta = indicators.map((i) => ({ id: i.id, label: i.label, unit: i.unit || '', category: i.cat, description: i.desc, history: !!i.ts, source: i.src, sourceSeries: i.sourceName || null, code: i.code, license: sources[i.src]?.license, countries: i.coverage?.countries }));
  w('indicators.json', { ...notice, count: indMeta.length, indicators: indMeta });
  w('indicators.csv', csv([['id', 'label', 'unit', 'category', 'description', 'has_history', 'source', 'source_code', 'license', 'countries'], ...indMeta.map((i) => [i.id, i.label, i.unit, i.category, i.description, i.history, sources[i.source]?.name, i.code, i.license, i.countries])]));

  const name = Object.fromEntries(entities.map((e) => [e.id, e.name]));
  const long = [['country_id', 'country', 'indicator_id', 'indicator', 'value', 'year', 'unit']];
  for (const i of indicators) {
    const v = values[i.id] || {};
    const latest = Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([id, [value, year]]) => ({ id, country: name[id], value, year }));
    const history = i.ts && series[i.id] ? Object.fromEntries(Object.entries(series[i.id]).map(([id, [start, arr]]) => [id, arr.map((x, k) => [start + k, x]).filter(([, x]) => x !== null)])) : undefined;
    w(`indicators/${i.id}.json`, { ...notice, indicator: indMeta.find((m) => m.id === i.id), source: src(i.src), latest, ...(history ? { history } : {}) });
    w(`indicators/${i.id}.csv`, csv([['country_id', 'country', 'value', 'year'], ...latest.map((r) => [r.id, r.country, r.value, r.year])]));
    for (const r of latest) long.push([r.id, r.country, i.id, i.label, r.value, r.year, i.unit || '']);
  }
  w('values.csv', csv(long));
  for (const e of entities) {
    const vals = Object.fromEntries(indicators.filter((i) => values[i.id]?.[e.id]).map((i) => [i.id, { value: values[i.id][e.id][0], year: values[i.id][e.id][1], unit: i.unit || '', source: i.src }]));
    w(`countries/${e.id}.json`, { ...notice, country: countries.find((c) => c.id === e.id), values: vals });
  }
  // what the website shows and this API does not carry, so that nobody takes the gap for an error
  const notInApi = {
    reason: 'Non-commercial licence: shown on the website only. Get the data from its publisher, under the publisher’s terms.',
    sources: Object.keys(sources).filter(nc).map((k) => ({ ...src(k), url: sources[k].url })),
    indicators: all.filter((i) => nc(i.src)).map((i) => ({ id: i.id, label: i.label, source: i.src, license: sources[i.src].license, page: `${site}/rankings/${i.id}` })),
  };
  w('sources.json', { ...notice, sources: Object.keys(sources).filter((k) => !nc(k)).map(src), notInApi: notInApi.sources });

  // the maps of the website: a catalogue of those that may be shared, and the places of each map of points
  fs.mkdirSync(path.join(dir, 'maps'), { recursive: true });
  const group = Object.fromEntries(GROUPS);
  const kept = Object.values(MAPS).filter((m) => !nc(m.src) && m.kind !== 'live' && m.kind !== 'alias' && !m.live);
  const left = Object.values(MAPS).filter((m) => nc(m.src)).map((m) => ({ id: m.id, label: m.label, source: m.src, license: sources[m.src].license, page: `${site}/maps/${m.id}` }));
  const pointMaps = [];
  for (const m of kept) {
    if (m.kind !== 'points' || !POINT_MAPS.has(m.id)) continue;
    const file = path.join(PROCESSED, 'layers', `${m.file || m.id}.json`);
    const layer = readJSON(file);
    const cols = layer.cols.filter((c) => !DROPPED.has(c));
    const at = cols.map((c) => layer.cols.indexOf(c));
    const rows = layer.rows.map((r) => at.map((i) => r[i]));
    w(`maps/${m.id}.json`, { ...notice, map: { id: m.id, label: m.label, description: m.desc, page: `${site}/maps/${m.id}` }, source: src(m.src), ...(Array.isArray(m.also?.[0]) ? { alsoFrom: m.also.map(([key]) => src(key)) } : {}), columns: cols, count: rows.length, places: rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]]))) });
    w(`maps/${m.id}.csv`, csv([cols, ...rows]));
    pointMaps.push(m.id);
  }
  const mapList = kept.map((m) => ({
    id: m.id, title: m.label, group: group[m.group] || null, kind: m.kind, description: typeof m.desc === 'string' ? m.desc : '', page: `${site}/maps/${m.id}`,
    source: m.src ? { id: m.src, name: sources[m.src]?.name, license: sources[m.src]?.license } : null,
    data: pointMaps.includes(m.id) ? { json: `/api/v1/maps/${m.id}.json`, csv: `/api/v1/maps/${m.id}.csv` } : null,
  }));
  w('maps.json', { ...notice, count: mapList.length, withData: pointMaps.length, maps: mapList, notInApi: { reason: 'Non-commercial licence: shown on the website only.', maps: left, live: 'Maps that read live data from another server show it only on the website.' } });
  w('index.json', {
    name: 'WorldShift open data API', version: 1, ...notice,
    endpoints: {
      countries: '/api/v1/countries.json', countriesCsv: '/api/v1/countries.csv',
      indicators: '/api/v1/indicators.json', indicatorsCsv: '/api/v1/indicators.csv',
      indicator: '/api/v1/indicators/{indicator_id}.json', indicatorCsv: '/api/v1/indicators/{indicator_id}.csv',
      country: '/api/v1/countries/{ISO2}.json', allValuesCsv: '/api/v1/values.csv', sources: '/api/v1/sources.json',
      maps: '/api/v1/maps.json', mapPlaces: '/api/v1/maps/{map_id}.json', mapPlacesCsv: '/api/v1/maps/{map_id}.csv',
      checksums: '/api/v1/SHA256SUMS',
    },
    example: '/api/v1/indicators/life_exp.json',
    notInApi,
  });
  // SHA-256 of every file above (check a download with `sha256sum -c SHA256SUMS`)
  write('SHA256SUMS', sumLines(dir).join('\n') + '\n');
  return files + 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(ROOT, 'scripts', 'build-api.mjs')) {
  console.log(`[worldshift] api: ${buildApi(path.join(ROOT, 'dist'), 'https://worldshift.org')} files`);
}
