import { DB, val, valueAt, series, inRegion } from '../data.js';
import { h, clear, infoButton, esc, flagHTML, icon, segmented, ncBadge, yearOut } from '../ui.js';
import * as truesize from './truesize.js';
import { layerMap } from './layermap.js';
import { seaMap } from './seamap.js';
import { covidMap } from './covidmap.js';
import { mapTool } from './maptools.js';
import { liveMap } from './livemap.js';
import { paleoMap } from './paleomap.js';
import { historyMap } from './histmap.js';
import { knownMap } from './knownmap.js';
import { skyMap } from './skymap.js';
import { planetMap } from './planet.js';
import { threeMap } from './threed.js';
import { MAPS, hiddenMap } from '../maplayers.js';
import { taleOf } from '../moving/index.js';
import { mapShell, liveBadge } from './mapshell.js';
import { countryFocus } from './countrycard.js';
import { go, globeQuery } from '../router.js';
import { fmt, diff, WEEKDAYS, clockShort } from '../format.js';
import { createMap, placeViews, GOOD } from '../map.js';
import { classScale, SIGNED, CAT_COLORS } from '../engine/scale.js';
import { CAL_NAMES, MEASURE_NAMES } from '../engine/shift.js';
import { setTitle, regionSelect, zoomRegion as toRegion, indicatorPicker } from './common.js';
import { weekendText } from './explore.js';
import { resizer, countable } from './resized.js';
import { tr, trn, td } from '../i18n.js';

/** Hides every other figure under the colours of a legend while two of them would touch ("$100 milhões" in a narrow bar). */
function roomy(ticks) {
  new ResizeObserver(() => {
    ticks.classList.remove('mv-thin');
    const boxes = [...ticks.children].map((s) => s.getBoundingClientRect()).filter((b) => b.width).sort((a, b) => a.left - b.left);
    ticks.classList.toggle('mv-thin', boxes.some((b, k) => k && b.left < boxes[k - 1].right + 6));
  }).observe(ticks);
  return ticks;
}

