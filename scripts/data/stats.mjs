// Reads every statistical source into one store:  store[indicatorId][iso2] = Map(year → value)
// Each loader only keeps the indicators listed in the registry. Missing values stay missing:
// empty cells, "..", "NS", "N/A" and similar markers are never converted to zero.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { RAW, readJSON, parseCSVObjects, parseCSVLine, num, log } from '../lib/util.mjs';
import { readXLSX } from '../lib/xlsx.mjs';
import { INDICATORS } from '../indicators.mjs';

export class Store {
  constructor() { this.data = {}; this.meta = {}; }
  set(ind, iso2, year, value) {
    const v = num(value);
    if (v === null || !iso2) return;
    const y = Number(year);
    if (!Number.isInteger(y)) return;
    ((this.data[ind] ||= {})[iso2] ||= new Map()).set(y, v);
  }
}

const bySrc = (src) => INDICATORS.filter((i) => i.src === src);

// ── World Bank WDI (bulk CSV) ────────────────────────────────────────────────
export async function loadWDI(store, iso3to2) {
  // SIPRI's figures come in the same file, under SIPRI's own terms
  const inds = [...bySrc('wdi'), ...bySrc('sipri')];
  const wanted = new Map(inds.map((i) => [i.code, i.id]));
  const from = Object.fromEntries(inds.map((i) => [i.id, i.from ?? 0]));
  const series = parseCSVObjects(fs.readFileSync(path.join(RAW, 'wdi', 'WDISeries.csv'), 'utf8'));
  for (const s of series) {
    const id = wanted.get(s['Series Code']);
    if (id) store.meta[id] = { sourceName: s['Indicator Name'], originalSource: s['Source'], license: s['License Type'], definition: s['Long definition'] || s['Short definition'] };
  }
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(RAW, 'wdi', 'WDICSV.csv'), 'utf8'), crlfDelay: Infinity });
  let header = null;
  let years = [];
  for await (const line of rl) {
    if (!header) {
      header = parseCSVLine(line.replace(/^﻿/, ''));
      years = header.slice(4).map(Number);
      continue;
    }
    // quick reject before full parse
    const m = /^"[^"]*","([A-Z0-9]{3})","[^"]*","([^"]+)"/.exec(line);
    if (!m) continue;
    const iso2 = iso3to2[m[1]];
    const id = wanted.get(m[2]);
    if (!iso2 || !id) continue;
    const cells = parseCSVLine(line);
    for (let k = 4; k < cells.length; k++) if (years[k - 4] >= from[id]) store.set(id, iso2, years[k - 4], cells[k]);
  }
  log(`WDI: ${wanted.size} series loaded`);
}

// ── World Bank API JSON (ICP 2021, WGI, Findex) ─────────────────────────────
function readAdvancedAPI(file) {
  const j = readJSON(path.join(RAW, 'wbapi', file));
  const out = [];
  for (const d of j.source?.data || []) {
    const v = Object.fromEntries(d.variable.map((x) => [x.concept, x.id]));
    out.push({ iso3: v.Country, year: Number(String(v.Time).replace('YR', '')), value: d.value });
  }
  return out;
}

export function loadWBAPI(store, iso3to2) {
  for (const ind of bySrc('icp2021')) {
    for (const r of readAdvancedAPI(`icp2021_${ind.code}.json`)) store.set(ind.id, iso3to2[r.iso3], r.year, r.value);
  }
  for (const ind of bySrc('wgi')) {
    const code = ind.code.replace('GOV_WGI_', '').replace('.SC', '');
    for (const r of readAdvancedAPI(`wgi_${code}.json`)) store.set(ind.id, iso3to2[r.iso3], r.year, r.value);
  }
  for (const ind of bySrc('findex')) {
    for (const r of readAdvancedAPI(`findex_${ind.code === 'g20.any' ? 'g20.any' : 'account'}.json`)) {
      // Findex reports shares as 0–100 in the API
      store.set(ind.id, iso3to2[r.iso3], r.year, r.value);
    }
  }
}

