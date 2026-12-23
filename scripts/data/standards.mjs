// Everyday standards and practical facts per country.
//
// Sources
//   Unicode CLDR 48 (supplemental data)  week, weekend, measurement, paper, calendars, units,
//                                        currencies
//   Node.js Intl (ICU 78 / CLDR 48)      date, time, number and currency formatting examples
//   Wikidata (CC0)                       driving side, capital, emergency numbers, top-level
//                                        domain, government form
//   Wikipedia tables (CC BY-SA 4.0)      plugs, voltage and frequency (IEC list)
//   OpenStreetMap (ODbL)                 miles per hour beyond what CLDR lists
//   libphonenumber (Apache-2.0)          calling code, phone number formats, emergency patterns
//   Google address metadata (CC BY 4.0)  address layout, postal codes
//   IANA tz database (public domain)     time zones
//   CIA World Factbook (public domain)   climate summary, government type, suffrage, legal
//                                        system, railways, elevations, religions, official
//                                        languages (see official.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { RAW, ROOT, readJSON, stripHTML, stripComments, log } from '../lib/util.mjs';
import { buildElectricity } from './electricity.mjs';
import { buildRoadUnits } from './roadunits.mjs';
import { buildOfficial } from './official.mjs';
import { landlockedOf } from './military.mjs';

const cldr = (f) => readJSON(path.join(RAW, 'cldr', f));
const SAMPLE = new Date(Date.UTC(2026, 2, 25, 15, 45, 30)); // 25 March 2026, 15:45:30 UTC
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// IEC letter types for the Wikidata plug items (IEC World Plugs designation).
// Q60740126 ("British and related types") is a generic article and is ignored.
export const PLUG_TYPES = {
  Q24288454: 'A', // NEMA 1-15
  Q24288456: 'B', // NEMA 5-15
  Q1378312: 'C', // Europlug CEE 7/16
  Q1383497: 'D', // BS 546 (5 A; the 15 A size is type M)
  Q2335536: 'E', // CEE 7/5
  Q1123613: 'F', // Schuko CEE 7/4
  Q1528507: 'G', // BS 1363
  Q1266396: 'H', // SI 32
  Q2335539: 'I', // AS/NZS 3112
  Q2335530: 'J', // SN 441011
  Q1502017: 'K', // DS 60884-2-D1
  Q1520890: 'L', // CEI 23-50
  Q1653438: 'N', // IEC 60906-1
};

const MOBILE_ONLY_112 = new Set(['BR']);
let WD_LABELS = null;
function wd(name) {
  WD_LABELS ||= fs.existsSync(path.join(RAW, 'wikidata', 'labels.json')) ? readJSON(path.join(RAW, 'wikidata', 'labels.json')) : {};
  const f = path.join(RAW, 'wikidata', `${name}.json`);
  return readJSON(f).results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, k.endsWith('Label') && /^Q\d+$/.test(v.value) ? WD_LABELS[v.value] || v.value : v.value])));
}
const qid = (uri) => (uri || '').split('/').pop();

// ── libphonenumber ───────────────────────────────────────────────────────────
function xmlAttr(tag, name) {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return m ? m[1].replace(/&amp;/g, '&') : null;
}
const squash = (s) => (s || '').replace(/\s+/g, '');

