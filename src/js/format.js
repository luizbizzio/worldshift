// Number formatting for the WorldShift interface, in the conventions of the language of the page (en-US in English).
// Local conventions of each country are shown from the dataset, never by reformatting.
import { LOCALE, listText, source, tr, trn } from './i18n.js';
import { convert } from './units.js';

const nfCache = new Map();
function nf(opts) {
  const k = LOCALE + JSON.stringify(opts);
  if (!nfCache.has(k)) nfCache.set(k, new Intl.NumberFormat(LOCALE === 'en' ? 'en-US' : LOCALE, opts));
  return nfCache.get(k);
}

const BIG = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']];

/** The language tag for dates: English dates read day-month (en-GB), the others follow the language of the page. */
// English also where the browser lacks the language: it would take the system's, a third language on the page
export const dateLang = () => (LOCALE !== 'en' && Intl.DateTimeFormat.supportedLocalesOf(LOCALE).length ? LOCALE : 'en-GB');

/** Compact number with words for large magnitudes: 1.46 billion, 68.7 million. */
export function compact(v, digits = 3) {
  const a = Math.abs(v);
  // other languages have their own words ("1,46 bilhão")
  if (LOCALE !== 'en' && a >= 1e6) return nf({ notation: 'compact', compactDisplay: 'long', maximumSignificantDigits: digits }).format(v);
  for (const [n, w] of BIG) if (a >= n) return `${nf({ maximumSignificantDigits: digits }).format(v / n)} ${w}`;
  if (a >= 1000) return nf({ maximumFractionDigits: 0 }).format(v);
  return nf({ maximumSignificantDigits: digits }).format(v);
}

/** A figure with its unit written out in the language of the visitor: 3 days, 12 h ('short'). `unit` is one of those of Intl. */
export const amount = (v, unit, dec = 0, unitDisplay = 'long') => nf({ style: 'unit', unit, unitDisplay, minimumFractionDigits: dec, maximumFractionDigits: dec }).format(v);
/** A span of time, given in minutes: 45 min, 3 hr 20 min. */
export const lasting = (min) => { const h = Math.floor(min / 60), m = Math.round(min % 60), part = (v, u) => amount(v, u, 0, 'short'); return !h ? part(m, 'minute') : m ? `${part(h, 'hour')} ${part(m, 'minute')}` : part(h, 'hour'); };
export function number(v, dec = 0) {
  return nf({ minimumFractionDigits: dec, maximumFractionDigits: dec }).format(v);
}

/** Index scales read better as "88 / 100" than "88 0–100"; bases are shown in parentheses. */
export function displayUnit(unit) {
  if (!unit) return '';
  if (unit === '0–1') return '';
  const range = /^(\d+)–(\d+)$/.exec(unit);
  if (range) return `/ ${range[2]}`;
  if (/=/.test(unit)) return `(${unit})`;
  return unit;
}
const isIndexUnit = (u) => /^\d+–\d+$|=/.test(u || '');

/**
 * Formats an indicator value. Returns { text, unit } so callers can style the unit.
 * opts.short → compact representation for tight spaces.
 */
export function fmtParts(ind, v, opts = {}) {
  if (v === null || v === undefined || !Number.isFinite(v)) return { text: tr('n/a'), unit: '' };
  const dec = ind.dec ?? 0;
  // the unit may already be in the language of the page ("pessoas/km²"): found by its English, and only its symbol changes
  const english = source(ind.unit);
  const c = convert(v, english, opts.delta);
  if (c.changed) { v = c.v; ind = { ...ind, unit: english === ind.unit ? c.unit : ind.unit.replace(/km²|km|kg|°C|m(?![a-z²³])/, (s) => ({ 'km²': 'mi²', km: 'mi', kg: 'lb', '°C': '°F', m: 'ft' }[s])) }; }
  switch (ind.fmt) {
    case 'pct':
      return { text: `${number(v, opts.short ? Math.min(dec, 1) : dec)}%`, unit: ind.unit.replace(/^%\s*/, '').replace(/^%$/, '') };
    case 'usd': {
      const per = ind.unit.includes('/') ? '/' + ind.unit.split('/')[1] : '';
      return { text: `${v < 0 ? '−' : ''}$${Math.abs(v) >= 1e6 ? compact(Math.abs(v)) : number(Math.abs(v), Math.abs(v) < 100 ? 2 : 0)}`, unit: per };
    }
    case 'ppp': {
      const per = ind.unit.includes('/') ? '/' + ind.unit.split('/')[1] : '';
      return { text: `$${Math.abs(v) >= 1e6 ? compact(v) : number(v, 0)}`, unit: per ? tr('{per} PPP', { per }) : 'PPP' };
    }
    case 'int':
      return { text: Math.abs(v) >= 1e6 && !opts.full ? compact(v) : number(Math.round(v), 0), unit: displayUnit(ind.unit) };
    default:
      return { text: Math.abs(v) >= 1e6 ? compact(v) : number(v, dec), unit: displayUnit(ind.unit) };
  }
}