// ── External debt (World Bank: Quarterly External Debt Statistics, International Debt Statistics) ──
/**
 * What a country owes abroad at the end of each year. Taken from the quarterly statistics (the
 * position of the fourth quarter); a country absent there, or that stopped reporting while the
 * yearly statistics went on, comes whole from the latter: the two are never mixed in one country.
 */
export function loadExternalDebt(store, iso3to2) {
  const quarterly = {}, yearly = {};
  const put = (to, iso3, year, value) => { const id = iso3to2[iso3]; if (id && value > 0) (to[id] ||= new Map()).set(Number(year), value); };
  for (const d of [readJSON(path.join(RAW, 'extdebt', 'qeds.json')).source].flat()[0].data) {
    const v = Object.fromEntries(d.variable.map((x) => [x.concept, x.id]));
    const m = /^YR(\d{4})Q4$/.exec(v.Time);
    if (m) put(quarterly, v.Country, m[1], d.value);
  }
  for (const d of readJSON(path.join(RAW, 'extdebt', 'ids.json'))[1]) put(yearly, d.countryiso3code, d.date, d.value);
  const last = (m) => (m ? Math.max(...m.keys()) : 0);
  for (const id of new Set([...Object.keys(quarterly), ...Object.keys(yearly)])) {
    const from = last(quarterly[id]) >= last(yearly[id]) - 1 ? quarterly[id] : yearly[id];
    for (const [year, value] of from) {
      store.set('external_debt_usd', id, year, value);
      const gdp = store.data.gdp?.[id]?.get(year);
      if (gdp) store.set('external_debt', id, year, (100 * value) / gdp);
    }
  }
}

// ── Ember: electricity by source ────────────────────────────────────────────
/** Shares of the electricity generated, its carbon intensity and how much is generated per person. */
export function loadEmber(store, iso3to2) {
  const by = Object.fromEntries(bySrc('ember').map((i) => [i.code, i.id]));
  const other = {};
  for (const r of parseCSVObjects(fs.readFileSync(path.join(RAW, 'ember', 'generation-yearly.csv'), 'utf8').replace(/^\uFEFF/, ''))) {
    const id = iso3to2[r['ISO 3 code']], year = Number(r.Year), of = r['Electricity source'], share = num(r['Share of generation (%)']);
    if (!id) continue;
    if (of === 'Total generation') {
      const made = num(r['Generation (TWh)']), people = store.data.pop?.[id]?.get(year);
      store.set(by['Emissions intensity'], id, year, r['Emissions intensity (gCO2e/kWh)']);
      if (made !== null && people) store.set(by['Total generation / population'], id, year, (made * 1e9) / people);
    } else if (of === 'Bioenergy' || of === 'Other renewables') {
      if (share !== null) ((other[id] ||= {})[year] ||= []).push(share);
    } else if (by[of]) store.set(by[of], id, year, share);
  }
  for (const [id, years] of Object.entries(other)) for (const [year, parts] of Object.entries(years)) store.set(by['Bioenergy + Other renewables'], id, Number(year), parts.reduce((a, b) => a + b, 0));
}

// ── Our World in Data ────────────────────────────────────────────────────────
function owidCSV(file) {
  return parseCSVObjects(fs.readFileSync(path.join(RAW, 'owid', file), 'utf8'));
}

