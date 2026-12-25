#!/usr/bin/env node
// Validates data/processed. Exits with code 1 when any check fails.
// Checks: country codes, duplicates, source references, licenses, numeric validity, units,
// reference years, plausible ranges, series/latest consistency, standards fields, map.
import path from 'node:path';
import { PROCESSED, readJSON } from './lib/util.mjs';

const P = (f) => readJSON(path.join(PROCESSED, f));
const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

const meta = P('meta.json');
const entities = P('entities.json');
const indicators = P('indicators.json');
const categories = P('categories.json');
const values = P('values.json');
const series = P('series.json');
const standards = P('standards.json');
const sources = P('sources.json');
const map = P('map.json');
const flags = P('flags.json');

export const ALLOWED_LICENSES = ['Copernicus free, full and open data', 'CC BY 4.0, CC BY 3.0', 
  'Free licences (per image)', 'CC BY 4.0', 'CC BY 3.0', 'Facts compiled by WorldShift', 'CC BY 3.0 IGO', 'CC0 1.0', 'CC0 1.0 and CC BY 4.0, by study', 'Public domain', 'Public domain (U.S. Government work)', 'MIT', 'BSD 3-Clause', 'Apache-2.0',
  'Unicode License v3', 'Factual list', 'CC BY-SA 4.0', 'CC BY 4.0 (Copernicus / ECMWF)', 'ODC-By 1.0', 'ODbL 1.0', 'Free to use under the CelesTrak usage policy', 'Free to use with acknowledgment',
];
/** Licences of the sources flagged `nc`: shown on the website, never served by the API (build-api.mjs). */
export const NC_LICENSES = ['CC BY-NC 3.0 IGO', 'CC BY-NC 4.0', 'CC BY-NC-SA 4.0', 'CC BY 4.0 (free API: non-commercial only)', 'SIPRI terms (non-commercial, less than 10% of the database)'];
const NOW = Number(meta.retrievedTo.slice(0, 4));

// ── Entities ────────────────────────────────────────────────────────────────
const ids = new Set();
for (const e of entities) {
  if (!/^[A-Z]{2}$/.test(e.id)) err(`entity ${e.id}: invalid ISO 3166-1 alpha-2 code`);
  if (ids.has(e.id)) err(`entity ${e.id}: duplicate`);
  ids.add(e.id);
  if (!e.iso3 || !/^[A-Z]{3}$/.test(e.iso3)) err(`entity ${e.id}: invalid alpha-3 code ${e.iso3}`);
  if (!e.name) err(`entity ${e.id}: missing name`);
  if (!e.continent || !e.subregion) err(`entity ${e.id}: missing region`);
  for (const n of e.neighbors || []) if (!ids.has(n) && !entities.some((x) => x.id === n)) err(`entity ${e.id}: unknown neighbour ${n}`);
}
const iso3 = new Set();
for (const e of entities) { if (iso3.has(e.iso3)) err(`duplicate alpha-3 ${e.iso3}`); iso3.add(e.iso3); }
const un = entities.filter((e) => e.status === 'un_member').length;
const obs = entities.filter((e) => e.status === 'un_observer').length;
if (un !== 193) err(`expected 193 UN member states, found ${un}`);
if (obs !== 2) err(`expected 2 UN observer states, found ${obs}`);
for (const e of entities) for (const n of e.neighbors) {
  const other = entities.find((x) => x.id === n);
  if (!other.neighbors.includes(e.id)) err(`neighbours not symmetric: ${e.id} → ${n}`);
}
// Known land borders as a sanity check of the geometry-derived adjacency
for (const [a, b] of [['US', 'CA'], ['US', 'MX'], ['FR', 'ES'], ['CN', 'IN'], ['BR', 'AR'], ['DE', 'PL'], ['ZA', 'LS'], ['RU', 'KP'], ['FR', 'BR'], ['ES', 'MA'], ['ES', 'GI'], ['DJ', 'SO'], ['CO', 'PE']]) {
  if (!entities.find((e) => e.id === a).neighbors.includes(b)) err(`missing known land border ${a}–${b}`);
}
for (const [a, b] of [['GB', 'FR'], ['JP', 'KR'], ['AU', 'NZ'], ['NA', 'ZW'], ['CO', 'PY']]) {
  if (entities.find((e) => e.id === a).neighbors.includes(b)) err(`unexpected land border ${a}–${b}`);
}

