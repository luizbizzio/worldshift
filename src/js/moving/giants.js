// The 500 largest multinationals (/maps/multinationals?of=Samsung…&by=people): a circle at the headquarters of each, its area what the company
// earns, sells or employs, its colour the sector. A company chosen shows its own country in one colour, and every other in a shade by how many subsidiaries it has there.
import { DB, inRegion, normalize } from '../data.js';
import { h, clear, segmented, combobox, flag, icon } from '../ui.js';
import { setQuery } from '../router.js';
import { number, compact } from '../format.js';
import { loadLayer } from '../maplayers.js';
import { stage } from './stage.js';
import { tale, seatOf, cityNames } from './tale.js';
import { AMBER, NONE, HOME, limits, shadeOf, shadeKeys } from './shades.js';
import { regionSelect, zoomRegion } from '../views/common.js';
import { tr } from '../i18n.js';

// the sectors in the order of the file
const SECTORS = [tr('Financials'), tr('Technology'), tr('Industrials'), tr('Cars, shops and leisure'), tr('Healthcare'), tr('Energy'), tr('Food and daily goods'), tr('Basic Materials'), tr('Utilities'), tr('Real Estate')];
const COLOURS = ['#ffd24a', '#4aa8ff', '#b0b8c6', '#ff8a5c', '#ff6fa8', '#c98a4b', '#9be15d', '#a98bff', '#35d0ba', '#f2f2f2'];
export const dollars = (millions) => `${millions < 0 ? '−' : ''}$${compact(Math.abs(millions) * 1e6)}`;
const TURN = Math.PI * (3 - Math.sqrt(5));