export function fmt(ind, v, opts) {
  const p = fmtParts(ind, v, opts);
  if (p.text === tr('n/a')) return p.text; // the same text fmtParts returns, in the language of the page
  if (!p.unit) return p.text;
  return p.unit.startsWith('/') && !p.unit.startsWith('/ ') ? `${p.text}${p.unit}` : `${p.text} ${p.unit.trim()}`;
}

/** Describes the difference from a to b ("b compared with a"). */
export function diff(ind, a, b) {
  if (a == null || b == null) return null;
  if (ind.cmp === 'pp') {
    const d = b - a;
    if (Math.abs(d) < 0.05) return { text: tr('Same'), sign: 0, mag: 0 };
    return { text: `${d >= 0 ? '+' : '−'}${number(Math.abs(d), Math.max(1, ind.dec ?? 1))} pp`, sign: Math.sign(d), mag: Math.abs(d) / 100 };
  }
  if (ind.cmp === 'ratio') {
    if (a === 0) return null;
    const r = b / a;
    if (r >= 1.995 || (r > 0 && r <= 0.5025)) {
      const x = r >= 1 ? r : 1 / r;
      return { text: r >= 1 ? tr('{x}× higher', { x: number(x, x >= 10 ? 0 : 1) }) : tr('{x}× lower', { x: number(x, x >= 10 ? 0 : 1) }), sign: Math.sign(r - 1), mag: Math.abs(Math.log(r)) };
    }
    const p = (r - 1) * 100;
    return { text: `${p >= 0 ? '+' : '−'}${number(Math.abs(p), Math.abs(p) < 10 ? 1 : 0)}%`, sign: Math.sign(p), mag: Math.abs(Math.log(r)) };
  }
  if (ind.cmp === 'diff') {
    const d = b - a;
    const p = fmtParts(ind, Math.abs(d), { delta: true });
    if (p.text === fmtParts(ind, 0, { delta: true }).text) return { text: tr('Same'), sign: 0, mag: 0 };
    const u = p.unit && ind.fmt !== 'pct' && !isIndexUnit(ind.unit) ? ' ' + p.unit.replace(/ old$/, '') : '';
    return { text: `${d >= 0 ? '+' : '−'}${p.text}${u}`, sign: Math.sign(d), mag: Math.abs(d) / (Math.abs(a) + Math.abs(b) || 1) };
  }
  return null;
}

export function minutesToOffset(m) {
  const sign = m < 0 ? '−' : '+';
  const a = Math.abs(m);
  const h = Math.floor(a / 60);
  const mm = a % 60;
  return `UTC${sign}${h}${mm ? ':' + String(mm).padStart(2, '0') : ''}`;
}

/** How long a visitor may stay, as the visa data writes it ("90 days", "3 months", "unlimited"), in the language of the page. */
export function stayText(stay) {
  if (!stay) return stay;
  if (stay === 'unlimited') return tr('unlimited');
  const m = /^(\d+) (day|week|month|year)s?$/.exec(stay);
  if (!m) return stay;
  const n = Number(m[1]);
  return { day: () => trn(n, '{n} day', '{n} days'), week: () => trn(n, '{n} week', '{n} weeks'), month: () => trn(n, '{n} month', '{n} months'), year: () => trn(n, '{n} year', '{n} years') }[m[2]]();
}

export function hoursText(mins) {
  const a = Math.abs(mins);
  const h = Math.floor(a / 60), m = a % 60;
  return `${h ? h + ' h' : ''}${h && m ? ' ' : ''}${m ? m + ' min' : ''}` || '0 h';
}


/** "a, b and c" in the language of the page. */
export const list = listText;

// names of days (Sunday first) and short names of months, in the language of the page
const dates = (opts, at) => Array.from({ length: opts.weekday ? 7 : 12 }, (_, i) => new Intl.DateTimeFormat(dateLang(), { ...opts, timeZone: 'UTC' }).format(at(i)));
export const WEEKDAYS = LOCALE === 'en' ? [tr('Sunday'), tr('Monday'), tr('Tuesday'), tr('Wednesday'), tr('Thursday'), tr('Friday'), tr('Saturday')] : dates({ weekday: 'long' }, (i) => Date.UTC(2023, 0, 1 + i));
export const MONTHS = LOCALE === 'en' ? [tr('Jan'), tr('Feb'), tr('Mar'), tr('Apr'), tr('May'), tr('Jun'), tr('Jul'), tr('Aug'), tr('Sep'), tr('Oct'), tr('Nov'), tr('Dec')] : dates({ month: 'short' }, (i) => Date.UTC(2023, i, 1));

/** Which clocks a country uses (CLDR timeData): almost everywhere both are in use. */
export function clockText(t) {
  if (!t) return tr('n/a');
  if (t.uses === '24') return tr('24-hour clock');
  if (t.uses === '12') return tr('12-hour clock');
  if (t.uses === 'both') return t.pref === 12 ? tr('Both; 12-hour usual in everyday use') : tr('24-hour; 12-hour also used');
  return tr('{cycle}-hour clock', { cycle: t.cycle });
}
export const clockShort = (t) => (!t ? tr('n/a') : t.uses === 'both' ? (t.pref === 12 ? tr('Both (12 h usual)') : tr('24 h (12 h also used)')) : `${t.uses || t.cycle} h`);
