// The frame of every page under /map: a panel listing all maps (with search that also finds
// indicators) and, beside it, the open map.
import { DB, searchIndicators } from '../data.js';
import { h, clear, icon, ncBadge } from '../ui.js';
import { GROUPS, shownMaps, mapsOf } from '../maplayers.js';
import { store } from '../store.js';
import { globeQuery } from '../router.js';
import { tr } from '../i18n.js';

let scrolled = 0; // the panel keeps its place from one map to the next
const opened = new Set(); // categories of country data the reader has opened

const isLive = (m) => m.kind === 'live' || !!m.live;
export const liveBadge = (m) => [isLive(m) ? h('span.mx-live', tr('Live')) : null, m.kind === 'three' || m.three ? h('span.mx-live.mx-3d', '3D') : null];

function link(href, ic, label, current, extra, cat) {
  return h('a.mx-item', { href, 'aria-current': current ? 'page' : null }, h('span.mx-ic', { html: icon(ic), style: cat ? { color: `var(--cat-${cat})` } : null }), h('span.mx-name', label), extra);
}

/**
 * Builds the frame into `main`. `current` is a map id or a country layer id; `layers` are the
 * everyday standards. Returns the element the open map is drawn into.
 */
export function mapShell(main, { current, title, badge = null, layers, fresh = false }) {
  const list = h('div.mx-list');
  const search = h('input.input.mx-search', { type: 'search', placeholder: tr('Search maps and data'), 'aria-label': tr('Search maps and indicators'), autocomplete: 'off', oninput: () => fill(search.value) });
  // on a wide screen the list has its own Hide button and leaves a narrow strip behind;
  // on a small one a button in the title bar opens and closes it
  const setClosed = (closed) => {
    shell.classList.toggle('mx-closed', closed);
    store.pref('mapList', closed ? 'closed' : 'open');
    sync();
    (closed ? strip : hide).focus();
  };
  const hide = h('button.mx-hide', { type: 'button', 'aria-controls': 'mx-panel', onclick: () => setClosed(true) }, h('span', { html: icon('left') }), tr('Hide list'));
  const strip = h('button.mx-strip', { type: 'button', 'aria-controls': 'mx-panel', title: tr('Show the list of maps'), 'aria-label': tr('Show the list of maps'), onclick: () => setClosed(false) }, h('span', { html: icon('right') }));
  const panel = h('nav.mx-panel', { id: 'mx-panel', 'aria-label': tr('Maps') }, strip, h('div.mx-inner', h('div.mx-top', h('div.mx-head', h('span', tr('Maps')), hide), search), list));
  const body = h('div.mx-body');
  const shell = h('div.mx');
  const toggle = h('button.btn.btn-sm.mx-toggle', { type: 'button', 'aria-controls': 'mx-panel', onclick: () => { shell.classList.toggle('mx-open'); sync(); } },
    h('span', { html: icon('map') }), h('span.mx-toggle-text'));
  function sync() {
    const open = shell.classList.contains('mx-open');
    toggle.querySelector('.mx-toggle-text').textContent = open ? tr('Close list') : tr('Choose map');
    toggle.setAttribute('aria-expanded', String(open));
    hide.setAttribute('aria-expanded', 'true');
    strip.setAttribute('aria-expanded', 'false');
  }
  if (store.pref('mapList') === 'closed') shell.classList.add('mx-closed');

  const group = (label, items) => (items.length ? h('div.mx-group', h('h2', label), items) : null);
  const mapLink = (m) => link(`#/map/${m.id}`, m.icon, m.label, m.id === current, [liveBadge(m), ncBadge(m.src, { short: true })]);

  /** The country data: every indicator and standard, listed under its category. */
  function catalogue() {
    // the category of the map on screen is open, with those the reader opened before
    // on the page "Map" opens with (fresh), the tree stays closed, whatever was opened before
    const here = fresh ? null : DB.ind[current]?.cat || (layers[current] ? 'standards' : null);
    const category = (cat, label, items) => (items.length ? h('details.mx-cat', {
      open: (!fresh && (cat === here || opened.has(cat))) || undefined, // on the page "Map" opens with, none is open
      ontoggle: (e) => (e.target.open ? opened.add(cat) : opened.delete(cat)),
    },
    h('summary', h('span.mx-ic', { html: icon(cat), style: { color: `var(--cat-${cat})` } }), h('span.mx-name', label), h('span.mx-n', String(items.length))),
    items.map(([id, name]) => h('a.mx-item.mx-sub', { href: `#/map/${id}`, 'aria-current': id === current ? 'page' : null }, h('span.mx-name', name), ncBadge(id, { short: true })))) : null);
    return [
      ...DB.categories.map((c) => category(c.id, c.label, DB.indicators.filter((i) => i.cat === c.id && i.rank !== false).map((i) => [i.id, i.label]))),
      category('standards', tr('Everyday standards'), Object.entries(layers).map(([id, l]) => [id, l.label])),
    ].filter(Boolean);
  }

  function fill(q) {
    clear(list);
    const text = q.trim().toLowerCase();
    if (!text) {
      list.append(...[group(tr('Countries'), catalogue()), ...GROUPS.map(([g, label]) => group(label, mapsOf(g).map(mapLink)))].filter(Boolean));
      return;
    }
    const maps = shownMaps().filter((m) => `${m.label} ${GROUPS.find(([g]) => g === m.group)[1]}`.toLowerCase().includes(text));
    const standards = Object.entries(layers).filter(([id, l]) => `${l.label} ${id.slice(4)}`.toLowerCase().includes(text)).map(([id, l]) => link(`#/map/${id}`, 'standards', l.label, id === current, null, 'standards'));
    const data = searchIndicators(q, 15).filter((i) => i.rank !== false).map((i) => link(`#/map/${i.id}`, i.cat, i.label, i.id === current, ncBadge(i.id, { short: true }), i.cat));
    const found = [group(tr('Maps'), maps.map(mapLink)), group(tr('Everyday standards'), standards), group(tr('Country data'), data)].filter(Boolean);
    list.append(...(found.length ? found : [h('p.mx-none', tr('Nothing found.'))]));
  }
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') list.querySelector('a')?.click();
    else if (e.key === 'Escape' && search.value) { search.value = ''; fill(''); e.stopPropagation(); }
  });

  // the picked country follows to the next map (True size keeps its own list of countries)
  list.addEventListener('click', (e) => {
    const a = e.target.closest('a.mx-item');
    if (!a) return;
    a.dataset.href ||= a.getAttribute('href').split('?')[0];
    const country = new URLSearchParams(location.search).get('country');
    // Map or Globe stays as chosen while going through the list
    const q = new URLSearchParams({ ...(country && !/truesize/.test(a.dataset.href) ? { country } : {}), ...globeQuery() }).toString();
    a.setAttribute('href', q ? `${a.dataset.href}?${q}` : a.dataset.href);
  });
  panel.addEventListener('scroll', () => { scrolled = panel.scrollTop; }, { passive: true });
  fill('');
  shell.append(panel, h('div.mx-main', h('div.mx-bar', toggle, h('h1.mx-title', title), badge), body));
  main.appendChild(shell);
  sync();
  // keep the panel where it was, and the open map in sight
  const wanted = scrolled;
  requestAnimationFrame(() => {
    panel.scrollTop = wanted;
    const on = list.querySelector('[aria-current]');
    if (!on || !panel.clientHeight) return;
    const top = on.offsetTop - panel.offsetTop;
    if (top < panel.scrollTop || top > panel.scrollTop + panel.clientHeight - 40) panel.scrollTop = Math.max(0, top - panel.clientHeight / 2);
  });
  return body;
}
