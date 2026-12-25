#!/usr/bin/env node
// Downloads every raw dataset used by WorldShift into data/raw/<source>/ and records a
// manifest (URL, retrieval time, size, SHA-256). Raw files are not committed; the compiled,
// validated output in data/processed/ is. Re-running this script plus `npm run data`
// reproduces the processed dataset.
//
// Usage: node scripts/fetch.mjs [source ...] [--force] [--rebuild]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parsePorts } from './data/ports.mjs';
import { ECLIPSE_CATALOG, eclipseTables } from './data/eclipses.mjs';
import { RAW, ROOT, PROCESSED, download, ensureDir, log, readJSON, writeJSON, sha256 } from './lib/util.mjs';
import { openZip } from './lib/zip.mjs';
import { ITEMS_QUERY, PROPERTY_QUERIES, pickItems } from './wikidata-queries.mjs';

export const VERSIONS = {
  cldr: '48.0.0', // matches the CLDR version bundled with Node 26 ICU (used for formatting examples)
  tz: '2026f',
  naturalEarth: 'v5.1.2',
  libphonenumber: 'v9.0.44',
  libaddressinput: '81eb9628382b07d371d8ea0b11badf7de3857fd5',
  holidays: '0.109',
  flagIcons: 'v7.6.0',
  celestial: '7e720a3de062059d4c5400a379146a601d9010e0',
  cliopatria: '04b4e06bb4cce4f4834a057efbd23d4453619256',
};

const CLDR_FILES = [
  'cldr-core/supplemental/territoryInfo.json',
  'cldr-core/supplemental/weekData.json',
  'cldr-core/supplemental/measurementData.json',
  'cldr-core/supplemental/currencyData.json',
  'cldr-core/supplemental/likelySubtags.json',
  'cldr-core/supplemental/calendarPreferenceData.json',
  'cldr-core/supplemental/unitPreferenceData.json',
  'cldr-core/supplemental/territoryContainment.json',
  'cldr-core/supplemental/timeData.json',
  'cldr-core/supplemental/codeMappings.json',
  'cldr-core/supplemental/languageData.json',
  'cldr-core/scriptMetadata.json',
  'cldr-core/availableLocales.json',
  'cldr-localenames-full/main/en/territories.json',
  'cldr-localenames-full/main/en/languages.json',
  'cldr-localenames-full/main/en/scripts.json',
  'cldr-numbers-full/main/en/currencies.json',
];

const OWID_GRAPHER = [
  'median-age',
  'average-monthly-surface-temperature',
  'human-development-index',
  'migrant-stock-share',
  'share-of-the-population-that-are-international-migrants',
  // FAOSTAT food balances (CC BY 4.0) via Our World in Data
  'daily-per-capita-caloric-supply',
  'meat-supply-per-person',
  'fruit-consumption-per-capita',
  'vegetable-consumption-per-capita',
  // V-Dem (CC BY-SA 4.0) and UN population projections (CC BY 3.0 IGO) via Our World in Data
  'electoral-democracy-index',
  'freedom-of-expression-index',
  'human-rights-index-vdem',
  // Federation of American Scientists (CC BY 4.0) via Our World in Data
  'nuclear-warhead-stockpiles',
  'population-with-un-projections',
];

/** World maps that are pictures: NASA GIBS layers, one request per frame (scripts/python/build_layers.py). */
export const GIBS_YEAR = 2024;
/** The monthly maps also offer every year of this span (as far as NASA has it). */
export const GIBS_YEARS = [2000, 2025];
const GIBS_MONTHLY = ['airtemp', 'vegetation', 'seatemp', 'wind', 'rain', 'aerosol', 'snow', 'methane', 'plankton', 'landtemp', 'soilmoisture', 'salinity', 'carbonmonoxide', 'watervapour', 'albedo'];
/** Maps whose month is the mean of several days (the others are one monthly picture): the days asked for. */
const GIBS_DAYS = { snow: ['01', '08', '15', '22'], plankton: ['01', '05', '09', '13', '17', '21', '25', '28'] };
/** The year of the pictures that carry no year in their name, where it is not GIBS_YEAR: PACE flies since February 2024, so 2025 is the first full year. */
const GIBS_MAIN_YEAR = { plankton: 2025, salinity: 2025 }; // SMAP has no monthly picture for 2024
/**
 * A large download of a dataset that never changes (a fixed edition) is not asked for again where its
 * compiled output is already in data/processed, as in the monthly update on GitHub (which runs with
 * --force): the output is put back where `npm run data` expects it, with the date and checksums of the
 * files it was made from. Without --force, raw files that are there are compiled from as usual;
 * `--rebuild` downloads what is missing and compiles again. `files` are names in data/processed/layers, `pictures`
 * names of rasters, whose frames and sharper tiles go with them.
 */
function keptBuilt(id, raw, { files = [], pictures = [] }) {
  if (process.argv.includes('--rebuild') || (!force && raw.every((key) => fs.existsSync(path.join(RAW, key))))) return false;
  const held = path.join(PROCESSED, 'layers');
  const sources = path.join(PROCESSED, 'sources.json');
  const source = fs.existsSync(sources) ? readJSON(sources)[id] : null;
  if (!source?.checksums || ![...files, ...pictures.map((p) => `${p}.webp`)].every((f) => fs.existsSync(path.join(held, f)))) return false;
  log(`${id}: keeping what is already compiled (--rebuild downloads and compiles it again)`);
  const out = path.join(RAW, 'layers', 'out');
  ensureDir(path.join(out, 'sharp'));
  for (const f of files) fs.copyFileSync(path.join(held, f), path.join(out, f));
  if (pictures.length) {
    const rasters = heldRasters();
    const sharp = readJSON(path.join(held, 'sharp.json'));
    for (const name of pictures) {
      const frames = rasters[name].frames?.filter(Boolean) || [];
      for (const f of [name, ...frames.map((x) => `${name}-${x}`)]) if (fs.existsSync(path.join(held, `${f}.webp`))) fs.copyFileSync(path.join(held, `${f}.webp`), path.join(out, `${f}.webp`));
      if (!sharp[name]) continue;
      fs.cpSync(path.join(held, 'sharp', name), path.join(out, 'sharp', name), { recursive: true });
      writeJSON(path.join(out, 'sharp', `${name}.json`), sharp[name]);
    }
    writeJSON(path.join(out, `${id}.json`), { rasters: Object.fromEntries(pictures.map((p) => [p, rasters[p]])) });
  }
  for (const key of raw) if (source.checksums[key]) manifest[key] = { url: source.url, retrieved: `${source.retrieved}T00:00:00.000Z`, sha256: source.checksums[key] };
  saveManifest();
  return true;
}

/** Runs one of the Python scripts of scripts/python. */
const run = (script, ...args) => execFileSync(python(), [path.join(ROOT, 'scripts', 'python', script), ...args], { stdio: 'inherit' });

/** The compiled entries of the pictures, each with its figures by country put back. */
function heldRasters() {
  const { rasters } = readJSON(path.join(PROCESSED, 'extras.json')).layers;
  const file = path.join(PROCESSED, 'layers', 'country-tables.json');
  const tables = fs.existsSync(file) ? readJSON(file) : {};
  for (const [name, r] of Object.entries(rasters)) {
    if (tables[name]) r.countries = tables[name];
    delete r.tables;
  }
  return rasters;
}

/** Puts the compiled cell pictures of data/processed back where `npm run data` expects them, with
 *  the date and checksum of the file they were made from. */
function keepCells(key) {
  const held = path.join(PROCESSED, 'layers');
  if (!fs.existsSync(path.join(held, 'sharp.json'))) throw new Error(`opencellid: nothing compiled to keep; download data/raw/${key} by hand`);
  const out = path.join(RAW, 'layers', 'out');
  ensureDir(out);
  for (const f of fs.readdirSync(held).filter((x) => /^cells\w*\.webp$/.test(x))) fs.copyFileSync(path.join(held, f), path.join(out, f));
  ensureDir(path.join(out, 'sharp'));
  for (const [name, index] of Object.entries(readJSON(path.join(held, 'sharp.json'))).filter(([k]) => k.startsWith('cells'))) {
    fs.cpSync(path.join(held, 'sharp', name), path.join(out, 'sharp', name), { recursive: true });
    writeJSON(path.join(out, 'sharp', `${name}.json`), index);
  }
  const rasters = heldRasters();
  writeJSON(path.join(out, 'cells.json'), { rasters: Object.fromEntries(Object.entries(rasters).filter(([k]) => k.startsWith('cells'))) });
  const source = readJSON(path.join(PROCESSED, 'sources.json')).opencellid;
  manifest[key] = { url: 'https://opencellid.org/downloads.php', retrieved: `${source.retrieved}T00:00:00.000Z`, sha256: source.checksums[key] };
  saveManifest();
}

const python = () => process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

/** The quarter of Ookla's speed test tiles. */
const OOKLA = { year: 2026, quarter: 3 };
/** The last full year of M-Lab's country statistics. */
export const MLAB_YEAR = 2024;
const GIBS = [
  ['nightlights', 'VIIRS_Black_Marble', ['2016-01-01'], 4000],
  ['nightlights-2012', 'VIIRS_Black_Marble', ['2012-01-01'], 4000],
  ['lightning', 'LIS_High_Resolution_Full_Climatology_Combined_Flash_Rate_Climatology', [''], 3600],
  ['popdensity', 'GPW_Population_Density_2020', [''], 4000],
  // the earlier editions of the same grid, for the map's timeline (one colour map for all)
  ...[2000, 2005, 2010, 2015].map((y) => [`popdensity-${y}`, `GPW_Population_Density_${y}`, [''], 4000, 'GPW_Population_Density_2020']),
  // height of the land: the ASTER global elevation model in its colour index, read back to metres
  ['topo', 'ASTER_GDEM_Color_Index', [''], 4000],
  // snow: the SMAP model, which covers both hemispheres (the AMSR2 product GIBS serves stops at
  // the equator); four days a month, averaged by build_layers.py
  ['snow', 'SMAP_L4_Snow_Mass', Array.from({ length: 48 }, (_, i) => `${GIBS_YEAR}-${String((i >> 2) + 1).padStart(2, '0')}-${['01', '08', '15', '22'][i & 3]}`), 2400, 'SMAP_Snow_Mass'],
  // chlorophyll of the sea, from the PACE satellite (since 2024): eight days of each month, averaged by build_layers.py
  ['plankton', 'OCI_PACE_Chlorophyll_a', Array.from({ length: 96 }, (_, i) => `${GIBS_MAIN_YEAR.plankton}-${String((i >> 3) + 1).padStart(2, '0')}-${GIBS_DAYS.plankton[i & 7]}`), 2400, 'MODIS_Chlorophyll'],
  ...[['vegetation', 'MODIS_Terra_L3_NDVI_Monthly', 'MODIS_L3_NDVI'], ['seatemp', 'MODIS_Aqua_L3_SST_Thermal_4km_Day_Monthly', 'MODIS_Sea_Surface_Temperature'],
    ['airtemp', 'MERRA2_2m_Air_Temperature_Monthly'], ['rain', 'GLDAS_Surface_Total_Precipitation_Rate_Monthly'], ['wind', 'MERRA2_Surface_Wind_Speed_Monthly'],
    ['aerosol', 'MERRA2_Total_Aerosol_Optical_Thickness_550nm_Scattering_Monthly'],
    ['methane', 'AIRS_L3_Methane_400hPa_Volume_Mixing_Ratio_Monthly_Day', 'AIRS_Methane_Volume_Mixing_Ratio'],
    ['landtemp', 'MODIS_Terra_L3_Land_Surface_Temp_Monthly_Day', 'MODIS_Land_Surface_Temp'], ['soilmoisture', 'GLDAS_Underground_Soil_Moisture_Monthly'],
    ['salinity', 'SMAP_L3_Sea_Surface_Salinity_CAP_Monthly', 'SMAP_Sea_Surface_Salinity'], ['carbonmonoxide', 'AIRS_L3_Carbon_Monoxide_500hPa_Volume_Mixing_Ratio_Monthly_Day', 'AIRS_Carbon_Monoxide_Volume_Mixing_Ratio'],
    ['watervapour', 'MERRA2_Total_Precipitable_Water_Vapor_Monthly'], ['albedo', 'MERRA2_Surface_Albedo_Monthly']]
    .map(([id, layer, colors]) => [id, layer, Array.from({ length: 12 }, (_, m) => `${GIBS_MAIN_YEAR[id] ?? GIBS_YEAR}-${String(m + 1).padStart(2, '0')}-01`), 1440, colors]),
];

/** Fossil groups of the fossil map: file name and taxa asked for. */
const FOSSILS = [
  ['dinosaurs', 'Dinosauria^Aves'], ['pterosaurs', 'Pterosauria'], ['marine', 'Ichthyosauria,Plesiosauria,Mosasauridae'], ['trilobites', 'Trilobita'],
  ['ammonites', 'Ammonoidea'], ['elephants', 'Proboscidea'], ['cats', 'Machairodontinae'], ['humans', 'Hominini'],
];

/** [mineral, metric] asked of Our World in Data's minerals explorer. */
const MINERALS = [...['lithium', 'cobalt', 'nickel', 'graphite', 'rare_earths', 'manganese', 'tin', 'vanadium'].map((m) => [m, 'production']),
  ...['lithium', 'cobalt', 'nickel', 'rare_earths'].map((m) => [m, 'reserves'])];

