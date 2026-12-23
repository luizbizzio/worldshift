// Internationalisation. The English text is written in the code itself, and is the key of its translation:
//   tr('Random station')                        a message
//   tr('{n} of {total} countries', { n, total }) placeholders, filled after translating (word order may change)
//   trn(n, '{n} station', '{n} stations')       a count: the plural forms of each language (Intl.PluralRules)
//   trc('menu', 'Map')                          the same English words where another language needs two translations
// A translation is src/locales/<code>.json, { "English text": "translation" }; "" or a missing entry shows the English.
// The file of the chosen language is fetched before the app starts (src/js/boot.js), so tr() works anywhere,
// in a module-level constant too. Changing the language reloads the page.
// Texts that come with the data (names of indicators and their descriptions) are translated once when the data
// is loaded (DATA_TEXTS); names of countries, languages and currencies come from the browser (Intl.DisplayNames).
// npm run i18n checks the translations and lists the English still written outside tr(); docs/TRANSLATING.md.

const RTL = new Set(['ar', 'he', 'fa', 'ur']);

/**
 * Languages offered in the menu: [code, name in that language, flag, English name].
 * Flags are a visual hint only (a language is not a country); the English name helps the menu's search.
 * Grouped roughly by region: Europe, Middle East and Central Asia, South Asia, East and Southeast Asia, Africa.
 */
import { withArticles } from './grammar.js';
export const LANGUAGES = [
  ['en', 'English', 'GB', 'English'], ['es', 'Español', 'ES', 'Spanish'], ['pt-BR', 'Português (Brasil)', 'BR', 'Portuguese (Brazil)'], ['fr', 'Français', 'FR', 'French'],
  ['de', 'Deutsch', 'DE', 'German'], ['it', 'Italiano', 'IT', 'Italian'], ['nl', 'Nederlands', 'NL', 'Dutch'], ['pl', 'Polski', 'PL', 'Polish'],
  ['cs', 'Čeština', 'CZ', 'Czech'], ['sk', 'Slovenčina', 'SK', 'Slovak'], ['sl', 'Slovenščina', 'SI', 'Slovenian'],['hu', 'Magyar', 'HU', 'Hungarian'], ['ro', 'Română', 'RO', 'Romanian'],
  ['bg', 'Български', 'BG', 'Bulgarian'], ['hr', 'Hrvatski', 'HR', 'Croatian'], ['sr', 'Српски', 'RS', 'Serbian'], ['bs', 'Bosanski', 'BA', 'Bosnian'],
  ['sq', 'Shqip', 'AL', 'Albanian'],
  ['el', 'Ελληνικά', 'GR', 'Greek'], ['uk', 'Українська', 'UA', 'Ukrainian'], ['ru', 'Русский', 'RU', 'Russian'], ['lt', 'Lietuvių', 'LT', 'Lithuanian'],
  ['lv', 'Latviešu', 'LV', 'Latvian'], ['et', 'Eesti', 'EE', 'Estonian'], ['fi', 'Suomi', 'FI', 'Finnish'], ['sv', 'Svenska', 'SE', 'Swedish'],
  ['nb', 'Norsk', 'NO', 'Norwegian'], ['da', 'Dansk', 'DK', 'Danish'], ['tr', 'Türkçe', 'TR', 'Turkish'], ['ar', 'العربية', 'SA', 'Arabic'],
  ['he', 'עברית', 'IL', 'Hebrew'], ['fa', 'فارسی', 'IR', 'Persian'], ['hi', 'हिन्दी', 'IN', 'Hindi'], ['bn', 'বাংলা', 'BD', 'Bengali'],
  ['ur', 'اردو', 'PK', 'Urdu'], ['zh-Hans', '中文（简体）', 'CN', 'Chinese (Simplified)'], ['ja', '日本語', 'JP', 'Japanese'], ['ko', '한국어', 'KR', 'Korean'],
  ['vi', 'Tiếng Việt', 'VN', 'Vietnamese'], ['th', 'ไทย', 'TH', 'Thai'], ['id', 'Bahasa Indonesia', 'ID', 'Indonesian'], ['sw', 'Kiswahili', 'TZ', 'Swahili'],
];

