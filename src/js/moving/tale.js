// The frame of the moving maps: the same rows, legend, credit and country card as the other maps of /maps.
import { DB, mapData, normalize } from '../data.js';
import { h, clear, segmented, combobox, flag, icon, zoomPad } from '../ui.js';
import { loadLayer } from '../maplayers.js';
import { createMap, project, unproject } from '../map.js';
import { go, globeQuery } from '../router.js';
import { layerTip, metaLine, descLine } from '../views/layermap.js';
import { countryFocus } from '../views/countrycard.js';
import { tr, LOCALE } from '../i18n.js';

/** The row that chooses between the ways to look at a map (m.eras), as on the maps of points. */
export function looks(m, now, country = () => '') {
  return m.eras ? segmented(m.eras, now, (v) => go('map', [m.id], { era: v === m.eras[0][0] ? '' : v, country: country() || '', ...globeQuery() }), m.erasLabel || tr('Which view')) : null;
}

/**
 * The frame of a view that is no map (the wheel of migration, buildings side by side): the same box, buttons and place for the choices as
 * a map has. `zoom` is [in, out, back to the start], or null. Returns { box, map, top() }: `top` is how high the choices reach in it.
 */
export function frameOf(cls, content, zoom = null) {
  const buttons = h('div.map-controls', zoom ? h('button.btn.btn-icon.btn-sm', { type: 'button', title: tr('Reset view'), 'aria-label': tr('Reset view'), html: icon('reset'), onclick: zoom[2] }) : null);
  const map = h(`div.map.st-towers${cls}`, content, buttons, zoom ? zoomPad(zoom[0], zoom[1]) : null), box = h('div.map-wrap.st-frame', map);
  return { box, map, buttons, top: () => { const row = box.querySelector(':scope > :is(.map-hud, .map-views)'); return row ? row.offsetHeight + 14 : 0; } };
}

/** "Moskva (Moscow)" is Moscow here: the name most people know, where the data gives two. */
const FIRST = ['Helsinki', 'Aden', 'Kyiv']; // the other way round in the data // i18n-ignore
export const known = (name) => { const two = /^(.+?) *\((.+)\)$/.exec(name); return !two ? name : FIRST.includes(two[1]) ? two[1] : two[2]; };
/** The names of the large cities in the language of the page (scripts/python/build_citynames.py), by their English name. */
export const cityNames = () => (LOCALE === 'en' ? Promise.resolve({}) : loadLayer(`citynames/${LOCALE}`).catch(() => ({})));
export const place = (lat, lon) => `${Math.abs(lat).toFixed(0)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(0)}°${lon >= 0 ? 'E' : 'W'}`;

/** Where the arrows of a country start and end: its capital, or its middle where it has none (Hong Kong); null where the map has neither. */
export function seatOf(map, id) {
  const c = DB.standards[id]?.capitals?.[0];
  if (c?.lat != null) return [c.lon, c.lat];
  const p = map.centerOf(id), md = mapData();
  return p ? unproject(((p[0] % md.width) + md.width) % md.width, p[1], md.width, md.height) : null;
}

/** A button that waits for a place: pressed, the next click on the map chooses it. { el, on, set(on) }. */
export function aimer(label, hint) {
  const text = h('span', label), me = { on: false, watch: () => {} };
  me.set = (on) => { me.on = on; me.el.setAttribute('aria-pressed', String(on)); text.textContent = on ? hint : label; me.watch(on); };
  me.el = h('button.btn.st-aim', { type: 'button', 'aria-pressed': 'false', onclick: () => me.set(!me.on), onkeydown: (e) => { if (e.key === 'Escape') me.set(false); } }, h('span', { html: icon('pin') }), text);
  return me;
}

/**
 * Builds the page of a moving map. `controls` and `bar` go above it, `keys` ([[colour, text, 'line' or 'dots'?]…] or elements) into its legend;
 * `at(lon, lat, id)` gives the lines of the tooltip ([title, ...lines]) or null, `press(lon, lat, id)` takes a click and says whether it was used,
 * `card(id)` fills the card of a country ({ rows, list, note } or null while the data is on its way).
 */