const ILO_INDICATORS = [
  'HOW_TEMP_SEX_NB_A', // Average weekly hours actually worked per employed person
  'EAR_INEE_CUR_NB_A', // Monthly minimum wage by currency
  'EAR_EMTM_SEX_CUR_NB_A', // Median monthly earnings of employees by sex and currency
  'EAR_EMTA_SEX_CUR_NB_A', // Average monthly earnings of employees by sex and currency
];

const WB_API = [
  // ICP 2021 price level indices (World = 100) by expenditure category
  ...['9100000', '1101000', '9060000', '1107000', '1107300', '1108000', '1111000', '9080000', '9120000', '1103000', '1102000', '9110000'].map((s) => ({
    file: `icp2021_${s}.json`,
    url: `https://api.worldbank.org/v2/sources/90/country/all/series/${s}/classification/PX.WL/time/YR2021?format=json&per_page=1000`,
  })),
  // Worldwide Governance Indicators, scores 0-100
  ...['VA', 'GE', 'RL', 'CC'].map((s) => ({
    file: `wgi_${s}.json`,
    url: `https://api.worldbank.org/v2/sources/3/country/all/series/GOV_WGI_${s}.SC/time/all?format=json&per_page=20000`,
  })),
  // Global Findex: made or received a digital payment
  { file: 'findex_g20.any.json', url: 'https://api.worldbank.org/v2/sources/28/country/all/series/g20.any/time/all?format=json&per_page=20000' },
  { file: 'findex_account.json', url: 'https://api.worldbank.org/v2/sources/28/country/all/series/account.t.d/time/all?format=json&per_page=20000' },
];

const WBL_FILES = [
  { file: 'WBL26-Parenthood.xlsx', url: 'https://wbl.worldbank.org/content/dam/sites/wbl/documents/2026/2026-02-18-WBL26-6-Parenthood-Data.xlsx' },
  { file: 'WBL26-Pension.xlsx', url: 'https://wbl.worldbank.org/content/dam/sites/wbl/documents/2026/2026-02-18-WBL26-10-Pension-Data.xlsx' },
  { file: 'WBL24-1.0-Panel.xlsx', url: 'https://wbl.worldbank.org/content/dam/sites/wbl/documents/2024/WBL2024-1-0-Historical-Panel-Data.xlsx' },
];

const manifestFile = path.join(RAW, 'manifest.json');
const manifest = fs.existsSync(manifestFile) ? readJSON(manifestFile) : {};
const force = process.argv.includes('--force');
/** Writes the manifest, keeping entries another fetch run added in the meantime. */
function saveManifest() {
  const disk = fs.existsSync(manifestFile) ? readJSON(manifestFile) : {};
  for (const [k, v] of Object.entries(disk)) if (!(k in manifest)) manifest[k] = v;
  writeJSON(manifestFile, manifest);
}

async function get(source, file, url, init, { optional = false } = {}) {
  const dest = path.join(RAW, source, file);
  const key = `${source}/${file}`;
  if (!force && fs.existsSync(dest) && manifest[key]) return dest;
  log(`fetch ${key}`);
  try {
    const info = await download(url, dest, init);
    manifest[key] = { url, retrieved: new Date().toISOString(), ...info };
    saveManifest();
  } catch (err) {
    if (!optional) throw err;
    log(`optional source unavailable: ${key} (${err.message})`);
    return null;
  }
  return dest;
}

/**
 * The other years of the monthly maps, into data/raw/history. NASA is asked which days each layer
 * has; a month whose picture is already built (data/processed/layers) is not asked for again, even
 * with --force: past months do not change.
 */
async function gibsHistory(bbox) {
  const built = path.join(PROCESSED, 'layers');
  const jobs = [];
  for (const [id, layer, , w] of GIBS.filter(([id]) => GIBS_MONTHLY.includes(id))) {
    const domain = await get('history', `${id}.domain.xml`, `https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/wmts.cgi?SERVICE=WMTS&REQUEST=DescribeDomains&VERSION=1.0.0&LAYER=${layer}&TileMatrixSet=2km`);
    const spans = (/<Domain>([^<]*)<\/Domain>/.exec(fs.readFileSync(domain, 'utf8'))?.[1] || '').split(',').map((s) => s.split('/'));
    const has = (day) => spans.some(([from, to]) => day >= from && day <= to);
    for (let y = GIBS_YEARS[0]; y <= GIBS_YEARS[1]; y++) {
      if (y === (GIBS_MAIN_YEAR[id] ?? GIBS_YEAR)) continue;
      for (let m = 1; m <= 12; m++) {
        const month = `${y}-${String(m).padStart(2, '0')}`;
        if (fs.existsSync(path.join(built, `${id}-${month}.webp`))) continue;
        // snow and plankton are the mean of several days of the month; the others are monthly pictures
        for (const d of GIBS_DAYS[id] || ['01']) {
          const day = `${month}-${d}`;
          if (has(day)) jobs.push([`${id}-${GIBS_DAYS[id] ? day : month}.png`, `https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=${layer}&STYLES=&FORMAT=image/png&TRANSPARENT=TRUE&CRS=EPSG:3857&BBOX=${bbox}&WIDTH=${w}&HEIGHT=${Math.round((w * 2305) / 4000)}&TIME=${day}`]);
        }
      }
    }
  }
  log(`monthly maps, other years: ${jobs.length} pictures to check`);
  let next = 0, failed = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const [file, url] = jobs[next++];
      const dest = path.join(RAW, 'history', file);
      if (fs.existsSync(dest) && manifest[`history/${file}`]) continue;
      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        ok = !!(await get('history', file, url, undefined, { optional: true }));
        if (!ok) await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
      }
      if (!ok) failed++;
      await new Promise((r) => setTimeout(r, 150));
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (failed) log(`monthly maps: ${failed} pictures could not be downloaded; those months are left out until the next run`);
}