/**
 * The language in the address: /pt/maps/... is the map in Portuguese for whoever opens it. The prefix is the first part
 * of the code, in lower case (pt-BR → pt, zh-Hans → zh); an address without one opens in the visitor's own language.
 */
export const prefixOf = (code) => code.split('-')[0].toLowerCase();
/** The languages search engines are told about: each has its addresses in the sitemap and is its own canonical. */
export const INDEXED = LANGUAGES.map(([c]) => c).filter((c) => c !== 'en');
const BY_PREFIX = Object.fromEntries(LANGUAGES.map(([c]) => [prefixOf(c), c]));
/** The language a path starts with ('/pt/maps' → 'pt-BR'), or null. */
export function pathLanguage(pathname) {
  const first = pathname.split('/')[1] || '';
  return Object.hasOwn(BY_PREFIX, first) ? BY_PREFIX[first] : null;
}
/** A path without its language ('/pt/maps' → '/maps', '/pt' → '/'). */
export const stripLanguage = (pathname) => (pathLanguage(pathname) ? pathname.replace(/^\/[^/]+/, '') || '/' : pathname);

/** How much of a language must be translated before the menu offers it (and a browser in that language gets it). */
export const READY = 0.9;

/** The texts of the data translated when it is loaded: { block: fields } (scripts/i18n.mjs extracts the same). */
export const DATA_TEXTS = { indicators: ['label', 'unit', 'desc', 'note', 'none'], categories: ['label'] };
/** Texts of the data that stay in English in it (addresses and filters use them) and are translated where shown, tr(e.continent). */
export const DATA_NAMES = { entities: ['continent', 'subregion'] };

// what boot.js found: the language, its translation and the languages ready to be offered
const booted = typeof globalThis !== 'undefined' ? globalThis.__WS_I18N : null;
/** Languages whose translation is complete enough to be offered (English always is). */
export const TRANSLATED = new Set(['en', ...(booted?.ready || [])]);

export let LOCALE = 'en';
let DICT = {};
let plurals = new Intl.PluralRules('en');
let numbers = new Intl.NumberFormat('en-US');
const names = {};

/** Sets the language and its translation (done once, from what boot.js loaded; tests set their own). */
export function setLocale(code, dict = {}) {
  LOCALE = code || 'en';
  DICT = dict || {};
  plurals = new Intl.PluralRules(LOCALE);
  numbers = new Intl.NumberFormat(LOCALE === 'en' ? 'en-US' : LOCALE);
  for (const k of Object.keys(names)) delete names[k];
  if (typeof document !== 'undefined') {
    document.documentElement.lang = LOCALE;
    document.documentElement.dir = RTL.has(LOCALE.split('-')[0]) ? 'rtl' : 'ltr';
  }
  return LOCALE;
}
setLocale(booted?.code, booted?.dict);

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);
const found = (k) => { const s = DICT[k]; return typeof s === 'string' && s ? s : null; };

// the English each translated text was made from, to give a translated text back its English (see source())
const origin = new Map();

/** Does the language have a translation of this English text? */
export const translated = (text) => found(text) !== null;

/** The translation of an English text, its {placeholders} filled. */
export function tr(text, vars) {
  const own = found(text);
  const out = fill(own !== null && vars ? withArticles(LOCALE, own, vars) : own ?? text, vars);
  if (LOCALE !== 'en' && out !== text) origin.set(out, vars ? fill(text, vars) : text);
  return out;
}

/**
 * The English of a text that tr() returned: source(tr('Map')) is 'Map', in any language. For what stays English whatever the
 * language (the address of a topic, an icon chosen by its title); any other text comes back as it is.
 */
export const source = (text) => origin.get(text) ?? text;

/**
 * Marks an English text to be translated where it is shown: tx('Operating') is just 'Operating' (it can still be compared
 * with the data, which is in English), and the place that shows it writes tr(value) // i18n-data.
 */
export const tx = (text) => text;