function parsePhoneMetadata() {
  const xml = stripComments(fs.readFileSync(path.join(RAW, 'libphonenumber', 'PhoneNumberMetadata.xml'), 'utf8'));
  const out = {};
  for (const m of xml.matchAll(/<territory\b([^>]*)>([\s\S]*?)<\/territory>/g)) {
    const attrs = m[1];
    const body = m[2];
    const id = xmlAttr(attrs, 'id');
    const formats = [];
    for (const f of body.matchAll(/<numberFormat\b([^>]*)>([\s\S]*?)<\/numberFormat>/g)) {
      const leading = [...f[2].matchAll(/<leadingDigits>([\s\S]*?)<\/leadingDigits>/g)].map((x) => squash(x[1]));
      formats.push({
        pattern: xmlAttr(f[1], 'pattern'),
        npRule: xmlAttr(f[1], 'nationalPrefixFormattingRule'),
        leading: leading[leading.length - 1] || null,
        format: /<format>([\s\S]*?)<\/format>/.exec(f[2])?.[1],
        intl: /<intlFormat>([\s\S]*?)<\/intlFormat>/.exec(f[2])?.[1] || null,
      });
    }
    const example = (type) => {
      const b = new RegExp(`<${type}>([\\s\\S]*?)</${type}>`).exec(body);
      return b ? /<exampleNumber>(\d+)<\/exampleNumber>/.exec(b[1])?.[1] : null;
    };
    out[id] = {
      main: xmlAttr(attrs, 'mainCountryForCode') === 'true',
      cc: xmlAttr(attrs, 'countryCode'),
      intlPrefix: xmlAttr(attrs, 'preferredInternationalPrefix') || xmlAttr(attrs, 'internationalPrefix'),
      np: xmlAttr(attrs, 'nationalPrefix'),
      npRule: xmlAttr(attrs, 'nationalPrefixFormattingRule'),
      formats,
      mobile: example('mobile'),
      fixed: example('fixedLine'),
    };
  }
  // Regions that share a calling code (e.g. +1, +7, +44, +39) often have no formats of their
  // own; libphonenumber then formats with the rules of the main country for that code.
  for (const t of Object.values(out)) {
    if (t.formats.length) continue;
    const main = Object.values(out).find((o) => o.main && o.cc === t.cc && o.formats.length);
    if (main) t.formats = main.formats;
  }
  return out;
}

/** libphonenumber stores some international prefixes as patterns; make them readable. */
export function readablePrefix(p) {
  if (!p) return { short: null };
  if (/^\d+$/.test(p)) return { short: p };
  let m = /^(\d+)~(\d+)$/.exec(p);
  if (m) return { short: `${m[1]}~${m[2]}`, note: `dial ${m[1]}, wait for the dial tone, then ${m[2]}` };
  if (/^\d+(\|\d+)+$/.test(p)) return { short: p.split('|').join(' or ') };
  m = /^(\d*)/.exec(p);
  return { short: `${m[1]}…`, note: 'the international prefix depends on the carrier' };
}

export function formatPhone(meta, number) {
  if (!number) return null;
  for (const f of meta.formats) {
    if (f.leading && !new RegExp(`^(?:${f.leading})`).test(number)) continue;
    const re = new RegExp(`^(?:${f.pattern})$`);
    if (!re.test(number)) continue;
    const intlFmt = f.intl && f.intl !== 'NA' ? f.intl : f.format;
    const intl = number.replace(re, intlFmt);
    let national = number.replace(re, f.format);
    const rule = f.npRule ?? meta.npRule;
    if (rule && meta.np) {
      const first = rule.replace('$NP', meta.np).replace('$FG', '$1');
      national = number.replace(re, f.format.replace('$1', first));
    }
    return { national, international: `+${meta.cc} ${intl}` };
  }
  return { national: number, international: `+${meta.cc} ${number}` };
}

function parseEmergencyPatterns() {
  const xml = stripComments(fs.readFileSync(path.join(RAW, 'libphonenumber', 'ShortNumberMetadata.xml'), 'utf8'));
  const out = {};
  for (const m of xml.matchAll(/<territory\b([^>]*)>([\s\S]*?)<\/territory>/g)) {
    const e = /<emergency>([\s\S]*?)<\/emergency>/.exec(m[2]);
    if (!e) continue;
    const pat = /<nationalNumberPattern>([\s\S]*?)<\/nationalNumberPattern>/.exec(e[1]);
    out[xmlAttr(m[1], 'id')] = { pattern: pat ? squash(pat[1]) : null, example: /<exampleNumber>(\d+)<\/exampleNumber>/.exec(e[1])?.[1] };
  }
  return out;
}

// ── Google address metadata ──────────────────────────────────────────────────
function parseAddressData() {
  const out = {};
  const text = fs.readFileSync(path.join(RAW, 'libaddressinput', 'countryinfo.txt'), 'utf8');
  for (const line of text.split('\n')) {
    const m = /^data\/([A-Z]{2})=(\{.*\})\s*$/.exec(line);
    if (m) out[m[1]] = JSON.parse(m[2]);
  }
  return out;
}

