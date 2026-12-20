// Router with clean URLs: /shift/BR/PT   /countries/brazil   /passports/brazil?plus=PT
// Views build links as "#/view/args"; those are rewritten to clean paths when the element is
// created (ui.js h()), by an observer for HTML strings, and on click. Countries and passports
// use readable slugs (/countries/brazil); every other argument stays as written (ISO codes,
// indicator ids).
// An address may start with a language (/pt/maps/life_exp, src/js/i18n.js): the route is read without it, and every
// address the app makes keeps it, so a visitor who came in by /pt/ stays in /pt/.
import { pathLanguage, stripLanguage, prefixOf, INDEXED } from './i18n.js';

const ORIGIN = 'https://worldshift.org';
// The canonical address is written here and not in the HTML: /pt/... is served the same file as the English page,
// so only the script can say that it is a page of its own. A language outside INDEXED points to the English one.
function canonical() {
  const language = pathLanguage(location.pathname);
  const prefix = INDEXED.includes(language) ? `/${prefixOf(language)}` : '';
  const path = stripLanguage(noEmbed(location.pathname)).replace(/^\/map(?=\/|$)/, '/maps').replace(/^\/explore(?=\/|$)/, '/countries').replace(/\/+$/, '');
  let link = document.querySelector('link[rel=canonical]');
  if (!link) { link = document.createElement('link'); link.rel = 'canonical'; document.head.appendChild(link); }
  link.href = ORIGIN + (prefix + path || '/');
  // the other versions of the page (hreflang): in the head, since 45 of them on every address of the sitemap
  // would pass the size limit of a sitemap
  document.querySelectorAll('link[rel=alternate][hreflang]').forEach((l) => l.remove());
  const versions = [['en', ''], ...INDEXED.map((code) => [code, `/${prefixOf(code)}`]), ['x-default', '']];
  for (const [lang, part] of versions) {
    const alternate = document.createElement('link');
    alternate.rel = 'alternate';
    alternate.hreflang = lang;
    alternate.href = ORIGIN + (part + path || '/');
    document.head.appendChild(alternate);
  }
}

// A page of /embed/... is another site's frame (src/js/embed.js): the same pages, kept under /embed so the headers can differ
export const EMBED = /^\/embed(\/|$)/.test(location.pathname);
const noEmbed = (path) => (EMBED ? path.replace(/^\/embed/, '') || '/' : path);
const routes = new Map();
/** The language part of the current address ('/pt', or '' when it has none). */
const base = () => (pathLanguage(location.pathname) ? `/${location.pathname.split('/')[1]}` : '');
let current = null;
let onRoute = null;

// view aliases: URL segment ⇄ internal view
const URL_VIEW = { explore: 'countries', map: 'maps' };
const VIEW_OF = { countries: 'explore', maps: 'map' };
const SLUG_ARGS = new Set(['explore', 'passports']); // first two args are country ids
let toSlug = (id) => id;
let fromSlug = (s) => s;
/** Supplies id ⇄ slug lookups once the data is loaded. */
export function setSlugs(idToSlug, slugToId) { toSlug = (id) => idToSlug[id] || id; fromSlug = (s) => slugToId[s.toLowerCase()] || s; }

export function register(view, handler) { routes.set(view, handler); }

function parseParts(pathStr, qs, pretty) {
  const parts = pathStr.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  let view = parts[0] || 'home';
  let args = parts.slice(1);
  if (pretty) {
    view = VIEW_OF[view] || view;
    if (SLUG_ARGS.has(view)) args = args.map((a, i) => (i < 2 ? fromSlug(a) : a));
  }
  return { view, args, query: Object.fromEntries(new URLSearchParams(qs)) };
}

/** Parses an internal "#/view/args?query" link. */
export function parseHash(hash) {
  const raw = hash.replace(/^#\/?/, '');
  const [p, qs = ''] = raw.split('?');
  return { ...parseParts(p, qs, false), raw };
}

export function parse() {
  return { ...parseParts(stripLanguage(noEmbed(location.pathname)), location.search.slice(1), true), raw: location.pathname + location.search };
}

const enc = (p) => encodeURIComponent(p).replace(/%2C/g, ',').replace(/%2B/g, '+');

export function href(view, args = [], query = {}) {
  const a = args.filter((x) => x !== undefined && x !== null && x !== '');
  const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false)).toString();
  const lead = EMBED ? '/embed' : '';
  if (view === 'home') return `${lead}${base() || (EMBED ? '' : '/')}${q ? '?' + q : ''}`;
  const segs = [URL_VIEW[view] || view, ...(SLUG_ARGS.has(view) ? a.map((x, i) => (i < 2 ? toSlug(x) : x)) : a)];
  return `${lead}${base()}/${segs.map(enc).join('/')}${q ? '?' + q : ''}`;
}