// Categorical layers built from everyday standards
export const LAYERS = {
  'std:driving': { label: tr('Driving side'), get: (s) => s.driving, names: { left: tr('Left'), right: tr('Right') } },
  'std:blood': { label: tr('Most common blood type'), get: (s) => s.blood, note: tr('Blood services and published studies ·'), colors: { 'O+': '#e2575f', 'A+': '#4d9bff', 'B+': '#8fd18b', 'AB+': '#b59cf2' },
    desc: tr('The commonest of the eight blood types in each country: the group (O, A, B or AB) with the Rh sign.') },
  'std:voltage': { label: tr('Mains voltage'), get: (s) => (s.voltage ? (s.voltage.every((v) => v <= 130) ? '100–127 V' : s.voltage.every((v) => v >= 200) ? '220–240 V' : tr('Both')) : null) },
  'std:frequency': { label: tr('Mains frequency'), get: (s) => (s.frequency ? s.frequency.join(' / ') + ' Hz' : null) },
  'std:plugG': { label: tr('Type G sockets (British)'), get: (s) => (s.plugs ? (s.plugs.includes('G') ? tr('Type G') : tr('Other types')) : null) },
  'std:plugC': { label: tr('Type C sockets (Europlug)'), get: (s) => (s.plugs ? (s.plugs.includes('C') ? tr('Type C') : tr('Other types')) : null) },
  'std:plugA': { label: tr('Type A/B sockets (North American)'), get: (s) => (s.plugs ? (s.plugs.some((p) => p === 'A' || p === 'B') ? tr('Type A or B') : tr('Other types')) : null) },
  'std:date': { label: tr('Short date order'), get: (s) => s.date?.order, names: { DMY: 'Day–month–year', MDY: 'Month–day–year', YMD: 'Year–month–day' } },
  'std:clock': { label: tr('Clock format'), get: (s) => s.time && clockShort(s.time) },
  'std:firstDay': { label: tr('First day of the week'), get: (s) => (s.firstDay != null ? WEEKDAYS[s.firstDay] : null) },
  'std:weekend': { label: tr('Weekend'), get: (s) => (s.weekend ? weekendText(s.weekend) : null) },
  'std:decimal': { label: tr('Decimal separator'), get: (s) => (s.number ? ({ '.': tr('Dot (3.5)'), ',': tr('Comma (3,5)'), '٫': tr('Arabic (٣٫٥)') }[s.number.decimal] || s.number.decimal) : null) },
  'std:measure': { label: tr('Measurement system'), get: (s) => MEASURE_NAMES[s.measurement] },
  'std:paper': { label: tr('Paper size'), get: (s) => s.paper },
  'std:temperature': { label: tr('Temperature unit'), get: (s) => ({ celsius: tr('Celsius'), fahrenheit: tr('Fahrenheit') }[s.temperature]) },
  'std:calendar': { label: tr('Primary calendar'), get: (s) => s.calendars && CAL_NAMES[s.calendars[0]] },
  'std:direction': { label: tr('Writing direction'), get: (s) => ({ ltr: tr('Left to right'), rtl: tr('Right to left') }[s.direction]) },
  'std:112': { label: tr('Emergency number 112'), get: (s) => (s.emergency ? (s.emergency.some((e) => e.n === '112') ? '112 works' : tr('Other numbers')) : null) },
  'std:dst': { label: tr('Daylight saving time'), get: (s) => (s.timezones ? (s.timezones.dst ? tr('Yes') : 'No') : null) },
  'std:zones': { label: tr('Number of UTC offsets'), get: (s) => (s.timezones ? (s.timezones.count >= 4 ? tr('4 or more') : String(s.timezones.count)) : null) },
  'std:landlocked': { label: tr('Landlocked countries'), get: (s) => s.landlocked, colors: { Coast: '#2f4a63', Landlocked: '#f2a65a', 'Doubly landlocked': '#e9475e' }, labels: { Coast: tr('Coast'), Landlocked: tr('Landlocked'), 'Doubly landlocked': tr('Doubly landlocked') },
    desc: tr('Countries with no coast on the open sea. Doubly landlocked ones have only landlocked neighbours, so reaching the sea means crossing two borders.'),
    note: tr('From the length of coastline in the CIA World Factbook: a coast on the Caspian Sea or another lake does not count.') },
};
// a colour for the countries an indicator leaves out because they have none (no nuclear weapons, no carrier)
const NONE = '#2c3746';

// 3D maps that had a page of their own before they became a view of the flat one
const MOVED = { quakes3d: ['earthquakes'], slabs: ['earthquakes', { plates: '1' }], people3d: ['popdensity'], shaking3d: ['shaking'], relief3d: ['topo'], orbits3d: ['orbits'] };

/** Opens another view of the map on screen: 'map', 'globe', '3d', or one of its own (m.ways, ?era=). */
function showAs(id, view) {
  const query = Object.fromEntries(new URLSearchParams(location.search)), own = !['map', 'globe', '3d'].includes(view);
  go('map', [id], { ...query, era: own ? view : '', view: own || view === 'map' ? '' : view }, { replace: true });
}
/** The switch of a view that is neither the flat map nor the globe, in the corner of its box, as on the map. */
function viewSwitch(m, more, now, page) {
  placeViews(Object.assign(segmented([['map', tr('Map')], ['globe', tr('Globe')], ...more], now, (v) => showAs(m.id, v), tr('Show as')), { className: 'seg map-views' }), page.querySelector(':scope > .map-wrap') || page); // i18n-ignore
}

