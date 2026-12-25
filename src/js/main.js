// WorldShift, application entry point.
import './trusted.js'; // first, so the Trusted Types policy is in place before any markup is written
import { DB, init, loadBlocks, normalize } from './data.js';
import { start, register, parse, setSlugs } from './router.js';
import { startEmbed } from './embed.js';
import { slug } from './slug.js';
import { store } from './store.js';
import { selectLists } from './selectlist.js';
import { h, icon, esc, clear, combobox, flag, initTooltips, hideTip, closePopover } from './ui.js';
import { tr, LANGUAGES, TRANSLATED, LOCALE, wantedLanguage, pathLanguage, stripLanguage, prefixOf } from './i18n.js';
import * as home from './views/home.js';
import * as explore from './views/explore.js';
import * as compare from './views/compare.js';
import * as shift from './views/shift.js';
import * as twin from './views/twin.js';
import * as rankings from './views/rankings.js';
import * as timeline from './views/timeline.js';
import * as mapview from './views/mapview.js';
import * as quiz from './views/quiz.js';
import * as sources from './views/sources.js';
import * as passports from './views/passports.js';
import * as dataexport from './views/dataexport.js';
import { sitePage } from './views/sitepage.js';
import { PAGES as SITE_PAGES, REPO, ISSUE, TRANSLATION_ISSUE } from './sitepages.js';
import { setTitle } from './views/common.js';
import { liveIcon } from './animicons.js';
import { siteSource, siteSelect, searchMark } from './sitesearch.js';
import { renderSettings } from './settings.js';
import { watchUnits } from './unitpage.js';

const PRIMARY = ['shift', 'explore', 'passports', 'map', 'compare'];
const SECONDARY = ['rankings', 'timeline', 'twin', 'quiz', 'sources'];
const NAV = [...PRIMARY, ...SECONDARY].map((v) => [v, v]);
const TABS = [['shift', 'shift'], ['explore', 'explore'], ['compare', 'compare'], ['map', 'map'], ['more', 'more']];
/** The names of the sections, in the menus. */
const LABEL = {
  shift: tr('Shift'), explore: tr('Countries'), passports: tr('Passports'), map: tr('Maps'), compare: tr('Compare'),
  rankings: tr('Rankings'), timeline: tr('Timeline'), twin: tr('Twins'), quiz: tr('Quiz'), sources: tr('Sources'), more: tr('More'),
};

/** The few texts that are written in index.html, in English, are put in the language of the page. */
function translateShell() {
  const set = (selector, text, attr) => { const el = document.querySelector(selector); if (!el) return; if (attr) el.setAttribute(attr, text); else el.textContent = text; };
  set('.skip-link', tr('Skip to content'));
  set('.brand', tr('WorldShift home'), 'aria-label');
  set('#nav', tr('Main'), 'aria-label');
  set('#tabbar', tr('Main (mobile)'), 'aria-label');
}

function renderNav() {
  translateShell();
  const nav = document.getElementById('nav');
  for (const v of [...PRIMARY, ...SECONDARY]) nav.appendChild(h('a.ai-host', { href: `#/${v}`, dataset: { view: v }, title: LABEL[v], html: `${liveIcon(v)}<span>${esc(LABEL[v])}</span>` }));
  const tab = document.getElementById('tabbar');
  for (const [view, ic] of TABS) tab.appendChild(h('a', { href: `#/${view}`, dataset: { view }, html: `${icon(ic)}<span>${esc(LABEL[view])}</span>` }));
}

/** The name of the open section is in bold; a hidden bold copy keeps the others from moving. */
function emphasise(a, on) {
  const label = a.querySelector(':scope > span');
  if (!label) return;
  const text = label.textContent;
  label.classList.add('nav-label');
  label.dataset.text = text;
  label.replaceChildren(on ? h('strong', text) : text);
}

function highlightNav(view) {
  for (const a of document.querySelectorAll('#nav [data-view], #tabbar a')) {
    const v = a.dataset.view;
    const inMore = SECONDARY.includes(view) || view === 'more';
    const on = v === view || (v === 'more' && inMore);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    emphasise(a, on);
  }
}

const PAGES = [...NAV.map(([v]) => ({ v, label: LABEL[v], icon: v })), ...Object.keys(SITE_PAGES).map((v) => ({ v, label: SITE_PAGES[v].title, icon: 'info' }))];

function renderSearch() {
  const box = document.getElementById('search');
  const cb = combobox({
    placeholder: tr('Search countries, indicators…'),
    ariaLabel: tr('Search WorldShift'),
    keepOpenOnEmpty: false,
    source: (q) => {
      const text = normalize(q.trim());
      const pages = text.length >= 2 ? PAGES.filter((p) => normalize(p.label).includes(text)).map((p) => ({ kind: 'p', id: p.v, label: p.label, node: searchMark(p.icon) })) : [];
      const [countries, inds, maps] = siteSource(q);
      return [countries, inds, { label: tr('Pages'), items: [...pages, ...maps.items] }];
    },
    onSelect: (it, input) => {
      input.value = '';
      input.blur();
      siteSelect(it);
    },
  });
  box.appendChild(cb);
  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable;
    if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      cb.input.focus();
      cb.input.select();
    }
  });
}

