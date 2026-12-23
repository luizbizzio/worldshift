// The card of a country picked on a map: what that map says about it, and the way to its page.
// The picked country is kept in the address (?country=BR), so it follows from map to map.
import { DB, mapData } from '../data.js';
import { h, clear, flag, icon } from '../ui.js';
import { setQuery } from '../router.js';
import { project, unproject } from '../map.js';
import { decodePath } from '../geo.js';
import { bounds } from '../engine/area.js';
import { tr } from '../i18n.js';

const cache = new Map();
/** The outline of a country as rings in map units (empty for places without a shape). */
export function ringsOf(id) {
  if (!cache.has(id)) {
    const md = mapData(), s = md.shapes[id], k = 1 / (md.res || 1);
    cache.set(id, s ? decodePath(s.d).map((r) => r.map(([x, y]) => [x * k, y * k])) : []);
  }
  return cache.get(id);
}

/** Length in km of one map unit at height `y` (Web Mercator keeps shapes, so it is the same in every direction). */
export function kmPerUnit(y) {
  const md = mapData();
  const lat = unproject(0, y, md.width, md.height)[1];
  return (40075 / md.width) * Math.cos((lat * Math.PI) / 180);
}

/** What to show when a country is picked: its largest piece, with room around it. */
function frameOf(id) {
  const md = mapData();
  const rings = ringsOf(id);
  let b = null;
  for (const r of rings) {
    const x = bounds(r);
    if (!b || (x[2] - x[0]) * (x[3] - x[1]) > (b[2] - b[0]) * (b[3] - b[1])) b = x;
  }
  if (!b) {
    const cap = DB.standards[id]?.capitals?.[0];
    if (cap?.lat == null) return null;
    const [x, y] = project(cap.lon, cap.lat, md.width, md.height);
    b = [x, y, x, y];
  }
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  const w = Math.max((b[2] - b[0]) * 1.9, 420), hh = Math.max((b[3] - b[1]) * 1.25, 240);
  return [cx - w / 2, cy - hh / 2, cx + w / 2, cy + hh / 2];
}

/**
 * Card of the picked country over the map in `host`. `summary(id)` returns
 * { rows: [[label, value]], list: [text], note } or null while the map's data is still loading.
 * Returns { select(id), refresh(), id }.
 */
export function countryFocus(host, map, summary, initial, { still = false } = {}) {
  let picked = null;
  const card = h('aside.mx-card', { hidden: true, 'aria-live': 'polite' });
  host.appendChild(card);

  function draw() {
    if (!picked) return;
    const s = summary(picked);
    clear(card);
    card.append(
      h('div.mx-card-head', flag(picked, 'md'), h('h2', DB.byId[picked].name),
        h('button.icon-btn', { type: 'button', 'aria-label': tr('Close'), title: tr('Close'), html: icon('close'), onclick: () => close() })),
      ...(s ? [
        s.rows?.length ? h('dl', s.rows.filter(Boolean).map(([k, v]) => h('div', h('dt', k), h('dd', v)))) : null,
        s.list?.length ? h('ul', s.list.map((t) => h('li', t))) : null,
        s.note ? h('p.mx-card-note', s.note) : null,
      ] : [h('p.mx-card-note', tr('Waiting for the data of this map…'))]).filter(Boolean),
      h('a.btn.btn-primary.btn-sm', { href: `#/explore/${picked}` }, tr('Open country page')));
    card.hidden = false;
  }
  function select(id, instant = false) {
    if (!DB.byId[id]) return;
    picked = id;
    setQuery({ country: id });
    map.update({ selected: id });
    draw();
    card.scrollTop = 0;
    // a still map keeps its view: what it shows about the country may lie far from it
    const f = still || map.el.classList.contains('map-bent') ? null : frameOf(id);
    if (f) map.zoomTo(besideCard(f), instant, 0);
    if (!instant && matchMedia('(max-width: 900px)').matches) card.scrollIntoView({ block: 'nearest' });
  }
  /** Moves a frame so the country sits in the part of the map the card does not cover. */
  function besideCard([x0, y0, x1, y1]) {
    const w = host.clientWidth, hh = map.el.clientHeight;
    if (!w || !hh || getComputedStyle(card).position !== 'absolute') return [x0, y0, x1, y1];
    const covered = Math.min(0.45, (card.offsetWidth + 16) / w);
    const width = Math.max((x1 - x0) / (1 - covered), (y1 - y0) * (w / hh));
    const centre = (x0 + x1) / 2 - (width * covered) / 2;
    return [centre - width / 2, y0, centre + width / 2, y1];
  }
  function close() {
    picked = null;
    card.hidden = true;
    setQuery({ country: '' });
    map.update({ selected: null });
    map.reset();
  }
  host.addEventListener('keydown', (e) => { if (e.key === 'Escape' && picked) close(); });
  if (initial) select(initial, true);
  return { select, refresh: draw, get id() { return picked; } };
}
