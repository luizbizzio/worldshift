#!/usr/bin/env node
// Compiles raw downloads (data/raw) into the validated WorldShift dataset (data/processed).
// Deterministic: the same raw files always produce byte-identical output.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, ROOT, PROCESSED, readJSON, writeJSON, sig, log } from './lib/util.mjs';
import { INDICATORS, CATEGORIES } from './indicators.mjs';
import { SOURCES } from './sources.mjs';
import { buildEntities } from './data/entities.mjs';
import { Store, loadWDI, loadWBAPI, loadExternalDebt, loadEmber, loadOWID, loadILO, loadWBL, loadINFORM, loadHolidays } from './data/stats.mjs';
import { buildStandards } from './data/standards.mjs';
import { buildMap } from './data/geo.mjs';
import { buildFlags } from './data/flags.mjs';
import { buildGuides } from './data/guides.mjs';
import { buildCities, buildUnesco, buildAdvisories, buildVisas, visaRulePages, buildUrban } from './data/extras.mjs';
import { buildLaws } from './data/laws.mjs';
import { buildClimate, KOPPEN } from './data/climate.mjs';
import { buildLayers, loadSatellites } from './data/layers.mjs';
import { buildSpeakers } from './data/languages.mjs';
import { loadMilitary } from './data/military.mjs';
import { loadBlood } from './data/blood.mjs';
import { loadOokla, loadEPI, loadGFW } from './data/noncommercial.mjs';

/** Passport cover photos (free licences) downloaded by fetch-passport-photos.mjs, with credits. */
function passportPhotos(ids) {
  const f = path.join(RAW, 'passport-photos', 'meta.json');
  if (!fs.existsSync(f)) return {};
  const meta = readJSON(f);
  const curated = fs.existsSync(path.join(ROOT, 'data', 'curated', 'passport-photos.json')) ? readJSON(path.join(ROOT, 'data', 'curated', 'passport-photos.json')) : { exclude: {} };
  const out = {};
  for (const id of ids) {
    const m = meta[id];
    if (!m || (curated.exclude?.[id] || []).includes(m.file) || !fs.existsSync(path.join(RAW, 'passport-photos', `${id}.${m.ext}`))) continue;
    if (curated.approved && curated.approved[id] !== m.file) continue; // new picks wait for a manual review
    const webp = fs.existsSync(path.join(RAW, 'passport-photos', 'webp', `${id}.webp`));
    out[id] = { file: m.file.replace(/^File:/, ''), page: m.page, author: m.author, licence: m.licence, licenceUrl: m.licenceUrl, ext: webp ? 'webp' : m.ext };
  }
  // the approved images go next to the processed data (tracked), so `npm run build` works without data/raw
  const dst = path.join(PROCESSED, 'passport-photos');
  fs.rmSync(dst, { recursive: true, force: true });
  fs.mkdirSync(dst, { recursive: true });
  for (const [id, p] of Object.entries(out)) fs.copyFileSync(path.join(RAW, 'passport-photos', p.ext === 'webp' ? 'webp' : '', `${id}.${p.ext}`), path.join(dst, `${id}.${p.ext}`));
  log(`passport photos: ${Object.keys(out).length} with a free licence`);
  return out;
}

const SERIES_FROM = 1960;
export const SCHEMA_VERSION = 1;

