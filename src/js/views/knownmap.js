// /map/knownworld: the land that was on record in any year, coloured by when it entered the records of
// Europe, of the Islamic world or of China: of the first of the three, or of one of them alone.
//   ?y=1492 (negative years are BCE)   ?of=europe, ?of=islam, ?of=china
import { mapData, DB } from '../data.js';
import { h, icon, clear, flagHTML, esc, yearOut, segmented } from '../ui.js';
import { createMap } from '../map.js';
import { setQuery } from '../router.js';
import { loadLayer, pictureURL } from '../maplayers.js';
import { number } from '../format.js';
import { metaLine, descLine, layerTip } from './layermap.js';
import { jumpSelect } from './livekit.js';
import { stage } from '../moving/stage.js';
import { glField } from '../moving/glfield.js';
import { closest, yearText } from '../engine/history.js';
import { tr, regionName } from '../i18n.js';

const VIEWS = { all: tr('All three'), europe: tr('Europe'), islam: tr('Islamic world'), china: '' }; // China goes by its name as a country
// the first year of each class, and its colour
const AGES = [[-9999, '#f6d365'], [1, '#f2ab4c'], [1000, '#ea7f4a'], [1400, '#e0566a'], [1500, '#c4479b'], [1600, '#9354c9'], [1700, '#5f74e0'], [1800, '#3f9fd8'], [1900, '#45c7b4']];
const viewName = (v) => VIEWS[v] || DB.byId.CN.name;
const JUMPS = [-300, 150, 800, 1154, 1400, 1492, 1522, 1602, 1700, 1770, 1850, 1900];
const LAND = '#232b37'; // on no record yet
const SHARP = 1.5; // the picture is drawn finer than the data, so that the coast is that of the map
const NORTH = 80, SOUTH = -56; // the edges of the picture
const ageOf = (y) => AGES.findLastIndex(([from]) => y >= from);
const bytes = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const packed = ([r, g, b]) => (0xff000000 | (b << 16) | (g << 8) | r) >>> 0; // as the canvas keeps them, last to first

const REGION = new Intl.DisplayNames(['en'], { type: 'region' });
/** Islands and lands without a page of their own, such as the Falklands, still have a name. */
const nameOf = (id) => DB.byId[id]?.name || regionName(id, REGION.of(id));