/** Converts an internal "#/..." link to its clean URL. */
export function linkHref(h) {
  if (typeof h !== 'string' || !h.startsWith('#/')) return h;
  const r = parseHash(h);
  return href(r.view, r.args, r.query);
}

const here = () => location.pathname + location.search;

/** Navigates; `replace` updates the URL without adding a history entry (filters). */
export function go(view, args, query, { replace = false, silent = false } = {}) {
  const h = href(view, args, query);
  if (h === here()) return;
  if (replace) {
    history.replaceState(null, '', h);
    if (!silent) dispatch(); else canonical();
  } else {
    history.pushState(null, '', h);
    dispatch();
  }
}

/** Updates only the query string of the current route, without re-rendering. */
/** The view of the map on screen when it is not the flat one (globe or 3D), as a query to carry to
 *  the next map: { view } or {}. A map without that view opens flat. */
export const globeQuery = () => {
  const q = new URLSearchParams(location.search);
  const view = q.get('view');
  // full screen goes along, so that the reader who chose it stays in it from map to map
  return { ...(view === 'globe' || view === '3d' ? { view } : {}), ...(q.get('full') === '1' ? { full: '1' } : {}) };
};

export function setQuery(patch) {
  const r = parse();
  const query = { ...r.query, ...patch };
  history.replaceState(null, '', href(r.view, r.args, query));
}

function dispatch() {
  const r = parse();
  const prev = current;
  current = r;
  canonical();
  const handler = routes.get(r.view) || routes.get('notfound');
  onRoute?.(r, handler, prev);
}

function rewriteLinks(root) {
  if (root.nodeType !== 1) return;
  const list = root.matches?.('a[href^="#/"]') ? [root] : [];
  for (const a of [...list, ...root.querySelectorAll('a[href^="#/"]')]) a.setAttribute('href', linkHref(a.getAttribute('href')));
}

export function start(cb) {
  onRoute = cb;
  // old "#/..." links still work
  const fromHash = () => { if (location.hash.startsWith('#/')) { history.replaceState(null, '', linkHref(location.hash)); return true; } return false; };
  fromHash();
  window.addEventListener('popstate', dispatch);
  window.addEventListener('hashchange', () => { if (fromHash()) dispatch(); });
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.('a[href]');
    if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    const raw = a.getAttribute('href');
    // inside another site's frame a link opens the page itself, in a tab of its own
    if (EMBED && !/^(mailto|tel):/.test(raw) && (!raw.startsWith('#') || raw.startsWith('#/'))) {
      const out = raw.startsWith('#/') ? new URL(linkHref(raw), location.href) : new URL(a.href, location.href);
      e.preventDefault();
      window.open(out.origin === location.origin ? ORIGIN + out.pathname.replace(/^\/embed/, '') + out.search : out.href, '_blank', 'noopener');
      return;
    }
    let url;
    if (raw.startsWith('#/')) url = new URL(linkHref(raw), location.href);
    else {
      url = new URL(a.href, location.href);
      if (url.origin !== location.origin || raw.startsWith('#') || /\.\w{2,5}$/.test(url.pathname)) return;
      // a link written as a plain path (/maps) stays in the language of the address
      if (base() && !pathLanguage(url.pathname)) url.pathname = base() + (url.pathname === '/' ? '' : url.pathname);
    }
    e.preventDefault();
    if (url.pathname + url.search === here()) return;
    history.pushState(null, '', url.pathname + url.search);
    dispatch();
  });
  new MutationObserver((muts) => { for (const m of muts) for (const n of m.addedNodes) rewriteLinks(n); })
    .observe(document.body, { childList: true, subtree: true });
  rewriteLinks(document.body);
  dispatch();
}

export const route = () => current;