export function tale(page, route, m, { controls = [], bar = null, keys = [], at = null, press = null, card = null, aim = null, cls = '', map: options = {} }) {
  const md = mapData(), W = md.width, H = md.height;
  const box = h(`div.map-wrap.map-layer.map-moving${cls}`);
  const legend = h('div.ml-legend'), after = h('div');
  const row = [looks(m, m.era, () => focus?.id), ...controls].filter(Boolean);
  let focus = null;
  page.append(descLine(m), ...(row.length ? [h('div.ml-controls', row)] : []), ...(bar ? [bar] : []), box, legend, metaLine(m), after);
  const toDegrees = (x, y) => unproject(((x % W) + W) % W, y, W, H);
  const map = createMap(box, { globe: true, urlView: true, exportable: true, fill: () => '#243040',
    probe: (x, y, id, scale) => {
      const said = at?.(...toDegrees(x, y), id, scale);
      if (said) return layerTip({ title: said[0], lines: said.slice(1) });
      return id ? layerTip({ id, lines: [] }) : null;
    },
    onPoint: (x, y, id, scale, pointer) => {
      if (press?.(...toDegrees(x, y), id, scale, pointer)) return;
      if (id && card && id !== focus.id) focus.select(id);
    },
    ...options });
  if (aim) aim.watch = (on) => box.classList.toggle('map-aim', on);
  if (card) focus = countryFocus(box, map, card, route.query.country);
  setKeys(keys);
  function setKeys(list) {
    clear(legend);
    for (const k of list) legend.append(Array.isArray(k) ? h('span.ml-key.ml-still', { 'aria-pressed': 'true' }, k[2] ? h(`i.ml-ln${k[2] === 'dots' ? '.ml-dots' : ''}`, { style: { borderColor: k[0] } }) : h('i.ml-sw', { style: { background: k[0], width: '12px', height: '12px' } }), h('span', k[1])) : k);
  }
  return {
    box, map, legend, after, focus, setKeys,
    /** Brings a place into view, on the flat map or the globe. */
    show(lon, lat, wide = 330) {
      const [x, y] = project(lon, lat, W, H);
      map.zoomTo([x - wide, y - wide * 0.58, x + wide, y + wide * 0.58]);
      box.scrollIntoView({ block: 'nearest' });
    },
    /** A table under the map: `rows` are lists of cells; a cell may be an element. */
    table(title, head, rows, note = null) {
      return h('section.ml-top', h('h2', title), note ? h('p.small.muted', note) : null, h('div.table-wrap', h('table.data',
        h('thead', h('tr', head.map((t) => h('th', t)))),
        h('tbody', rows.map((r) => h('tr', r.map((c, i) => h('td', i === 1 && typeof c === 'string' ? h('b', c) : c))))))));
    },
    /** The country at a place, or null. */
    over: (lon, lat) => map.countryAt(...project((((lon + 180) % 360) + 360) % 360 - 180, lat, W, H)),
    nameOf: (id) => DB.byId[id]?.name || id,
  };
}

/** A box to look for a large city, which hands over { name, country, lon, lat }. */
export function cityBox(onPick, placeholder = tr('Seen from which city?')) {
  let list = [];
  Promise.all([loadLayer('citygrowth'), cityNames()]).then(([d, names]) => {
    const i = Object.fromEntries(d.cols.map((c, n) => [c, n])), now = d.years.indexOf(2025);
    list = d.rows.map((r) => ({ name: names[known(r[i.name])] || known(r[i.name]), country: r[i.country], lon: r[i.lon], lat: r[i.lat], size: r[i.pop][now], key: normalize(`${r[i.name]} ${names[known(r[i.name])] || ''} ${DB.byId[r[i.country]]?.name || ''}`) })).sort((a, b) => b.size - a.size);
  }).catch(() => {});
  const box = combobox({ placeholder, ariaLabel: placeholder,
    source: (q) => { const k = normalize(q.trim()); return [{ label: '', items: list.filter((c) => !k || c.key.includes(k)).slice(0, 40).map((c) => ({ ...c, id: c.country, label: c.name, hint: DB.byId[c.country]?.name || '', node: DB.byId[c.country] ? flag(c.country) : null })) }]; },
    onSelect: (c, input) => { input.value = c.name; input.blur(); onPick(c); } });
  box.classList.add('ml-city');
  return box;
}