async function main() {
  const manifest = readJSON(path.join(RAW, 'manifest.json'));
  const versions = readJSON(path.join(RAW, 'versions.json'));
  const entities = buildEntities();
  const ids = entities.map((e) => e.id);
  const iso3to2 = Object.fromEntries(entities.map((e) => [e.iso3, e.id]));
  iso3to2.XKX = 'XK';
  iso3to2.OWID_KOS = 'XK';
  iso3to2.KSV = 'XK';

  const store = new Store();
  const standards = {};
  await loadWDI(store, iso3to2);
  loadWBAPI(store, iso3to2);
  loadExternalDebt(store, iso3to2);
  loadEmber(store, iso3to2);
  // the World Bank gives only the ice-free part of Greenland as its area (410,000 of 2,166,000
  // km²): those figures and the density worked out from them are left out
  for (const k of ['area', 'land_area', 'density']) store.data[k]?.GL && delete store.data[k].GL;
  loadOWID(store, iso3to2, standards);
  loadILO(store, iso3to2);
  loadWBL(store, iso3to2);
  loadINFORM(store, iso3to2);
  loadSatellites(store, ids);
  loadMilitary(store, iso3to2);
  loadBlood(store, standards);
  loadOokla(store, ids);
  loadEPI(store, iso3to2);
  loadGFW(store, iso3to2);
  const holidaysVersion = loadHolidays(store, ids, standards);
  // the languages spoken in each country, as read from the Factbook for the map
  const spoken = buildSpeakers(ids);
  const speakers = spoken.by;
  const std = buildStandards(entities, standards, speakers);
  for (const [ind, id, year, v] of std.numeric) store.set(ind, id, year, v);
  const clim = buildClimate(ids, standards);
  for (const [ind, id, year, v] of clim.numeric) store.set(ind, id, year, v);

  // Latest values and history
  const issues = [...std.issues];
  // figures known to be wrong at their source (each with its reason in the file) are left out
  for (const w of readJSON(path.join(ROOT, 'data', 'curated', 'withheld.json')).withheld) {
    for (const id of w.id === '*' ? Object.keys(store.data[w.ind] || {}) : [w.id]) {
      const m = store.data[w.ind]?.[id];
      for (const y of m ? [...m.keys()] : []) if (y >= w.from && y <= w.to) m.delete(y);
    }
  }
  const values = {};
  const series = {};
  const coverage = {};
  for (const ind of INDICATORS) {
    const minYear = ind.minYear ?? 2005;
    const per = store.data[ind.id] || {};
    const latest = {};
    for (const id of ids) {
      const m = per[id];
      if (!m) continue;
      let years = [...m.keys()].sort((a, b) => b - a);
      // travel in 2020 and 2021 says more about the pandemic than about the country
      const usual = years.filter((y) => y !== 2020 && y !== 2021);
      if (ind.beforePandemic && usual.some((y) => y >= 2018)) years = usual;
      for (const y of years) {
        if (y < minYear) break;
        const v = m.get(y);
        if (ind.range && (v < ind.range[0] || v > ind.range[1])) {
          issues.push(`${ind.id} ${id} ${y}: value ${v} outside plausible range [${ind.range}] — excluded`);
          continue;
        }
        latest[id] = [sig(v, 6), y];
        break;
      }
      if (ind.ts) {
        const ys = [...m.keys()].filter((y) => y >= SERIES_FROM && (!ind.range || (m.get(y) >= ind.range[0] && m.get(y) <= ind.range[1]))).sort((a, b) => a - b);
        if (ys.length >= 2) {
          const start = ys[0], end = ys[ys.length - 1];
          const arr = [];
          const ok = (v) => !ind.range || (v >= ind.range[0] && v <= ind.range[1]);
          for (let y = start; y <= end; y++) arr.push(m.has(y) && ok(m.get(y)) ? sig(m.get(y), 4) : null);
          (series[ind.id] ||= {})[id] = [start, arr];
        }
      }
    }
    values[ind.id] = latest;
    const yrs = Object.values(latest).map((x) => x[1]);
    coverage[ind.id] = { countries: yrs.length, sovereign: Object.keys(latest).filter((id) => ['un_member', 'un_observer'].includes(entities.find((e) => e.id === id).status)).length, minYear: yrs.length ? Math.min(...yrs) : null, maxYear: yrs.length ? Math.max(...yrs) : null };
    if (!yrs.length) issues.push(`${ind.id}: no data for any country`);
  }

  const map = buildMap(ids);
  for (const e of entities) e.neighbors = map.neighbors[e.id] || [];
  delete map.neighbors;
  const flags = buildFlags(ids);
  const guides = buildGuides(ids);
  const cities = buildCities(ids);
  const lw = buildLaws(entities, cities, iso3to2);
  const fm = readJSON(path.join(ROOT, 'data', 'curated', 'free-movement.json'));
  const freeMove = {};
  for (const ag of fm.agreements) {
    const pairs = ag.pairs || ag.members.flatMap((x) => ag.members.filter((y) => y !== x).map((y) => [x, y]));
    for (const [x, y] of pairs) { if (!ids.includes(x) || !ids.includes(y)) throw new Error(`free movement: unknown code in ${ag.id}`); ((freeMove[x] ||= {})[y] ||= []).push(ag.id); }
  }
  const extras = { freeMove, freeMoveAgreements: fm.agreements.map(({ members, pairs, ...a }) => a), freeMoveChecked: fm.checked, cities, urban: buildUrban(ids), unesco: buildUnesco(ids), advisories: buildAdvisories(ids), visaRules: visaRulePages(), laws: lw.laws, airports: lw.airports, lawSources: lw.meta, climate: clim.climate, koppen: KOPPEN, passportPhotos: passportPhotos(ids), layers: buildLayers(iso3to2, ids, Object.fromEntries(ids.filter((id) => standards[id]?.capitals?.[0]?.lat != null).map((id) => [id, [standards[id].capitals[0].lon, standards[id].capitals[0].lat]])), spoken) };
  const visas = buildVisas(entities);
  for (const id of ids) {
    const e = speakers[id];
    if (!e || !standards[id]?.languages) continue;
    standards[id].languages.spoken = e.l.map(([name, pct, , under]) => ({ name, pct, under: under ? true : undefined }));
    standards[id].languages.year = e.y || undefined;
    standards[id].languages.measure = e.m || undefined;
  }

  // Source registry with retrieval metadata
  // the release a source publishes, where it has one; otherwise its version is the retrieval date
  const allVersions = { ...versions, holidays: holidaysVersion };
  const RELEASE = { cldr: 'cldr', tz: 'tz', tzbb: 'tz', naturalearth: 'naturalEarth', libphonenumber: 'libphonenumber', address: 'libaddressinput', holidays: 'holidays', flags: 'flagIcons', celestial: 'celestial', cliopatria: 'cliopatria' };
  const sources = {};
  for (const [key, s] of Object.entries(SOURCES)) {
    const files = Object.entries(manifest).filter(([k]) => s.files.some((pat) => new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(k)));
    const dates = files.map(([, v]) => v.retrieved.slice(0, 10)).sort();
    const retrieved = dates.length ? dates[dates.length - 1] : null;
    const day = retrieved ? new Date(`${retrieved}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
    sources[key] = {
      ...s,
      attribution: s.attribution.replace('{retrieved}', day),
      version: allVersions[RELEASE[key]] || retrieved,
      versionKind: allVersions[RELEASE[key]] ? 'release' : 'retrieved',
      retrieved,
      checksums: Object.fromEntries(files.map(([k, v]) => [k, v.sha256])),
      indicators: INDICATORS.filter((i) => i.src === key || (key === 'wikidata' && i.src === 'wikidata')).map((i) => i.id),
    };
  }

  const allDates = Object.values(manifest).map((v) => v.retrieved.slice(0, 10)).sort();
  const meta = {
    // bump when the shape of the files in data/processed changes (fields renamed, moved or removed)
    schemaVersion: SCHEMA_VERSION,
    datasetVersion: allDates[allDates.length - 1].replace(/-/g, '.'),
    retrievedFrom: allDates[0],
    retrievedTo: allDates[allDates.length - 1],
    versions: allVersions,
    entities: entities.length,
    sovereign: entities.filter((e) => ['un_member', 'un_observer'].includes(e.status)).length,
    indicators: INDICATORS.length,
    factbookProfiles: std.factbookCount,
  };

  const indicatorMeta = INDICATORS.map((i) => ({ ...i, sourceName: store.meta[i.id]?.sourceName, originalSource: store.meta[i.id]?.originalSource?.slice(0, 300), coverage: coverage[i.id] }));

  writeJSON(path.join(PROCESSED, 'meta.json'), meta);
  writeJSON(path.join(PROCESSED, 'entities.json'), entities);
  writeJSON(path.join(PROCESSED, 'categories.json'), CATEGORIES);
  writeJSON(path.join(PROCESSED, 'indicators.json'), indicatorMeta);
  writeJSON(path.join(PROCESSED, 'values.json'), values, false);
  writeJSON(path.join(PROCESSED, 'series.json'), series, false);
  writeJSON(path.join(PROCESSED, 'standards.json'), Object.fromEntries(ids.map((id) => [id, standards[id]])));
  writeJSON(path.join(PROCESSED, 'map.json'), map, false);
  writeJSON(path.join(PROCESSED, 'flags.json'), flags, false);
  writeJSON(path.join(PROCESSED, 'guides.json'), guides);
  writeJSON(path.join(PROCESSED, 'extras.json'), extras);
  writeJSON(path.join(PROCESSED, 'visas.json'), visas, false);
  writeJSON(path.join(PROCESSED, 'sources.json'), sources);
  writeJSON(path.join(PROCESSED, 'build-notes.json'), issues.sort());
  const size = (f) => (fs.statSync(path.join(PROCESSED, f)).size / 1024).toFixed(0) + ' KiB';
  log(`wrote data/processed: values ${size('values.json')}, series ${size('series.json')}, standards ${size('standards.json')}, map ${size('map.json')}, flags ${size('flags.json')}`);
  log(`${issues.length} build notes written to data/processed/build-notes.json`);
}

main().catch((e) => { console.error(e); process.exit(1); });