export function loadOWID(store, iso3to2, standards) {
  const plain = [
    ['owid_median_age', 'median-age.csv'],
    ['owid_hdi', 'human-development-index.csv'],
    ['owid_migrants', 'migrant-stock-share.csv'],
  ];
  // FAO food balances: one CSV per indicator
  for (const ind of bySrc('owid_fao')) for (const r of owidCSV(ind.code.split('#')[0])) store.set(ind.id, iso3to2[r.code], r.year, r[ind.code.split('#')[1]]);
  for (const [src, file] of plain) {
    const rows = owidCSV(file);
    for (const ind of bySrc(src)) for (const r of rows) store.set(ind.id, iso3to2[r.code], r.year, r[ind.code]);
  }
  // critical minerals (USGS): one CSV per mineral and figure, in data/raw/minerals
  for (const ind of bySrc('minerals')) {
    const [file, column] = ind.code.split('#');
    for (const r of parseCSVObjects(fs.readFileSync(path.join(RAW, 'minerals', file), 'utf8'))) {
      const v = num(r[column]);
      if (v > 0) store.set(ind.id, iso3to2[r.code], r.year, v);
    }
  }
  // V-Dem indices: one CSV per index
  for (const ind of bySrc('owid_vdem')) for (const r of owidCSV(ind.code.split('#')[0])) store.set(ind.id, iso3to2[r.code], r.year, r[ind.code.split('#')[1]]);
  // UN population projections (medium variant)
  const medium = {};
  for (const r of owidCSV('population-with-un-projections.csv')) {
    const iso2 = iso3to2[r.code], v = num(r.population__sex_all__age_all__variant_medium__projected);
    if (iso2 && v !== null) (medium[iso2] ||= {})[r.year] = v;
  }
  for (const [iso2, m] of Object.entries(medium)) {
    store.set('pop_2100', iso2, 2100, m[2100]);
    if (m[2025] && m[2100]) store.set('pop_change_2100', iso2, 2100, (100 * (m[2100] - m[2025])) / m[2025]);
  }
  const co2 = owidCSV('owid-co2-data.csv');
  for (const ind of bySrc('owid_co2')) for (const r of co2) store.set(ind.id, iso3to2[r.iso_code], r.year, r[ind.code]);

  // Monthly temperature (ERA5): annual mean and 12-month climatology over the last
  // 10 complete calendar years available for each country.
  const temp = owidCSV('average-monthly-surface-temperature.csv');
  const months = {}; // iso2 → year → [12]
  for (const r of temp) {
    const iso2 = iso3to2[r.code];
    const t = num(r.temperature_2m);
    if (!iso2 || t === null) continue;
    const [y, m] = r.month.split('-').map(Number);
    ((months[iso2] ||= {})[y] ||= new Array(12).fill(null))[m - 1] = t;
  }
  for (const [iso2, byYear] of Object.entries(months)) {
    const complete = Object.keys(byYear).map(Number).filter((y) => byYear[y].every((v) => v !== null)).sort((a, b) => a - b);
    const last10 = complete.slice(-10);
    if (last10.length < 10) continue;
    const clim = new Array(12).fill(0);
    for (const y of last10) byYear[y].forEach((v, i) => { clim[i] += v / last10.length; });
    const annual = clim.reduce((a, b) => a + b, 0) / 12;
    store.set('temp_mean', iso2, last10[last10.length - 1], annual);
    (standards[iso2] ||= {}).climate = {
      months: clim.map((v) => Math.round(v * 10) / 10),
      period: `${last10[0]}–${last10[last10.length - 1]}`,
    };
  }
}

