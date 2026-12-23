// The frame of every page under /map: a panel listing all maps (with search that also finds
// indicators) and, beside it, the open map.
import { DB, searchIndicators, normalize } from '../data.js';
import { h, clear, icon, ncBadge, fitControls } from '../ui.js';
import { GROUPS, shownMaps, mapsOf } from '../maplayers.js';
import { mapHud } from './maphud.js';
import { store } from '../store.js';
import { globeQuery, setQuery, go, EMBED } from '../router.js';
import { tr } from '../i18n.js';

let scrolled = 0; // the panel keeps its place from one map to the next
const opened = new Set(); // categories of country data the reader has opened
const seen = new Set(); // maps opened in this visit: the surprise is one of the others

const isLive = (m) => m.kind === 'live' || !!m.live;
export const liveBadge = (m) => [isLive(m) ? h('span.mx-live', tr('Live')) : null, m.kind === 'three' || m.three || m.in3d ? h('span.mx-live.mx-3d', '3D') : null];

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
  // the browser's own cross is small and hard to hit: one of ours, as large as the others
  const wipe = h('button.mx-wipe', { type: 'button', title: tr('Clear the search'), 'aria-label': tr('Clear the search'), html: icon('close'), onclick: () => { search.value = ''; fill(''); search.focus(); } });
  seen.add(current);
  const surprise = h('button.btn.btn-icon.mx-surprise', { type: 'button', title: tr('Open a random map'), 'aria-label': tr('Open a random map'), html: icon('shuffle'), onclick: () => {
    const all = shownMaps().map((m) => m.id).filter((id) => id !== current);
    const left = all.filter((id) => !seen.has(id));
    const from = left.length ? left : all;
    go('map', [from[Math.floor(Math.random() * from.length)]], globeQuery());
  } });
  // on a wide screen the list has its own Hide button and leaves a narrow strip behind;
  // on a small one the name of the map opens and closes it, and so does a second touch on Maps in the bar below
  const setClosed = (closed) => {
    shell.classList.toggle('mx-closed', closed);
    store.pref('mapList', closed ? 'closed' : 'open');
    sync();
    (closed ? strip : hide).focus();
  };
  const hide = h('button.mx-hide', { type: 'button', 'aria-controls': 'mx-panel', onclick: () => setClosed(true) }, h('span', { html: icon('left') }), tr('Hide list'));
  const strip = h('button.mx-strip', { type: 'button', 'aria-controls': 'mx-panel', title: tr('Show the list of maps'), 'aria-label': tr('Show the list of maps'), onclick: () => setClosed(false) }, h('span', { html: icon('right') }));
  const panel = h('nav.mx-panel', { id: 'mx-panel', 'aria-label': tr('Maps') }, strip, h('div.mx-inner', h('div.mx-top', h('div.mx-head', h('span', tr('Maps')), hide), h('div.mx-find', h('div.mx-box', search, wipe), surprise)), list));
  const body = h('div.mx-body');
  const shell = h('div.mx');
  const openList = () => {
    if (shell.classList.toggle('mx-open')) scrollTo({ top: 0 });
    sync();
  };
  const toggle = h('button.mx-toggle', { type: 'button', 'aria-controls': 'mx-panel', onclick: openList }, h('span.mx-toggle-text', title), h('span.mx-toggle-ic', { html: icon('down') }));
  const heading = h('h1.mx-title', title);
  const small = matchMedia('(max-width: 900px)');
  function sync() {
    const open = shell.classList.contains('mx-open');
    // the name is plain text where the list stands beside the map, and in full screen, where there is no list to open
    const plain = !small.matches || shell.classList.contains('mx-full') || EMBED;
    if (plain === heading.contains(toggle)) heading.replaceChildren(plain ? title : toggle);
    toggle.title = open ? tr('Close list') : tr('Choose map');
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
    const text = normalize(q.trim());
    if (!text) {
      list.append(...[group(tr('Countries'), catalogue()), ...GROUPS.map(([g, label]) => group(label, mapsOf(g).map(mapLink)))].filter(Boolean));
      return;
    }
    const maps = shownMaps().filter((m) => normalize(`${m.label} ${GROUPS.find(([g]) => g === m.group)[1]}`).includes(text));
    const standards = Object.entries(layers).filter(([id, l]) => normalize(`${l.label} ${id.slice(4)}`).includes(text)).map(([id, l]) => link(`#/map/${id}`, 'standards', l.label, id === current, null, 'standards'));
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
  // the map fills the window (not the screen, as F11 does): the choices and the time line stay above it and the legend below.
  // The two buttons sit with the others on the map; "hide" clears everything but the map. The choice is in the address (?full=1),
  // which the links of the list and the choice of view carry along, so that the reader stays in full screen from map to map.
  // The list of maps stays beside the map as a narrow strip, closed.
  const isFull = () => shell.classList.contains('mx-full');
  const refresh = () => {
    const on = isFull(), bare = shell.classList.contains('mx-bare');
    for (const b of shell.querySelectorAll('.mx-full-btn')) {
      const text = on ? tr('Exit full screen') : tr('Full screen');
      b.title = text; b.setAttribute('aria-label', text); b.setAttribute('aria-pressed', String(on)); b.innerHTML = icon(on ? 'shrink' : 'expand');
    }
    for (const b of shell.querySelectorAll('.mx-hud-btn')) {
      const text = bare ? tr('Show controls') : tr('Hide controls');
      b.title = text; b.setAttribute('aria-label', text); b.setAttribute('aria-pressed', String(bare)); b.innerHTML = icon(bare ? 'eyeoff' : 'eye');
    }
  };
  // a low window (a scaled laptop, a phone on its side) has a box wider than the world, as in full screen: the same queries as in map-sizes.css
  const low = [matchMedia('(min-width: 901px) and (max-height: 800px)'), matchMedia('(max-height: 500px) and (orientation: landscape)')];
  const fills = () => isFull() || low.some((q) => q.matches);
  const fitMaps = () => { for (const m of shell.querySelectorAll('.map')) m.dispatchEvent(new CustomEvent('ws:fill', { detail: fills() })); };
  // On a phone the button also takes the whole screen and turns it on its side, the shape of the world. Where the
  // browser does not let a page do that (iPhone), the map still fills the window and follows the phone when it is turned.
  const isPhone = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
  const wholeScreen = async (on) => {
    try {
      if (on) { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation.lock('landscape'); } else if (document.fullscreenElement) await document.exitFullscreen();
    } catch { /* not allowed here: the window is filled all the same */ }
  };
  const setFull = (on) => {
    shell.classList.toggle('mx-full', on);
    if (!on) { shell.classList.remove('mx-bare'); wholeScreen(false); }
    document.documentElement.classList.toggle('mx-fullscreen', on);
    // in full screen the list is the closed strip; leaving it brings back what the reader had
    if (on) { shell.dataset.wasClosed = shell.classList.contains('mx-closed') ? '1' : ''; shell.classList.add('mx-closed'); } else if (shell.dataset.wasClosed === '') shell.classList.remove('mx-closed');
    setQuery({ full: on ? '1' : '' });
    sync();
    refresh();
    // the globe and the 3D view follow the size of their box; the flat map is cut to the shape of the window
    requestAnimationFrame(() => { dispatchEvent(new Event('resize')); fitMaps(); });
  };
  const setBare = (on) => { shell.classList.toggle('mx-bare', on); refresh(); requestAnimationFrame(() => { dispatchEvent(new Event('resize')); fitMaps(); }); };
  const button = (cls, onclick) => h('button.btn.btn-icon.btn-sm.' + cls, { type: 'button', onclick });
  const dress = (controls) => {
    if (controls.querySelector('.mx-full-btn')) return;
    controls.append(button('mx-full-btn', () => { const on = !isFull(); setFull(on); if (on && isPhone()) wholeScreen(true); }), button('mx-hud-btn', () => setBare(!shell.classList.contains('mx-bare'))));
    refresh();
    if (fills()) fitMaps();
  };
  // the aurora is not a map made by createMap: its box has no column of buttons, so it gets one with these two
  const dressAll = () => {
    for (const box of body.querySelectorAll('.au-box:not(:has(.map-controls))')) box.append(h('div.map-controls'));
    body.querySelectorAll('.map-controls').forEach(dress);
  };
  new MutationObserver(dressAll).observe(body, { childList: true, subtree: true });
  dressAll();
  const off = new AbortController();
  addEventListener('keydown', (e) => {
    if (!shell.isConnected) { off.abort(); if (!document.querySelector('.mx-full')) document.documentElement.classList.remove('mx-fullscreen'); return; }
    // first in line (capture): an open country card takes the first Escape, the second one leaves full screen
    if (e.key === 'Escape' && isFull() && !e.defaultPrevented && !shell.querySelector('.mx-card:not([hidden])')) setFull(false);
  }, { signal: off.signal, capture: true });
  // the phone's own back gesture leaves the whole screen: the page follows
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && shell.isConnected && isFull()) setFull(false); }, { signal: off.signal });
  for (const q of low) q.addEventListener('change', fitMaps, { signal: off.signal });
  small.addEventListener('change', sync, { signal: off.signal });
  // Maps in the bar at the foot of a phone, touched while a map is open: the list, instead of the first map again
  document.addEventListener('click', (e) => {
    if (!shell.isConnected) { off.abort(); return; }
    if (!small.matches || isFull() || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || !e.target.closest?.('#tabbar a[data-view="map"]')) return;
    e.preventDefault();
    openList();
  }, { signal: off.signal, capture: true });
  shell.append(panel, h('div.mx-main', h('div.mx-bar', heading, badge), body));
  main.appendChild(shell);
  sync();
  if (new URLSearchParams(location.search).get('full') === '1') setFull(true);
  // keep the panel where it was, and the open map in sight: when the page opens and each time the list is opened
  // (a closed list has no height to scroll in)
  const reveal = (always) => {
    const on = list.querySelector('[aria-current]');
    if (!on || !panel.clientHeight) return;
    const p = panel.getBoundingClientRect(), r = on.getBoundingClientRect();
    if (always || r.top < p.top || r.bottom > p.bottom - 8) panel.scrollTop += r.top - p.top - (panel.clientHeight - r.height) / 2;
  };
  const wanted = scrolled;
  requestAnimationFrame(() => { panel.scrollTop = wanted; reveal(false); });
  // the first layout may still be moving (fonts, the strip of full screen): once more a moment later
  setTimeout(() => { if (panel.isConnected && panel.scrollTop === wanted) reveal(false); }, 250);
  const isOpen = () => list.clientHeight > 0; // shown: the list has no height as a closed strip, or hidden on a phone
  let shut = !isOpen();
  new MutationObserver(() => {
    const now = !isOpen();
    if (shut && !now) requestAnimationFrame(() => reveal(true));
    shut = now;
  }).observe(shell, { attributes: true, attributeFilter: ['class'] });
  mapHud(body);
  fitControls(body);
  return body;
}