// ── IANA time zones ──────────────────────────────────────────────────────────
function parseCoord(s) {
  const m = /^([+-])(\d{2})(\d{2})(\d{2})?([+-])(\d{3})(\d{2})(\d{2})?$/.exec(s);
  if (!m) return null;
  const lat = (Number(m[2]) + Number(m[3]) / 60 + Number(m[4] || 0) / 3600) * (m[1] === '-' ? -1 : 1);
  const lon = (Number(m[6]) + Number(m[7]) / 60 + Number(m[8] || 0) / 3600) * (m[5] === '-' ? -1 : 1);
  return [lat, lon];
}

// The offsets of the tz database as scripts/python/build_world.py read them ({ zone: [15 January, 15 July] }); those of
// Node are only used for a zone that is missing there, since its copy of the database can be older.
const OFFSETS = path.join(RAW, 'layers', 'out', 'offsets.json');
const offsets = fs.existsSync(OFFSETS) ? JSON.parse(fs.readFileSync(OFFSETS, 'utf8')) : {};

function offsetMinutes(zone, date) {
  const known = offsets[zone]?.[date.getUTCMonth() ? 1 : 0];
  if (known != null) return known;
  const s = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(date).find((p) => p.type === 'timeZoneName').value;
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(s);
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0));
}

// Kosovo (XK) has no ISO 3166-1 code and therefore no zone.tab row; it observes the same
// rules as Europe/Belgrade (CET/CEST).
const ZONE_FALLBACK = { XK: [{ zone: 'Europe/Belgrade', coord: [42.667, 21.167], comment: null }] };

function parseZones() {
  const out = { ...ZONE_FALLBACK };
  for (const line of fs.readFileSync(path.join(RAW, 'tz', 'zone.tab'), 'utf8').split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const [cc, coord, zone, comment] = line.split('\t');
    (out[cc] ||= []).push({ zone, coord: parseCoord(coord), comment: comment || null });
  }
  return out;
}

const JAN = new Date(Date.UTC(2027, 0, 15, 12));
const JUL = new Date(Date.UTC(2027, 6, 15, 12));

function haversine([lat1, lon1], [lat2, lon2]) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

// ── Locale selection ─────────────────────────────────────────────────────────
function chooseLocale(region, territoryInfo, available, likely) {
  const langs = Object.entries(territoryInfo[region]?.languagePopulation || {}).map(([lang, v]) => ({
    lang: lang.replace('_', '-'),
    pct: Number(v._populationPercent || 0),
    official: v._officialStatus || null,
  }));
  const rank = (x) => (x.official === 'official' ? 2 : x.official === 'de_facto_official' ? 1 : 0);
  langs.sort((a, b) => rank(b) - rank(a) || b.pct - a.pct);
  const avail = new Set(available);
  for (const { lang } of langs) {
    const base = lang.split('-')[0];
    if (avail.has(`${lang}-${region}`)) return { locale: `${lang}-${region}`, exact: true };
    // Default-content locales: "ja" is the CLDR locale for ja-JP, "fr" for fr-FR, etc.
    if (avail.has(lang) && (likely[lang] || '').endsWith(`-${region}`)) return { locale: `${lang}-${region}`, exact: true };
    const withScript = available.find((l) => new RegExp(`^${base}-[A-Z][a-z]{3}-${region}$`).test(l));
    if (withScript) return { locale: withScript, exact: true };
  }
  const guess = likely[`und-${region}`];
  if (guess) {
    const [lang] = guess.split('-');
    if (avail.has(`${lang}-${region}`)) return { locale: `${lang}-${region}`, exact: true };
    return { locale: lang, exact: false };
  }
  return { locale: 'en', exact: false };
}

function describeDate(locale) {
  const f = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeZone: 'UTC', calendar: 'gregory', numberingSystem: 'latn' });
  const parts = f.formatToParts(SAMPLE);
  const order = parts.filter((p) => ['day', 'month', 'year'].includes(p.type)).map((p) => p.type[0].toUpperCase()).join('');
  const sep = parts.find((p) => p.type === 'literal')?.value ?? '';
  const clean = sep.replace(/[\u200e\u200f\u061c]/g, '');
  return { order, sep: clean.trim() || clean, short: f.format(SAMPLE).replace(/[\u200e\u200f\u061c]/g, '') };
}

