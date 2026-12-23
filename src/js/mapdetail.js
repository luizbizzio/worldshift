// What a flat map adds as it is enlarged (data from Natural Earth, built by scripts/data/detail.mjs):
// sharper coasts and borders, then, as the visitor chooses, borders of states and provinces, lakes and
// rivers, roads, railways and the names of cities. Each part is asked for when it is first needed.
// Lines come in many small paths (by square of the map), so the browser draws only those on screen.
import { h, icon, esc } from './ui.js';
import { store } from './store.js';
import { loadLayer } from './maplayers.js';
import { tr, LOCALE } from './i18n.js';
import { shapeName } from './data.js';

const NS = 'http://www.w3.org/2000/svg';
/** The parts the visitor can switch, in the order of the panel. */
const PARTS = [
  ['regions', tr('State and province borders')],
  ['cities', tr('City names')],
  ['water', tr('Rivers and lakes')],
  ['roads', tr('Main roads')],
  ['rail', tr('Railways')],
];
const DEFAULTS = { regions: true, cities: true, water: false, roads: false, rail: false };
// the people a city needs to be named, by how far the map is enlarged
const NAMED = [[2, 4e6], [3, 2e6], [4, 1e6], [6, 4e5], [9, 1.5e5], [14, 5e4], [20, 0]];
// how far the map is enlarged before each part shows: [first paths, finer paths]
const SHARP_FROM = 2.6; // enlargement from which the sharper countries replace the first
const FROM = { regions: [1.8, 4.5], lakes: [1.8, 1.8], rivers: [2.5, 6], roads: [3.5, 7], rail: [4, 8] };

// The files are shared by every map opened during the visit: each is asked for once, kept in memory (and by the browser
// and the service worker for the next visit), and the maps waiting for it are told. A map opened after another finds them ready.
const shared = { data: {}, asked: new Map(), listeners: new Set(), warmed: false };
/** Asks for a file of detail once; resolves when it is in (or when it could not be had: it is not asked for again until the page is opened again). */
function fetchFile(name) {
  if (!shared.asked.has(name)) {
    shared.asked.set(name, loadLayer(`detail/${name}`).then((d) => { shared.data[name] = d; }).catch((err) => console.warn(err))
      .finally(() => { for (const tell of [...shared.listeners]) tell(); }));
  }
  return shared.asked.get(name);
}
/**
 * Once the page is quiet the files a first enlargement needs are fetched in the background, one after another, so that
 * enlarging a map finds them already there: the sharper countries first, then what the visitor has switched on. Not done
 * on a connection or a data plan that asks for little.
 */
function warm(on) {
  if (shared.warmed) return;
  shared.warmed = true;
  const net = navigator.connection;
  if (net?.saveData || /^(slow-2g|2g|3g)$/.test(net?.effectiveType || '')) return;
  const later = typeof requestIdleCallback === 'function' ? (f) => requestIdleCallback(f, { timeout: 5000 }) : (f) => setTimeout(f, 2500);
  later(async () => {
    for (const name of ['countries', ...(on.regions ? ['regions'] : []), ...(on.cities ? ['places'] : [])]) await fetchFile(name);
  });
}

/**
 * @param {object} o  svg, el (the map's box), controls (its column of buttons), W, H, project(lon, lat, W, H),
 *                    adopt(elements) (the map paints and highlights them like the countries)
 * Returns { view(k, box), focus(f), globe(on, k, box) }.
 */
