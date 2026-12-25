// Dataset access. The data arrives as plain objects from /assets/data.*.js (window.__WS_DATA).
import { hidingNC } from './nc.js';
import { LOCALE, DATA_TEXTS, tr, trc, regionName } from './i18n.js';
import { setCountryNames } from './grammar.js';

let core = null;
const lazy = {};
const decoded = {};

/** Takes over the data blocks the page loaded. */
export function loadBlocks() {
  if (typeof window !== 'undefined' && window.__WS_DATA) { Object.assign(decoded, window.__WS_DATA); window.__WS_DATA = null; }
}

function readBlock(id) {
  if (decoded[id]) return decoded[id];
  throw new Error(`Missing data block ${id}`);
}

export const DB = {
  meta: null,
  categories: [],
  entities: [],
  byId: {},
  indicators: [],
  ind: {},
  values: {},
  standards: {},
  sources: {},
  coverage: {},
  licenseTexts: {},
  extras: { cities: {}, unesco: {}, advisories: {} },
};

/** Initialises from a core object (used by tests) or from the loaded data. */
export function init(data) {
  core = data || readBlock('ws-core');
  if (hidingNC()) {
    const kept = core.indicators.filter((i) => !core.sources[i.src]?.nc);
    for (const i of core.indicators) if (!kept.includes(i)) delete core.values[i.id];
    core = { ...core, indicators: kept };
  }
  Object.assign(DB, {
    meta: core.meta,
    categories: core.categories,
    entities: core.entities,
    byId: Object.fromEntries(core.entities.map((e) => [e.id, e])),
    indicators: core.indicators,
    ind: Object.fromEntries(core.indicators.map((i) => [i.id, i])),
    values: core.values,
    standards: core.standards,
    sources: core.sources,
    coverage: core.coverage,
    licenseTexts: core.licenseTexts || {},
    extras: core.extras || { cities: {}, unesco: {}, advisories: {} },
  });
  localize();
  for (const e of DB.entities) e.searchKey = normalize([e.name, e.nameEn, ...(e.aliases || []), e.id, e.iso3].join(' | '));
  return DB;
}

/**
 * The data in the language of the page: names of countries from the browser (the English name stays as nameEn, for
 * addresses and the search), and the texts of DATA_TEXTS from the translation. English changes nothing.
 */
function localize() {
  for (const e of DB.entities) {
    e.nameEn ??= e.name;
    e.name = regionName(e.id, e.nameEn);
  }
  if (LOCALE === 'en') return;
  setCountryNames(DB.entities.map((e) => [e.name, e.id]));
  // the capitals (data/curated/names.<code>.json, "capital|Lisbon")
  for (const st of Object.values(core.standards || {})) for (const c of st.capitals || []) { c.nameEn ??= c.name; c.name = trc('capital', c.nameEn); } // i18n-data
  // the facts of the Factbook, where this language has them (data/curated/factbook.<code>.json)
  for (const [id, facts] of Object.entries(globalThis.__WS_I18N?.guides?._factbook || {})) {
    const own = DB.standards[id]?.factbook;
    if (own) for (const [k, v] of Object.entries(facts)) if (own[k] && v) own[k] = v;
  }
  // texts of the extras and of the standards (scripts/i18n.mjs lists the same ones)
  const x = DB.extras;
  for (const k of Object.keys(x.koppen || {})) x.koppen[k] = tr(x.koppen[k]); // i18n-data
  for (const g of x.freeMoveAgreements || []) for (const f of ['name', 'rights', 'note']) if (g[f]) g[f] = tr(g[f]); // i18n-data
  for (const a of Object.values(x.advisories || {})) if (a.label) a.label = tr(a.label); // i18n-data
  for (const e of DB.entities) { const st = core.standards?.[e.id]; if (st?.governmentForms) st.governmentForms = st.governmentForms.map((f) => tr(f)); } // i18n-data
  for (const [block, fields] of Object.entries(DATA_TEXTS)) {
    for (const row of DB[block] || []) for (const f of fields) if (typeof row[f] === 'string' && row[f]) row[f] = tr(row[f]); // i18n-data
  }
}

export function setLazy(name, data) { lazy[name] = data; }

export function normalize(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, '');
}

export const isSovereign = (id) => ['un_member', 'un_observer'].includes(DB.byId[id]?.status);