/** Language menu (top right): the browser language is detected; until a translation is ready the site stays in
 * English and the menu says so. The choice is kept in this browser; a ready language reloads the page in it. */
function renderLanguage() {
  const box = document.getElementById('lang');
  if (!box) return;
  // the language shown, or the one asked for while its translation is not ready (a saved code that is no longer in
  // the list, e.g. "pt" from an older version, maps to its closest entry)
  const chosen = pathLanguage(location.pathname) || (LOCALE !== 'en' ? LOCALE : wantedLanguage(store.pref('lang')));
  const entry = (c) => LANGUAGES.find(([k]) => k === c) || LANGUAGES[0];
  const [, chosenName, chosenFlag] = entry(chosen);
  // a language with no flag of its own (Kurdish) has a neutral icon, written "@icon"
  const mark = (fl) => (fl.startsWith('@') ? h('span.flag.flag-icon', { html: icon(fl.slice(1)), 'aria-hidden': 'true' }) : flag(fl));
  const btn = h('button.lang-btn', { type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false', title: tr('Language'), 'aria-label': `${tr('Language')}: ${chosenName}` },
    mark(chosenFlag), h('span.lang-code', chosen.split('-')[0].toUpperCase()));
  const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const list = h('div.lang-list', LANGUAGES.map(([code, label, fl, english]) => h('button.lang-item', { type: 'button', role: 'menuitemradio', 'aria-checked': String(code === chosen), lang: code, 'data-key': fold(`${label} ${english} ${code}`), onclick: () => {
    store.pref('lang', code);
    try { sessionStorage.removeItem('ws-lang'); } catch { /* no preview to end */ }
    // the address says the language chosen: the same page goes to /pt/..., /de/..., and the app starts again in it
    // (one whose translation is not ready shows English, and the menu says it is coming)
    const query = new URLSearchParams(location.search);
    query.delete('lang');
    const rest = stripLanguage(location.pathname);
    const to = `/${prefixOf(code)}${rest === '/' ? '' : rest}${query.toString() ? `?${query}` : ''}`;
    if (to === location.pathname + location.search) close(); else location.assign(to);
  } }, mark(fl), h('span', label), TRANSLATED.has(code) ? null : h('span.lang-soon', tr('soon')))));
  const empty = h('p.lang-empty', { hidden: true }, tr('No language found'));
  const search = h('input.input.lang-search', { type: 'search', placeholder: tr('Search languages'), 'aria-label': tr('Search languages'), autocomplete: 'off',
    oninput: () => filterLangs(),
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); [...list.children].find((b) => !b.hidden)?.click(); } } });
  function filterLangs() {
    const q = fold(search.value.trim());
    let shown = 0;
    for (const b of list.children) { const on = !q || b.dataset.key.includes(q); b.hidden = !on; shown += on; }
    empty.hidden = shown > 0;
  }
  const menu = h('div.lang-menu', { role: 'menu', hidden: true },
    h('p.lang-note', TRANSLATED.has(chosen) || chosen === LOCALE ? tr('Choose a language') : tr('{lang} is coming soon. The site is shown in English for now.', { lang: chosenName })),
    search, list, empty);
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', (e) => {
    e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden));
    if (!menu.hidden) {
      search.value = ''; filterLangs();
      list.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest' });
      if (matchMedia('(hover: hover)').matches) search.focus({ preventScroll: true });
    }
  });
  document.addEventListener('click', (e) => { if (!box.contains(e.target)) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  box.append(btn, menu);
}

function renderFooter() {
  const f = document.getElementById('footer');
  const out = { target: '_blank', rel: 'noopener noreferrer' };
  const FOOT = { about: tr('About'), governance: SITE_PAGES.governance.title, changes: SITE_PAGES.changes.title, contact: tr('Contact'), sources: tr('Sources and methodology'), data: tr('Data and API'), privacy: tr('Privacy policy'), terms: tr('Terms of use'), accessibility: tr('Accessibility') };
  const page = (id) => [`#/${id}`, FOOT[id]];
  // the form on GitHub opens with the address of the page the visitor is on
  const report = h('a', { href: ISSUE, ...out, onclick: () => { report.href = `${ISSUE}&page=${encodeURIComponent(location.href)}`; } }, tr('Report an error'));
  const reportTranslation = LOCALE === 'en' ? null : h('a', { href: TRANSLATION_ISSUE, ...out, onclick: () => { reportTranslation.href = `${TRANSLATION_ISSUE}&page=${encodeURIComponent(location.href)}&language=${encodeURIComponent(LOCALE)}`; } }, tr('Report a translation error'));
  const column = (title, ...links) => h('div.foot-col', h('h2', title), h('ul', links.filter(Boolean).map((l) => h('li', Array.isArray(l) ? h('a', { href: l[0] }, l[1]) : l))));
  f.appendChild(h('div.footer-inner',
    h('div.foot-about', h('a.foot-brand', { href: '#/' }, document.querySelector('.brand .brand-mark')?.cloneNode(true), h('span', 'World', h('b', 'Shift'))), h('p', tr('How everyday life differs between countries, from open data.'))), // i18n-ignore: the name beside the logo
    h('nav.foot-cols', { 'aria-label': tr('About the site') },
      column('WorldShift', page('about'), page('governance'), page('changes'), page('contact'), h('a', { href: REPO, ...out }, tr('Source code'))),
      column(tr('Data'), page('sources'), page('data'), report, reportTranslation),
      column(tr('Legal'), page('privacy'), page('terms'), page('accessibility'))),
    h('p.foot-end', `© 2026 Luiz Bizzio · ${tr('Open data, dataset {v}', { v: DB.meta.datasetVersion })} · ${tr('Code under Apache-2.0')}`)));  // i18n-ignore
}

function morePage(main) {
  setTitle(LABEL.more);
  main.appendChild(h('div.page', h('h1', tr('All sections')), h('div.grid.grid-auto', { style: { marginTop: '20px' } },
    NAV.map(([v, ic]) => h('a.card.card-link', { href: `#/${v}`, dataset: { view: v } }, h('div.row', h('span.cat-icon', { html: icon(ic) }), h('h3', { style: { margin: 0 } }, LABEL[v])))))));
}

function notFound(main) {
  setTitle(tr('Not found'));
  main.appendChild(h('div.page', h('div.empty', h('h2', tr('Page not found')), h('p', { style: { marginTop: '8px' } }, h('a', { href: '#/' }, tr('Back to the start'))))));
}

async function boot() {
  try {
    await loadBlocks();
    init();
  } catch (err) {
    document.getElementById('main').textContent = tr('WorldShift could not load its embedded dataset.');
    throw err;
  }
  // addresses keep the English names of countries, whatever the language shown
  const idToSlug = Object.fromEntries(DB.entities.map((e) => [e.id, slug(e.nameEn)]));
  setSlugs(idToSlug, Object.fromEntries([...Object.entries(idToSlug).map(([id, s]) => [s, id]), ...DB.entities.map((e) => [e.id.toLowerCase(), e.id])]));
  renderNav();
  renderSearch();
  renderLanguage();
  renderSettings();
  watchUnits();
  renderFooter();
  startEmbed();
  initTooltips();
  selectLists();
  register('home', home.render);
  register('explore', explore.render);
  register('compare', compare.render);
  register('shift', shift.render);
  register('twin', twin.render);
  register('rankings', rankings.render);
  register('timeline', timeline.render);
  register('map', mapview.render);
  register('quiz', quiz.render);
  register('sources', sources.render);
  register('passports', passports.render);
  register('data', dataexport.render);
  for (const id of Object.keys(SITE_PAGES)) register(id, sitePage(id));
  register('more', morePage);
  register('notfound', notFound);

  const main = document.getElementById('main');
  let cleanup = null;
  start((route, handler, prev) => {
    hideTip();
    closePopover();
    if (typeof cleanup === 'function') cleanup();
    const samePage = prev && prev.view === route.view && prev.args.join('/') === route.args.join('/');
    // redrawing the same page (a passport added, a filter changed) keeps its height and the
    // reader's place, so it does not collapse and jump back while the new content is built
    const keepY = window.scrollY;
    const sameView = prev && prev.view === route.view;
    if (sameView) main.style.minHeight = `${main.offsetHeight}px`;
    clear(main);
    highlightNav(route.view);
    document.documentElement.dataset.view = route.view; // section accent colour (tokens.css)
    try {
      cleanup = handler(main, route);
      if (!window.__wsReady) window.__wsReady = performance.now();
    } catch (err) {
      console.error(err);
      main.appendChild(h('div.page', h('div.empty', tr('Something went wrong while rendering this page.'))));
    }
    // a page without a map in full screen: the whole screen a phone gave to the last map goes back
    if (!main.querySelector('.mx-full')) {
      document.documentElement.classList.remove('mx-fullscreen');
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
    if (sameView) setTimeout(() => { main.style.minHeight = ''; }, 800);
    if (samePage) window.scrollTo(0, keepY);
    else {
      window.scrollTo(0, 0);
      if (prev) main.focus({ preventScroll: true });
    }
  });
}

// Offline support: pages carry <meta name="ws-sw"> (not on the development server)
const swUrl = document.querySelector('meta[name="ws-sw"]')?.content;
if (swUrl && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  const registerWorker = () => navigator.serviceWorker.register(swUrl).catch(() => {});
  // the app may start after the page has loaded (while its translation is fetched)
  if (document.readyState === 'complete') registerWorker(); else addEventListener('load', registerWorker);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

export { parse };