export function mapDetail({ svg, el, controls, W, H, project, adopt }) {
  const chosen = () => ({ ...DEFAULTS, ...(store.pref('mapDetail') || {}) });
  let on = chosen();
  // k: how far the map is enlarged; on the flat map `box` is what shows ([x, y, width, height] in map units), on the
  // globe `frame` is the part faced ({ x, y, u: map units to a pixel, w, h in pixels }), painted sharper by the globe
  let k = 1, box = null, frame = null, inGlobe = false;
  const mk = (tag, cls) => { const n = document.createElementNS(NS, tag); n.setAttribute('class', cls); return n; };

  // ── the parts drawn by lines: one group each, over the countries and under the dots ──
  const base = svg.querySelector('g.countries');
  const groups = {};
  for (const name of Object.keys(FROM)) { const g = mk('g', `dt dt-${name}`); g.style.display = 'none'; groups[name] = g; }
  warm(on);
  const places = mk('g', 'dt dt-places'); // i18n-ignore
  places.style.display = 'none';
  if (base) base.after(...Object.values(groups));
  svg.appendChild(places);

  // the file of a part, if it is in; or it is asked for now (and the map is drawn again when it arrives)
  const have = (name) => shared.data[name] || null;
  const ready = (name) => { const d = have(name); if (!d) fetchFile(name); return d; };
  const tell = () => { if (el.isConnected) draw(); else shared.listeners.delete(tell); };
  shared.listeners.add(tell);
  const scale = (g, res) => g.setAttribute('transform', `scale(${1 / res})`);

  // ── sharper countries: the same shapes at a larger scale, in place of the first ones once enlarged ──
  let sharp = false;
  function sharpen() {
    const d = have('countries');
    if (!d || sharp) return;
    sharp = true;
    const bg = mk('g', 'bg hi'), cs = mk('g', 'countries hi'); // i18n-ignore
    scale(bg, d.res); scale(cs, d.res);
    bg.innerHTML = d.background.map((b) => `<path d="${b.d}"><title>${esc(shapeName(b.name))}</title></path>`).join('');
    cs.innerHTML = Object.entries(d.shapes).map(([id, p]) => `<path d="${p}" data-id="${id}"/>`).join('');
    base.after(bg, cs);
    adopt([...cs.querySelectorAll('path')]);
  }

  /** Fills a group with the paths of a file: [key in the file, class] for each kind of path. */
  function fill(name, d, kinds) {
    const g = groups[name];
    if (g.dataset.set) return;
    g.dataset.set = '1';
    scale(g, d.res);
    let html = '';
    for (const [key, cls] of kinds) for (const p of d[key] || []) html += `<path class="${cls}" d="${p}"/>`;
    g.innerHTML = html;
  }
  const FINE = [['main', 'dt-main'], ['fine', 'dt-fine']];

  // ── what shows at this enlargement; only what changed is written to the page ──
  const shown = {};
  const put = (name, show, fine) => {
    const g = groups[name];
    const key = `${show}|${fine}`;
    if (shown[name] === key) return;
    shown[name] = key;
    g.style.display = show ? '' : 'none';
    g.classList.toggle('fine', fine);
  };
  function draw() {
    // the sharper countries are built as soon as they are in (hidden until the map is enlarged); asked for at once when it is
    if (k >= SHARP_FROM) ready('countries');
    sharpen();
    svg.classList.toggle('hires', sharp && k >= SHARP_FROM);
    for (const name of ['regions', 'roads', 'rail']) {
      const show = on[name] && k >= FROM[name][0];
      const d = show ? ready(name) : on[name] ? have(name) : null; // what is switched on is built ahead, hidden
      if (d) fill(name, d, FINE);
      put(name, show && !!d, k >= FROM[name][1]);
    }
    const water = on.water && k >= FROM.lakes[0];
    const w = water ? ready('water') : on.water ? have('water') : null;
    if (w) { fill('lakes', w, [['lakes', 'dt-lakes']]); fill('rivers', w, FINE); }
    put('lakes', water && !!w, false);
    put('rivers', water && !!w && k >= FROM.rivers[0], k >= FROM.rivers[1]);
    names();
  }

  // ── names of cities: the biggest that fit, none over another; set a moment after the map stops ──
  let table = null, soon = 0, cities = null;
  function names() {
    clearTimeout(soon);
    const show = on.cities && k >= NAMED[0][0];
    places.style.display = show ? '' : 'none';
    if (!show) { places.textContent = ''; return; }
    soon = setTimeout(place, 110);
  }
  function place() {
    // where the screen lies in the map: the flat view (with the margins its aspect ratio leaves), or the part of the globe faced
    let at = null;
    if (inGlobe) at = frame && { x: frame.x, y: frame.y, u: frame.u, w: frame.w, h: frame.h };
    else if (box) {
      const r = svg.getBoundingClientRect();
      if (r.width && r.height) { const u = Math.max(box[2] / r.width, box[3] / r.height); at = { x: box[0] - (r.width * u - box[2]) / 2, y: box[1] - (r.height * u - box[3]) / 2, u, w: r.width, h: r.height }; }
    }
    if (!at) { places.textContent = ''; return; }
    if (!table) {
      const d = ready('places');
      if (!d) return;
      // in the language of the page where the name is known
      if (LOCALE !== 'en' && !cities) { cities = {}; loadLayer(`citynames/${LOCALE}`).then((n) => { cities = n; table = null; names(); }).catch(() => {}); }
      table = d.rows.map(([lon, lat, name, people, capital]) => ({ name: cities?.[name] || name, people, capital, p: project(lon, lat, W, H) }));
    }
    const min = NAMED.reduce((m, [from, people]) => (k >= from ? people : m), NAMED[0][1]);
    const { u, w: width, h: height } = at;
    const taken = [];
    let out = '';
    let n = 0;
    for (const c of table) {
      if (c.people < min || n >= 90) break;
      const px = (c.p[0] - at.x) / u, py = (c.p[1] - at.y) / u;
      if (px < 4 || py < 8 || px > width - 4 || py > height - 8) continue;
      const w = c.name.length * 6.4 + 12;
      const rect = [px - 3, py - 8, px + w, py + 8];
      if (taken.some((t) => rect[0] < t[2] && rect[2] > t[0] && rect[1] < t[3] && rect[3] > t[1])) continue;
      taken.push(rect);
      n++;
      out += `<g class="${c.capital ? 'cap' : ''}"><circle cx="${c.p[0].toFixed(1)}" cy="${c.p[1].toFixed(1)}" r="${(2.3 * u).toFixed(2)}"/><text x="${(c.p[0] + 5 * u).toFixed(1)}" y="${(c.p[1] + 3.6 * u).toFixed(1)}">${esc(c.name)}</text></g>`;
    }
    places.style.setProperty('--u', u.toFixed(3));
    places.innerHTML = out;
  }

  // ── the choice, in a panel opened from the column of buttons ──
  const button = h('button.btn.btn-icon.btn-sm.detail-btn', { type: 'button', 'aria-label': tr('Map details'), 'aria-expanded': 'false', title: tr('Map details'), html: icon('layers') });
  const panel = h('div.map-details', { hidden: true, role: 'group', 'aria-label': tr('Map details') },
    h('b.md-title', tr('Map details')),
    ...PARTS.map(([key, label]) => h('label.check', h('input', { type: 'checkbox', checked: !!on[key], onchange: (e) => { on = { ...on, [key]: e.target.checked }; store.pref('mapDetail', on); draw(); } }), h('span', label))),
    h('p.md-note', tr('They show as the map is enlarged. Sharper coasts and borders come on their own.')));
  const close = () => { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); };
  button.addEventListener('click', () => { panel.hidden = !panel.hidden; button.setAttribute('aria-expanded', String(!panel.hidden)); });
  document.addEventListener('pointerdown', (e) => { if (!panel.hidden && !panel.contains(e.target) && !button.contains(e.target)) close(); });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); button.focus(); } });
  controls.append(button);
  el.append(panel);

  return {
    /** The flat map was moved or enlarged: k times the whole world, box = [x, y, width, height] of what shows. */
    view(zoom, view) { if (inGlobe) return; k = zoom; box = view; draw(); },
    /** The globe came to rest: its enlargement, and the part faced as the globe paints it ({ at: { x, y, w, h }, u }, or none). */
    focus(f) { if (!inGlobe || !f) return; k = f.zoom; frame = f.at ? { x: f.at.x, y: f.at.y, u: f.u, w: f.at.w / f.u, h: f.at.h / f.u } : null; draw(); },
    /** The map became a globe, or a flat map again (with its enlargement and view). */
    globe(isGlobe, zoom, view) {
      inGlobe = isGlobe;
      frame = null;
      if (!isGlobe) { k = zoom; box = view; }
      draw();
    },
  };
}