/** Latest value: { v, y } or null */
export function val(indId, id) {
  const p = DB.values[indId]?.[id];
  return p ? { v: p[0], y: p[1] } : null;
}

/** Yearly series for one country: [[year, value|null], ...] or null */
export function series(indId, id) {
  if (!lazy.series) {
    try { lazy.series = readBlock('ws-series'); } catch { lazy.series = {}; }
  }
  const s = lazy.series[indId]?.[id];
  if (!s) return null;
  if (typeof s !== 'string') return s;
  const [start, body] = s.split('|');
  const arr = body.split(',').map((x, i) => [Number(start) + i, x === '' ? null : Number(x)]);
  lazy.series[indId][id] = arr;
  return arr;
}

/** The long run of population and income (Maddison): { pop: { id: [[year, value]] }, gdp: { ... } }, fetched once, on a page that shows it. */
let longrunLoad = null;
export function longrun() {
  const file = DB.extras?.longrun;
  if (!file) return Promise.resolve(null);
  // a failure is not kept: the next page of a country tries again
  longrunLoad ||= fetch(`/assets/${file}`).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => { if (!d) longrunLoad = null; return d; });
  return longrunLoad;
}

/** Value for a given year from the series (exact year only; no interpolation). */
export function valueAt(indId, id, year) {
  if (year == null) return val(indId, id);
  const s = series(indId, id);
  const hit = s?.find((p) => p[0] === year);
  return hit && hit[1] !== null ? { v: hit[1], y: year } : null;
}

// the territories drawn behind the countries come with Natural Earth's English names: those with an ISO code are named by
// the browser, the others by us
const SHAPE_CODES = { 'S. Geo. and the Is.': 'GS', 'Falkland Is.': 'FK', 'W. Sahara': 'EH', 'Åland': 'AX', 'Heard I. and McDonald Is.': 'HM', 'St. Pierre and Miquelon': 'PM', 'Pitcairn Is.': 'PN', Montserrat: 'MS', 'St-Barthélemy': 'BL', Anguilla: 'AI', 'Saint Helena': 'SH', Jersey: 'JE', Guernsey: 'GG', 'Br. Indian Ocean Ter.': 'IO', 'Norfolk Island': 'NF', 'Cook Is.': 'CK', 'Wallis and Futuna Is.': 'WF', Niue: 'NU' };
const SHAPE_NAMES = { Dhekelia: tr('Dhekelia'), Somaliland: tr('Somaliland'), 'USNB Guantanamo Bay': tr('USNB Guantanamo Bay'), 'N. Cyprus': tr('N. Cyprus'), 'Cyprus U.N. Buffer Zone': tr('Cyprus U.N. Buffer Zone'), 'Siachen Glacier': tr('Siachen Glacier'), Akrotiri: tr('Akrotiri'), 'Southern Patagonian Ice Field': tr('Southern Patagonian Ice Field'), 'Bir Tawil': tr('Bir Tawil') };
/** The name of a territory drawn behind the countries of the map, in the language of the page. */
export const shapeName = (name) => (LOCALE === 'en' ? name : SHAPE_CODES[name] ? regionName(SHAPE_CODES[name], name) : SHAPE_NAMES[name] || name);

export function mapData() {
  if (!lazy.map) lazy.map = readBlock('ws-map');
  return lazy.map;
}

export function flagSVG(id) {
  if (!lazy.flags) {
    try { lazy.flags = readBlock('ws-flags'); } catch { lazy.flags = {}; }
  }
  return lazy.flags[id] || '';
}

const statsCache = new Map();
/** Distribution of the latest values across all entities with data. */
export function stats(indId, { sovereignOnly = false } = {}) {
  const key = indId + (sovereignOnly ? ':s' : '');
  if (statsCache.has(key)) return statsCache.get(key);
  const pairs = Object.entries(DB.values[indId] || {}).filter(([id]) => !sovereignOnly || isSovereign(id));
  const vals = pairs.map(([, p]) => p[0]).sort((a, b) => a - b);
  const q = (p) => {
    if (!vals.length) return null;
    const i = (vals.length - 1) * p;
    const lo = Math.floor(i), hi = Math.ceil(i);
    return vals[lo] + (vals[hi] - vals[lo]) * (i - lo);
  };
  const res = { n: vals.length, min: vals[0], max: vals[vals.length - 1], median: q(0.5), q1: q(0.25), q3: q(0.75), sorted: vals };
  statsCache.set(key, res);
  return res;
}