// ── Sources & licenses ───────────────────────────────────────────────────────
for (const [k, s] of Object.entries(sources)) {
  for (const f of ['name', 'dataset', 'url', 'license', 'licenseUrl', 'attribution', 'method', 'limits']) if (!s[f]) err(`source ${k}: missing ${f}`);
  // a non-commercial licence is accepted only on a source that says so, which keeps it out of the API
  if (s.nc) {
    if (!NC_LICENSES.includes(s.license)) err(`source ${k}: flagged non-commercial, but "${s.license}" is not a known non-commercial licence`);
  } else {
    if (!ALLOWED_LICENSES.includes(s.license)) err(`source ${k}: license "${s.license}" is not on the allowlist`);
    if (/\bNC\b|non-?commercial|proprietary|all rights reserved/i.test(s.license)) err(`source ${k}: restrictive license ${s.license}`);
  }
  if (s.files.length && !s.retrieved) err(`source ${k}: no retrieval date (raw files missing from manifest)`);
}

// ── Indicators ───────────────────────────────────────────────────────────────
const catIds = new Set(categories.map((c) => c.id));
const indIds = new Set();
const FMTS = new Set(['int', 'num', 'pct', 'usd', 'ppp', 'idx']);
for (const i of indicators) {
  if (indIds.has(i.id)) err(`indicator ${i.id}: duplicate id`);
  indIds.add(i.id);
  if (!/^[a-z0-9_]+$/.test(i.id)) err(`indicator ${i.id}: invalid id`);
  if (!catIds.has(i.cat)) err(`indicator ${i.id}: unknown category ${i.cat}`);
  if (!sources[i.src]) err(`indicator ${i.id}: unknown source ${i.src}`);
  if (!FMTS.has(i.fmt)) err(`indicator ${i.id}: unknown format ${i.fmt}`);
  if (!i.label || !i.desc) err(`indicator ${i.id}: missing label/description`);
  if (!Array.isArray(i.range) || i.range.length !== 2 || !(i.range[0] < i.range[1])) err(`indicator ${i.id}: invalid range`);
  if (!['ratio', 'pp', 'diff', 'none'].includes(i.cmp)) err(`indicator ${i.id}: invalid comparison mode ${i.cmp}`);
  // unit consistency
  if (i.fmt === 'pct' && !/%/.test(i.unit)) err(`indicator ${i.id}: percent format without % unit`);
  if (i.cmp === 'pp' && i.fmt !== 'pct') err(`indicator ${i.id}: percentage-point comparison on a non-percentage`);
  if ((i.fmt === 'usd' || i.fmt === 'ppp') && /%/.test(i.unit)) err(`indicator ${i.id}: currency format with % unit`);
  if (i.fmt === 'ppp' && !/intl|^$/.test(i.unit)) err(`indicator ${i.id}: PPP values must be in international dollars`);
  if (i.fmt === 'usd' && !/US\$|^$/.test(i.unit)) err(`indicator ${i.id}: US$ values must be labelled US$`);
  if (i.twin && !['economy', 'society', 'geography', 'infrastructure', 'education', 'health', 'environment'].includes(i.twin)) err(`indicator ${i.id}: invalid twin group`);
  if (i.twin && i.cmp === 'none') err(`indicator ${i.id}: non-comparable indicator used for similarity`);
}