const SOURCES = {
  async passportphotos() {
    const { fetchPassportPhotos } = await import('./fetch-passport-photos.mjs');
    await fetchPassportPhotos({ force });
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    execFileSync(py, [path.join(ROOT, 'scripts', 'python', 'shrink_passport_photos.py')], { stdio: 'inherit' });
    const buf = fs.readFileSync(path.join(RAW, 'passport-photos', 'meta.json'));
    manifest['passport-photos/meta.json'] = { url: 'Wikimedia Commons / Wikipedia APIs', retrieved: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
    saveManifest();
  },
  // Photographs of World Heritage sites, high dams and large stadiums, with their credits (needs the places of `npm run fetch places`)
  async placephotos() {
    const { fetchPlacePhotos } = await import('./fetch-place-photos.mjs');
    await fetchPlacePhotos({ force });
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    execFileSync(py, [path.join(ROOT, 'scripts', 'python', 'shrink_place_photos.py')], { stdio: 'inherit' });
    const buf = fs.readFileSync(path.join(RAW, 'place-photos', 'meta.json'));
    manifest['place-photos/meta.json'] = { url: 'Wikidata and Wikimedia Commons APIs', retrieved: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
    saveManifest();
  },
  // Radio Browser (public domain): the radio stations its checks found working and that have coordinates,
  // ten thousand at a time. Only the addresses of streams are kept, never any sound.
  async radiobrowser() {
    const PAGE = 10000;
    for (let n = 0; n < 8; n++) {
      const file = `stations-${n}.json`;
      const dest = await get('radiobrowser', file, `https://de1.api.radio-browser.info/json/stations/search?has_geo_info=true&hidebroken=true&order=name&limit=${PAGE}&offset=${n * PAGE}`);
      if (readJSON(dest).length < PAGE) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    // which of them a browser can play, asked again only for a new list
    const dir = path.join(RAW, 'radiobrowser'), age = (f) => (fs.existsSync(path.join(dir, f)) ? fs.statSync(path.join(dir, f)).mtimeMs : 0);
    if (age('checked.json') < age('stations-0.json')) execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'check-radio.mjs')], { stdio: 'inherit', env: { ...process.env, UV_THREADPOOL_SIZE: '128' } });
  },
  // Daily ERA5 weather at each capital (2021–2024) from Open-Meteo's historical API (data CC BY 4.0).
  // Needs data/processed/standards.json for capital coordinates (run build-data once first).
  // Normals for a fixed past period never change, so existing files are kept even with --force,
  // and requests are paced to stay within the free API's hourly and daily limits.
  async openmeteo() {
    const stdFile = path.join(ROOT, 'data', 'processed', 'standards.json');
    if (!fs.existsSync(stdFile)) { log('openmeteo: no processed standards yet, skipped'); return; }
    const standards = readJSON(stdFile);
    for (const [id, s] of Object.entries(standards)) {
      const c = s.capitals?.[0];
      if (c?.lat == null) continue;
      const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${c.lat.toFixed(3)}&longitude=${c.lon.toFixed(3)}&start_date=2021-01-01&end_date=2024-12-31&daily=temperature_2m_mean,precipitation_sum&timezone=GMT`;
      const known = manifest[`openmeteo/${id}.json`];
      if (known?.url.split('&')[0] === url.split('&')[0] && fs.existsSync(path.join(RAW, 'openmeteo', `${id}.json`))) continue;
      delete manifest[`openmeteo/${id}.json`]; // the capital moved: ask again
      await get('openmeteo', `${id}.json`, url, undefined, { optional: true });
      await new Promise((r) => setTimeout(r, 23000));
    }
  },
  async wdi() {
    const zipPath = await get('wdi', 'WDI_CSV.zip', 'https://databankfiles.worldbank.org/public/ddpext_download/WDI_CSV.zip');
    const zip = openZip(zipPath);
    for (const name of ['WDICSV.csv', 'WDISeries.csv', 'WDICountry.csv']) {
      const out = path.join(RAW, 'wdi', name);
      if (!force && fs.existsSync(out)) continue;
      log(`extract wdi/${name}`);
      fs.writeFileSync(out, zip.read(name));
    }
  },
  async wbapi() {
    for (const { file, url } of WB_API) await get('wbapi', file, url);
  },
  async ember() {
    await get('ember', 'generation-yearly.csv', 'https://files.ember-energy.org/public-downloads/generation/outputs/release_generation_yearly_global.csv');
  },
  // external debt: what countries report each quarter, and the yearly statistics for those that do not
  async extdebt() {
    await get('extdebt', 'qeds.json', 'https://api.worldbank.org/v2/sources/22/country/all/series/DT.DOD.DECT.CD.AR.US/time/all?format=json&per_page=30000');
    await get('extdebt', 'ids.json', 'https://api.worldbank.org/v2/country/all/indicator/DT.DOD.DECT.CD?format=json&per_page=30000&date=1998:2060');
  },
  async cldr() {
    for (const f of CLDR_FILES) {
      await get('cldr', f.replace(/\//g, '__'), `https://raw.githubusercontent.com/unicode-org/cldr-json/${VERSIONS.cldr}/cldr-json/${f}`);
    }
    await get('cldr', 'LICENSE', `https://raw.githubusercontent.com/unicode-org/cldr-json/${VERSIONS.cldr}/LICENSE`);
  },
  async wikidata() {
    const sparql = (query) => ({
      method: 'POST',
      headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ query }).toString(),
    });
    const itemsFile = await get('wikidata', 'items.json', 'https://query.wikidata.org/sparql', sparql(ITEMS_QUERY));
    const items = pickItems(readJSON(itemsFile));
    writeJSON(path.join(RAW, 'wikidata', 'selected-items.json'), items);
    for (const [name, build] of Object.entries(PROPERTY_QUERIES)) {
      await get('wikidata', `${name}.json`, 'https://query.wikidata.org/sparql', sparql(build(items)));
    }
    // The query service's label service occasionally returns the bare Q-id instead of the
    // English label. Collect such entities and resolve their labels with wbgetentities.
    const unresolved = new Set();
    for (const name of Object.keys(PROPERTY_QUERIES)) {
      for (const b of readJSON(path.join(RAW, 'wikidata', `${name}.json`)).results.bindings) {
        for (const [k, v] of Object.entries(b)) if (k.endsWith('Label') && /^Q\d+$/.test(v.value)) unresolved.add(v.value);
      }
    }
    const ids = [...unresolved].sort();
    const labelsFile = path.join(RAW, 'wikidata', 'labels.json');
    const labels = {};
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50).join('|');
      const tmp = path.join(RAW, 'wikidata', `labels-${i}.tmp.json`);
      await download(`https://www.wikidata.org/w/api.php?action=wbgetentities&props=labels&languages=en|mul&format=json&ids=${batch}`, tmp);
      const j = readJSON(tmp);
      for (const [q, e] of Object.entries(j.entities || {})) if (e.labels?.en || e.labels?.mul) labels[q] = (e.labels.en || e.labels.mul).value;
      fs.unlinkSync(tmp);
    }
    writeJSON(labelsFile, labels);
    log(`wikidata: resolved ${Object.keys(labels).length}/${ids.length} missing labels`);
  },
  async libphonenumber() {
    await get('libphonenumber', 'PhoneNumberMetadata.xml', `https://raw.githubusercontent.com/google/libphonenumber/${VERSIONS.libphonenumber}/resources/PhoneNumberMetadata.xml`);
    await get('libphonenumber', 'ShortNumberMetadata.xml', `https://raw.githubusercontent.com/google/libphonenumber/${VERSIONS.libphonenumber}/resources/ShortNumberMetadata.xml`);
    await get('libphonenumber', 'LICENSE', `https://raw.githubusercontent.com/google/libphonenumber/${VERSIONS.libphonenumber}/LICENSE`);
  },
  async libaddressinput() {
    // Address metadata (Google, CC BY 4.0) as published in the libaddressinput repository.
    await get('libaddressinput', 'countryinfo.txt', `https://raw.githubusercontent.com/google/libaddressinput/${VERSIONS.libaddressinput}/testdata/countryinfo.txt`);
  },
  async tz() {
    await get('tz', 'zone.tab', `https://raw.githubusercontent.com/eggert/tz/${VERSIONS.tz}/zone.tab`);
  },
  async naturalearth() {
    await get('naturalearth', 'ne_50m_admin_0_countries.geojson', `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${VERSIONS.naturalEarth}/geojson/ne_50m_admin_0_countries.geojson`);
    for (const f of ['ne_50m_rivers_lake_centerlines', 'ne_50m_lakes', 'ne_50m_admin_1_states_provinces', 'ne_10m_admin_1_states_provinces_lines', 'ne_10m_admin_0_countries', 'ne_10m_populated_places']) await get('naturalearth', `${f}.geojson`, `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${VERSIONS.naturalEarth}/geojson/${f}.geojson`);
  },
  async owid() {
    await get('owid', 'owid-co2-data.csv', 'https://nyc3.digitaloceanspaces.com/owid-public/data/co2/owid-co2-data.csv');
    for (const slug of OWID_GRAPHER) {
      const ok = await get('owid', `${slug}.csv`, `https://ourworldindata.org/grapher/${slug}.csv?v=1&csvType=full&useColumnShortNames=true`, {}, { optional: true });
      if (ok) await get('owid', `${slug}.metadata.json`, `https://ourworldindata.org/grapher/${slug}.metadata.json?v=1&csvType=full&useColumnShortNames=true`, {}, { optional: true });
    }
  },
  // mine production and reserves of critical minerals: U.S. Geological Survey figures (public
  // domain) as Our World in Data gives them. Series that also draw on the British Geological Survey,
  // whose terms are for non-commercial study only, are refused.
  async minerals() {
    for (const [mineral, metric] of MINERALS) {
      const query = `mineral=${mineral}&metric=${metric}${metric === 'production' ? '&type=mine' : ''}&measure=absolute&v=1&csvType=full&useColumnShortNames=true`;
      const meta = await get('minerals', `${mineral}-${metric}.metadata.json`, `https://ourworldindata.org/grapher/minerals.metadata.json?${query}`);
      const cited = Object.values(readJSON(meta).columns).map((c) => c.citationShort || '').join(' ');
      if (!/USGS/.test(cited) || /BGS/.test(cited)) throw new Error(`minerals: ${mineral} ${metric} now comes from "${cited}"`);
      await get('minerals', `${mineral}-${metric}.csv`, `https://ourworldindata.org/grapher/minerals.csv?${query}`);
      await new Promise((r) => setTimeout(r, 700));
    }
  },
  // the path tables of the central solar eclipses of 2001 to 2100 (Fred Espenak, NASA's GSFC)
  async eclipses() {
    const catalogue = await get('eclipses', 'catalogue.html', ECLIPSE_CATALOG);
    for (const table of eclipseTables(fs.readFileSync(catalogue, 'latin1'))) {
      const file = table.split('/')[1];
      if (!force && fs.existsSync(path.join(RAW, 'eclipses', file)) && manifest[`eclipses/${file}`]) continue;
      await get('eclipses', file, `https://eclipse.gsfc.nasa.gov/SEpath/${table}`);
      await new Promise((r) => setTimeout(r, 400));
    }
    // the elements of each, from which the shadow of any minute is worked out
    const names = eclipseTables(fs.readFileSync(catalogue, 'latin1')).map((t) => t.split('/')[1].replace('path.html', ''));
    if (keptBuilt('eclipses', names.map((n) => `eclipses/elements/${n}.html`), { files: ['shadows.json'] })) return;
    for (const n of names) {
      if (!force && fs.existsSync(path.join(RAW, 'eclipses', 'elements', `${n}.html`)) && manifest[`eclipses/elements/${n}.html`]) continue;
      await get('eclipses', `elements/${n}.html`, `https://eclipse.gsfc.nasa.gov/SEbeselm/SEbeselm${Number(n.slice(2, 6)) <= 2050 ? 2001 : 2051}/${n}beselm.html`);
      await new Promise((r) => setTimeout(r, 400));
    }
    run('build_stories.py', 'shadows');
  },
  async ilo() {
    for (const id of ILO_INDICATORS) {
      await get('ilo', `${id}.csv`, `https://rplumber.ilo.org/data/indicator/?id=${id}&format=.csv&type=code`);
    }
  },
  async factbook() {
    const zipPath = await get('factbook', 'factbook.json.zip', 'https://codeload.github.com/factbook/factbook.json/zip/refs/heads/master');
    const zip = openZip(zipPath);
    const outDir = path.join(RAW, 'factbook', 'json');
    ensureDir(outDir);
    for (const e of zip.entries) {
      const m = /\/([a-z-]+)\/([a-z]{2})\.json$/.exec(e.name);
      if (!m) continue;
      fs.writeFileSync(path.join(outDir, `${m[2]}.json`), zip.read(e.name));
    }
  },
  async flags() {
    await get('flags', 'flag-icons.zip', `https://codeload.github.com/lipis/flag-icons/zip/refs/tags/${VERSIONS.flagIcons}`);
  },
  async wikivoyage() {
    // Country articles from English Wikivoyage (CC BY-SA 4.0), as plain text with section
    // headings, plus the revision id so every excerpt can be attributed to an exact version.
    const rows = readJSON(path.join(RAW, 'wikidata', 'wikivoyage.json')).results.bindings;
    const titles = {};
    for (const b of rows) titles[b.code.value] ||= b.title.value;
    const dir = path.join(RAW, 'wikivoyage');
    ensureDir(dir);
    for (const [code, title] of Object.entries(titles).sort()) {
      const file = path.join(dir, `${code}.json`);
      if (!force && fs.existsSync(file)) continue;
      const url = `https://en.wikivoyage.org/w/api.php?action=query&prop=extracts|revisions|info&rvprop=ids|timestamp&inprop=url&explaintext=1&exsectionformat=wiki&redirects=1&format=json&titles=${encodeURIComponent(title)}`;
      await get('wikivoyage', `${code}.json`, url);
      await new Promise((r) => setTimeout(r, 250));
    }
  },
  async wup() {
    // UN DESA World Urbanization Prospects 2025: cities (urban centres) by Degree of Urbanisation (CC BY 3.0 IGO)
    await get('wup', 'WUP2025-DB-DEGURBA-Cities-Population-Surface-Data.csv.gz', 'https://population.un.org/wup/assets/Download/Cities/WUP2025-DB-DEGURBA-Cities-Population-Surface-Data.csv.gz');
    run('build_stories.py', 'cities');
  },
  async geonames() {
    // GeoNames cities with more than 15,000 inhabitants (CC BY 4.0)
    await get('geonames', 'cities15000.zip', 'https://download.geonames.org/export/dump/cities15000.zip');
  },
  async unesco() {
    // UNESCO's World Heritage List (CC BY-SA 4.0)
    await get('whc', 'whc001.json', 'https://data.unesco.org/api/explore/v2.1/catalog/datasets/whc001/exports/json');
  },
  async ucdp() {
    // UCDP Georeferenced Event Dataset, version 26.1 (CC BY 4.0): every event with deaths since 1989
    await get('ucdp', 'ged261-csv.zip', 'https://ucdp.uu.se/downloads/ged/ged261-csv.zip');
  },
  async gdat() {
    // Global Dam Tracker 1 (CC BY 4.0): a shapefile in a ZIP
    await get('gdat', 'GDAT_v1.zip', 'https://zenodo.org/api/records/7616852/files/GDAT_data_v1.zip/content');
  },
  async meteorites() {
    // the Meteoritical Society's list as NASA published it; NASA's own download stopped, so it is the copy of the Internet Archive
    await get('meteorites', 'landings.csv', 'https://web.archive.org/web/20250202095648id_/https://data.nasa.gov/api/views/gh4g-9sfh/rows.csv');
  },
  async workers() {
    // World Bank, Employing Workers (CC BY 4.0): paid annual leave
    await get('employing-workers', 'panel.xlsx', 'https://www.worldbank.org/content/dam/misc/employing-workers/EW04-20_Panel_Dataset_Regulations-of-Employment_2003-2019.xlsx');
  },
  async ports() {
    // the busiest container ports of the English Wikipedia (CC BY-SA 4.0) and, for each of their
    // articles, the coordinates Wikidata has (CC0)
    const page = await get('ports', 'containers.json', 'https://en.wikipedia.org/w/api.php?action=parse&format=json&formatversion=2&page=List_of_busiest_container_ports&prop=wikitext|revid');
    const titles = parsePorts(readJSON(page).parse.wikitext).map((p) => p.title);
    // articles that only redirect are asked under the name they lead to
    const lead = await get('ports', 'redirects.json', `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&titles=${encodeURIComponent(titles.slice(0, 50).join('|'))}`);
    const lead2 = titles.length > 50 ? await get('ports', 'redirects-2.json', `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&titles=${encodeURIComponent(titles.slice(50, 100).join('|'))}`) : null;
    const lead3 = titles.length > 100 ? await get('ports', 'redirects-3.json', `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&titles=${encodeURIComponent(titles.slice(100, 150).join('|'))}`) : null;
    const to = Object.fromEntries([lead, lead2, lead3].filter(Boolean).flatMap((x) => readJSON(x).query.redirects || []).map((r) => [r.from, r.to]));
    const names = [...new Set(titles.map((t) => to[t] || t))];
    const query = `SELECT ?title ?coord WHERE { VALUES ?title { ${names.map((n) => `${JSON.stringify(n)}@en`).join(' ')} } ?article schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title ; schema:about ?item . ?item wdt:P625 ?coord . }`;
    await get('ports', 'coords.json', 'https://query.wikidata.org/sparql', { method: 'POST', headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ query }).toString() });
  },
  async metros() {
    // the metro systems of the English Wikipedia (CC BY-SA 4.0) and, for each city and system, the coordinates Wikidata has (CC0)
    const page = await get('metros', 'list.json', 'https://en.wikipedia.org/w/api.php?action=parse&format=json&formatversion=2&page=List_of_metro_systems&prop=wikitext|revid');
    const { parseMetros } = await import('./data/metros.mjs');
    const systems = parseMetros(readJSON(page).parse.wikitext);
    const titles = [...new Set(systems.flatMap((s) => [s.city, s.system]).filter(Boolean))];
    // articles that only redirect are asked under the name they lead to
    for (let i = 0; i * 50 < titles.length; i++) await get('metros', `redirects-${i + 1}.json`, `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&titles=${encodeURIComponent(titles.slice(i * 50, i * 50 + 50).join('|'))}`);
    const to = Object.fromEntries(fs.readdirSync(path.join(RAW, 'metros')).filter((f) => /^redirects-\d+\.json$/.test(f)).flatMap((f) => readJSON(path.join(RAW, 'metros', f)).query.redirects || []).map((r) => [r.from, r.to]));
    const names = [...new Set(titles.map((t) => to[t] || t))];
    const query = `SELECT ?title ?coord WHERE { VALUES ?title { ${names.map((n) => `${JSON.stringify(n)}@en`).join(' ')} } ?article schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title ; schema:about ?item . ?item wdt:P625 ?coord }`;
    await get('metros', 'coords.json', 'https://query.wikidata.org/sparql', { method: 'POST', headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ query }).toString() });
  },
  async geoid() {
    // the EGM96 geoid of the U.S. National Geospatial-Intelligence Agency (public domain), as the
    // PROJ project publishes it; today's relief comes from the PALEOMAP download of `paleo`
    await get('geoid', 'us_nga_egm96_15.tif', 'https://cdn.proj.org/us_nga_egm96_15.tif');
    await get('geoid', 'us_nga_README.txt', 'https://cdn.proj.org/us_nga_README.txt');
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    execFileSync(py, [path.join(ROOT, 'scripts', 'python', 'build_grids.py')], { stdio: 'inherit' });
  },
  // USGS Slab2 (CC0): the depth lines of the subducting plates, from the survey's map server, which
  // gives one line for each request. The model does not change: a few hundred small requests, paced.
  async slab2() {
    const dest = path.join(RAW, 'slab2', 'contours.json');
    if (!force && fs.existsSync(dest) && manifest['slab2/contours.json']) return;
    const url = 'https://earthquake.usgs.gov/arcgis/rest/services/eq/slab2_depth/MapServer/0/query';
    const ask = async (query) => {
      for (let attempt = 1; ; attempt++) {
        try {
          const r = await fetch(`${url}?${query}&f=json`, { headers: { 'User-Agent': 'data-pipeline/1.0' }, signal: AbortSignal.timeout(60000) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const j = await r.json();
          if (j.error) throw new Error(j.error.message);
          return j;
        } catch (err) {
          if (attempt >= 5) throw new Error(`slab2: ${err.message}`, { cause: err });
          await new Promise((ok) => setTimeout(ok, 4000 * attempt));
        }
      }
    };
    const ids = (await ask('where=1%3D1&returnIdsOnly=true')).objectIds.sort((a, b) => a - b);
    const lines = new Array(ids.length);
    let next = 0;
    const worker = async () => {
      while (next < ids.length) {
        const i = next++;
        const f = (await ask(`objectIds=${ids[i]}&outFields=depth,region&outSR=4326&geometryPrecision=2`)).features?.[0];
        if (!f) throw new Error(`slab2: line ${ids[i]} is missing`);
        lines[i] = { depth: f.attributes.depth, region: f.attributes.region, paths: f.geometry.paths };
        await new Promise((ok) => setTimeout(ok, 150));
        if ((i + 1) % 100 === 0) log(`slab2: ${i + 1} of ${ids.length} lines`);
      }
    };
    await Promise.all([worker(), worker()]);
    ensureDir(path.dirname(dest));
    writeJSON(dest, { lines }, false);
    const buf = fs.readFileSync(dest);
    manifest['slab2/contours.json'] = { url, retrieved: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
    saveManifest();
  },
  // heights of the Moon (LRO LOLA) and of Mars (MGS MOLA), 16 pixels per degree, the official names
  // of their features, and a picture of each surface (NASA, public domain); the same for Mercury (MESSENGER)
  async planets() {
    const pds = 'https://pds-geosciences.wustl.edu';
    for (const ext of ['img', 'lbl']) {
      await get('planets', `moon.${ext}`, `${pds}/lro/lro-l-lola-3-rdr-v1/lrolol_1xxx/data/lola_gdr/cylindrical/img/ldem_16.${ext}`);
      await get('planets', `mars.${ext}`, `${pds}/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg016/megt90n000eb.${ext}`);
    }
    for (const body of ['moon', 'mars', 'mercury', 'venus']) await get('planets', `${body}-names.zip`, `https://asc-planetarynames-data.s3.us-west-2.amazonaws.com/${body.toUpperCase()}_nomenclature_center_pts.zip`);
    await get('planets', 'moon-photo.tif', 'https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/lroc_color_poles_4k.tif');
    // the Viking colour mosaic of Mars as NASA's Solar System Treks cuts it: 16 by 8 tiles make 4096 by 2048
    const tiles = 'https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm/3';
    for (let row = 0; row < 8; row++) for (let col = 0; col < 16; col++) await get('planets', `mars-photo/${row}-${col}.jpg`, `${tiles}/${row}/${col}.jpg`);
    await get('planets', 'mercury-dem.tif', 'https://planetarymaps.usgs.gov/mosaic/Mercury_Messenger_USGS_DEM_Global_665m_v2.tif');
    const messenger = 'https://trek.nasa.gov/tiles/Mercury/EQ/Mercury_MESSENGER_MDIS_Basemap_EnhancedColor_Mosaic_Global_665m/1.0.0/default/default028mm/3';
    for (let row = 0; row < 8; row++) for (let col = 0; col < 16; col++) await get('planets', `mercury-photo/${row}-${col}.jpg`, `${messenger}/${row}/${col}.jpg`);
    // twice as sharp, for when the visitor comes close: the fourth level of the same tiles (32 by 16)
    await get('planets', 'moon-photo-8k.tif', 'https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004700/a004720/lroc_color_poles_8k.tif');
    const grey = 'https://trek.nasa.gov/tiles/Mercury/EQ/Mercury_MESSENGER_MDIS_Basemap_BDR_Mosaic_Global_166m/1.0.0/default/default028mm';
    for (let row = 0; row < 8; row++) for (let col = 0; col < 16; col++) await get('planets', `mercury-grey/${row}-${col}.jpg`, `${grey}/3/${row}/${col}.jpg`);
    for (const [folder, base] of [['mars-photo-sharp', tiles.replace(/\/3$/, '/4')], ['mercury-grey-sharp', `${grey}/4`], ['mercury-photo-sharp', messenger.replace(/\/3$/, '/4')]]) {
      for (let row = 0; row < 16; row++) for (let col = 0; col < 32; col++) await get('planets', `${folder}/${row}-${col}.jpg`, `${base}/${row}/${col}.jpg`);
    }
    // Venus: the Magellan topography and radar mosaic
    await get('planets', 'venus-dem.tif', 'https://planetarymaps.usgs.gov/mosaic/Venus_Magellan_Topography_Global_4641m_v02.tif');
    const radar = 'https://trek.nasa.gov/tiles/Venus/EQ/Venus_Magellan_C3-MDIR_Global_Mosaic_2025m/1.0.0/default/default028mm';
    for (const [folder, level, rows] of [['venus-radar', 3, 8], ['venus-radar-sharp', 4, 16]]) {
      for (let row = 0; row < rows; row++) for (let col = 0; col < rows * 2; col++) await get('planets', `${folder}/${row}-${col}.png`, `${radar}/${level}/${row}/${col}.png`);
    }
    // Saturn: the measured density of its rings and a natural colour picture for their colours
    const rss = 'https://pds-rings.seti.org/holdings/volumes/CORSS_8xxx/CORSS_8001/data/Rev007/Rev007E/Rev007E_RSS_2005_123_X43_E/RSS_2005_123_X43_E_TAU_10KM';
    await get('planets', 'saturn/rings-e.tab', `${rss}.TAB`);
    await get('planets', 'saturn/rings-e.lbl', `${rss}.LBL`);
    await get('planets', 'saturn/portrait.jpg', 'https://images-assets.nasa.gov/image/PIA06193/PIA06193~large.jpg');
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    execFileSync(py, [path.join(ROOT, 'scripts', 'python', 'build_planets.py')], { stdio: 'inherit' });
  },
  // HYG star database (CC BY-SA 4.0): Hipparcos, Yale Bright Star and Gliese catalogues joined
  async stars() {
    await get('hyg', 'hyg_v44.csv.gz', 'https://codeberg.org/astronexus/hyg/media/branch/main/data/hyg/CURRENT/hyg_v44.csv.gz');
  },
  async places() {
    // places mapped from Wikidata (CC0): large stadiums, astronomical observatories and lighthouses
    const post = (query) => ({ method: 'POST', headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ query }).toString() });
    const label = 'SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }';
    const QUERIES = {
      heritage: `SELECT ?site ?siteLabel ?whs ?coord ?start ?crit WHERE { ?site wdt:P757 ?whs ; p:P1435 ?st ; wdt:P625 ?coord . ?st ps:P1435 wd:Q9259 . OPTIONAL { ?st pq:P580 ?start } OPTIONAL { ?site wdt:P2614 ?c . ?c rdfs:label ?crit . FILTER(LANG(?crit) = "en") } ${label} }`,
      stadiums: `SELECT ?s ?sLabel ?coord ?cap ?inc WHERE { ?s wdt:P31/wdt:P279* wd:Q483110 ; wdt:P1083 ?cap ; wdt:P625 ?coord . FILTER(?cap >= 40000) OPTIONAL { ?s wdt:P571 ?inc } ${label} }`,
      dams: `SELECT ?d ?dLabel ?coord ?h ?inc ?riverLabel WHERE { ?d wdt:P31/wdt:P279* wd:Q12323 ; p:P2048/psn:P2048/wikibase:quantityAmount ?h ; wdt:P625 ?coord . FILTER(?h >= 100) OPTIONAL { ?d wdt:P571 ?inc } OPTIONAL { ?d wdt:P4614 ?river } ${label} }`,
      observatories: `SELECT ?o ?oLabel ?coord ?alt ?inc WHERE { ?o wdt:P31/wdt:P279* wd:Q1254933 ; wdt:P625 ?coord . OPTIONAL { ?o p:P2044/psn:P2044/wikibase:quantityAmount ?alt } OPTIONAL { ?o wdt:P571 ?inc } ${label} }`,
      caves: `SELECT ?c ?cLabel ?coord ?len ?depth WHERE { ?c wdt:P31/wdt:P279* wd:Q35509 ; wdt:P625 ?coord . OPTIONAL { ?c p:P2043/psn:P2043/wikibase:quantityAmount ?len } OPTIONAL { ?c p:P4511/psn:P4511/wikibase:quantityAmount ?depth } ${label} }`,
      sinkholes: `SELECT ?c ?cLabel ?coord ?depth WHERE { ?c wdt:P31/wdt:P279* wd:Q188734 ; wdt:P625 ?coord . OPTIONAL { ?c p:P4511/psn:P4511/wikibase:quantityAmount ?depth } ${label} }`,
      canyons: `SELECT ?c ?cLabel ?coord ?len ?depth WHERE { ?c wdt:P31/wdt:P279* wd:Q150784 ; wdt:P625 ?coord . OPTIONAL { ?c p:P2043/psn:P2043/wikibase:quantityAmount ?len } OPTIONAL { ?c p:P4511/psn:P4511/wikibase:quantityAmount ?depth } ${label} }`,
      hospitals: `SELECT ?h ?hLabel ?coord ?inc WHERE { ?h wdt:P31/wdt:P279* wd:Q16917 ; wdt:P625 ?coord ; wdt:P571 ?inc . ${label} }`,
      skyscrapers: `SELECT ?s ?sLabel ?coord ?h ?fl ?inc ?open ?iso WHERE { ?s wdt:P31/wdt:P279* wd:Q11303 ; wdt:P625 ?coord ; p:P2048/psn:P2048/wikibase:quantityAmount ?h . FILTER(?h >= 150) OPTIONAL { ?s wdt:P1101 ?fl } OPTIONAL { ?s wdt:P571 ?inc } OPTIONAL { ?s wdt:P1619 ?open } OPTIONAL { ?s wdt:P17/wdt:P297 ?iso } ${label} }`,
      // tall buildings that Wikidata files under a plainer kind (a tower block, a hotel, a residential building)
      tallbuildings: `SELECT ?s ?sLabel ?coord ?h ?fl ?inc ?open ?gone ?iso ?st ?t ?tLabel WHERE { ?s wdt:P1101 ?fl ; wdt:P625 ?coord ; p:P2048/psn:P2048/wikibase:quantityAmount ?h . FILTER(?h >= 150 && ?h <= 900) ?s wdt:P31 ?t . OPTIONAL { ?s wdt:P571 ?inc } OPTIONAL { ?s wdt:P1619 ?open } OPTIONAL { ?s wdt:P576 ?gone } OPTIONAL { ?s wdt:P5817 ?st } OPTIONAL { ?s wdt:P17/wdt:P297 ?iso } SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,pt,es,de,fr,it,tr". } }`,
      lighthouses: `SELECT ?l ?lLabel ?coord ?inc ?h WHERE { ?l wdt:P31 wd:Q39715 ; wdt:P625 ?coord . OPTIONAL { ?l wdt:P571 ?inc } OPTIONAL { ?l p:P2048/psn:P2048/wikibase:quantityAmount ?h } ${label} }`,
    };
    for (const [name, query] of Object.entries(QUERIES)) {
      await get('places', `${name}.json`, 'https://query.wikidata.org/sparql', post(query), { optional: true });
      await new Promise((r) => setTimeout(r, 1500));
    }
    // the launch sites of GCAT (CC BY 4.0)
    await get('gcat', 'sites.tsv', 'https://planet4589.org/space/gcat/tsv/tables/sites.tsv', undefined, { optional: true });
    await get('gcat', 'launchlog.tsv', 'https://planet4589.org/space/gcat/tsv/derived/launchlog.tsv', undefined, { optional: true });
  },
  async advisories() {
    // U.S. Department of State travel advisories (U.S. Government work, public domain)
    await get('advisories', 'us-state-dept.json', 'https://cadataapi.state.gov/api/TravelAdvisories');
  },
  async visas() {
    // Wikipedia "Visa requirements for X citizens" articles (CC BY-SA 4.0), as wikitext
    const listFile = await get('visas', '_list.json', 'https://en.wikipedia.org/w/api.php?action=query&list=categorymembers&cmtitle=Category:Visa_requirements_by_nationality&cmlimit=500&cmtype=page&format=json');
    const titles = readJSON(listFile).query.categorymembers.map((m) => m.title);
    for (const title of titles) {
      const slug = title.replace(/^Visa requirements for /, '').replace(/[^\w]+/g, '_');
      await get('visas', `${slug}.json`, `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(title)}&prop=wikitext|revid&format=json&formatversion=2`);
      await new Promise((r) => setTimeout(r, 150));
    }
  },
  async wikitables() {
    // Wikipedia tables (CC BY-SA 4.0): paid public holidays, sockets and
    // voltages with the International Electrotechnical Commission's list
    const pages = ['List_of_minimum_annual_leave_by_country', 'Mains_electricity_by_country'];
    for (const p of pages) await get('wikitables', `${p}.json`, `https://en.wikipedia.org/w/api.php?action=parse&page=${p}&prop=wikitext|revid&format=json&formatversion=2`);
  },
  async roadsigns() {
    // OpenStreetMap (ODbL): how many roads of a place carry a speed limit, and how many of those
    // are in miles per hour (see data/curated/road-units.json). Asked one place at a time of the
    // free Overpass server; what has arrived is kept, so a run that stops goes on from there.
    const dest = path.join(RAW, 'osm', 'speed-units.json');
    const { candidates } = readJSON(path.join(ROOT, 'data', 'curated', 'road-units.json'));
    if (force) delete manifest['osm/speed-units.json'];
    if (manifest['osm/speed-units.json'] && fs.existsSync(dest)) return;
    const url = 'https://overpass-api.de/api/interpreter';
    const counts = !force && fs.existsSync(dest) ? readJSON(dest) : {};
    ensureDir(path.dirname(dest));
    for (const id of candidates) {
      if (counts[id]) continue;
      const query = `[out:json][timeout:90];area["ISO3166-1"="${id}"]->.a;way(area.a)[highway][maxspeed];out count;way(area.a)[highway][maxspeed~"mph"];out count;`;
      for (let attempt = 1; !counts[id]; attempt++) {
        try {
          const r = await fetch(url, { method: 'POST', headers: { 'User-Agent': 'WorldShift-data-pipeline/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ data: query }).toString(), signal: AbortSignal.timeout(120000) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const j = await r.json();
          // a server too busy to finish answers 200 with a remark instead of counts
          if (j.remark || j.elements?.length !== 2) throw new Error(j.remark || 'no counts');
          const [all, mph] = j.elements.map((e) => Number(e.tags.total));
          counts[id] = { all, mph };
          writeJSON(dest, counts);
          log(`road signs ${id}: ${mph} of ${all} in mph`);
        } catch (err) {
          if (attempt >= 20) throw new Error(`road signs ${id}: ${err.message}`, { cause: err });
          await new Promise((ok) => setTimeout(ok, 20000));
        }
      }
      await new Promise((ok) => setTimeout(ok, 5000));
    }
    const buf = fs.readFileSync(dest);
    manifest['osm/speed-units.json'] = { url, retrieved: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
    saveManifest();
  },
  async datacenters() {
    // OpenStreetMap (ODbL): everything mapped as a data center, with one point each
    const dest = path.join(RAW, 'osm', 'datacenters.json');
    if (!force && fs.existsSync(dest) && manifest['osm/datacenters.json']) return;
    const url = 'https://overpass-api.de/api/interpreter';
    const query = '[out:json][timeout:180];(nwr["telecom"="data_center"];nwr["building"="data_center"];);out center tags;';
    for (let attempt = 1; ; attempt++) {
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'User-Agent': 'WorldShift-data-pipeline/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ data: query }).toString(), signal: AbortSignal.timeout(240000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json();
        if (j.remark || !(j.elements?.length > 1000)) throw new Error(j.remark || 'too few places');
        ensureDir(path.dirname(dest));
        writeJSON(dest, { elements: j.elements.map((e) => ({ lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon, tags: { name: e.tags?.name, operator: e.tags?.operator, man_made: e.tags?.man_made } })) });
        break;
      } catch (err) {
        if (attempt >= 6) throw new Error(`data centers: ${err.message}`, { cause: err });
        await new Promise((ok) => setTimeout(ok, 30000));
      }
    }
    const buf = fs.readFileSync(dest);
    manifest['osm/datacenters.json'] = { url, retrieved: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
    saveManifest();
  },
  async cliopatria() {
    // Cliopatria (Seshat project, CC BY 4.0): outlines of states and civilizations since 3400 BCE
    await get('cliopatria', 'cliopatria.geojson.zip', `https://raw.githubusercontent.com/Seshat-Global-History-Databank/cliopatria/${VERSIONS.cliopatria}/cliopatria.geojson.zip`);
  },
  // people and cropland since 10,000 BCE (HYDE 3.3, CC BY 4.0), from the copy its users keep for programs on Zenodo
  async hyde() {
    const made = fs.existsSync(path.join(PROCESSED, 'layers')) ? fs.readdirSync(path.join(PROCESSED, 'layers')).filter((f) => /^((people|fields)-.*\.webp|humanity\.json)$/.test(f)) : [];
    if (made.length && keptBuilt('hyde', ['hyde/population.nc', 'hyde/cropland.nc'], { files: made })) return;
    for (const f of ['population', 'cropland']) await get('hyde', `${f}.nc`, `https://zenodo.org/api/records/23208896/files/${f}.nc/content`);
    run('build_people.py');
  },
  async gbif() {
    const dir = path.join(RAW, 'gbif');
    if (!force && manifest['gbif/out/species.json']) return;
    if (force) fs.rmSync(path.join(dir, 'cache'), { recursive: true, force: true });
    const { fetchSpecies } = await import('./fetch-species.mjs');
    await fetchSpecies(dir);
    const buf = fs.readFileSync(path.join(dir, 'out', 'species.json'));
    manifest['gbif/out/species.json'] = { url: 'https://api.gbif.org/v1/', retrieved: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
    saveManifest();
  },
  async histflags() {
    const { fetchHistoryFlags } = await import('./fetch-history-flags.mjs');
    const dir = path.join(RAW, 'histflags');
    if (!force && manifest['histflags/flags.json']) return;
    await fetchHistoryFlags(dir);
    const buf = fs.readFileSync(path.join(dir, 'flags.json'));
    manifest['histflags/flags.json'] = { url: 'Wikidata and Wikimedia Commons APIs', retrieved: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
    saveManifest();
  },
  async histtexts() {
    const { fetchHistoryTexts } = await import('./fetch-history-flags.mjs');
    const dir = path.join(RAW, 'histtexts');
    if (!force && manifest['histtexts/texts.json']) return;
    await fetchHistoryTexts(dir);
    const buf = fs.readFileSync(path.join(dir, 'texts.json'));
    manifest['histtexts/texts.json'] = { url: 'https://en.wikipedia.org/w/api.php', retrieved: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
    saveManifest();
  },
  async treaties() {
    // UN Treaty Collection: parties to the 1949 Geneva and 1968 Vienna Conventions on Road Traffic
    const ua = { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WorldShift-data-pipeline/1.0)' } };
    await get('treaties', 'road-traffic-1968.html', 'https://treaties.un.org/Pages/ViewDetailsIII.aspx?src=TREATY&mtdsg_no=XI-B-19&chapter=11&Temp=mtdsg3&clang=_en', ua);
    await get('treaties', 'road-traffic-1949.html', 'https://treaties.un.org/Pages/ViewDetailsV.aspx?src=TREATY&mtdsg_no=XI-B-1&chapter=11&clang=_en', ua);
  },
  async airports() {
    // OurAirports (public domain)
    await get('ourairports', 'airports.csv', 'https://davidmegginson.github.io/ourairports-data/airports.csv');
  },
  async layers() {
    // the crop of the site's Web Mercator map (80°N to 56°S), in metres
    const R = 6378137, y = (lat) => R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    const bbox = [-Math.PI * R, y(-56), Math.PI * R, y(80)].map((v) => v.toFixed(2)).join(',');
    for (const [id, layer, times, w, colors = layer] of GIBS) {
      await get('layers', `${id}.colormap.xml`, `https://gibs.earthdata.nasa.gov/colormaps/v1.3/${colors}.xml`, undefined, { optional: id.startsWith('nightlights') });
      for (const t of times) {
        await get('layers', `${id}${times.length > 12 ? '-' + t.slice(5, 10) : times.length > 1 ? '-' + t.slice(5, 7) : ''}.png`, `https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=${layer}&STYLES=&FORMAT=image/png&TRANSPARENT=TRUE&CRS=EPSG:3857&BBOX=${bbox}&WIDTH=${w}&HEIGHT=${Math.round((w * 2305) / 4000)}${t ? '&TIME=' + t : ''}`);
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    await gibsHistory(bbox);
    // Beck et al. (2023) Köppen-Geiger maps (CC BY 4.0); Weiss et al. (2018) travel time to cities (CC BY 4.0);
    // Williams et al. (2020) human footprint (CC0)
    await get('layers', 'koppen_geiger_tif.zip', 'https://ndownloader.figshare.com/files/61012822');
    await get('layers', 'travel_time.tif', 'https://data.malariaatlas.org/geoserver/Accessibility/ows?service=WCS&version=2.0.1&request=GetCoverage&coverageId=Accessibility__201501_Global_Travel_Time_to_Cities&format=image/geotiff&scaleSize=i(3600),j(1450)', undefined, { optional: true });
    await get('layers', 'human_footprint.zip', 'https://zenodo.org/api/records/3998095/files/Human_footprint_maps.zip/content');
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    execFileSync(py, [path.join(ROOT, 'scripts', 'python', 'build_layers.py')], { stdio: 'inherit' });
  },
  async hazards() {
    // USGS earthquakes of magnitude 6.5 and above since 1950 (public domain), NOAA NCEI/WDS volcanic
    // eruptions and tsunamis (U.S. Government work), Bird (2003) plate boundaries (ODC-By)
    await get('hazards', 'earthquakes.csv', 'https://earthquake.usgs.gov/fdsnws/event/1/query?format=csv&minmagnitude=6.5&starttime=1950-01-01&eventtype=earthquake&orderby=time');
    for (const [name, kind] of [['eruptions', 'volcanoes'], ['tsunamis', 'tsunamis/events'], ['runups', 'tsunamis/runups'], ['quakedeaths', 'earthquakes']]) {
      const first = await get('hazards', `${name}-1.json`, `https://www.ngdc.noaa.gov/hazel/hazard-service/api/v1/${kind}?itemsPerPage=200&page=1`);
      const n = readJSON(first).totalPages;
      for (let i = 2; i <= n; i++) await get('hazards', `${name}-${i}.json`, `https://www.ngdc.noaa.gov/hazel/hazard-service/api/v1/${kind}?itemsPerPage=200&page=${i}`);
    }
    await get('hazards', 'plates.json', 'https://raw.githubusercontent.com/fraxen/tectonicplates/master/GeoJSON/PB2002_boundaries.json');
    // NOAA IBTrACS v04r01 (public domain): the tracks of tropical cyclones since 1980
    await get('hazards', 'ibtracs.csv', 'https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.since1980.list.v04r01.csv');
    run('build_stories.py', 'seasons');
  },
  async rivers() {
    // Natural Earth 1:10m (public domain): rivers and lakes, railways, roads, ports, time zones,
    // named regions (for deserts), glaciers, reefs and seas
    for (const f of ['ne_10m_rivers_lake_centerlines', 'ne_10m_lakes', 'ne_10m_railroads', 'ne_10m_roads', 'ne_10m_ports', 'ne_10m_geography_regions_polys', 'ne_10m_glaciated_areas', 'ne_10m_reefs', 'ne_10m_geography_marine_polys']) {
      await get('naturalearth', `${f}.geojson`, `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${VERSIONS.naturalEarth}/geojson/${f}.geojson`);
    }
  },
  async mlab() {
    // Measurement Lab (CC0): speed tests of each country in a year. Each file has a row for every day and
    // bucket of a histogram; only the daily medians and counts are kept.
    const year = MLAB_YEAR, dest = path.join(RAW, 'mlab', `speeds-${year}.json`);
    if (!force && fs.existsSync(dest) && manifest[`mlab/speeds-${year}.json`]) return;
    // every country and territory with a two-letter code in the Natural Earth outlines
    const ids = [...new Set(readJSON(path.join(RAW, 'naturalearth', 'ne_50m_admin_0_countries.geojson')).features.map((f) => f.properties.ISO_A2_EH))].filter((id) => /^[A-Z]{2}$/.test(id)).sort();
    const out = fs.existsSync(dest) ? readJSON(dest) : {};
    const ua = { headers: { 'User-Agent': 'WorldShift-data-pipeline/1.0' } };
    for (const id of ids) {
      if (out[id] !== undefined) continue;
      out[id] = null;
      for (const continent of ['EU', 'AS', 'AF', 'NA', 'SA', 'OC', 'AN']) {
        const r = await fetch(`https://statistics.measurementlab.net/v0/${continent}/${id}/${year}/histogram_daily_stats.json`, ua);
        if (r.status === 404) continue;
        if (!r.ok) throw new Error(`mlab ${id}: ${r.status}`);
        const days = new Map();
        for (const row of await r.json()) days.set(row.date, [row.download_MED, row.dl_samples_day, row.upload_MED]);
        out[id] = [...days.entries()].sort().map(([d, v]) => [d, ...v]);
        break;
      }
      ensureDir(path.dirname(dest));
      writeJSON(dest, out, false);
    }
    const buf = fs.readFileSync(dest);
    manifest[`mlab/speeds-${year}.json`] = { url: 'https://statistics.measurementlab.net/v0/', retrieved: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
    saveManifest();
  },
  async paleo() {
    // PALEOMAP elevation models every 5 million years and plate model, Scotese & Wright (CC BY 4.0)
    const files = 'https://zenodo.org/api/records/5460860/files';
    await get('paleo', 'dem6.zip', `${files}/Scotese_Wright_2018_Maps_1-88_6minX6min_PaleoDEMS_nc.zip/content`);
    await get('paleo', 'atlas3.zip', `${files}/Scotese_PaleoAtlas_v3.zip/content`);
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    execFileSync(py, [path.join(ROOT, 'scripts', 'python', 'build_paleo.py')], { stdio: 'inherit' });
  },
  async fossils() {
    // Paleobiology Database (CC0): body fossils of well-known groups
    for (const [name, taxa] of FOSSILS) await get('fossils', `${name}.csv`, `https://paleobiodb.org/data1.2/occs/list.csv?base_name=${encodeURIComponent(taxa)}&pres=regular&show=coords`);
  },
  async sky() {
    // d3-celestial (BSD 3-Clause): constellation figures and names; stars of the XHIP catalogue
    for (const f of ['constellations', 'constellations.lines', 'stars.6', 'starnames']) await get('sky', `${f}.json`, `https://raw.githubusercontent.com/ofrohn/d3-celestial/${VERSIONS.celestial}/data/${f}.json`);
  },
  async glottolog() {
    // Glottolog languages with coordinates and families (CC BY 4.0)
    await get('glottolog', 'languages.csv', 'https://raw.githubusercontent.com/glottolog/glottolog-cldf/master/cldf/languages.csv');
    await get('glottolog', 'values.csv', 'https://raw.githubusercontent.com/glottolog/glottolog-cldf/master/cldf/values.csv');
  },
  async satellites() {
    // General Catalog of Artificial Space Objects, J. McDowell (CC BY 4.0)
    await get('gcat', 'satcat.tsv', 'https://planet4589.org/space/gcat/tsv/cat/satcat.tsv');
    await get('gcat', 'orgs.tsv', 'https://planet4589.org/space/gcat/tsv/tables/orgs.tsv');
  },
  async inform() {
    // INFORM Risk Index 2026, European Commission JRC / UN OCHA (CC BY)
    await get('inform', 'INFORM_Risk_2026.xlsx', 'https://drmkc.jrc.ec.europa.eu/inform-index/Portals/0/InfoRM/2026/INFORM_Risk_2026_v072.xlsx');
  },
  async wbl() {
    for (const { file, url } of WBL_FILES) await get('wbl', file, url);
  },
  // ── Non-commercial licences (CC BY-NC-SA 4.0): shown on the website, never in the API ──
  async ookla() {
    const { year, quarter } = OOKLA;
    const day = `${year}-${String(quarter * 3 - 2).padStart(2, '0')}-01`;
    for (const t of ['fixed', 'mobile']) await get('ookla', `${t}.zip`, `https://ookla-open-data.s3.amazonaws.com/shapefiles/performance/type=${t}/year=${year}/quarter=${quarter}/${day}_performance_${t}_tiles.zip`);
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    execFileSync(py, [path.join(ROOT, 'scripts', 'python', 'build_nc.py'), 'ookla', String(year), String(quarter)], { stdio: 'inherit' });
  },
  async gemhazard() {
    await get('gem', 'pga475.zip', 'https://zenodo.org/api/records/8409647/files/GEM-GSHM_PGA-475y-rock_v2023.zip/content');
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    execFileSync(py, [path.join(ROOT, 'scripts', 'python', 'build_nc.py'), 'gem'], { stdio: 'inherit' });
  },
  // Global Fishing Watch (CC BY-NC 4.0, non-commercial): where fishing vessels were seen fishing,
  // one year by month, flag and gear on a tenth-of-a-degree grid
  async gfw() {
    const record = 'https://zenodo.org/api/records/14982712/files';
    await get('gfw', 'README-fleet-v3.txt', `${record}/README-fleet-v3.txt/content`);
    await get('gfw', 'fleet-monthly-2024.zip', `${record}/fleet-monthly-csvs-10-v3-2024.zip/content`);
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    execFileSync(py, [path.join(ROOT, 'scripts', 'python', 'build_nc.py'), 'gfw', '2024'], { stdio: 'inherit' });
  },
  // OpenCellID (CC BY-SA 4.0) gives its world file only to an account holder: it is downloaded by
  // hand into data/raw/manual/opencellid/ and recorded and compiled from there
  async opencellid() {
    const key = 'manual/opencellid/cell_towers.csv.gz';
    const file = path.join(RAW, key);
    if (!fs.existsSync(file)) {
      // a fresh checkout (the monthly update on GitHub) keeps the cells already compiled
      log(`opencellid: no file at data/raw/${key} (download it at https://opencellid.org/downloads.php): keeping the compiled cells`);
      keepCells(key);
      return;
    }
    const buf = fs.readFileSync(file);
    const sum = sha256(buf);
    if (!force && manifest[key]?.sha256 === sum && fs.existsSync(path.join(RAW, 'layers', 'out', 'cells.json'))) return;
    manifest[key] = { url: 'https://opencellid.org/downloads.php', retrieved: new Date(fs.statSync(file).mtimeMs).toISOString(), bytes: buf.length, sha256: sum };
    saveManifest();
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    execFileSync(py, [path.join(ROOT, 'scripts', 'python', 'build_cells.py')], { stdio: 'inherit' });
  },
  // the World Atlas of Artificial Night Sky Brightness (Falchi et al. 2016, CC BY-NC 4.0,
  // non-commercial), as GFZ Data Services publishes it
  async lightatlas() {
    await get('light', 'World_Atlas_2015.zip', 'https://datapub.gfz.de/download/10.5880.GFZ.1.4.2016.001/World_Atlas_2015.zip');
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    execFileSync(py, [path.join(ROOT, 'scripts', 'python', 'build_nc.py'), 'light'], { stdio: 'inherit' });
  },
  // Global Energy Monitor (CC BY 4.0) sends its trackers to whoever fills in its form: the bundle is
  // downloaded by hand into data/raw/manual/gem/ and the four files used are unpacked from it
  async energymonitor() {
    const key = 'manual/gem/globalenergymonitor.zip';
    const bundle = path.join(RAW, key);
    if (!fs.existsSync(bundle)) {
      const held = path.join(PROCESSED, 'sources.json');
      const source = fs.existsSync(held) ? readJSON(held).energymonitor : null;
      if (!source?.checksums?.[key]) throw new Error(`energymonitor: download data/raw/${key} by hand (https://globalenergymonitor.org/)`);
      log(`energymonitor: no file at data/raw/${key}: keeping the compiled layers`);
      manifest[key] = { url: 'https://globalenergymonitor.org/', retrieved: `${source.retrieved}T00:00:00.000Z`, sha256: source.checksums[key] };
      saveManifest();
      return;
    }
    const buf = fs.readFileSync(bundle);
    manifest[key] = { url: 'https://globalenergymonitor.org/', retrieved: new Date(fs.statSync(bundle).mtimeMs).toISOString(), bytes: buf.length, sha256: sha256(buf) };
    saveManifest();
    const out = path.join(RAW, 'gem-energy');
    ensureDir(out);
    const outer = openZip(bundle);
    const member = (zip, test) => { const e = zip.entries.find((x) => test(x.name) && !x.name.includes('__MACOSX')); if (!e) throw new Error('energymonitor: a file is missing from the bundle'); return zip.read(e.name); };
    fs.writeFileSync(path.join(out, 'mines.xlsx'), member(outer, (n) => /Global Coal Mine Tracker, [A-Z][a-z]+ \d{4}\.xlsx$/.test(n)));
    for (const [name, test] of [
      ['power', /Global Integrated Power [\w ]+\.xlsx$/],
      ['lng', /GGIT-LNG-Terminals-[\w -]+\.xlsx$/],
      ['extraction', /Global-Oil-and-Gas-Extraction-Tracker-[\w-]+\.xlsx$/],
      ['steel', /Plant-level data - Global Iron and Steel Tracker - [\w ()-]+\.xlsx$/],
      ['cement', /Plant-level data - Global Cement and Concrete Tracker - [\w ()-]+\.xlsx$/],
      ['ironore', /Global Iron Ore Mines Tracker - [\w ()-]+\.xlsx$/],
      ['chemicals', /Global-Chemicals-Tracker-[\w-]+\.xlsx$/],
    ]) fs.writeFileSync(path.join(out, `${name}.xlsx`), member(outer, (n) => test.test(n)));
    for (const [kind, test] of [['gas', /GGIT-Gas-Pipelines-[\d-]+\.zip$/], ['oil', /GOIT-Oil-NGL-Pipelines-[\w-]+\.zip$/]]) {
      const inner = path.join(out, `${kind}.zip`);
      fs.writeFileSync(inner, member(outer, (n) => test.test(n)));
      fs.writeFileSync(path.join(out, `${kind}.geojson`), member(openZip(inner), (n) => n.endsWith('.geojson')));
      fs.rmSync(inner);
    }
    execFileSync(python(), [path.join(ROOT, 'scripts', 'python', 'build_power.py')], { stdio: 'inherit' });
  },
  // sharper tiles of the picture maps (scripts/python/build_sharp.py), after the pictures themselves:
  // NASA is asked for the squares of three of them, the travel times are taken at five times the
  // detail, and the rest is cut from the files already downloaded
  async sharp() {
    const out = path.join(RAW, 'layers', 'out');
    const MAX = 2 * Math.PI * 6378137;
    const land = JSON.parse(execFileSync(python(), [path.join(ROOT, 'scripts', 'python', 'sharp_land.py')], { encoding: 'utf8', maxBuffer: 1e7 }));
    for (const [id, layer] of [['nightlights', 'VIIRS_Black_Marble&TIME=2016-01-01'], ['popdensity', 'GPW_Population_Density_2020'], ['topo', 'ASTER_GDEM_Color_Index']]) {
      const jobs = Object.entries(land).flatMap(([z, list]) => list.map(([x, y]) => [Number(z), x, y]));
      let at = 0;
      const worker = async () => {
        while (at < jobs.length) {
          const [z, x, y] = jobs[at++];
          const s = MAX / 2 ** z, west = -MAX / 2 + x * s, north = MAX / 2 - y * s;
          await get('sharp', `${id}/${z}/${x}-${y}.png`, `https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=${layer}&STYLES=&FORMAT=image/png&TRANSPARENT=TRUE&CRS=EPSG:3857&BBOX=${west},${north - s},${west + s},${north}&WIDTH=1024&HEIGHT=1024`);
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
    }
    await get('layers', 'travel_time_fine.tif', 'https://data.malariaatlas.org/geoserver/Accessibility/ows?service=WCS&version=2.0.1&request=GetCoverage&coverageId=Accessibility__201501_Global_Travel_Time_to_Cities&format=image/geotiff&scaleSize=i(21600),j(8700)');
    fs.mkdirSync(out, { recursive: true });
    execFileSync(python(), [path.join(ROOT, 'scripts', 'python', 'build_sharp.py'), 'skyglow', 'koppen', 'footprint', 'traveltime', 'seismic', 'net', 'nightlights', 'popdensity', 'topo'], { stdio: 'inherit' });
  },
  // GEM Global Active Faults (CC BY-SA 4.0)
  async gemfaults() {
    await get('faults', 'gem_active_faults.geojson', 'https://raw.githubusercontent.com/GEMScienceTools/gem-global-active-faults/master/geojson/gem_active_faults_harmonized.geojson');
  },
  // RESOLVE Ecoregions 2017 (CC BY 4.0)
  async resolve() {
    const key = 'ecoregions/Ecoregions2017.zip';
    if (keptBuilt('resolve', [key], { files: ['ecoregions.json'] })) return;
    await get('ecoregions', 'Ecoregions2017.zip', 'https://storage.googleapis.com/teow2016/Ecoregions2017.zip');
    run('build_world.py', 'ecoregions');
  },
  // mining areas drawn from satellite pictures by Tang and Werner (CC BY 4.0), on Zenodo
  async mining() {
    const keys = ['mining/polygons.shp', 'mining/polygons.dbf'];
    if (keptBuilt('mining', keys, { files: ['mining.json'] })) return;
    for (const ext of ['shp', 'dbf']) await get('mining', `polygons.${ext}`, `https://zenodo.org/api/records/7894216/files/74548_projected%20polygons.${ext}/content`);
    await get('mining', 'polygons.prj', 'https://zenodo.org/api/records/7894216/files/74548_projected%20polygons.prj/content');
    run('build_world.py', 'mining');
  },
  // World Bank and IMF global shipping traffic density (CC BY 4.0): ship positions of 2015 to 2021
  async shipdensity() {
    const files = [['all', 'DR0045406/shipdensity_global.zip'], ['commercial', 'DR0045405/shipdensity_commercial_.zip'], ['fishing', 'DR0045403/ShipDensity_Fishing.zip'],
      ['passenger', 'DR0045404/ShipDensity_Passenger.zip'], ['oilgas', 'DR0045402/ShipDensity_OilGas.zip'], ['leisure', 'DR0045401/ShipDensity_Leisure.zip']];
    const keys = files.map(([name]) => `ships/${name}.zip`);
    if (keptBuilt('shipdensity', keys, { pictures: ['ships', 'shipscargo', 'shipsfishing', 'shipspassenger', 'shipsoil', 'shipsleisure'] })) return;
    for (const [name, file] of files) await get('ships', `${name}.zip`, `https://datacatalogfiles.worldbank.org/ddh-published/0037580/5/${file}`);
    run('build_world.py', 'ships');
  },
  // Global Solar Atlas 2 (World Bank and Solargis, CC BY 4.0): the sunlight reaching level ground
  async solaratlas() {
    const keys = ['solar/ghi.zip'];
    if (keptBuilt('solaratlas', keys, { pictures: ['solar'] })) return;
    await get('solar', 'ghi.zip', 'https://api.globalsolaratlas.info/download/World/World_GHI_GISdata_LTAy_AvgDailyTotals_GlobalSolarAtlas-v2_GEOTIFF.zip');
    run('build_world.py', 'solar');
  },
  // Global Wind Atlas 3 (Technical University of Denmark, CC BY 4.0): only the 2 km overview of
  // the 14 GB file is asked for, by byte ranges
  async windatlas() {
    const keys = ['wind/overview.bin', 'wind/overview.json'];
    if (keptBuilt('windatlas', keys, { pictures: ['windpower'] })) return;
    if (force || !keys.every((k) => manifest[k] && fs.existsSync(path.join(RAW, k)))) {
      run('build_world.py', 'windfetch');
      for (const key of keys) {
        const buf = fs.readFileSync(path.join(RAW, key));
        manifest[key] = { url: 'https://doi.org/10.11583/DTU.9420803', retrieved: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
      }
      saveManifest();
    }
    run('build_world.py', 'wind');
  },
  // NASA MODIS land cover (MCD12Q1, from GIBS): one picture of the world and the squares of level 4
  async landcover() {
    const keys = ['landcover/world.png', 'landcover/colormap.xml'];
    if (keptBuilt('landcover', keys, { pictures: ['landcover'] })) return;
    const layer = `MODIS_Combined_L3_IGBP_Land_Cover_Type_Annual&TIME=${GIBS_YEAR}-01-01`;
    const wms = (box, w, h) => `https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=${layer}&STYLES=&FORMAT=image/png&TRANSPARENT=TRUE&CRS=EPSG:3857&BBOX=${box}&WIDTH=${w}&HEIGHT=${h}`;
    const R = 6378137, MAX = 2 * Math.PI * R, y = (lat) => R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    await get('landcover', 'colormap.xml', 'https://gibs.earthdata.nasa.gov/colormaps/v1.3/MODIS_IGBP_Land_Cover_Type.xml');
    await get('landcover', 'world.png', wms([-Math.PI * R, y(-56), Math.PI * R, y(80)].map((v) => v.toFixed(2)).join(','), 3600, 2074)); // the height build_layers.py gives a picture 3600 wide
    const land = JSON.parse(execFileSync(python(), [path.join(ROOT, 'scripts', 'python', 'sharp_land.py')], { encoding: 'utf8', maxBuffer: 1e7 }));
    const jobs = land['4'];
    let at = 0;
    const worker = async () => {
      while (at < jobs.length) {
        const [x, row] = jobs[at++];
        const s = MAX / 16, west = -MAX / 2 + x * s, north = MAX / 2 - row * s;
        await get('landcover', `4/${x}-${row}.png`, wms([west, north - s, west + s, north].join(','), 1024, 1024));
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    run('build_world.py', 'landcover');
  },
  // SoilGrids 2.0 (ISRIC, CC BY 4.0): four properties of the topsoil, averaged to 5 km
  async soilgrids() {
    const files = ['phh2o', 'soc', 'clay', 'sand'];
    const keys = files.map((f) => `soil/${f}.tif`);
    if (keptBuilt('soilgrids', keys, { pictures: ['soilph', 'soilcarbon', 'soilclay', 'soilsand'] })) return;
    for (const f of files) await get('soil', `${f}.tif`, `https://files.isric.org/soilgrids/latest/data_aggregated/5000m/${f}/${f}_0-5cm_mean_5000.tif`);
    run('build_world.py', 'soils');
  },
  // Global Forest Change (Hansen and others, University of Maryland, CC BY 4.0): the year each 30 m
  // pixel lost its trees. About 10 GB pass through; each file is counted and deleted
  async hansen() {
    const keys = ['forest/tiles.json'];
    const frames = ['forestloss'];
    if (keptBuilt('hansen', keys, { pictures: frames })) return;
    const key = keys[0], file = path.join(RAW, key);
    if (force || !manifest[key] || !fs.existsSync(file)) {
      run('build_forest.py', 'fetch');
      const buf = fs.readFileSync(file);
      manifest[key] = { url: 'https://storage.googleapis.com/earthenginepartners-hansen/GFC-2025-v1.13/lossyear.txt', retrieved: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
      saveManifest();
    }
    run('build_forest.py', 'build');
  },
  // GAMI 2.1 (GFZ, CC BY 4.0): the age of the forests of 2010 and 2020, as shares of each square of a tenth of a degree,
  // and version 2.0 for the block of the north-east of Brazil that 2.1 was published without
  async gami() {
    const name = 'GAMIv2-1_2010-2020_class_fraction_0deg10.nc', older = 'GAMIv2-0_2010-2020_class_fraction_0deg10.nc', keys = [`gami/${name}`, `gami/${older}`];
    const folder = 'https://datapub.gfz.de/download/10.5880.GFZ.1.4.2023.006-VEnuo';
    if (keptBuilt('gami', keys, { pictures: ['forestage'] })) return;
    await get('gami', name, `${folder}/${name}`);
    await get('gami', older, `${folder}/previous-versions/verison-2.0/${older}`); // the folder is spelled so
    run('build_world.py', 'forestage');
  },
  // NOAA's ETOPO 2022 relief model, 30 arc-second surface (CC0): the ground of the sea level map
  async etopo() {
    const keys = ['etopo/surface30s.tif'];
    if (keptBuilt('etopo', keys, { files: ['seadepth.json'], pictures: ['sealevel'] })) return;
    for (const f of ['ne_10m_land', 'ne_10m_minor_islands']) await get('naturalearth', `${f}.geojson`, `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${VERSIONS.naturalEarth}/geojson/${f}.geojson`);
    await get('etopo', 'surface30s.tif', 'https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/30s/30s_surface_elev_gtif/ETOPO_2022_v1_30s_N90W180_surface.tif');
    run('build_sea.py');
    run('build_stories.py', 'depth');
  },
  // COVID-19 from the first weeks to March 2023: confirmed cases and deaths of the Johns Hopkins
  // University repository and people vaccinated of Our World in Data (both CC BY 4.0); both are closed
  async covid() {
    const jhu = 'https://raw.githubusercontent.com/CSSEGISandData/COVID-19/master/csse_covid_19_data';
    for (const f of ['confirmed_global', 'deaths_global']) await get('covid', `${f}.csv`, `${jhu}/csse_covid_19_time_series/time_series_covid19_${f}.csv`);
    await get('covid', 'lookup.csv', `${jhu}/UID_ISO_FIPS_LookUp_Table.csv`);
    const owid = 'https://raw.githubusercontent.com/owid/covid-19-data/master/public/data/vaccinations';
    await get('covid', 'vaccinations.csv', `${owid}/vaccinations.csv`);
    // which vaccines each country used, and in some the doses of each over time
    await get('covid', 'vaccine-locations.csv', `${owid}/locations.csv`);
    await get('covid', 'vaccine-makers.csv', `${owid}/vaccinations-by-manufacturer.csv`);
    // WHO's list of the vaccines of each country, with the day each began where it was reported
    await get('covid', 'who-vaccines.csv', 'https://srhdpeuwpubsa.blob.core.windows.net/whdh/COVID/vaccination-metadata.csv');
    // the daily report of the day each week ends on: the same figures by state and province
    const days = fs.readFileSync(path.join(RAW, 'covid', 'confirmed_global.csv'), 'utf8').split('\n', 1)[0].trim().split(',').slice(4);
    const ends = days.map((d) => { const [m, day, y] = d.split('/').map(Number); return new Date(Date.UTC(2000 + y, m - 1, day)); })
      .filter((d, i, all) => d.getUTCDay() === 0 || i === all.length - 1);
    for (const d of ends) {
      const two = (n) => String(n).padStart(2, '0');
      const name = `${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}-${d.getUTCFullYear()}.csv`;
      await get('covid', `daily/${d.toISOString().slice(0, 10)}.csv`, `${jhu}/csse_covid_19_daily_reports/${name}`);
    }
  },
  // NOAA Global Drifter Program: the mean current of each quarter degree, from drifting buoys (CC BY 4.0)
  async drifters() {
    const grid = '%5B0:1:1439%5D%5B0:1:631%5D';
    await get('currents', 'annual.csv', `https://erddap.aoml.noaa.gov/gdp/erddap/griddap/drifter_annualmeans.csv?U${grid},V${grid}`);
    run('build_world.py', 'currents');
  },
  // NCEP/NCAR Reanalysis 1 of NOAA (public domain): the mean wind of each month, 1991 to 2020; with the currents
  // of the step above, the particles of both maps
  async ncep() {
    const keys = ['ncep/uwnd.nc', 'ncep/vwnd.nc'];
    if (keptBuilt('ncep', keys, { files: ['flow-wind.json', 'flow-sea.json'] })) return;
    for (const v of ['uwnd', 'vwnd']) await get('ncep', `${v}.nc`, `https://downloads.psl.noaa.gov/Datasets/ncep.reanalysis.derived/surface_gauss/${v}.10m.mon.ltm.1991-2020.nc`);
    run('build_stories.py', 'flow');
  },
  // GOT5.5, the tide model of NASA's Goddard Space Flight Center (public domain), from satellite altimetry
  async got() {
    const keys = ['got/GOT5.5.tar.gz'];
    if (keptBuilt('got', keys, { files: ['tides.json'], pictures: ['tides'] })) return;
    const tar = await get('got', 'GOT5.5.tar.gz', 'https://earth.gsfc.nasa.gov/sites/default/files/2024-07/GOT5.5.tar.gz');
    ensureDir(path.join(RAW, 'got', 'x'));
    // names without a folder in front: tar would read the C: of a Windows path as another computer
    execFileSync('tar', ['-xzf', path.basename(tar), '-C', 'x', './GOT5.5/ocean_tides'], { cwd: path.dirname(tar), stdio: ['ignore', 'inherit', 'ignore'] });
    run('build_world.py', 'tides');
  },
  // GEBCO's grid of how each depth was found (public domain)
  async gebco() {
    const keys = ['gebco/gebco_2026_tid_geotiff.zip'];
    if (keptBuilt('gebco', keys, { pictures: ['seafloor'] })) return;
    await get('gebco', 'gebco_2026_tid_geotiff.zip', 'https://dap.ceda.ac.uk/bodc/gebco/global/gebco_2026/type_identifier_grid/geotiff/gebco_2026_tid_geotiff.zip?download=1');
    run('build_world.py', 'seafloor');
  },
  // pictures of 14 lakes and coasts from 1985 to 2025 (Landsat, USGS), cut out by the program itself
  landsat() {
    if (!force && fs.existsSync(path.join(ROOT, 'data', 'processed', 'layers', 'water', 'aral-1985.webp'))) return;
    run('build_landsat.py', path.join(RAW, 'landsat'), path.join(ROOT, 'data', 'processed', 'layers', 'water'));
  },
  // the JRC's Global Surface Water 1984-2024 (Copernicus, free of charge): what became of the water, as map tiles
  async gsw() {
    const folder = path.join(RAW, 'gsw', '8');
    if (keptBuilt('gsw', ['gsw/8/77-110.png'], { pictures: ['waterchange'] })) return;
    ensureDir(folder);
    const jobs = [];
    for (let y = 28; y < 190; y++) for (let x = 0; x < 256; x++) if (force || !fs.existsSync(path.join(folder, `${x}-${y}.png`))) jobs.push([x, y]);
    const worker = async () => {
      while (jobs.length) {
        const [x, y] = jobs.pop();
        for (let i = 0; ; i++) {
          try {
            const r = await fetch(`https://storage.googleapis.com/water-world/tiles2024/transitions/8/${x}/${y}.png`, { signal: AbortSignal.timeout(30000) });
            if (!r.ok && r.status !== 404) throw new Error(`HTTP ${r.status}`);
            const b = r.ok ? Buffer.from(await r.arrayBuffer()) : Buffer.alloc(0);
            fs.writeFileSync(path.join(folder, `${x}-${y}.png`), b.length === 692 ? 'sea' : b); // 692 bytes: a tile all water
            break;
          } catch (err) { if (i === 4) throw err; await new Promise((ok) => setTimeout(ok, 1000 * 2 ** i)); }
        }
      }
    };
    await Promise.all(Array.from({ length: 24 }, worker));
    run('build_world.py', 'waterchange');
  },
  // the distance to the coast, from the outlines of Natural Earth
  async remote() {
    if (keptBuilt('naturalearth', ['naturalearth/ne_10m_land.geojson', 'naturalearth/ne_10m_minor_islands.geojson'], { pictures: ['remoteness'] })) return;
    run('build_world.py', 'remoteness');
  },
  // the borders of the time zones (ODbL, from OpenStreetMap), of the same edition as the tz database
  async tzbb() {
    const keys = ['tzbb/timezones-with-oceans-now.geojson.zip'];
    if (keptBuilt('tzbb', keys, { files: ['timezones.json', 'offsets.json'], pictures: ['sunclock', 'sunclocksummer'] })) return;
    await get('tzbb', 'timezones-with-oceans-now.geojson.zip', `https://github.com/evansiroky/timezone-boundary-builder/releases/download/${VERSIONS.tz}/timezones-with-oceans-now.geojson.zip`);
    await get('tz', 'zone.tab', `https://raw.githubusercontent.com/eggert/tz/${VERSIONS.tz}/zone.tab`);
    for (const f of ['ne_10m_land', 'ne_10m_minor_islands', 'ne_10m_populated_places']) await get('naturalearth', `${f}.geojson`, `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${VERSIONS.naturalEarth}/geojson/${f}.geojson`);
    run('build_world.py', 'clocks');
  },
  // FAO's Gridded Livestock of the World 4 (CC BY 4.0): animals per km² in 2020
  async glw() {
    const codes = ['CTL', 'BFL', 'PGS', 'SHP', 'GTS', 'CHK'];
    if (keptBuilt('glw', codes.map((c) => `glw/${c}.tif`), { pictures: ['cattle', 'buffaloes', 'pigs', 'sheep', 'goats', 'chickens'].map((a) => `herd${a}`) })) return;
    for (const c of codes) await get('glw', `${c}.tif`, `https://storage.googleapis.com/fao-gismgr-glw4-2020-data/DATA/GLW4-2020/MAPSET/D-DA/GLW4-2020.D-DA.${c}.tif`);
    run('build_world.py', 'livestock');
  },
  // the share of the ground that is frozen (Obu et al., CC BY 3.0 and CC BY 4.0)
  async permafrost() {
    const files = { NH: '2018/UiO_PEX_PERPROB_5.0_20181128_2000_2016_NH', ANT: '2019/UiO_PEX_PERPROB_5.0_20181205_2000_2017_ANT', AND: '2019b/UiO_PEX_PERPROB_5.0_20181128_2000_2016_AND', AFR: '2019b/UiO_PEX_PERPROB_5.0_20181128_2000_2016_AFR', NZ: '2019b/UiO_PEX_PERPROB_5.0_20181128_2000_2016_NZ' };
    if (keptBuilt('permafrost', Object.keys(files).map((f) => `permafrost/${f}.zip`), { pictures: ['permafrost'] })) return;
    for (const [f, at] of Object.entries(files)) await get('permafrost', `${f}.zip`, `https://store.pangaea.de/Publications/ObuJ-etal_${at}.zip`);
    run('build_world.py', 'permafrost');
  },
  // water in the ground: a model of how deep it lies (CC BY 4.0) and the trends of wells (Jasechko et al. 2024, CC BY 4.0)
  async groundwater() {
    const keys = ['groundwater/water_table_depth.nc', 'groundwater/recharge.nc', 'groundwater/aq.zip', 'groundwater/tables.zip'];
    if (keptBuilt('aquifers', keys, { pictures: ['waterdepth', 'recharge', 'aquifers'] })) { fs.renameSync(path.join(RAW, 'layers', 'out', 'aquifers.json'), path.join(RAW, 'layers', 'out', 'groundwater.json')); return; }
    await get('groundwater', 'water_table_depth.nc', 'https://zenodo.org/api/records/25301102/files/water_table_depth.nc/content');
    await get('groundwater', 'recharge.nc', 'https://zenodo.org/api/records/25301102/files/groundwater_recharge.nc/content');
    await get('groundwater', 'aq.zip', 'https://zenodo.org/api/records/10003697/files/Jasechko_et_al_2024_AquiferSpatialData.zip/content');
    await get('groundwater', 'tables.zip', 'https://zenodo.org/api/records/10003697/files/Jasechko_et_al_2024_SupplementaryTables.zip/content');
    run('build_world.py', 'groundwater');
  },
  // the 500 largest multinationals (OECD and UN); the addresses come from GLEIF's register of companies (CC0, 450 MB), the places from geonames
  async meip() {
    const keys = ['mne/OECD_UNSD_MEIP_Global-Register_2024.xlsx', 'mne/OECD_UNSD_MEIP_MNE-Indicators_2024.xlsx'];
    if (keptBuilt('meip', keys, { files: ['multinationals.json'] })) return;
    for (const f of keys) await get('mne', path.basename(f), `https://unsdsna.azure-api.net/files/static/BusinessStat_docs/mne-platform/${path.basename(f)}`);
    await get('gleif', 'lei2.zip', 'https://leidata-preview.gleif.org/api/v2/golden-copies/publishes/lei2/latest.csv');
    run('build_companies.py', 'giants');
  },
  // the hours and holidays of the stock exchanges, worked out by the library exchange_calendars for this year and the next
  bourses() {
    run('build_companies.py', 'bourses');
  },
  // the Kp index of magnetic storms since 1932 (GFZ, CC BY 4.0) and the magnetic field of the Earth (IGRF-14):
  // how far from the poles the aurora stood on each day
  async kp() {
    await get('kp', 'Kp_ap_since_1932.txt', 'https://kp.gfz.de/app/files/Kp_ap_Ap_SN_F107_since_1932.txt');
    await get('kp', 'igrf14.txt', 'https://www.ngdc.noaa.gov/IAGA/vmod/coeffs/igrf14coeffs.txt');
    run('build_stories.py', 'aurora');
  },
  // UN DESA International Migrant Stock 2024 (CC BY 3.0 IGO), as DataHub publishes it: the UN's own page refuses programs
  async unmigration() {
    await get('migration', 'destination-origin.csv', 'https://datahub.io/core/international-migrant-stock/_r/-/data/destination-origin.csv');
    run('build_stories.py', 'migration');
  },
  // Wikidata (CC0): the names of the large cities in the languages of the site; it needs citygrowth.json, made by wup
  async citynames() {
    fs.rmSync(path.join(RAW, 'citynames'), { recursive: true, force: true });
    run('build_citynames.py');
  },
  // Wikidata (CC0): every nuclear explosion, and the places they were made at
  async nuclear() {
    const label = 'SERVICE wikibase:label { bd:serviceParam wikibase:language "en" }';
    const queries = {
      explosions: `SELECT ?i ?iLabel ?co ?d ?y ?u ?cLabel ?opLabel ?p31 WHERE { ?i wdt:P31/wdt:P279? wd:Q210112 . OPTIONAL { ?i wdt:P625 ?co } OPTIONAL { ?i wdt:P585 ?d } OPTIONAL { ?i p:P2145/psv:P2145 [ wikibase:quantityAmount ?y ; wikibase:quantityUnit ?u ] } OPTIONAL { ?i wdt:P17 ?c } OPTIONAL { ?i wdt:P137 ?op } OPTIONAL { ?i wdt:P31 ?p31 } ${label} }`,
      places: `SELECT ?i ?loc ?locLabel ?co WHERE { ?i wdt:P31/wdt:P279? wd:Q210112 ; wdt:P276 ?loc . OPTIONAL { ?loc wdt:P625 ?co } ${label} }`,
    };
    for (const [name, query] of Object.entries(queries)) {
      await get('nuclear', `${name}.json`, 'https://query.wikidata.org/sparql', { method: 'POST', headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ query }).toString() });
    }
    run('build_stories.py', 'nuclear');
  },
  // the Movebank Data Repository (CC0 and CC BY 4.0, by study): animals followed for a year (scripts/data/journeys.json)
  async movebank() {
    const studies = readJSON(path.join(ROOT, 'scripts', 'data', 'journeys.json'));
    if (keptBuilt('movebank', studies.map((s) => `movebank/${s.key}/data.csv`), { files: ['journeys.json'] })) return;
    for (const s of studies) await get('movebank', `${s.key}/data.csv`, `https://datarepository.movebank.org/server/api/core/bitstreams/${s.file}/content`);
    run('build_stories.py', 'journeys');
  },
  // GAIA, the Global Aviation emissions Inventory based on ADS-B (Teoh et al. 2024, CC BY-NC 4.0, Zenodo): the
  // distance flown by all flights, seen by satellite as well as from the ground, in each month of 2019 to 2021
  async gaia() {
    const months = [2019, 2020, 2021].flatMap((y) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`));
    const keys = months.map((m) => `gaia/${m}-monthly.nc`).filter((k) => !k.includes('2021-08'));
    if (keptBuilt('gaia', [...keys, 'gaia/Zenodo.zip'], { pictures: ['aircraft'] })) return;
    const base = 'https://zenodo.org/api/records/7969631/files';
    for (const m of months) if (m !== '2021-08') await get('gaia', `${m}-monthly.nc`, `${base}/${m}-monthly.nc/content`);
    await get('gaia', 'Zenodo.zip', `${base}/Zenodo.zip/content`); // the file of August 2021 is only in this zip
    run('build_world.py', 'gaia');
  },
  // Malaria Atlas Project (CC BY 3.0): the share of children of 2 to 10 carrying the falciparum
  // malaria parasite, modelled for each year; the years at half the detail, the newest also in full
  async malaria() {
    const [first, last] = [2000, 2025];
    const years = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    const keys = [...years.map((y) => `malaria/pf-${y}.tif`), 'malaria/pf-newest.tif'];
    if (keptBuilt('malaria', keys, { pictures: ['malaria'] })) return;
    const url = (year, extra) => `https://data.malariaatlas.org/geoserver/Malaria/ows?service=WCS&version=2.0.1&request=GetCoverage&coverageId=Malaria__202608_Global_Pf_Parasite_Rate&format=image/geotiff&subset=time(%22${year}-01-01T00:00:00.000Z%22)&rangeSubset=Data${extra}`;
    for (const y of years) await get('malaria', `pf-${y}.tif`, url(y, '&scaleFactor=0.5'));
    await get('malaria', 'pf-newest.tif', url(last, ''));
    run('build_world.py', 'malaria');
  },
  // Malaria Atlas Project (CC BY 3.0): the time to the nearest hospital or clinic (Weiss et al.
  // 2020), with motor transport and on foot only, taken at about 2 km
  async healthaccess() {
    const keys = ['healthaccess/motor.tif', 'healthaccess/walk.tif'];
    if (keptBuilt('healthaccess', keys, { pictures: ['healthdrive', 'healthwalk'] })) return;
    for (const [name, layer] of [['motor', 'Motorized_Travel_Time_to_Healthcare'], ['walk', 'Walking_Only_Travel_Time_To_Healthcare']]) {
      await get('healthaccess', `${name}.tif`, `https://data.malariaatlas.org/geoserver/Accessibility/ows?service=WCS&version=2.0.1&request=GetCoverage&coverageId=Accessibility__202001_Global_${layer}&format=image/geotiff&scaleSize=i(21600),j(8700)`);
    }
    run('build_world.py', 'healthaccess');
  },
  // Hospitals mapped in OpenStreetMap (ODbL), asked of the free Overpass server a slice of the
  // world at a time, as tab-separated rows
  async hospitals() {
    try {
      const url = 'https://overpass-api.de/api/interpreter';
      const cuts = [-180, -100, -80, -60, -30, 0, 8, 16, 30, 45, 70, 80, 100, 115, 130, 140, 180];
      for (let i = 0; i + 1 < cuts.length; i++) {
        const file = `osm/hospitals-${String(i).padStart(2, '0')}.tsv`;
        const dest = path.join(RAW, file);
        if (!force && fs.existsSync(dest) && manifest[file]) continue;
        const query = `[out:csv(::lat,::lon,name,"name:en",emergency,beds;false;"\t")][timeout:600];nwr["amenity"="hospital"](-90,${cuts[i]},90,${cuts[i + 1]});out center qt;`;
        log(`fetch ${file}`);
        for (let attempt = 1; ; attempt++) {
          try {
            const r = await fetch(url, { method: 'POST', headers: { 'User-Agent': 'WorldShift-data-pipeline/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ data: query }).toString(), signal: AbortSignal.timeout(660000) });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const buf = Buffer.from(await r.arrayBuffer());
            // a server too busy to finish answers 200 with an error page or a remark instead of rows
            if (!/^-?\d/.test(buf.subarray(0, 20).toString()) || /runtime error|<html/i.test(buf.subarray(-2000).toString())) throw new Error('the server did not answer with rows');
            ensureDir(path.dirname(dest));
            fs.writeFileSync(dest, buf);
            manifest[file] = { url, retrieved: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
            saveManifest();
            break;
          } catch (err) {
            if (attempt >= 7) throw new Error(`hospitals: ${file}: ${err.message}`, { cause: err });
            log(`retry ${attempt}: ${err.message}`);
            await new Promise((ok) => setTimeout(ok, 30000 * attempt));
          }
        }
        await new Promise((ok) => setTimeout(ok, 8000));
      }
    } catch (err) {
      // the free server is often busy: an update that cannot reach it keeps the hospitals it has
      const held = path.join(PROCESSED, 'layers');
      const source = fs.existsSync(path.join(PROCESSED, 'sources.json')) ? readJSON(path.join(PROCESSED, 'sources.json')).osmhospitals : null;
      if (!source?.checksums || !fs.existsSync(path.join(held, 'hospitals.json'))) throw err;
      log(`hospitals: ${err.message}: keeping the ones already compiled`);
      const out = path.join(RAW, 'layers', 'out');
      ensureDir(out);
      fs.copyFileSync(path.join(held, 'hospitals.json'), path.join(out, 'hospitals.json'));
      fs.cpSync(path.join(held, 'hospitals'), path.join(out, 'hospitals'), { recursive: true });
      for (const [key, sum] of Object.entries(source.checksums)) manifest[key] = { url: source.url, retrieved: `${source.retrieved}T00:00:00.000Z`, sha256: sum };
      saveManifest();
      return;
    }
    run('build_world.py', 'hospitals');
  },
  // WRI Aqueduct 4.0 (CC BY 4.0): water stress of each river basin
  async aqueduct() {
    const keys = ['water/aqueduct.zip'];
    if (keptBuilt('aqueduct', keys, { pictures: ['waterstress'] })) return;
    await get('water', 'aqueduct.zip', 'https://files.wri.org/aqueduct/aqueduct-4-0-water-risk-data.zip');
    run('build_world.py', 'water');
  },
  // CROPGRIDS 1.08 (CC BY 4.0): where 173 crops were grown around 2020
  async cropgrids() {
    const keys = ['crops/cropgrids.zip'];
    if (keptBuilt('cropgrids', keys, { pictures: ['crops', ...['wheat', 'maize', 'rice', 'soybean', 'sugarcane', 'cotton', 'oilpalm', 'coffee', 'cocoa'].map((c) => `crop${c}`)] })) return;
    await get('crops', 'cropgrids.zip', 'https://ndownloader.figshare.com/files/44950942');
    run('build_world.py', 'crops');
  },
  async epi() {
    await get('epi', 'epi2026results.xlsx', 'https://epi.yale.edu/sites/default/files/2026-09/epi2026results2026-07-07.xlsx');
  },
  async holidays() {
    const out = path.join(RAW, 'holidays', 'holidays.json');
    if (!force && fs.existsSync(out)) return;
    ensureDir(path.dirname(out));
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    log(`holidays: running python-holidays ${VERSIONS.holidays} (pip install -r scripts/python/requirements.txt)`);
    execFileSync(py, [path.join(ROOT, 'scripts', 'python', 'fetch_holidays.py'), out], { stdio: 'inherit' });
    const buf = fs.readFileSync(out);
    manifest['holidays/holidays.json'] = { url: `python-holidays==${VERSIONS.holidays}`, retrieved: new Date().toISOString(), bytes: buf.length, sha256: sha256(buf) };
    writeJSON(manifestFile, manifest);
  },
};

async function main() {
  const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const names = wanted.length ? wanted : Object.keys(SOURCES);
  // the place photos are looked up for the places `places` downloads, so they go after it
  if (names.includes('placephotos') && names.includes('places')) names.splice(names.indexOf('placephotos'), 1), names.splice(names.indexOf('places') + 1, 0, 'placephotos');
  for (const name of names) {
    if (!SOURCES[name]) throw new Error(`Unknown source: ${name}`);
    log(`== ${name}`);
    await SOURCES[name]();
  }
  writeJSON(path.join(RAW, 'versions.json'), VERSIONS);
  log('done');
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('fetch.mjs')) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