export function giants(page, route, m) {
  const sizes = { '': ['revenue', tr('Revenue'), dollars], profit: ['profit', tr('Profit'), dollars], people: ['people', tr('Employees'), number], research: ['research', tr('Research'), dollars] };
  let all = [], lands = new Map(), marks = [], chosen = null, region = route.query.r || '', by = Object.hasOwn(sizes, route.query.by || '') ? route.query.by || '' : '', gone = false, layer = null;
  const off = new Set();
  const value = (c) => Math.max(0, c[sizes[by][0]]);
  const shown = () => (chosen ? [chosen] : listed());
  const listed = () => all.filter((c) => !off.has(c.sector) && (by !== 'research' || c.research) && inRegion(DB.byId[c.country], region));
  const search = combobox({ placeholder: tr('Find a company'), ariaLabel: tr('Find a company'),
    source: (q) => { const k = normalize(q.trim()); return [{ label: '', items: all.filter((c) => !k || c.key.includes(k)).slice(0, 40).map((c) => ({ c, label: c.name, hint: DB.byId[c.country].name, node: flag(c.country) })) }]; },
    onSelect: ({ c }, input) => { input.value = c.name; input.blur(); off.delete(c.sector); choose(c); } });
  search.classList.add('st-find');
  const where = regionSelect(region, (v) => { region = v; setQuery({ r: v }); T.map.update({}); show(); zoomRegion(T.map, region); });
  const sort = segmented(Object.entries(sizes).map(([k, [, label]]) => [k, label]), by, (v) => { by = v; setQuery({ by: v }); show(); }, tr('Size of the circles'));
  const T = tale(page, route, m, {
    controls: [search, where, sort], cls: '.map-migration',
    map: { fill: (x) => (chosen ? (x === chosen.country ? HOME : shadeOf(lands.get(x) || 0, marks, AMBER)) : inRegion(DB.byId[x], region) ? '#243040' : '#18202b') },
    at: (lon, lat, over) => {
      const c = under(lon, lat);
      if (c) return [c.name, `${SECTORS[c.sector]}, ${c.city}, ${DB.byId[c.country].name}`, `${tr('Revenue')}: ${dollars(c.revenue)}`, `${tr('Profit')}: ${dollars(c.profit)}`, `${tr('Employees')}: ${number(c.people)}`, `${tr('Subsidiaries')}: ${number(c.subsidiaries)}`, c.research ? `${tr('Research')}: ${dollars(c.research)}` : null].filter(Boolean);
      return over && lands.has(over) ? [DB.byId[over].name, `${chosen.name}. ${tr('Subsidiaries')}: ${number(lands.get(over))}`] : null;
    },
    press: (lon, lat) => { const c = under(lon, lat); if (!c) return false; choose(c === chosen ? null : c); return true; },
    card: (id) => {
      if (!all.length) return null;
      const mine = all.filter((c) => c.country === id);
      const here = all.filter((c) => c.country !== id && c.lands.some(([x]) => x === id)).length;
      return { rows: [[tr('Headquarters here'), number(mine.length)], ...(mine.length ? [[tr('Their revenue together'), dollars(mine.reduce((a, c) => a + c.revenue, 0))]] : []), [tr('Foreign ones with subsidiaries here'), number(here)]],
        list: mine.slice(0, 6).map((c) => `${c.name}: ${dollars(c.revenue)}`) };
    },
  });
  const side = h('aside.st-side.st-tide.st-firm', { hidden: true, 'aria-live': 'polite' });
  T.box.append(side);
  /** The company whose circle is at a place of the map: the one drawn last, on top. */
  function under(lon, lat) {
    const lens = layer?.lens;
    if (!lens?.spot(lon, lat)) return null;
    const x = lens.x, y = lens.y;
    return shown().findLast((c) => c.at && Math.hypot(c.at[0] - x, c.at[1] - y) < c.at[2] + 2) || null;
  }
  function choose(c) {
    chosen = c;
    setQuery({ of: c ? c.name : '' });
    if (!c) search.querySelector('input').value = '';
    lands = new Map(c ? c.lands.filter(([x]) => DB.byId[x]) : []);
    marks = limits(Math.max(1, ...[...lands].filter(([x]) => x !== c?.country).map(([, n]) => n)));
    T.map.update({});
    side.hidden = !c;
    clear(side);
    if (c) side.append(h('button.btn.btn-icon.btn-sm.st-close', { type: 'button', title: tr('Close'), 'aria-label': tr('Close'), html: icon('close'), onclick: () => choose(null) }),
      h('b.st-place', c.name), h('p.small.muted', c.legal === c.name ? null : h('span.st-legal', c.legal), `${SECTORS[c.sector]}, ${c.city}`),
      h('dl', [[tr('Revenue'), dollars(c.revenue)], [tr('Profit'), dollars(c.profit)], [tr('Employees'), number(c.people)], [tr('Subsidiaries'), number(c.subsidiaries)], [tr('Countries'), number(c.lands.length)], c.research && [tr('Research'), dollars(c.research)]].filter(Boolean).map(([k, v]) => h('div', h('dt', k), h('dd', v)))));
    show();
  }
  function show() {
    const count = {};
    for (const c of all) if (inRegion(DB.byId[c.country], region) && (by !== 'research' || c.research)) count[c.sector] = (count[c.sector] || 0) + 1;
    T.legend.dataset.about = chosen ? `${chosen.name}: ${tr('Subsidiaries')}` : '';
    if (chosen) T.setKeys([[HOME, `${tr('Headquarters')}: ${DB.byId[chosen.country].name}`], h('span.ml-label', `${chosen.name}: ${tr('Subsidiaries')}`), ...shadeKeys(marks, AMBER), [NONE, tr('None')]]);
    else T.setKeys(SECTORS.map((name, i) => (count[i] ? h(`button.ml-key${off.has(i) ? '.off' : ''}`, { type: 'button', 'aria-pressed': String(!off.has(i)), title: off.has(i) ? tr('Show on the map') : tr('Hide from the map'),
      onclick: () => { if (off.has(i)) off.delete(i); else off.add(i); show(); T.legend.querySelector(`[data-i="${i}"]`)?.focus(); }, dataset: { i: String(i) } }, h('i.ml-sw', { style: { background: COLOURS[i], width: '12px', height: '12px' } }), h('span', name), h('span.muted', number(count[i]))) : null)).filter(Boolean));
    const [, label, say] = sizes[by];
    clear(T.after);
    if (chosen) {
      T.after.append(T.table(`${chosen.name}: ${tr('Subsidiaries')}`, [tr('Subsidiaries'), tr('Country')], chosen.lands.filter(([x]) => DB.byId[x]).slice(0, 20).map(([x, n]) => [number(n), h('span.row', flag(x), DB.byId[x].name)])));
    }
    T.after.append(T.table(`${tr('The largest companies')}: ${label}`, [label, tr('Company'), tr('Country'), tr('Sector'), ''], listed().sort((a, b) => value(b) - value(a)).slice(0, 20).map((c) => [say(c[sizes[by][0]]), c.name, h('span.row', flag(c.country), DB.byId[c.country].name), SECTORS[c.sector],
      h('button.btn.btn-sm', { type: 'button', onclick: () => { choose(c); T.box.scrollIntoView({ block: 'nearest' }); } }, tr('Show'))])));
    layer?.redraw();
  }
  /** Companies of one city stand around it in a spiral, the largest in the middle, so that none hides another. */
  function draw(ctx, lens, size) {
    const top = Math.max(1, ...all.map(value)), most = Math.max(9, Math.min(26, (lens.w / size / 70) * Math.min(2.2, (lens.per / size / 3.4) ** 0.35))) * size, list = shown(), cities = {};
    const radius = (c) => Math.max(1.6 * size, Math.sqrt(value(c) / top) * most);
    for (const c of all) c.at = null;
    for (const c of [...list].sort((a, b) => value(b) - value(a))) {
      const key = `${c.lon.toFixed(1)} ${c.lat.toFixed(1)}`, city = (cities[key] ||= { n: 0, area: 0 }), r = radius(c), far = city.n ? Math.sqrt(city.area) * 1.12 + r * 0.55 : 0;
      if (lens.spot(c.lon, c.lat)) {
        const a = city.n * TURN, x = lens.x + Math.cos(a) * far, y = lens.y + Math.sin(a) * far;
        c.now = [x, y, r];
      } else c.now = null;
      city.n++; city.area += r * r;
    }
    for (const c of list) {
      if (!c.now) continue;
      const [x, y, r] = c.now;
      if (size === 1) c.at = c.now;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
      ctx.fillStyle = COLOURS[c.sector]; ctx.globalAlpha = 0.86; ctx.fill();
      ctx.globalAlpha = 1; ctx.strokeStyle = c === chosen ? '#fff' : 'rgba(8, 14, 22, .8)'; ctx.lineWidth = (c === chosen ? 2 : 0.8) * size; ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (lens.w / size < 560) return;
    ctx.textAlign = 'center'; ctx.lineWidth = 3 * size; ctx.strokeStyle = 'rgba(8, 14, 22, .9)'; ctx.fillStyle = '#fff'; ctx.font = `600 ${12 * size}px system-ui, sans-serif`;
    const boxes = [], write = (text, X, Y, more = false) => {
      const half = ctx.measureText(text).width / 2 + 4 * size;
      const free = [0, 14, -14].slice(0, more ? 3 : 1).find((d) => !boxes.some(([p, q, w]) => Math.abs(p - X) < w + half && Math.abs(q - Y - d * size) < 14 * size));
      if (free === undefined) return;
      Y += free * size;
      boxes.push([X, Y, half]);
      ctx.strokeText(text, X, Y); ctx.fillText(text, X, Y);
    };
    if (chosen) { if (chosen.now) write(chosen.name, chosen.now[0], chosen.now[1] - chosen.now[2] - 6 * size); for (const [x, n] of [...lands].filter(([x]) => x !== chosen.country).sort((a, b) => b[1] - a[1]).slice(0, lens.per / size > 8 ? 60 : 16)) { const p = seatOf(T.map, x); if (p && lens.spot(...p)) write(`${DB.byId[x].name} ${number(n)}`, lens.x, lens.y + 4 * size, true); } return; }
    const close = lens.per / size > 14 ? 60 : 12;
    for (const c of [...list].sort((a, b) => value(b) - value(a)).slice(0, close)) if (c.now) write(c.name, c.now[0], c.now[1] - c.now[2] - 5 * size);
  }
  Promise.all([loadLayer('multinationals'), cityNames()]).then(([d, names]) => {
    if (gone) return;
    all = d.rows.map((r) => Object.fromEntries(d.cols.map((c, i) => [c, r[i]]))).sort((a, b) => b.revenue - a.revenue);
    for (const c of all) {
      const local = names[c.city] || c.city;
      c.legal = c.name; c.name = c.known;
      c.key = normalize(`${c.name} ${c.legal} ${c.city} ${local} ${DB.byId[c.country].name}`);
      c.city = local;
    }
    layer = stage(T.map, { draw });
    const wanted = all.find((c) => c.name === route.query.of || c.legal === route.query.of); // links made before the everyday names carry the legal one
    if (wanted) { search.querySelector('input').value = wanted.name; choose(wanted); } else show();
    T.focus.refresh();
    if (region) zoomRegion(T.map, region);
  }).catch((err) => { console.warn(err); if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; layer?.stop(); };
}