// ── Values ───────────────────────────────────────────────────────────────────
let nValues = 0;
for (const [ind, perCountry] of Object.entries(values)) {
  const def = indicators.find((i) => i.id === ind);
  if (!def) { err(`values for unknown indicator ${ind}`); continue; }
  for (const [c, pair] of Object.entries(perCountry)) {
    nValues++;
    if (!ids.has(c)) err(`${ind}: unknown country ${c}`);
    if (!Array.isArray(pair) || pair.length !== 2) { err(`${ind} ${c}: malformed value`); continue; }
    const [v, y] = pair;
    if (typeof v !== 'number' || !Number.isFinite(v)) err(`${ind} ${c}: non-numeric value ${v}`);
    if (!Number.isInteger(y)) err(`${ind} ${c}: missing reference year`);
    if (y < (def.minYear ?? 2005) || y > (def.maxYear ?? NOW + 1)) err(`${ind} ${c}: reference year ${y} outside [${def.minYear ?? 2005}, ${def.maxYear ?? NOW + 1}]`);
    if (v < def.range[0] || v > def.range[1]) err(`${ind} ${c}: ${v} outside range ${def.range}`);
    if (def.fmt === 'pct' && def.range[1] <= 100 && (v < -100 || v > 100)) err(`${ind} ${c}: percentage out of bounds`);
  }
  if (Object.keys(perCountry).length === 0) err(`${ind}: no data`);
}
// Composite consistency checks
for (const c of ids) {
  const sum = ['elec_coal', 'elec_gas', 'elec_oil', 'elec_nuclear', 'elec_hydro', 'elec_wind', 'elec_solar', 'elec_other_renew'].map((k) => values[k]?.[c]).filter(Boolean);
  if (sum.length === 8 && sum.every((p) => p[1] === sum[0][1])) {
    const total = sum.reduce((a, p) => a + p[0], 0);
    if (total < 95 || total > 105) warn(`${c}: electricity mix sums to ${total.toFixed(1)}%`);
  }
  const va = ['agri_va', 'industry_va', 'services_va'].map((k) => values[k]?.[c]);
  if (va.every(Boolean) && va.every((p) => p[1] === va[0][1])) {
    const t = va.reduce((a, p) => a + p[0], 0);
    // Sector shares are at basic prices; large net product subsidies can push the sum above 100%.
    if (t > 125) err(`${c}: GDP sector shares sum to ${t.toFixed(1)}%`);
    else if (t > 105) warn(`${c}: GDP sector shares sum to ${t.toFixed(1)}% (net taxes on products)`);
  }
  const lf = values.life_exp_f?.[c], lm = values.life_exp_m?.[c], l = values.life_exp?.[c];
  if (lf && lm && l && lf[1] === l[1] && lm[1] === l[1] && (l[0] > Math.max(lf[0], lm[0]) + 0.5 || l[0] < Math.min(lf[0], lm[0]) - 0.5)) err(`${c}: life expectancy total outside male/female values`);
}

// ── Series ───────────────────────────────────────────────────────────────────
// Figures known to be wrong at their source stay out (data/curated/withheld.json)
const { withheld } = readJSON(path.join(PROCESSED, '..', 'curated', 'withheld.json'));
for (const w of withheld) {
  if (!values[w.ind]) err(`withheld: unknown indicator ${w.ind}`);
  if (w.id !== '*' && !ids.has(w.id)) err(`withheld: unknown country ${w.id}`);
  if (!w.why || !/^https:/.test(w.url) || !(w.from <= w.to)) err(`withheld ${w.ind} ${w.id}: needs years, a reason and a link`);
  for (const id of w.id === '*' ? Object.keys(values[w.ind]) : [w.id]) {
    const [start, arr] = series[w.ind]?.[id] || [0, []];
    const years = [values[w.ind][id]?.[1], ...arr.map((v, i) => (v === null ? null : start + i))];
    if (years.some((y) => y && y >= w.from && y <= w.to)) err(`withheld ${w.ind} ${id}: a figure of ${w.from}-${w.to} is still there`);
  }
}
for (const [ind, perCountry] of Object.entries(series)) {
  const def = indicators.find((i) => i.id === ind);
  if (!def?.ts) err(`series for non-timeseries indicator ${ind}`);
  for (const [c, [start, arr]] of Object.entries(perCountry)) {
    if (!ids.has(c)) err(`series ${ind}: unknown country ${c}`);
    if (start < 1960 || start > NOW) err(`series ${ind} ${c}: bad start ${start}`);
    if (arr[0] === null || arr[arr.length - 1] === null) err(`series ${ind} ${c}: must start and end with a value`);
    for (const v of arr) if (v !== null && (!Number.isFinite(v) || v < def.range[0] || v > def.range[1])) err(`series ${ind} ${c}: invalid value ${v}`);
    const latest = values[ind]?.[c];
    if (latest) {
      const idx = latest[1] - start;
      const sv = arr[idx];
      if (sv === undefined || sv === null) err(`series ${ind} ${c}: latest year ${latest[1]} missing from series`);
      else if (Math.abs(sv - latest[0]) > Math.abs(latest[0]) * 0.001 + 1e-9) err(`series ${ind} ${c}: ${sv} ≠ latest ${latest[0]}`);
    }
  }
}