/**
 * The translation of a text that comes from the data, written the same as one of the tr() texts of the code (a value of
 * the data that a legend names, for example): td(r.kind) is the same text as the legend's tr('Fold'). Not collected.
 */
export const td = (text) => (typeof text === 'string' ? tr(text) : text);

/** The same, for English words another language translates two ways: the context tells them apart ("menu|Map" in the file). */
export function trc(context, text, vars) {
  return fill(found(`${context}|${text}`) ?? text, vars);
}

/** A count in words: trn(3, '{n} station', '{n} stations') → "3 stations". {n} is the number, formatted for the language. */
export function trn(n, one, other, vars) {
  const forms = DICT[one];
  const pick = forms && typeof forms === 'object' ? forms[plurals.select(n)] || forms.other : null;
  return fill(pick || (n === 1 ? one : other), { n: numbers.format(n), ...vars });
}

/** Name of a country or territory in the language (from the browser), or the English name given. */
export function regionName(code, english) {
  if (LOCALE === 'en' || !code) return english;
  return displayName('region', code, english);
}

/** Name of a language (an ISO 639 code) in the language of the page, or the English name given. */
export function languageName(code, english) {
  if (LOCALE === 'en' || !code) return english;
  return displayName('language', code, english);
}

function displayName(type, code, english) {
  // languages some browsers have no names for carry their own (data/curated/places.<code>.json)
  const own = found(`${type}|${code}`);
  if (own) return own;
  try {
    // without this, a browser that lacks the language answers in the one of the system
    if (!Intl.DisplayNames.supportedLocalesOf(LOCALE).length) return english;
    names[type] ||= new Intl.DisplayNames([LOCALE], { type, fallback: 'none' });
    const n = names[type].of(code);
    return n && n !== code ? n : english;
  } catch { return english; }
}

// the codes of the languages by their English names ("Spanish" -> "es"), found once from the browser's own names
let codes = null;
/** Name of a language the data gives in English ("Spanish"), in the language of the page; unknown names stay as they are. */
export function languageLabel(english) {
  if (LOCALE === 'en' || !english) return english;
  if (!codes) {
    codes = new Map();
    try {
      const en = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
      for (let i = 0; i < 676; i++) { const c = String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26)); const n = en.of(c); if (n && n !== c && !codes.has(n)) codes.set(n, c); }
    } catch { /* no names: English stays */ }
  }
  const code = codes.get(english);
  // a language the browser has no name for (Chrome lacks several) takes the one in the translation, if it has it
  const named = code ? languageName(code, english) : english;
  return named === english ? td(english) : named;
}

/** Name of a currency by its code ("EUR"), in the language of the page, or the English name given. */
export function currencyLabel(code, english) {
  if (LOCALE === 'en' || !code) return english;
  return displayName('currency', code, english);
}

/** "a, b and c" in the language. */
export function listText(items) {
  if (items.length <= 1) return items.join('');
  if (LOCALE === 'en') return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
  try { return new Intl.ListFormat(LOCALE, { type: 'conjunction' }).format(items); } catch { return items.join(', '); }
}

/** The browser's preferred language among LANGUAGES (English when none matches). */
export function detectLanguage(list = typeof navigator !== 'undefined' ? navigator.languages || [navigator.language] : []) {
  for (const tag of list.filter(Boolean)) {
    const low = tag.toLowerCase();
    const exact = LANGUAGES.find(([c]) => c.toLowerCase() === low);
    if (exact) return exact[0];
    const base = low.split('-')[0];
    if (base === 'pt') return 'pt-BR';
    if (base === 'zh') return 'zh-Hans';
    if (base === 'no' || base === 'nn') return 'nb';
    const hit = LANGUAGES.find(([c]) => c.split('-')[0] === base);
    if (hit) return hit[0];
  }
  return 'en';
}

/** The language a visitor wants: the one chosen in the menu (kept in this browser), else the browser's. */
export function wantedLanguage(saved) {
  return saved && LANGUAGES.some(([k]) => k === saved) ? saved : detectLanguage(saved ? [saved] : undefined);
}
