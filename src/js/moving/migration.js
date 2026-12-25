// Where people born in one country live now (/maps/migration?country=MX&way=in, or ?r=c:Asia for the flows of a region). The whole world is
// shown by region, an arrow for each pair of them, as wide as the people it stands for, with dots that run from where they were born to where they
// live. A country chosen has one colour, and every other a shade by how many of its people went there or came from there.
import { DB, inRegion } from '../data.js';
import { h, clear, segmented, flag, countryPicker } from '../ui.js';
import { setQuery } from '../router.js';
import { number, compact } from '../format.js';
import { loadLayer } from '../maplayers.js';
import { stage, playbar, calm } from './stage.js';
import { tale, seatOf } from './tale.js';
import { arc, flows, lineAt, POINTS } from './arrows.js';
import { AMBER, CYAN, NONE, HOME, limits, shadeOf, shadeKeys } from './shades.js';
import { CONTINENTS } from './wheel.js';
import { regionSelect, zoomRegion } from '../views/common.js';
import { tr, td } from '../i18n.js';

const RAMPS = { out: AMBER, in: CYAN }, CHOSEN = { out: HOME, in: '#ffb03a' };
const TINT = { Africa: '#4b4233', Americas: '#4a3640', Asia: '#26465a', Europe: '#3b3a5c', Oceania: '#2c4c43' };
// where the arrows of each region start and end
const PLACES = { 'Northern America': [-100, 44], 'Central America': [-98, 19], Caribbean: [-69, 19], 'South America': [-59, -12], 'Northern Europe': [-3, 57], 'Western Europe': [6, 48], 'Southern Europe': [-4, 40], 'Eastern Europe': [38, 55],
  'Northern Africa': [18, 27], 'Western Africa': [-4, 13], 'Middle Africa': [19, 1], 'Eastern Africa': [38, 2], 'Southern Africa': [23, -28], 'Western Asia': [45, 27], 'Central Asia': [67, 44], 'Southern Asia': [78, 22], 'Eastern Asia': [112, 34], 'Southeast Asia': [111, 6],
  Australasia: [140, -26], Melanesia: [156, -7], 'Micronesian Region': [152, 9], Polynesia: [-160, -14] };