export function render(main, route) {
  if (Object.hasOwn(MOVED, route.args[0] || '')) {
    const [id, extra = {}] = MOVED[route.args[0]];
    const query = { ...route.query, ...extra, view: '3d' };
    go('map', [id], query, { replace: true, silent: true });
    route = { ...route, args: [id], query };
  }
  // the live earthquakes had a map of their own before they joined the earthquake map
  if (route.args[0] === 'quakes-now') {
    const p = route.query.p || 'day';
    go('map', ['earthquakes'], { p, ...globeQuery() }, { replace: true, silent: true });
    route = { ...route, args: ['earthquakes'], query: { p } };
  }
  // and so did the space station, now the first choice of the satellites
  if (route.args[0] === 'iss') {
    go('map', ['orbits'], { country: route.query.country || '', ...globeQuery() }, { replace: true, silent: true });
    route = { ...route, args: ['orbits'], query: { country: route.query.country } };
  }
  const special = Object.hasOwn(MAPS, route.args[0] || '') ? MAPS[route.args[0]] : null;
  // a map of the list that shows country data: one indicator (alias) or a choice of several (set)
  const countries = special && ['set', 'alias'].includes(special.kind) ? special : null;
  if (special && !countries) {
    setTitle(special.id === 'truesize' ? tr('True size of countries') : ['tool', 'live', 'planet', 'three'].includes(special.kind) ? special.label : tr('{label} map', { label: special.label }));
    const body = mapShell(main, { current: special.id, title: special.label, badge: [liveBadge(special), ncBadge(special.src)], layers: LAYERS });
    const page = h(`div.mapview.${special.id === 'truesize' ? 'ts' : 'ml'}`);
    body.appendChild(page);
    if (special.id === 'truesize') return truesize.render(page, route);
    // reached by its address while non-commercial data is hidden
    if (hiddenMap(special)) {
      page.appendChild(h('div.empty', h('p', tr('This map uses non-commercial data, which is hidden in your settings.'))));
      return undefined;
    }
    if (special.three && route.query.view === '3d') {
      const m = { ...special, lines: undefined, lineSrc: undefined, also: undefined, ...special.three, id: special.id, kind: 'three' };
      const stop = threeMap(page, route, m);
      viewSwitch(special, [['3d', '3D']], '3d', page);
      return stop;
    }
    // a map with more than one way to look at it (special.eras) takes the fields of the one chosen (?era=time)
    // (special.ways: the same, where it is not a map at all: those stand in the switch between map and globe)
    const era = (special.eras?.slice(1) || special.ways)?.find(([k]) => k === route.query.era)?.[0];
    const shown = era ? { ...special, ...special[era], era } : special;
    const stop = taleOf(special.id, era || '')?.(page, route, { ...shown, era: era || special.eras?.[0][0] }) || ({ tool: mapTool, live: liveMap, quakes: liveMap, paleo: paleoMap, history: historyMap, known: knownMap, sky: skyMap, planet: planetMap, three: threeMap, sea: seaMap, covid: covidMap }[special.kind] || layerMap)(page, route, shown);
    // the flat map and its globe get the third choice, once their switch is in place (this runs
    // after the task the map queued to place it)
    if (special.ways && era) viewSwitch(special, special.ways, era, page);
    else for (const [v, label] of special.ways || (special.three ? [['3d', '3D']] : [])) queueMicrotask(() => page.closest('.mx')?.querySelector('.map-views')?.append(h('button', { type: 'button', 'aria-pressed': 'false', dataset: { v }, onclick: () => showAs(special.id, v) }, label)));
    return stop;
  }
  const views = countries?.kind === 'set' ? countries.views : null;
  let layer = countries ? (views ? (views.some(([v]) => v === route.query.by) ? route.query.by : views[0][0]) : countries.alias)
    : route.args[0] && (DB.ind[route.args[0]] || LAYERS[route.args[0]]) ? route.args[0] : 'gdp_pc_ppp';
  let region = route.query.r || '';
  let year = route.query.y ? Number(route.query.y) : null;
  // two years side by side: ?y is the year of the first map, ?vs the year of the second (or "latest")
  let compare = !!route.query.vs;
  let yearB = compare && route.query.vs !== 'latest' ? Number(route.query.vs) : null;
  const vsQuery = () => (compare ? { y: year || '', vs: String(yearB ?? 'latest') } : {});
  // "the latest" (year null: each country's own latest figure) is written as the newest of those years
  const lastYear = () => Math.max(...DB.entities.map((e) => val(layer, e.id)?.y).filter(Number.isFinite));
  const yearText = (y) => String(y || lastYear());
  const ind0 = DB.ind[layer];
  const label = countries ? countries.label : ind0 ? ind0.label : LAYERS[layer].label;
  setTitle(route.args[0] ? tr('{label} map', { label }) : tr('Maps'));
  const legendEl = h('div.map-legend');
  const mapWrap = h('div.map-wrap');
  const datedEl = h('p.small.muted.ml-dated'); // which year the figures are from, when no year is chosen
  const sliderEl = h('div.mv-years');
  const by = () => (views && layer !== views[0][0] ? layer : '');
  const sync = () => go('map', [countries ? countries.id : layer], { by: by(), r: region, y: year || '', country: focus?.id || '', size: sized ? '1' : '', ...vsQuery(), ...globeQuery() }, { replace: true, silent: true });
  let focus = null, shown = null; // the picked country, and the values on the map

  const picker = indicatorPicker(layer, (id) => go('map', [id], { size: sized && countable(id) ? '1' : '', r: region, country: focus?.id || '', ...vsQuery(), ...globeQuery() }), {
    label: tr('Map layer'),
    filter: (i) => i.rank !== false,
    extra: Object.entries(LAYERS).map(([id, l]) => ({ id, label: l.label, words: id.slice(4) })),
  });

  const body = mapShell(main, { current: countries ? countries.id : layer, title: label, badge: ncBadge(layer), layers: LAYERS, fresh: !route.args[0] });
  const describe = (id) => DB.ind[id]?.desc || LAYERS[id]?.desc || tr('An everyday standard: what is usual in each country.');
  const descEl = h('p.ml-desc', (!views && countries?.desc) || describe(layer));
  // the switch to two years sits with the other choices of how the map is shown
  const both = h('button.btn.btn-sm.mv-vs', { type: 'button', hidden: true, 'aria-pressed': String(compare), title: tr('Show two years side by side'), onclick: () => twoYears(!compare) }, h('span', { html: icon('compare') }), h('span', tr('Two years')));
  // countries as large as their figure (?size=1), on the maps of figures that count something
  let sized = route.query.size === '1' && countable(layer) && !compare;
  const resize = h('button.btn.btn-sm.mv-vs.mv-size', { type: 'button', hidden: !countable(layer), 'aria-pressed': String(sized), title: tr('Size countries by the data'), onclick: () => bend(!sized) }, h('span', { html: icon('resize') }), h('span', tr('Resize')));
  const viewEl = h('div.mapview.mv',
    descEl,
    h('div.mv-controls',
      views ? segmented(views, layer, (v) => go('map', [countries.id], { by: v === views[0][0] ? '' : v, size: sized && countable(v) ? '1' : '', r: region, country: focus?.id || '', ...vsQuery(), ...globeQuery() }), tr('Which figure')) : null,
      countries ? null : h('div.mv-pick', picker),
      regionSelect(region, (v) => { region = v; sync(); paint(); zoomRegion(); }), both, resize),
    h('div.ml-timeline', sliderEl),
    mapWrap, legendEl, datedEl);
  body.appendChild(viewEl);

  const exportPathOf = () => `/maps/${countries ? countries.id : layer}${new URLSearchParams(Object.entries({ by: by(), size: sized ? '1' : '', r: region, y: year || '', vs: compare ? String(yearB ?? 'latest') : '', country: focus?.id || '' }).filter(([, v]) => v)).toString().replace(/^(?=.)/, '?')}`;
  const map = createMap(mapWrap, { globe: true, exportable: true, exportPath: exportPathOf, urlView: true, onSelect: (id) => focus.select(id) });

  // ── the second map, for two years side by side: it shows what the first one shows, moved and zoomed together ──
  let mapB = null, wrapB = null, following = false;
  const yearA = h('span.mv-side-y'), yearBEl = h('span.mv-side-y');
  const rowBreak = h('div.mv-break', { 'aria-hidden': 'true' }); // the two maps start a row of their own, under the choices
  mapWrap.appendChild(yearA);
  const follow = (from, to) => {
    if (following || !from || !to || from.isGlobe()) return;
    following = true;
    to.setView(from.getView());
    following = false;
  };
  function secondMap(on) {
    if (on && !mapB) {
      wrapB = h('div.map-wrap.mv-second', yearBEl);
      mapWrap.after(wrapB);
      mapWrap.before(rowBreak);
      // the same buttons as the first one: its link and its picture are those of both maps, which always show the same part of the world
      mapB = createMap(wrapB, { details: true, urlView: true, exportable: true, exportPath: () => exportPathOf(), onSelect: (id) => focus.select(id), onView: () => follow(mapB, map) });
      mapB.pair = () => map.pair();
      follow(map, mapB);
    } else if (!on && mapB) {
      wrapB.remove();
      rowBreak.remove();
      mapB = wrapB = null;
    }
    viewEl.classList.toggle('mv-two', on);
  }
  map.update({ onView: () => follow(map, mapB), onGlobe: (on) => { if (on && compare) twoYears(false); if (on && sized) bend(false); } });

  const sizes = resizer(map);
  /** Resizes the countries by the figures shown. */
  function bend(on) {
    sized = on;
    if (on && compare) twoYears(false);
    if (on && map.isGlobe()) map.showGlobe(false);
    resize.setAttribute('aria-pressed', String(on));
    sync();
    if (on) grow(); else sizes.off();
    paint();
  }
  let wanted = '';
  function grow() {
    const key = `${layer} ${year}`;
    if (sizes.on && key === wanted) return;
    wanted = key;
    const of = (id) => (year ? valueAt(layer, id, year) : val(layer, id))?.v, said = (id) => fmt(DB.ind[layer], of(id));
    sizes.show(of, said);
  }
  // the picture of the page holds both maps
  map.pair = () => (compare && mapB ? [{ svg: map.el.querySelector('.map-svg'), label: yearText(year) }, { svg: mapB.el.querySelector('.map-svg'), label: yearText(yearB) }] : null);
  function twoYears(on) {
    stop();
    if (on && sized) bend(false);
    compare = on;
    if (on) {
      if (map.isGlobe()) map.showGlobe(false);
      if (year == null || year === years[years.length - 1]) year = years[0];
      yearB = null;
    }
    setup();
    sync();
  }

  const zoomRegion = () => { if (sized) map.reset(); else toRegion(map, region); };

  // ── years: a slider over the years with enough data, plus "Latest" ──
  let years = [], scale = null, timer = 0;
  const stop = () => { clearInterval(timer); timer = 0; playBtn?.setAttribute('aria-pressed', 'false'); if (playBtn) playBtn.innerHTML = icon('play'); };
  let playBtn = null;
  function setup() {
    clear(sliderEl);
    const ind = DB.ind[layer];
    years = [];
    if (ind?.ts) {
      const count = {};
      for (const e of DB.entities) for (const [y, v] of series(layer, e.id) || []) if (v !== null) count[y] = (count[y] || 0) + 1;
      const enough = Math.max(25, 0.25 * Math.max(...Object.values(count), 0));
      years = Object.keys(count).map(Number).filter((y) => count[y] >= enough).sort((a, b) => a - b);
    }
    // one colour scale for every year, so the slider shows real change over time: its limits are those of the newest
    // figures, where most readers look, and the earlier years are drawn on them
    if (ind) {
      const pool = [];
      for (const e of DB.entities) { const p = val(layer, e.id); if (p) pool.push(p.v); }
      scale = classScale(pool, { log: ind.log || null, good: GOOD[layer] || null, signed: SIGNED.has(layer) });
    }
    // the newest year is the choice "latest" itself, so it is not listed a second time
    const earlier = years.length ? years.filter((y) => y < lastYear()) : years;
    if (years.length) { if (year >= lastYear()) year = null; if (yearB >= lastYear()) yearB = null; }
    years = earlier;
    // two years need an indicator with years to choose from; a year the indicator does not have becomes the nearest choice
    if (compare && !years.length) compare = false;
    if (compare) {
      if (year != null && !years.includes(year)) year = years[0];
      if (yearB != null && !years.includes(yearB)) yearB = null;
    }
    secondMap(compare);
    both.hidden = !years.length;
    both.setAttribute('aria-pressed', String(compare));
    if (compare) {
      const pick = (value, label, set) => h('select.select.mv-ysel', { 'aria-label': label, onchange: (e) => { set(e.target.value ? Number(e.target.value) : null); paint(); sync(); } },
        years.map((y) => h('option', { value: String(y), selected: y === value }, String(y))), h('option', { value: '', selected: value == null }, yearText(null)));
      sliderEl.append(pick(year, tr('Year of the first map'), (v) => { year = v; }), h('span.mv-vs-to', { 'aria-hidden': 'true' }, '→'), pick(yearB, tr('Year of the second map'), (v) => { yearB = v; }));
    } else if (years.length) {
      const n = years.length; // index n = latest
      const idx = () => (year == null ? n : Math.max(0, years.indexOf(year)));
      const label = yearOut('', yearText(year), [String(years[0]), yearText(null)]);
      const input = h('input.mv-range', { type: 'range', min: '0', max: String(n), step: '1', value: String(idx()), 'aria-label': tr('Year'),
        oninput: (e) => { const i = Number(e.target.value); year = i >= n ? null : years[i]; label.textContent = yearText(year); paint(); },
        onchange: () => { sync(); if (sized) grow(); } });
      playBtn = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', 'aria-label': tr('Play through the years'), 'aria-pressed': 'false', html: icon('play'), onclick: () => {
        if (timer) { stop(); return; }
        if (year == null) year = years[0];
        playBtn.setAttribute('aria-pressed', 'true'); playBtn.innerHTML = icon('pause');
        const step = () => { const i = year == null ? n : years.indexOf(year); input.value = String(i); label.textContent = yearText(year); paint(); if (i >= n) { stop(); sync(); if (sized) grow(); return; } year = years[i + 1] ?? null; };
        step();
        timer = setInterval(step, 450);
      } });
      sliderEl.append(playBtn, h('span.mv-y0', String(years[0])), input, h('span.mv-y1', yearText(null)), label);
    }
    paint();
  }

  function paint() {
    clear(legendEl);
    const dim = (id) => region && !inRegion(DB.byId[id], region);
    if (LAYERS[layer]) {
      const L = LAYERS[layer];
      const values = {};
      for (const e of DB.entities) { const v = L.get(DB.standards[e.id] || {}); if (v) values[e.id] = L.names?.[v] || v; }
      const counts = {};
      for (const [id, v] of Object.entries(values)) if (!dim(id)) counts[v] = (counts[v] || 0) + 1;
      const cats = Object.keys(counts).sort((x, y) => counts[y] - counts[x]);
      const color = Object.fromEntries(cats.map((c, i) => [c, L.colors?.[c] || CAT_COLORS[i % CAT_COLORS.length]]));
      map.update({ fill: (id) => (values[id] ? color[values[id]] : null), dim, tip: (id) => tipEl(id, values[id] ? L.labels?.[values[id]] || td(values[id]) : tr('No data')) });
      shown = { standard: values };
      focus?.refresh();
      legendEl.appendChild(h('div.legend', cats.map((c) => h('span', { html: `<i style="background:${color[c]}"></i>${esc(L.labels?.[c] || td(c))} <span class="muted">${counts[c]}</span>` })), h('span', { html: `<i class="hatch-sw"></i>${esc(tr('No data'))}` }),
        h('span.mv-meta', `${L.note ? `${L.note} ` : tr('Everyday standard · ')}${tr('{n} countries with data', { n: Object.keys(values).length })}`)));
      return;
    }
    const ind = DB.ind[layer];
    const valuesOf = (y) => {
      const out = {};
      for (const e of DB.entities) { const p = y ? valueAt(layer, e.id, y) : val(layer, e.id); if (p) out[e.id] = p; }
      return out;
    };
    const values = valuesOf(year);
    const valuesB = compare ? valuesOf(yearB) : null;
    // countries an indicator leaves out because they have none are a plain colour, not "No data"
    // the years the figures are from: each country has its own latest year, and the picture says which
    // (two maps say their years over each map)
    const ys = Object.values(values).map((v) => v.y).filter(Number.isFinite);
    if (ys.length && !year && !compare) {
      const count = {};
      for (const y of ys) count[y] = (count[y] || 0) + 1;
      const mode = Object.keys(count).sort((a, b) => count[b] - count[a])[0], lo = Math.min(...ys), hi = Math.max(...ys);
      mapWrap.dataset.dated = lo === hi ? tr('Data from {year}', { year: lo }) : tr('Data from {from} to {to}, mostly {mode}', { from: lo, to: hi, mode });
    } else delete mapWrap.dataset.dated;
    datedEl.textContent = mapWrap.dataset.dated || '';
    datedEl.hidden = !datedEl.textContent;
    const none = (id, of = values) => !!ind.none && !of[id] && !!DB.standards[id];
    const fillOf = (of) => (id) => (of[id] ? scale.color(of[id].v) : none(id, of) ? NONE : null);
    if (compare) {
      // the same tooltip on both maps: the two values and how much the figure changed
      const at = (of, y, id) => `${yearText(y)}: ${of[id] ? `${fmt(ind, of[id].v)}${y || of[id].y === lastYear() ? '' : ` (${of[id].y})`}` : none(id, of) ? ind.none : tr('No data')}`;
      const tip = (id) => {
        const change = values[id] && valuesB[id] ? diff(ind, values[id].v, valuesB[id].v) : null;
        return h('div', h('div.tt-title', { html: `${flagHTML(id)}<span>${esc(DB.byId[id].name)}</span>` }), h('div.tt-row', at(values, year, id)), h('div.tt-row', at(valuesB, yearB, id)),
          change ? h('div.tt-row', h('b', tr('Change: {change}', { change: change.text }))) : null);
      };
      yearA.textContent = yearText(year);
      yearBEl.textContent = yearText(yearB);
      map.update({ fill: fillOf(values), dim, tip });
      mapB.update({ fill: fillOf(valuesB), dim, tip });
    } else map.update({ fill: fillOf(values), dim, tip: (id) => tipEl(id, values[id] ? `${fmt(ind, values[id].v)} (${values[id].y})` : none(id) ? ind.none : tr('No data')) });
    // tick labels share one unit ("9.0% of generation"): print it once after the bar so they never collide
    // and "$1.65 billion" becomes "$1.65B" so five labels fit under a narrow bar
    const raw = scale.ticks.map(([, v]) => fmt(ind, v, { short: true }).replace(/ (million|billion|trillion)\b/, (_, w) => w[0].toUpperCase()));
    const m = raw[0]?.match(/^[^\s]*\d\S*(\s.+)$/);
    const unit = m && raw.every((t) => t.endsWith(m[1])) ? m[1].trim() : '';
    const short = unit ? raw.map((t) => t.slice(0, -m[1].length)) : raw;
    // "50.0" beside "57.0" says no more than 50 beside 57
    const labels = short.map((t) => t.replace(/(\d)[.,]0{1,2}(?!\d)/, '$1'));
    const good = GOOD[layer];
    shown = { ind, values, valuesB };
    focus?.refresh();
    legendEl.appendChild(h('div.mv-legend',
      good ? h('span.mv-end', good === 'high' ? tr('Worse') : tr('Better')) : null,
      h('div.mv-bar-wrap.mv-classes',
        h('div.mv-bar', { style: { background: scale.gradient } }),
        roomy(h('div.mv-ticks', scale.ticks.map(([x], i) => h('span', { style: { left: `${x * 100}%` } }, labels[i]))))),
      good ? h('span.mv-end', good === 'high' ? tr('Better') : tr('Worse')) : null,
      unit ? h('span.mv-unit', unit) : null,
      ind.none ? h('span.mv-nodata', h('i.ml-sw', { style: { background: NONE } }), ind.none) : h('span.mv-nodata', { html: `<i class="hatch-sw"></i>${esc(tr('No data'))}` }),
      // the layer name is already the page title; count and source sit with the legend
      sized ? h('span.mv-sized', tr('Size: {text}', { text: ind.label })) : null,
      h('span.mv-meta', infoButton(ind, undefined, undefined, { up: true }), compare
        ? tr('{a} countries with data for {ya} and {b} for {yb} · Source: {source}', { a: Object.keys(values).length, ya: yearText(year), b: Object.keys(valuesB).length, yb: yearText(yearB), source: DB.sources[ind.src]?.name || ind.src })
        : tr('{countries} countries with data{year} · Source: {source}', { countries: Object.keys(values).length, year: year ? tr(' in {year}', { year }) : '', source: DB.sources[ind.src]?.name || ind.src }))));
  }
  const tipEl = (id, line) => h('div', h('div.tt-title', { html: `${flagHTML(id)}<span>${esc(DB.byId[id].name)}</span>` }), h('div.tt-row', h('b', line)));
  setup();
  if (region) zoomRegion();
  if (sized) grow();
  focus = countryFocus(mapWrap, map, summary, route.query.country);
  return stop;

  /** What this layer says about a country. */
  function summary(id) {
    if (shown.standard) {
      const v = shown.standard[id];
      if (!v) return { rows: [[tr('Here'), tr('No data')]] };
      const same = Object.values(shown.standard).filter((x) => x === v).length - 1;
      return { rows: [[tr('Here'), v], [tr('The same in'), trn(same, '{n} other country', '{n} other countries')]] };
    }
    const { ind, values, valuesB } = shown;
    const p = values[id];
    if (valuesB) {
      // two years: the value of each and the change between them
      const b = valuesB[id], line = (x, y) => (x ? `${fmt(ind, x.v)}${y ? '' : ` (${x.y})`}` : tr('No data'));
      const change = p && b ? diff(ind, p.v, b.v) : null;
      return { rows: [[yearText(year), line(p, year)], [yearText(yearB), line(b, yearB)], change ? [tr('Change'), change.text] : null], note: ind.note || null };
    }
    const all = Object.values(values).map((x) => x.v).sort((a, b) => a - b);
    const median = all.length ? (all[(all.length - 1) >> 1] + all[all.length >> 1]) / 2 : null;
    if (!p && ind.none) return { rows: [[tr('Here'), ind.none], [tr('Countries with some'), String(all.length)]], note: ind.note || null };
    if (!p) return { rows: [[tr('Value'), year ? tr('No data for {year}', { year }) : tr('No data')], median === null ? null : [tr('World median'), fmt(ind, median)]] };
    return {
      rows: [[tr('Value'), fmt(ind, p.v)], [tr('Year'), String(p.y)], [tr('Rank'), tr('{rank} of {total}, highest first', { rank: all.filter((v) => v > p.v).length + 1, total: all.length })], [ind.none ? tr('Median of those with some') : tr('World median'), fmt(ind, median)]],
      note: ind.note || null,
    };
  }
}