function describeNumber(locale) {
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567.891);
  const decimal = parts.find((p) => p.type === 'decimal')?.value ?? '.';
  const group = parts.find((p) => p.type === 'group')?.value ?? '';
  const ints = parts.filter((p) => p.type === 'integer').map((p) => p.value.length);
  // 1234567 → "12,34,567" (Indian lakh/crore grouping) vs "1,234,567"
  const grouping = ints.length >= 3 && ints[ints.length - 2] === 2 ? 'indian' : ints.length === 1 ? 'none' : 'thousands';
  return { decimal, group, grouping };
}

function currencyInfo(region, currencyData, enCurrencies) {
  const list = currencyData.region[region] || [];
  const current = [];
  for (const entry of list) {
    for (const [code, v] of Object.entries(entry)) {
      if (v._to || v._tender === 'false') continue;
      current.push(code);
    }
  }
  return current.map((code) => ({
    code,
    name: enCurrencies[code]?.displayName || code,
    digits: Number(currencyData.fractions[code]?._digits ?? currencyData.fractions.DEFAULT._digits),
  }));
}

function unitPref(cat, usage, region, prefs) {
  const t = prefs[cat]?.[usage];
  if (!t) return null;
  return (t[region] || t['001'])?.[0]?.unit || null;
}

/** "Mount X (other name) 2,224 m; note" → { name, m } */
export function elevation(text) {
  // remarks in brackets go first: some hold semicolons of their own
  const first = (text || '').replace(/\s*\((?:[^()]|\([^()]*\))*\)/g, '').split(';')[0].trim();
  // the last "N m": a description may start with a distance ("250 m SW of …, 383 m")
  const m = /^(.*[^\d,.\s-])[,\s]+(-?\d[\d,]*(?:\.\d+)?)\s*m\b/.exec(first) || /^(.*[^\d,.\s-])[,\s]+(-?\d[\d,]*)$/.exec(first);
  if (!m) return null;
  const name = m[1].replace(/,$/, '').trim();
  return name ? { name: name[0].toUpperCase() + name.slice(1), m: Math.round(Number(m[2].replace(/,/g, ''))) } : null;
}