// ── ILOSTAT ──────────────────────────────────────────────────────────────────
export function loadILO(store, iso3to2) {
  const pickBySource = (rows) => {
    // Several surveys can report the same country-year. Keep, for each country, the
    // source that covers the most years (a consistent series) and use it for every year.
    const per = {};
    for (const r of rows) ((per[r.ref_area] ||= {})[r.source] ||= []).push(r);
    const out = [];
    for (const bySource of Object.values(per)) {
      const best = Object.values(bySource).sort((a, b) => b.length - a.length || (b[0].source < a[0].source ? 1 : -1))[0];
      const seen = new Set();
      for (const r of best) if (!seen.has(r.time)) { seen.add(r.time); out.push(r); }
    }
    return out;
  };
  const read = (f) => parseCSVObjects(fs.readFileSync(path.join(RAW, 'ilo', f), 'utf8'));

  const hours = read('HOW_TEMP_SEX_NB_A.csv').filter((r) => r.sex === 'SEX_T');
  for (const r of pickBySource(hours)) store.set('hours_week', iso3to2[r.ref_area], r.time, r.obs_value);

  const cur = { LCU: 'CUR_TYPE_LCU', USD: 'CUR_TYPE_USD', PPP: 'CUR_TYPE_PPP' };
  const minw = read('EAR_INEE_CUR_NB_A.csv');
  const med = read('EAR_EMTM_SEX_CUR_NB_A.csv').filter((r) => r.sex === 'SEX_T');
  const mean = read('EAR_EMTA_SEX_CUR_NB_A.csv').filter((r) => r.sex === 'SEX_T');
  for (const [k, cls] of Object.entries(cur)) {
    for (const r of pickBySource(minw.filter((x) => x.classif1 === cls))) store.set(`min_wage_${k.toLowerCase()}`, iso3to2[r.ref_area], r.time, r.obs_value);
    for (const r of pickBySource(med.filter((x) => x.classif1 === cls))) store.set(`median_earn_${k.toLowerCase()}`, iso3to2[r.ref_area], r.time, r.obs_value);
    if (k === 'PPP') for (const r of pickBySource(mean.filter((x) => x.classif1 === cls))) store.set('mean_earn_ppp', iso3to2[r.ref_area], r.time, r.obs_value);
  }
}

// ── World Bank Women, Business and the Law 2026 ─────────────────────────────
export function loadWBL(store, iso3to2) {
  const clean = (v) => {
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    if (!s || /^(NS|N\/A|NA|\.\.|#REF!|-)$/i.test(s)) return null;
    return num(s);
  };
  const sheets = [
    ['WBL26-Parenthood.xlsx', '6. Parenthood', { 12: 'maternity_days', 18: 'paternity_days' }],
    ['WBL26-Pension.xlsx', '10. Pension', { 13: 'retire_men', 14: 'retire_women' }],
  ];
  for (const [file, sheet, cols] of sheets) {
    const rows = readXLSX(path.join(RAW, 'wbl', file))[sheet]();
    const hdr = rows.findIndex((r) => r[0] === 'Economy');
    for (const r of rows.slice(hdr + 1)) {
      const iso2 = iso3to2[r[2]];
      if (!iso2) continue;
      for (const [c, id] of Object.entries(cols)) {
        const v = clean(r[Number(c)]);
        if (v !== null) store.set(id, iso2, r[5] || 2026, v);
      }
    }
  }
}

// ── INFORM Risk Index (natural hazards, 0–10) ───────────────────────────────
export function loadINFORM(store, iso3to2) {
  const book = readXLSX(path.join(RAW, 'inform', 'INFORM_Risk_2026.xlsx'));
  const rows = book[Object.keys(book).find((k) => /^INFORM Risk 2026/.test(k))]();
  const hdr = rows.findIndex((r) => r[0] === 'COUNTRY');
  const col = Object.fromEntries(rows[hdr].map((name, i) => [name, i]));
  for (const ind of bySrc('inform')) {
    if (col[ind.code] === undefined) throw new Error(`INFORM: column ${ind.code} not found`);
    for (const r of rows.slice(hdr + 1)) store.set(ind.id, iso3to2[r[1]], 2026, r[col[ind.code]]);
  }
}

// ── python-holidays ──────────────────────────────────────────────────────────
export function loadHolidays(store, ids, standards) {
  const h = readJSON(path.join(RAW, 'holidays', 'holidays.json'));
  for (const id of ids) {
    const list = h.countries[id];
    if (!list) continue;
    const real = list.filter((x) => !x.observed);
    const dates = new Map();
    for (const x of real) {
      if (!dates.has(x.date)) dates.set(x.date, []);
      dates.get(x.date).push(x.name);
    }
    store.set('public_holidays', id, 2026, dates.size);
    (standards[id] ||= {}).holidays = [...dates.entries()].map(([d, names]) => [d, names.join(' / ')]);
  }
  return h.version;
}

export { bySrc };