export function migration(page, route, m) {
  let world = null, own = null, lines = [], homes = [], others = new Map(), marks = [], region = route.query.r || '', gone = false, layer = null, clock = 0, id = DB.byId[route.query.country] ? route.query.country : '', way = route.query.way === 'in' ? 'in' : 'out';
  const years = () => world?.years || [1990, 2024];
  const name = (x) => DB.byId[x].name;
  /** A list of figures read between its years. */
  const read = (list) => { const i = Math.min(list.length - 1, Math.floor(bar.value)), j = Math.min(list.length - 1, i + 1), f = bar.value - i; return (list[i] || 0) * (1 - f) + (list[j] || 0) * f; };
  const year = () => years()[Math.round(bar.value)];
  const picker = countryPicker({ value: id || null, onChange: (v) => choose(v), label: tr('Country'), all: tr('Whole world') });
  const ways = segmented([['out', tr('Where they went')], ['in', tr('Where they came from')]], way, (v) => { way = v; setQuery({ way: v === 'out' ? '' : v }); build(); }, tr('Direction'));
  const where = regionSelect(region, (v) => { region = v; setQuery({ r: v }); build(); zoomRegion(T.map, region); });
  const continent = {};
  for (const e of DB.entities) continent[e.subregion] = e.continent;
  /** Whether a region (a part of a continent) is in the one chosen in the box. */
  const within = (s) => !region || region === `s:${s}` || region === `c:${continent[s]}`;
  const bar = playbar({ max: 7, step: 1, value: 7, pace: 0.8, start: false, label: tr('Year'), text: (v) => String(years()[Math.round(v)] ?? ''), onRest: () => { table(); }, onChange: () => { if (id) paint(); } });
  const T = tale(page, route, m, {
    controls: [picker, where, ways], bar: bar.el, cls: '.map-migration',
    map: { fill: (x) => (id ? (x === id ? CHOSEN[way] : others.has(x) ? shadeOf(Math.round(read(others.get(x))), marks, RAMPS[way]) : NONE) : inRegion(DB.byId[x], region) ? TINT[DB.byId[x].continent] : NONE) },
    at: (lon, lat, over) => {
      if (!world) return null;
      const f = id ? null : under(lon, lat);
      if (f) return [f.a === f.b ? td(f.a) : `${td(f.a)} → ${td(f.b)}`, `${year()}: ${number(read(f.list))}`, `${years()[0]}: ${number(f.list[0])}`]; // i18n-data
      if (!over) return null;
      if (id && over !== id) { const list = others.get(over), pair = way === 'out' ? `${name(id)} → ${name(over)}` : `${name(over)} → ${name(id)}`; return list ? [name(over), `${pair}, ${year()}: ${number(read(list))}`, `${years()[0]}: ${number(list[0])}`] : [name(over), own ? `${pair}: ${tr('Fewer than 50, or not known')}` : null]; }
      const o = world.out[over], i = world.in[over];
      return [name(over), o ? `${tr('People born here who live elsewhere')}: ${number(read(o))}` : null, i ? `${tr('People born elsewhere who live here')}: ${number(read(i))}` : null];
    },
    press: (lon, lat, over) => { if (!over) return false; choose(over); return true; },
  });
  /** The arrow, or the circle of a region, at a place of the map. */
  function under(lon, lat) {
    const lens = layer?.lens;
    if (!lens || !lens.spot(lon, lat)) return null;
    const x = lens.x, y = lens.y;
    return homes.find((c) => c.at && Math.hypot(c.at[0] - x, c.at[1] - y) < c.at[2]) || lineAt(lines, x, y);
  }
  let painted = NaN;
  /** The shades follow the year, a few times between one and the next. */
  function paint() { const v = Math.round(bar.value * 4); if (v !== painted) { painted = v; T.map.update({}); } }
  /** What is drawn: the countries of the one chosen, or the regions of the world. */
  function build() {
    const make = (a, b, list, from, to, more) => (from && to ? { a, b, list, from, to, path: arc(from, to), ...more } : null);
    others = new Map(id && own ? own[way].filter(([x]) => DB.byId[x]) : []);
    marks = limits(Math.max(1, ...[...others.values()].flat()));
    lines = id ? [] : world.regions.filter(([a, b]) => a !== b && (within(a) || within(b))).slice(0, region ? 26 : 34).map(([a, b, list]) => make(a, b, list, PLACES[a], PLACES[b], { colour: CONTINENTS[continent[a]] })).filter(Boolean);
    homes = id ? [] : world.regions.filter(([a, b]) => a === b && within(a) && PLACES[a]).map(([a, b, list]) => ({ a, b, list, colour: CONTINENTS[continent[a]] }));
    ways.hidden = !id;
    where.hidden = !!id;
    T.setKeys(id ? [[CHOSEN[way], name(id)], h('span.ml-label', way === 'out' ? tr('Where they went') : tr('Where they came from')), ...(others.size ? shadeKeys(marks, RAMPS[way]) : []), [NONE, tr('Fewer than 50, or not known')]]
      : [h('span.ml-label', tr('Born in')),
        ...Object.entries(CONTINENTS).map(([c, colour]) => [colour, td(c)]), // i18n-data
        h('span.muted.small', tr('Arrows between regions; circles: people who moved within one'))]);
    T.legend.dataset.about = id ? `${name(id)}: ${way === 'out' ? tr('Where they went') : tr('Where they came from')}` : '';
    T.map.update({});
    table();
    layer?.redraw();
  }
  function table() {
    if (!world) return;
    clear(T.after);
    const k = Math.round(bar.value), rows = (id ? [...others].map(([far, list]) => ({ far, list })) : world.pairs.map(([a, b, list]) => ({ a, b, list })).filter((l) => inRegion(DB.byId[l.a], region) || inRegion(DB.byId[l.b], region))).sort((a, b) => (b.list[k] || 0) - (a.list[k] || 0)).slice(0, 20);
    const pair = (x) => h('span.row', flag(x), name(x));
    const total = id ? world[way][id]?.[k] : region ? null : world.world[k];
    T.after.append(T.table(id ? (way === 'out' ? `${name(id)}, ${year()}: ${tr('Where they went')}` : `${name(id)}, ${year()}: ${tr('Where they came from')}`) : `${tr('The largest movements between two countries')}, ${year()}`,
      id ? [tr('People'), tr('Country'), tr('Since {year}', { year: years()[0] })] : [tr('People'), tr('Born in'), tr('Live in'), tr('Since {year}', { year: years()[0] })],
      rows.map((l) => { const d = (l.list[k] || 0) - (l.list[0] || 0), change = `${d >= 0 ? '+' : '−'}${compact(Math.abs(d))}`; return id ? [number(l.list[k] || 0), pair(l.far), change] : [number(l.list[k] || 0), pair(l.a), pair(l.b), change]; }),
      total ? (id ? `${tr('Total')}: ${number(total)}` : `${tr('Whole world')}: ${number(total)}`) : null));
  }
  function draw(ctx, lens, size) {
    if (!lines.length && !homes.length && !others.size) return;
    const top = Math.max(1, ...lines.map((l) => Math.max(...l.list))), wide = Math.max(9, Math.min(24, lens.w / size / 42)) * size, live = size === 1;
    const w = (l) => (read(l.list) / top) ** 0.7 * wide;
    ctx.lineJoin = 'round';
    // those who moved within a region: a circle, on the same scale of area for all
    for (const c of homes) {
      const on = lens.spot(...PLACES[c.a]), r = Math.sqrt(read(c.list) / 2e7) * wide * 1.15;
      if (live) c.at = on ? [lens.x, lens.y, r] : null;
      if (!on || r < size) continue;
      ctx.beginPath(); ctx.arc(lens.x, lens.y, r, 0, 7);
      ctx.fillStyle = c.colour; ctx.globalAlpha = 0.3; ctx.fill(); ctx.globalAlpha = 0.9; ctx.strokeStyle = c.colour; ctx.lineWidth = 1.2 * size; ctx.stroke();
    }
    const drawn = flows(ctx, lens, size, lines, w, wide, clock);
    // the names: of the regions, or of the countries with most people
    if (lens.w / size < 560) return;
    ctx.textAlign = 'center'; ctx.lineWidth = 3 * size; ctx.strokeStyle = 'rgba(8, 14, 22, .9)'; ctx.fillStyle = '#fff';
    const boxes = [];
    const write = (text, X, Y, bold = 600, px = 12) => {
      ctx.font = `${bold} ${px * size}px system-ui, sans-serif`;
      const half = ctx.measureText(text).width / 2 + 4 * size;
      if (boxes.some(([p, q, r]) => Math.abs(p - X) < r + half && Math.abs(q - Y) < 14 * size)) return;
      if (!lens.globe && (X - half < lens.left || X + half > lens.left + lens.w)) return;
      boxes.push([X, Y, half]);
      ctx.strokeText(text, X, Y); ctx.fillText(text, X, Y);
    };
    if (id) {
      const at = (x) => { const p = seatOf(T.map, x); return p && lens.spot(...p); };
      if (at(id)) write(name(id), lens.x, lens.y + 4 * size, 800, 13);
      const list = [...others].map(([x, l]) => [x, read(l)]).filter(([, v]) => v >= marks[0]).sort((a, b) => b[1] - a[1]);
      for (const [x, v] of list.slice(0, lens.per / size > 8 ? 60 : 16)) if (at(x)) write(`${name(x)} ${compact(v)}`, lens.x, lens.y + 4 * size);
      return;
    }
    // the regions with most people first, each name under its circle
    const round = Object.fromEntries(homes.map((c) => [c.a, Math.sqrt(read(c.list) / 2e7) * wide * 1.15])), size2 = {};
    for (const l of [...lines, ...homes]) for (const s of [l.a, l.b]) size2[s] = (size2[s] || 0) + read(l.list);
    const used = new Set(lines.flatMap((l) => [l.a, l.b]));
    for (const s of Object.keys(size2).sort((a, b) => size2[b] - size2[a])) if ((used.has(s) || round[s] > 5 * size) && PLACES[s] && lens.spot(...PLACES[s])) write(td(s), lens.x, lens.y + Math.max(7 * size, round[s] || 0) + 12 * size, 700); // i18n-data
    for (const l of drawn.slice(0, 16)) for (const p of l.runs.slice(0, lens.globe ? 1 : 2)) { if (p.length > POINTS) write(compact(read(l.list)), p[(p.length >> 2) * 2], p[(p.length >> 2) * 2 + 1] + 4 * size, 600, 11); }
  }
  function choose(x) {
    id = x || '';
    own = null;
    setQuery({ country: id });
    T.map.update({ selected: id || null });
    picker.set?.(id || null);
    build();
    if (!id) return;
    const asked = id;
    loadLayer(`migration/${id}`).then((d) => { if (!gone && id === asked) { own = d; build(); } }).catch(() => { if (!gone && id === asked) { own = { in: [], out: [] }; build(); } });
  }
  loadLayer('migration').then((d) => {
    if (gone) return;
    world = d;
    bar.span(0, d.years.length - 1);
    bar.set(d.years.length - 1);
    layer = stage(T.map, { draw, step: (dt) => { bar.tick(dt); if (calm()) return bar.on; clock += dt; return lines.length > 0; } });
    choose(id);
    if (region && !id) zoomRegion(T.map, region);
  }).catch((err) => { console.warn(err); if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; layer?.stop(); };
}