export function knownMap(page, route, m) {
  const md = mapData(), W = md.width, H = md.height;
  let view = Object.hasOwn(VIEWS, route.query.of || '') ? route.query.of : 'all';
  let year = Number(route.query.y) || 1400;
  let data = null, years = [year], index = 0, gone = false, timer = 0, shown = '', drawing = false, again = false;
  const cells = {}; // view → the number of the record of each pixel

  const label = yearOut('.hist-year', '', [-500, 1400].map(yearText));
  const range = h('input.mv-range', { type: 'range', min: '0', max: '0', step: '1', value: '0', 'aria-label': tr('Year'), oninput: () => { stop(); index = Number(range.value); show(years[index], true); }, onchange: () => save() });
  const playBtn = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', 'aria-label': tr('Play through the years'), 'aria-pressed': 'false', html: icon('play'), onclick: () => (timer ? (stop(), save()) : play()) });
  const typed = h('input.input.hist-type', { type: 'number', placeholder: tr('Year'), 'aria-label': tr('Go to a year; negative for BCE'), title: tr('Negative numbers are years BCE'), onchange: () => { const y = Math.round(Number(typed.value)); if (y) goTo(y); } });
  const jumps = h('span.km-jumps');
  const box = h('div.map-wrap.map-layer.map-known');
  const status = h('p.ml-state', { role: 'status' }, tr('Loading the data…'));
  const legend = h('div.ml-legend');
  const after = h('div');
  page.append(descLine(m),
    h('div.ml-controls', segmented(Object.keys(VIEWS).map((v) => [v, viewName(v)]), view, (v) => { stop(); view = v; setQuery({ of: v === 'all' ? '' : v }); setUp(); save(); }, tr('Whose records')), typed, jumps),
    h('div.ml-timeline', h('div.mv-years.ml-months', playBtn, range, label)),
    box, status, legend, metaLine(m), after);

  const events = () => data.views[view].events; // [year, who, countries, % of the land on record from then on, source, name in it, region when all are shown]
  const map = createMap(box, { globe: true, exportable: true, details: false, fill: () => LAND,
    overlay: () => `<image class="known-field" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>`,
    probe: (x, y) => {
      const id = map.countryAt(x, y), grid = cells[view];
      if (!id || !grid || x < 0 || y < 0 || x >= W || y >= H) return null;
      const at = Math.floor((y / H) * data.h) * data.w + Math.floor((x / W) * data.w), e = events()[grid[at] - 1];
      const known = e && e[0] <= year;
      return layerTip({ id, lines: [known ? tr('On record since {year}', { year: yearText(e[0]) }) : tr('Not on record yet'), known ? e[1] : e ? tr('First record: {year}', { year: `${yearText(e[0])}, ${e[1]}` }) : null, ...(view === 'all' && known ? each(at) : [])] });
    },
  });
  const field = box.querySelector('.known-field');

  /** With the three together, the year of each; their pictures are asked for the first time someone points at the map. */
  function each(at) {
    return data.regions.map((v) => {
      if (!cells[v]) { fetchCells(v).catch(() => {}); return null; }
      const e = data.views[v].events[cells[v][at] - 1];
      return `${viewName(v)}: ${e && e[0] <= year ? yearText(e[0]) : tr('Not on record yet')}`; // i18n-ignore
    });
  }
  const asked = {};
  const fetchCells = (v) => (asked[v] ??= read(v).then((grid) => { cells[v] = grid; }).catch((e) => { delete asked[v]; throw e; }));

  /** The numbers of the records in the picture of a view. */
  function read(v) {
    return new Promise((ok, fail) => {
      const i = new Image();
      i.onload = () => {
        const c = document.createElement('canvas');
        c.width = data.w; c.height = data.h;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(i, 0, 0);
        const px = ctx.getImageData(0, 0, data.w, data.h).data, out = new Uint16Array(data.w * data.h);
        for (let k = 0; k < out.length; k++) out[k] = px[k * 4] | (px[k * 4 + 1] << 8);
        ok(out);
      };
      i.onerror = fail;
      i.src = pictureURL('known', v);
    });
  }

  // ── the picture of a year: each pixel in the colour of its record, cut at the coast ──
  let small = null, large = null, coast = null;
  function canvases() {
    const make = (w, tall) => { const c = document.createElement('canvas'); c.width = w; c.height = tall; return c; };
    small = make(data.w, data.h);
    large = make(Math.round(data.w * SHARP), Math.round(data.h * SHARP));
    coast = make(large.width, large.height);
    const ctx = coast.getContext('2d');
    ctx.scale(large.width / W / md.res, large.height / H / md.res);
    for (const s of [...Object.values(md.shapes), ...md.background]) if (s.d) ctx.fill(new Path2D(s.d), 'evenodd');
  }
  /** The colour of each record in the year shown, as four bytes each. */
  function palette() {
    const list = events(), before = years[index - 1] ?? -9999;
    const colours = new Uint32Array(65536).fill(packed(bytes(LAND)));
    colours[0] = 0;
    list.forEach(([y], i) => {
      if (y > year) return;
      const c = bytes(AGES[ageOf(y)][1]);
      colours[i + 1] = packed(y > before ? c.map((v) => Math.round(v * 0.35 + 255 * 0.65)) : c); // what this year adds stands out
    });
    return colours;
  }

  // ── while the years run, the graphics card colours the land: the picture is made once they rest ──
  let gpu, layer = null, quick = false, loaded = '', rest = 0;
  function run() {
    if (gpu === undefined) {
      const y = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
      gpu = glField({ w: 1, h: 1, layers: [null, null], dryLand: true, shade: `
        vec2 cells = vec2(${data.w}., ${data.h}.);
        vec2 at = vec2(ll.x / 360. + .5, (${y(NORTH).toFixed(6)} - log(tan(PI / 4. + radians(ll.y) / 2.))) / ${(y(NORTH) - y(SOUTH)).toFixed(6)}) * cells - .5;
        vec4 none = texelFetch(g1, ivec2(255, 255), 0), sum = vec4(0.);
        if (at.y < -.5 || at.y > cells.y) return none;
        ivec2 i = ivec2(floor(at)); vec2 f = at - floor(at);
        for (int n = 0; n < 4; n++) {
          ivec2 d = ivec2(n & 1, n >> 1);
          vec4 r = texelFetch(g0, ivec2((i.x + d.x + int(cells.x)) % int(cells.x), clamp(i.y + d.y, 0, int(cells.y) - 1)), 0);
          vec4 c = texelFetch(g1, ivec2(int(r.r * 255. + .5), int(r.g * 255. + .5)), 0);
          sum += c * (d.x == 1 ? f.x : 1. - f.x) * (d.y == 1 ? f.y : 1. - f.y);
        }
        return vec4(sum.a > 0. ? sum.rgb / sum.a : none.rgb, 1.);` });
      if (gpu) layer = stage(map, { rate: 60, draw(ctx, lens) {
        if (!quick) return;
        gpu.fill(ctx, lens);
      } });
    }
    if (!gpu) return false;
    if (loaded !== view) { loaded = view; gpu.bytes(0, new Uint8Array(cells[view].buffer), data.w, data.h, 2); }
    gpu.bytes(1, new Uint8Array(palette().buffer), 256, 256, 4);
    quick = true;
    layer.redraw();
    clearTimeout(rest);
    rest = setTimeout(paint, 350);
    return true;
  }
  /** The picture is in: the quick one gives way to it. */
  function settle() {
    if (!quick) return;
    clearTimeout(rest);
    rest = setTimeout(() => { quick = false; layer.redraw(); }, 400);
  }
  function paint() {
    if (!cells[view]) return;
    if (drawing) { again = true; return; }
    drawing = true;
    const colours = palette(), of = `${view} ${year}`;
    const a = small.getContext('2d'), image = a.createImageData(data.w, data.h), px = new Uint32Array(image.data.buffer), grid = cells[view];
    for (let i = 0; i < px.length; i++) px[i] = colours[grid[i]];
    a.putImageData(image, 0, 0);
    const b = large.getContext('2d');
    b.globalCompositeOperation = 'copy';
    b.drawImage(small, 0, 0, large.width, large.height);
    b.globalCompositeOperation = 'destination-in';
    b.drawImage(coast, 0, 0);
    large.toBlob((blob) => {
      drawing = false;
      if (gone || !blob) return;
      const old = shown;
      shown = URL.createObjectURL(blob);
      field.setAttribute('href', shown);
      if (old) setTimeout(() => URL.revokeObjectURL(old), 3000);
      if (again) { again = false; paint(); } else if (of === `${view} ${year}`) settle();
    }, 'image/webp', 0.95);
  }

  /** A book opens where it names the traveller, as it spells the name. */
  function sourceLink(key, find) {
    const [name, title, url] = data.sources[key];
    return h('a', { href: url + (find && new URL(url).host === 'archive.org' ? `?q=${encodeURIComponent(find)}` : ''), title, target: '_blank', rel: 'noopener' }, name);
  }
  const lands = (ids, most = 99) => {
    const names = ids.map(nameOf);
    return names.slice(0, most).join(', ') + (names.length > most ? '…' : '');
  };
  function show(y, moving = false) {
    year = y;
    range.value = String(index);
    label.textContent = yearText(y);
    range.setAttribute('aria-valuetext', label.textContent);
    if (!data) return;
    const past = events().filter(([v]) => v <= y), share = past.length ? past.at(-1)[3] : 0;
    const fresh = events().filter(([v, , ids]) => v === y && ids.length);
    status.replaceChildren(tr('{p}% of the land was on record in {year}.', { p: number(share, share < 10 ? 1 : 0), year: yearText(y) }).replace(/\.\.$/, '.'),
      ...fresh.slice(0, 3).map(([, who, ids]) => h('span.km-new', h('b', `${who}:`), ` ${lands(ids, 6)}`)));
    if (!moving || !cells[view] || !run()) paint();
  }
  /** The slider, the legend and the table of the records of a view. */
  function setUp() {
    const list = events(), first = list[0][0], last = list.at(-1)[0];
    years = [...new Set([...list.map(([y]) => y), ...Array.from({ length: 25 }, (_, i) => (i - 5) * 100).filter((y) => y && y > first && y < last)])].sort((a, b) => a - b);
    range.max = String(years.length - 1);
    typed.min = String(first); typed.max = String(last);
    jumps.replaceChildren(jumpSelect(tr('Jump to…'), JUMPS.filter((y) => y >= first && y <= last).map((y) => [y, yearText(y)]), goTo));
    clear(legend);
    AGES.forEach(([from, color], i) => {
      const to = AGES[i + 1]?.[0];
      if (!list.some(([y]) => ageOf(y) === i)) return;
      legend.append(h('span.ml-keytext', h('i.ml-sw', { style: { background: color, width: '12px', height: '12px' } }), i ? `${from}–${to ? to - 1 : 1951}` : tr('Before {year}', { year: yearText(1) })));
    });
    legend.append(h('span.ml-keytext', h('i.ml-sw', { style: { background: LAND, width: '12px', height: '12px' } }), tr('Not on record yet')));
    clear(after);
    after.append(h('section.ml-top.known-table', h('h2', tr('Every record')), h('div.table-wrap', h('table.data',
      h('thead', h('tr', h('th', tr('Year')), h('th', tr('Traveller, book or map')), view === 'all' ? h('th', tr('Whose records')) : null, h('th', tr('New land, in today’s countries')), h('th.v', tr('Land on record')), h('th', tr('Source')), h('th', { 'aria-label': tr('Map') }))),
      h('tbody', list.filter(([, , ids]) => ids.length).map(([y, who, ids, share, src, find, of]) => h('tr', h('td', yearText(y)), h('td', who), view === 'all' ? h('td', viewName(data.regions[of])) : null,
        h('td', { html: ids.slice(0, 8).map((id) => `<span class="km-land">${DB.byId[id] ? `${flagHTML(id)} ` : ''}${esc(nameOf(id))}</span>`).join(' ') + (ids.length > 8 ? ' …' : '') }),
        h('td.v', `${number(share, share < 10 ? 1 : 0)}%`), h('td.km-src', sourceLink(src, find)),
        h('td.v', h('button.btn.btn-sm', { type: 'button', onclick: () => { goTo(y); box.scrollIntoView({ block: 'nearest' }); } }, tr('Show')))))))))); // i18n-ignore
    index = closest(years, year);
    const at = Math.max(first, Math.min(last, year));
    show(at);
    if (!cells[view]) {
      const v = view;
      fetchCells(v).then(() => { if (!gone && v === view) paint(); }).catch(failed);
    }
  }
  const failed = () => { if (!gone) status.textContent = tr('This map could not be loaded. Check the connection and open it again.'); };
  function goTo(y) {
    stop();
    if (!data) return;
    const at = Math.max(years[0], Math.min(years.at(-1), y));
    index = closest(years, at);
    show(at);
    save();
  }
  const save = () => setQuery({ y: String(year) });
  function stop() { clearTimeout(timer); timer = 0; playBtn.setAttribute('aria-pressed', 'false'); playBtn.innerHTML = icon('play'); }
  function play() {
    if (!data) return;
    playBtn.setAttribute('aria-pressed', 'true');
    playBtn.innerHTML = icon('pause');
    if (index >= years.length - 1) index = -1;
    const next = () => {
      if (gone) return;
      index += 1;
      show(years[index], true);
      if (index >= years.length - 1) { stop(); save(); return; }
      timer = setTimeout(next, 280);
    };
    timer = setTimeout(next, 10);
  }

  show(year);
  loadLayer(m.id).then((d) => { if (gone) return; data = d; canvases(); setUp(); }).catch(failed);
  return () => { gone = true; stop(); clearTimeout(rest); layer?.stop(); gpu?.stop(); if (shown) URL.revokeObjectURL(shown); };
}