// ── Standards ────────────────────────────────────────────────────────────────
for (const [c, s] of Object.entries(standards)) {
  if (!ids.has(c)) err(`standards for unknown country ${c}`);
  if (!s) { err(`${c}: no standards`); continue; }
  if (s.plugs && !s.plugs.every((p) => /^[A-O]$/.test(p))) err(`${c}: invalid plug type ${s.plugs}`);
  if (s.voltage && !s.voltage.every((v) => v >= 100 && v <= 240)) err(`${c}: voltage out of range ${s.voltage}`);
  if (s.frequency && !s.frequency.every((f) => f === 50 || f === 60)) err(`${c}: invalid frequency ${s.frequency}`);
  if (s.driving && !['left', 'right'].includes(s.driving)) err(`${c}: invalid driving side`);
  if (!['DMY', 'MDY', 'YMD'].includes(s.date?.order)) err(`${c}: invalid date order ${s.date?.order}`);
  if (!(s.firstDay >= 0 && s.firstDay <= 6)) err(`${c}: invalid first day`);
  if (![12, 24].includes(s.time?.cycle)) err(`${c}: invalid hour cycle`);
  if (!['metric', 'US', 'UK'].includes(s.measurement)) err(`${c}: invalid measurement system`);
  if (!['A4', 'US-Letter'].includes(s.paper)) err(`${c}: invalid paper size`);
  if (!['celsius', 'fahrenheit'].includes(s.temperature)) err(`${c}: invalid temperature unit`);
  if (!['ltr', 'rtl'].includes(s.direction)) err(`${c}: invalid writing direction`);
  for (const cur of s.currencies || []) if (!/^[A-Z]{3}$/.test(cur.code)) err(`${c}: invalid currency code ${cur.code}`);
  if (!s.currencies?.length) err(`${c}: no currency`);
  if (s.phone && !/^\d{1,3}$/.test(s.phone.cc)) err(`${c}: invalid calling code ${s.phone.cc}`);
  if (s.phone?.mobile && !s.phone.mobile.international.startsWith(`+${s.phone.cc}`)) err(`${c}: phone example does not start with +${s.phone.cc}`);
  for (const e of s.emergency || []) if (!/^\d{2,6}$/.test(e.n)) err(`${c}: invalid emergency number ${e.n}`);
  if (s.address?.zip) {
    try {
      const re = new RegExp(`^(?:${s.address.zip})$`);
      if (s.address.zipex && !re.test(s.address.zipex)) err(`${c}: postal code example ${s.address.zipex} does not match pattern`);
    } catch { err(`${c}: invalid postal code pattern`); }
  }
  for (const o of s.timezones?.offsets || []) if (o < -720 || o > 840) err(`${c}: invalid UTC offset ${o}`);
  for (const cap of s.capitals || []) if (cap.lat != null && (Math.abs(cap.lat) > 90 || Math.abs(cap.lon) > 180)) err(`${c}: invalid capital coordinates`);
  if (s.climate && (s.climate.months.length !== 12 || s.climate.months.some((t) => t < -40 || t > 45))) err(`${c}: invalid climate profile`);
  for (const [d] of s.holidays || []) if (!/^2026-\d{2}-\d{2}$/.test(d)) err(`${c}: invalid holiday date ${d}`);
}