export function buildStandards(entities, standards, speakers) {
  const territoryInfo = cldr('cldr-core__supplemental__territoryInfo.json').supplemental.territoryInfo;
  const available = cldr('cldr-core__availableLocales.json').availableLocales.full;
  const likely = cldr('cldr-core__supplemental__likelySubtags.json').supplemental.likelySubtags;
  const week = cldr('cldr-core__supplemental__weekData.json').supplemental.weekData;
  const timeData = cldr('cldr-core__supplemental__timeData.json').supplemental.timeData;
  const measure = cldr('cldr-core__supplemental__measurementData.json').supplemental.measurementData;
  const cal = cldr('cldr-core__supplemental__calendarPreferenceData.json').supplemental.calendarPreferenceData;
  const units = cldr('cldr-core__supplemental__unitPreferenceData.json').supplemental.unitPreferenceData;
  const currencyData = cldr('cldr-core__supplemental__currencyData.json').supplemental.currencyData;
  const enCurrencies = cldr('cldr-numbers-full__main__en__currencies.json').main.en.numbers.currencies;
  const enLanguages = cldr('cldr-localenames-full__main__en__languages.json').main.en.localeDisplayNames.languages;
  const official = buildOfficial(entities.map((e) => e.id), speakers);
  const power = buildElectricity(entities);
  const roads = buildRoadUnits((id) => unitPref('speed', 'default', id, units), entities);
  const weekends = readJSON(path.join(ROOT, 'data', 'curated', 'weekends.json')).entries;
  const phone = parsePhoneMetadata();
  const emergencyPat = parseEmergencyPatterns();
  const address = parseAddressData();
  const zones = parseZones();

  // Wikidata
  const group = (rows, key = 'code') => rows.reduce((m, r) => ((m[r[key]] ||= []).push(r), m), {});
  const W = {
    electricity: group(wd('electricity')), plugs: group(wd('plugs')), driving: group(wd('driving')), calling: group(wd('calling')),
    emergency: group(wd('emergency')), capital: group(wd('capital')), tld: group(wd('tld')), government: group(wd('government')),
    elevation: group(wd('elevation')), fips: group(wd('fips')),
    symbols: fs.existsSync(path.join(RAW, 'wikidata', 'symbols.json')) ? group(wd('symbols')) : {},
  };

  // Factbook (files are keyed by GEC/FIPS codes; mapped through Wikidata P901)
  const factbookDir = path.join(RAW, 'factbook', 'json');
  // GEC codes for entities whose main Wikidata item has no P901 statement.
  const fipsToIso = { da: 'DK', nl: 'NL' };
  for (const [code, rows] of Object.entries(W.fips)) for (const r of rows) fipsToIso[r.fips.toLowerCase()] ||= code;
  const factbook = {};
  for (const f of fs.readdirSync(factbookDir)) {
    const iso = fipsToIso[f.replace('.json', '')];
    if (iso) factbook[iso] = readJSON(path.join(factbookDir, f));
  }

  const issues = [];
  const numeric = []; // [indicatorId, iso2, year, value]

  for (const e of entities) {
    const id = e.id;
    const s = (standards[id] ||= {});

    // Locale-driven formats
    const { locale, exact } = chooseLocale(id, territoryInfo, available, likely);
    s.locale = locale;
    s.localeExact = exact;
    const date = describeDate(locale);
    s.date = { ...date, long: new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(SAMPLE), local: new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeZone: 'UTC' }).format(SAMPLE) };
    const tf = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: 'UTC' });
    s.time = { example: tf.format(SAMPLE), cycle: tf.resolvedOptions().hourCycle === 'h23' || tf.resolvedOptions().hourCycle === 'h24' ? 24 : 12 };
    // Which clocks are in use (CLDR timeData): nearly everywhere both are, with one preferred
    const td = timeData[id] || timeData['001'];
    if (td) {
      const allowed = td._allowed.split(' ');
      const has24 = allowed.includes('H') || allowed.includes('k'), has12 = allowed.some((x) => x[0] === 'h' || x === 'K');
      s.time.uses = has24 && has12 ? 'both' : has24 ? '24' : '12';
      s.time.pref = /^[hK]/.test(td._preferred) ? 12 : 24;
    }
    const nf = new Intl.NumberFormat(locale);
    s.number = { ...describeNumber(locale), example: nf.format(1234567.891), system: nf.resolvedOptions().numberingSystem };
    const textInfo = new Intl.Locale(locale).getTextInfo?.() || new Intl.Locale(locale).textInfo;
    s.direction = textInfo?.direction || 'ltr';

    // Week, calendar, measurement
    s.firstDay = WEEKDAYS.indexOf(week.firstDay[id] || week.firstDay['001']);
    s.weekend = [WEEKDAYS.indexOf(week.weekendStart[id] || week.weekendStart['001']), WEEKDAYS.indexOf(week.weekendEnd[id] || week.weekendEnd['001'])];
    const off = weekends[id];
    if (off) {
      if (s.weekend.join() !== off.was.join()) throw new Error(`weekend of ${id}: CLDR changed, check data/curated/weekends.json`);
      const days = readJSON(path.join(RAW, 'holidays', 'holidays.json')).weekends[id];
      // a pair of days, in the order of the week as it is lived: Friday before Saturday and Sunday
      const sorted = [...days].sort((a, b) => ((a + 3) % 7) - ((b + 3) % 7));
      s.weekend = [sorted[0], sorted[sorted.length - 1]];
      s.weekendSrc = 'holidays';
    }
    const cals = (cal[id] || cal['001'])[0].split(' ');
    s.calendars = [...new Set(cals.map((c) => (c.startsWith('islamic') ? 'islamic' : c)))];
    s.measurement = measure.measurementSystem[id] || measure.measurementSystem['001'];
    s.paper = measure.paperSize[id] || measure.paperSize['001'];
    s.temperature = unitPref('temperature', 'weather', id, units);
    if (!roads.unknown.has(id)) s.speed = roads.mph.has(id) ? 'mile-per-hour' : unitPref('speed', 'default', id, units);
    if (roads.mph.has(id)) s.speedSrc = roads.mph.get(id);
    s.distance = unitPref('length', 'default', id, units);
    s.fuel = unitPref('volume', 'vehicle', id, units);
    s.personHeight = unitPref('length', 'person-height', id, units);

    // Currency
    s.currencies = currencyInfo(id, currencyData, enCurrencies);
    const main = s.currencies[0];
    if (main) {
      const cf = new Intl.NumberFormat(locale, { style: 'currency', currency: main.code });
      const parts = cf.formatToParts(1234.56);
      const ci = parts.findIndex((p) => p.type === 'currency');
      const ii = parts.findIndex((p) => p.type === 'integer');
      main.example = cf.format(1234.56);
      main.symbol = new Intl.NumberFormat(locale, { style: 'currency', currency: main.code, currencyDisplay: 'narrowSymbol' }).formatToParts(1).find((p) => p.type === 'currency')?.value || main.code;
      main.position = ci < ii ? 'before' : 'after';
    } else issues.push(`${id}: no current currency in CLDR`);

    // Languages: which are official (official.mjs); regional ones from CLDR territory info. CLDR's
    // own official list and shares of speakers are too rough to show; the spoken languages come
    // from the Factbook, added by build-data.mjs.
    const of = official[id] || { official: [] };
    const names = new Set(of.official.map((l) => l.name));
    const regional = Object.entries(territoryInfo[id]?.languagePopulation || {})
      .filter(([, v]) => v._officialStatus === 'official_regional')
      .sort((a, b) => Number(b[1]._populationPercent || 0) - Number(a[1]._populationPercent || 0))
      .map(([code]) => enLanguages[code] || enLanguages[code.split('_')[0]]).filter((n) => n && !names.has(n));
    s.languages = { official: of.official, working: of.working, regional: of.regional || [...new Set(regional)], src: of.src };

    // Phone
    const ph = phone[id];
    if (ph) {
      const pre = readablePrefix(ph.intlPrefix);
      s.phone = { cc: ph.cc, intlPrefix: pre.short, intlNote: pre.note || undefined, nationalPrefix: ph.np || null, mobile: formatPhone(ph, ph.mobile) };
      const wdCC = (W.calling[id] || []).map((r) => r.cc.replace(/[^\d]/g, ''));
      if (wdCC.length && !wdCC.some((c) => c === ph.cc || c.startsWith(ph.cc))) issues.push(`${id}: calling code mismatch libphonenumber +${ph.cc} vs Wikidata ${wdCC.join(',')}`);
    }

    // Emergency numbers: Wikidata numbers kept only when they match libphonenumber's
    // emergency pattern for the region (two independent sources must agree).
    const pat = emergencyPat[id];
    const nums = new Map();
    for (const r of W.emergency[id] || []) {
      const n = (r.numLabel || '').replace(/\s/g, '');
      if (!/^\d{2,6}$/.test(n)) continue;
      if (pat?.pattern && !new RegExp(`^(?:${pat.pattern})$`).test(n)) continue;
      if (!pat?.pattern) continue;
      const role = r.roleLabel && !/^Q\d+$/.test(r.roleLabel) ? r.roleLabel : null;
      if (!nums.has(n)) nums.set(n, new Set());
      if (role) nums.get(n).add(role);
    }
    if (pat?.example && !nums.has(pat.example)) nums.set(pat.example, new Set());
    s.emergency = [...nums.entries()].map(([n, roles]) => ({ n, roles: [...roles].sort() })).sort((a, b) => a.n.length - b.n.length || a.n.localeCompare(b.n));
    // Brazil has one number per service (190, 192, 193); 112 only works from mobile phones, where it is
    // forwarded to 190 (Wikipedia, List of emergency telephone numbers).
    for (const e of s.emergency) if (MOBILE_ONLY_112.has(id) && e.n === '112') e.roles = ['mobile phones only'];
    if (!s.emergency.length) delete s.emergency;

    // Address
    const ad = address[id];
    if (ad) {
      s.address = {
        fmt: ad.fmt || '%N%n%O%n%A%n%C',
        lfmt: ad.lfmt || null,
        require: ad.require || 'AC',
        upper: ad.upper || 'C',
        zip: ad.zip || null,
        // first example that matches the pattern (the BY list starts with a 5-digit typo)
        zipex: ad.zipex ? ad.zipex.split(',').find((z) => !ad.zip || new RegExp(`^(?:${ad.zip})$`).test(z)) || null : null,
        zipName: ad.zip_name_type || 'postal',
        stateName: ad.state_name_type || 'province',
        localityName: ad.locality_name_type || 'city',
        subdivisions: ad.sub_keys ? ad.sub_keys.split('~').length : null,
      };
    }

    // Time zones
    const zl = zones[id] || [];
    if (zl.length) {
      const offs = zl.map((z) => ({ zone: z.zone, jan: offsetMinutes(z.zone, JAN), jul: offsetMinutes(z.zone, JUL), coord: z.coord }));
      // standard time is the earlier of the two: south of the equator, summer time is that of January
      const distinct = [...new Set(offs.map((o) => Math.min(o.jan, o.jul)))].sort((a, b) => a - b);
      s.timezones = { count: distinct.length, offsets: distinct, dst: offs.some((o) => o.jan !== o.jul), zones: zl.length };
      s._zoneOffsets = offs;
    }

    // Wikidata facts
    if (power[id]) Object.assign(s, power[id]);
    const volts = power[id] ? [] : [...new Set((W.electricity[id] || []).map((r) => Math.round(Number(r.volt))))].filter((v) => v >= 90 && v <= 260).sort((a, b) => a - b);
    const freqs = power[id] ? [] : [...new Set((W.electricity[id] || []).map((r) => Math.round(Number(r.freq))).filter((f) => f === 50 || f === 60))].sort((a, b) => a - b);
    if (!power[id] && (volts.length || (W.plugs[id] || []).length)) s.powerSrc = 'wikidata';
    if (volts.length) s.voltage = volts;
    if (freqs.length) s.frequency = freqs;
    const plugs = power[id] ? [] : [...new Set((W.plugs[id] || []).map((r) => PLUG_TYPES[qid(r.plug)]).filter(Boolean))].sort();
    if (plugs.length) s.plugs = plugs;
    const sides = [...new Set((W.driving[id] || []).map((r) => r.sideLabel))].filter((x) => x === 'left' || x === 'right');
    if (sides.length === 1) s.driving = sides[0];
    else if (sides.length > 1) issues.push(`${id}: ambiguous driving side ${sides}`);
    const tlds = [...new Set((W.tld[id] || []).map((r) => r.tldLabel))].filter((t) => /^\.[a-z]{2}$/.test(t)).sort();
    if (tlds.length) s.tld = tlds;
    const caps = new Map();
    for (const r of W.capital[id] || []) {
      if (/^Q\d+$/.test(r.capLabel)) continue;
      const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(r.coord || '');
      if (!caps.has(r.capLabel)) caps.set(r.capLabel, { name: r.capLabel, lat: m ? Math.round(Number(m[2]) * 1e3) / 1e3 : null, lon: m ? Math.round(Number(m[1]) * 1e3) / 1e3 : null });
    }
    // the seat of government first: the order of the Factbook's entry
    const seats = stripHTML(factbook[id]?.Government?.Capital?.name?.text || '');
    const seat = (name) => { const i = seats.indexOf(name); return i < 0 ? 1e4 : i; };
    if (caps.size) s.capitals = [...caps.values()].sort((a, b) => seat(a.name) - seat(b.name) || a.name.localeCompare(b.name));
    const govs = [...new Set((W.government[id] || []).map((r) => r.govLabel).filter((g) => !/^Q\d+$/.test(g)))].sort();
    if (govs.length) s.governmentForms = govs;
    const anthems = [...new Set((W.symbols[id] || []).map((r) => r.anthemLabel).filter((a) => a && !/^Q\d+$/.test(a)))];
    if (anthems.length) s.anthem = anthems[0].replace(/^./, (c) => c.toUpperCase());
    // the label in Wikidata uses a popular nickname of the country
    if (s.anthem === 'National anthem of Mzansi') s.anthem = 'National anthem of South Africa';
    // Highest and lowest point: the Factbook. Wikidata gives the accents of the name when it
    // means the same place, and nothing else (it had feet and older surveys in some countries).
    const elev = W.elevation[id] || [], fbElev = factbook[id]?.Geography?.Elevation || {};
    for (const [key, field, label, value] of [['highestPoint', 'highest point', 'hpLabel', 'hpElev'], ['lowestPoint', 'lowest point', 'lpLabel', 'lpElev']]) {
      const p = elevation(stripHTML(fbElev[field]?.text));
      if (!p) continue;
      const same = elev.find((r) => r[value] && !/^Q\d+$/.test(r[label]) && Math.abs(Number(r[value]) - p.m) <= 50);
      s[key] = { name: key === 'highestPoint' && same ? same[label] : p.name, m: p.m };
    }
    // no Factbook entry at all: Wikidata
    if (!factbook[id]) {
      const hp = elev.find((r) => r.hpElev && !/^Q\d+$/.test(r.hpLabel));
      if (hp) s.highestPoint = { name: hp.hpLabel, m: Math.round(Number(hp.hpElev)), src: 'wikidata' };
    }
    if (s.highestPoint) numeric.push(['highest_point', id, 2026, s.highestPoint.m]);

    // Capital time zone: zone whose principal city is nearest to the (first) capital
    if (s._zoneOffsets && s.capitals?.[0]?.lat != null) {
      const c = [s.capitals[0].lat, s.capitals[0].lon];
      const best = s._zoneOffsets.filter((o) => o.coord).sort((a, b) => haversine(a.coord, c) - haversine(b.coord, c))[0];
      if (best) s.capitalZone = { zone: best.zone, jan: best.jan, jul: best.jul };
    } else if (s._zoneOffsets?.length === 1) {
      const z = s._zoneOffsets[0];
      s.capitalZone = { zone: z.zone, jan: z.jan, jul: z.jul };
    }
    delete s._zoneOffsets;

    // Factbook
    const fb = factbook[id];
    if (fb) {
      const t = (o) => (o && typeof o === 'object' ? stripHTML(o.text) : null);
      const cut = (txt, n = 240) => (txt && txt.length > n ? txt.slice(0, n).replace(/[,;\s]+\S*$/, '') + '…' : txt);
      const yearOf = (txt) => { const m = /\((?:\d{4}\s*-\s*)?(\d{4})(?:\s*est\.)?\)/.exec(txt || ''); return m ? Number(m[1]) : null; };
      const g = fb.Government || {};
      const geo = fb.Geography || {};
      const ps = fb['People and Society'] || {};
      const ec = fb.Economy || {};
      const fact = {};
      fact.climate = cut(t(geo.Climate), 260);
      fact.terrain = cut(t(geo.Terrain), 240);
      fact.hazards = cut(t(geo['Natural hazards']), 260);
      fact.areaComparative = cut(t(geo['Area - comparative']), 160);
      const coast = landlockedOf(t(geo.Coastline), id);
      if (coast) s.landlocked = coast;
      fact.government = t(g['Government type']);
      const suff = t(g.Suffrage);
      if (suff) {
        fact.suffrage = cut(suff, 200);
        const m = /^(\d{2})\s+years/.exec(suff);
        if (m) fact.votingAge = Number(m[1]);
      }
      const adm = t(g['Administrative divisions']);
      if (adm) fact.divisions = cut(adm.split(';')[0].replace(/\s*\([^)]*\)/g, '').trim(), 160);
      const legal = t(g['Legal system']);
      if (legal) fact.legal = cut(legal.split(';')[0], 160);
      const nh = t(g['National holiday']);
      if (nh) fact.nationalHoliday = cut(nh, 160);
      const ind = t(ec.Industries);
      if (ind) fact.industries = cut(ind, 220);
      const rel = t(ps.Religions);
      if (rel) { fact.religions = cut(rel, 260); fact.religionsYear = yearOf(rel); }
      const urb = t(ps['Major urban areas - population']);
      // Normalises an obvious unit typo in some Factbook entries ("872,000 million" → "872,000").
      if (urb) fact.urbanAreas = cut(urb.replace(/(\d{1,3},\d{3}) million/g, '$1'), 220);
      // where the World Bank's area is not usable (see build-data.mjs)
      if (id === 'GL') { const m = /^([\d,]+) sq km/.exec(t(geo.Area?.['total ']) || ''); if (m) s.surface = Number(m[1].replace(/,/g, '')); }
      for (const k of Object.keys(fact)) if (fact[k] == null) delete fact[k];
      s.factbook = fact;

      const meanElev = t(geo.Elevation?.['mean elevation']);
      const me = /^(-?[\d,]+)\s*m/.exec(meanElev || '');
      if (me) numeric.push(['mean_elev', id, 2026, Number(me[1].replace(/,/g, ''))]);
      const rail = t(fb.Transportation?.Railways?.total);
      const rm = /^([\d,.]+)\s*km/.exec(rail || '');
      if (rm) numeric.push(['railways_km', id, yearOf(rail) || 2026, Number(rm[1].replace(/,/g, ''))]);
    }
  }
  log(`standards: ${entities.length} entities, ${issues.length} cross-source notes`);
  return { issues, numeric, factbookCount: Object.keys(factbook).length };
}