/** Share of entities with a lower value (0..1). */
export function percentile(indId, v) {
  const s = stats(indId);
  if (!s.n) return null;
  let lo = 0, hi = s.sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (s.sorted[mid] < v) lo = mid + 1; else hi = mid; }
  return lo / Math.max(1, s.n - 1);
}

export function indicatorsIn(cat) {
  return DB.indicators.filter((i) => i.cat === cat);
}

/** Whether a source, or an indicator by its id, is under a non-commercial licence. Such data is
 *  shown with a mark and left out of the API and of every download. */
export const isNC = (key) => !!DB.sources[DB.ind[key]?.src || key]?.nc;

export function sourceOf(ind) {
  return DB.sources[ind.src];
}

export function searchEntities(q, limit = 12) {
  const n = normalize(q.trim());
  if (!n) return [];
  const scored = [];
  for (const e of DB.entities) {
    const name = normalize(e.name);
    let score = -1;
    if (e.id.toLowerCase() === n || e.iso3.toLowerCase() === n) score = 100;
    else if (name === n) score = 95;
    else if (name.startsWith(n)) score = 80 - name.length / 100;
    else if (e.searchKey.includes(' | ' + n) || e.searchKey.startsWith(n)) score = 60;
    else if (name.includes(n)) score = 50;
    else if (e.searchKey.includes(n)) score = 30;
    if (score >= 0) scored.push([score, e]);
  }
  return scored.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name)).slice(0, limit).map((x) => x[1]);
}

export function searchIndicators(q, limit = 8) {
  const n = normalize(q.trim());
  if (n.length < 2) return [];
  return DB.indicators.filter((i) => normalize(i.label + ' ' + i.desc).includes(n)).slice(0, limit);
}

export function sortedEntities() {
  return [...DB.entities].sort((a, b) => a.name.localeCompare(b.name));
}

export function continents() {
  return [...new Set(DB.entities.map((e) => e.continent))].sort();
}

export function subregions(continent) {
  return [...new Set(DB.entities.filter((e) => !continent || e.continent === continent).map((e) => e.subregion))].sort();
}

/** Region filter value like "c:Europe" or "s:Western Europe". */
export function inRegion(e, region) {
  if (!region) return true;
  const [k, v] = region.split(':');
  return k === 'c' ? e.continent === v : e.subregion === v;
}

/** Wikivoyage excerpts for a country, or null. */
export function guide(id) {
  if (!lazy.guides) {
    try { lazy.guides = readBlock('ws-guides'); } catch { lazy.guides = {}; }
  }
  const g = lazy.guides[id] || null;
  const t = g && globalThis.__WS_I18N?.guides?.[id];
  return t ? (lazy.guidesTr ||= {})[id] ||= translatedGuide(g, t) : g;
}

/** A guide with the translated texts of one language laid over the English ones (same sections, same parts, in order). */
function translatedGuide(g, t) {
  const out = { ...g, translated: true };
  if (t.intro) out.intro = t.intro;
  for (const [k, v] of Object.entries(g)) {
    if (!v || !Array.isArray(v.parts) || !Array.isArray(t[k]) || t[k].length !== v.parts.length) continue;
    out[k] = { ...v, parts: v.parts.map((p, i) => ({ ...p, title: p.title == null ? p.title : (t[k][i].title || p.title), text: t[k][i].text || p.text })) };
  }
  return out;
}

/** Visa requirement for holders of passport `a` travelling to `b`: { code, stay, title, rev, rule } or null; `rule` is the official page it comes from, where it does. */
export function visa(a, b) {
  if (!lazy.visas) {
    try { lazy.visas = readBlock('ws-visas'); } catch { lazy.visas = {}; }
  }
  const p = lazy.visas[a];
  const v = p?.d?.[b];
  return v ? { code: v[0], stay: v[1] || null, title: p.title, rev: p.rev, rule: v[2] ? DB.extras.visaRules?.pages[b] : null } : null;
}
export function visaPassports() {
  if (!lazy.visas) { try { lazy.visas = readBlock('ws-visas'); } catch { lazy.visas = {}; } }
  return lazy.visas;
}