// Formatting checks against hand-verified CLDR conventions
const expect = { US: ['MDY', '.', 12], DE: ['DMY', ',', 24], JP: ['YMD', '.', 24], FR: ['DMY', ',', 24], GB: ['DMY', '.', 24], CN: ['YMD', '.', 24], BR: ['DMY', ',', 24] };
for (const [c, [order, dec, cycle]] of Object.entries(expect)) {
  const s = standards[c];
  if (s.date.order !== order) err(`${c}: expected date order ${order}, got ${s.date.order}`);
  if (s.number.decimal !== dec) err(`${c}: expected decimal separator "${dec}", got "${s.number.decimal}"`);
  if (s.time.cycle !== cycle) err(`${c}: expected ${cycle}-hour clock`);
}
if (standards.US.currencies[0].example !== '$1,234.56') err(`US currency example: ${standards.US.currencies[0].example}`);
if (standards.DE.currencies[0].example.replace(/\s/g, ' ') !== '1.234,56 €') err(`DE currency example: ${standards.DE.currencies[0].example}`);
if (standards.IN.number.grouping !== 'indian') err('IN: expected Indian digit grouping');
if (standards.GB.driving !== 'left' || standards.US.driving !== 'right' || standards.JP.driving !== 'left') err('driving side spot check failed');
if (!standards.JP.frequency.includes(50) || !standards.JP.frequency.includes(60)) err('JP should use both 50 and 60 Hz');

// ── Map & flags ──────────────────────────────────────────────────────────────
for (const [c, s] of Object.entries(map.shapes)) {
  if (!ids.has(c)) err(`map shape for unknown country ${c}`);
  if (!/^M-?\d+ -?\d+l/.test(s.d)) err(`map ${c}: malformed path`);
  if (s.c[0] < 0 || s.c[0] > map.width || s.c[1] < 0 || s.c[1] > map.height) err(`map ${c}: centroid outside map`);
}
for (const c of ids) {
  if (!map.shapes[c] && !standards[c]?.capitals?.[0]) err(`${c}: neither a map shape nor capital coordinates`);
  if (!flags[c]) err(`${c}: missing flag`);
  else if (!flags[c].startsWith('<svg')) err(`${c}: malformed flag svg`);
}

// ── Cities, UNESCO, advisories, visas ────────────────────────────────────────
const extras = P('extras.json');
for (const [c, list] of Object.entries(extras.cities || {})) {
  if (!ids.has(c)) err(`cities for unknown country ${c}`);
  for (const x of list) if (!(x.pop > 0) || Math.abs(x.lat) > 90 || Math.abs(x.lon) > 180) err(`${c}: invalid city ${x.name}`);
}
for (const [c, a] of Object.entries(extras.advisories || {})) if (!ids.has(c) || ![1, 2, 3, 4].includes(a.level)) err(`${c}: invalid travel advisory`);
for (const c of Object.keys(extras.unesco || {})) if (!ids.has(c)) err(`unesco for unknown country ${c}`);
for (const [x, ys] of Object.entries(extras.freeMove || {})) for (const y of Object.keys(ys)) if (!ids.has(x) || !ids.has(y) || x === y) err(`free movement: invalid pair ${x}-${y}`);
if (!extras.freeMove?.FR?.DE || !extras.freeMove?.BR?.AR || extras.freeMove?.US?.FM) err('free movement spot checks failed');
const visas = P('visas.json');
for (const [p, v] of Object.entries(visas)) {
  if (!ids.has(p)) err(`visa data for unknown passport ${p}`);
  if (!v.rev) err(`${p}: visa data without revision id`);
  for (const [d, x] of Object.entries(v.d)) if (!ids.has(d) || !'FNAERXS'.includes(x[0]) || x[0].length !== 1) err(`${p}→${d}: invalid visa code ${x[0]}`);
}
// spot checks against well-known rules
const vchk = [['BR', 'US', 'R'], ['FR', 'DE', 'F'], ['AR', 'BR', 'F'], ['US', 'CA', 'N'], ['FR', 'US', 'E'], ['JP', 'US', 'E'], ['GB', 'US', 'E']]; // US Visa Waiver Program = ESTA (online)
for (const [p, d, code] of vchk) if (visas[p] && visas[p].d[d] && visas[p].d[d][0] !== code) err(`visa spot check ${p}→${d}: expected ${code}, got ${visas[p].d[d][0]}`);

// ── Report ───────────────────────────────────────────────────────────────────
for (const w of warnings) console.warn('warning:', w);
if (errors.length) {
  for (const e of errors.slice(0, 200)) console.error('error:', e);
  console.error(`\n${errors.length} validation error(s).`);
  process.exit(1);
}
console.log(`[worldshift] validation passed: ${entities.length} entities, ${indicators.length} indicators, ${nValues} values, ${Object.keys(sources).length} sources, ${warnings.length} warnings`);
