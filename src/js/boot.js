// Starts the app in the visitor's language. The translation of that language is fetched from this site first, so that
// every text of the app is translated when its code runs (module-level constants too). English, or a language whose
// translation is not ready yet, starts at once with no request. A translation that does not arrive within a few
// seconds is given up: the site starts in English rather than waiting.
// Translators can see an unfinished translation with ?lang=<code> in the address (kept for the tab; ?lang=en ends it).
// An address that starts with a language (/pt/maps, /de/countries/brazil) opens in that language.
// __LOCALES__ is written by scripts/build.mjs: { code: { file, share } }, share = how much of the app is translated.
import { READY, wantedLanguage, pathLanguage } from './i18n.js';
import { store } from './store.js';

/* global __LOCALES__ */
const LOCALES = __LOCALES__;
const PREVIEW = 'ws-lang';

function start(code, dict, guides = null) {
  globalThis.__WS_I18N = { code, dict, guides, ready: Object.keys(LOCALES).filter((c) => LOCALES[c].share >= READY) };
  window.__wsApp();
}

let preview = null;
const asked = new URLSearchParams(location.search).get('lang');
try {
  if (asked !== null) { if (LOCALES[asked]) sessionStorage.setItem(PREVIEW, asked); else sessionStorage.removeItem(PREVIEW); }
  preview = sessionStorage.getItem(PREVIEW);
} catch { /* storage switched off: no preview */ }

// the language of the address (/pt/...) comes before the one chosen in this browser, and before a preview kept from
// earlier in the tab: a link opens as it was sent. Only ?lang= in the same address goes first.
const inPath = pathLanguage(location.pathname);
if (inPath && !(asked && LOCALES[asked])) preview = null;
const code = preview && LOCALES[preview] ? preview : inPath || wantedLanguage(store.pref('lang'));
const entry = LOCALES[code];
if (!entry || (code !== preview && entry.share < READY)) start('en', {});
else {
  let done = false;
  let guides = null;
  const go = (dict) => { if (done) return; done = true; start(dict ? code : 'en', dict || {}, dict ? guides : null); };
  setTimeout(() => go(null), 5000);
  // the only request made at start-up: a file of this site's own translations
  const load = (file) => fetch(`/assets/locales/${file}`).then((r) => (r.ok ? r.json() : null));
  // the translated Wikivoyage excerpts of the country guides come with the language, when it has them (optional: English without them)
  const extra = entry.guides ? load(entry.guides).then((g) => { guides = g; }, () => {}) : Promise.resolve();
  Promise.all([load(entry.file), extra]).then(([dict]) => go(dict), () => go(null));
}
