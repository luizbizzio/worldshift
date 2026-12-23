// The sea level map (/map/sealevel?l=66): choose how high the sea stands and see the land go under.
// Its pictures hold, for every square, the step at which water from the ocean reaches it
// (scripts/python/build_sea.py); they are coloured here, in the browser, for the level chosen. The
// water is see-through unless asked blue (?water=blue): only the land that is left is drawn, borders and all.
import { DB, mapData } from '../data.js';
import { h, clear, icon, flag, segmented, yearOut } from '../ui.js';
import { createMap } from '../map.js';
import { setQuery } from '../router.js';
import { loadLayer, pictureURL, rasterOf, assetURL, loadTables } from '../maplayers.js';
import { tileLayer } from './tiles.js';
import { countryFocus } from './countrycard.js';
import { layerTip, metaLine } from './layermap.js';
import { number } from '../format.js';
import { tr, trn } from '../i18n.js';

// land by the step that covers it: low ground green, high ground brown, then grey and white
const LAND = [[1, '#5f8a62'], [6, '#7d9a5c'], [13, '#98985a'], [17, '#a58a5c'], [20, '#977058'], [24, '#8e8079'], [28, '#dfe3e8']];
const FLOODED = '#2f8fd8', LAKE = '#1d4a70';
const GONE = 99.5; // per cent of a country's land from which it counts as under water

const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
/** The colour of land that goes under at step k, between the stops of LAND. */
function landColor(k) {
  const i = LAND.findIndex(([at]) => at >= k);
  if (i <= 0) return rgb(LAND[0][1]);
  const [a, ca] = LAND[i - 1], [b, cb] = LAND[i];
  return mix(rgb(ca), rgb(cb), (k - a) / (b - a));
}
const pixel = ([r, g, b]) => (255 << 24) | (b << 16) | (g << 8) | r; // little-endian RGBA

export function seaMap(page, route, m) {
  const md = mapData(), W = md.width, H = md.height;
  const R = rasterOf(m);
  const N = R.levels.length;
  const LEVELS = [0, ...R.levels]; // 0: today
  const metres = (v) => (v ? `+${number(v)} m` : 'today');
  const asked = Number(route.query.l);
  let at = Math.max(0, LEVELS.indexOf(LEVELS.reduce((best, v) => (Math.abs(v - asked) < Math.abs(best - asked) ? v : best), 0)));
  let clearWater = route.query.water !== 'blue';
  let gone = false, timer = 0, painting = false, wanted = false;
  // the borders, drawn into the pictures when the water is see-through, so that they end with the land
  const borders = new Path2D(Object.values(md.shapes).map((s) => s.d).join(''));
  const shade = () => `${at}${clearWater ? 'c' : ''}`;

  /** The colours for a level: one for each code of the pictures (0 … N, and the lakes above 100);
   *  0 leaves a pixel empty, which see-through water does. */
  function palette(step, bare) {
    const land = new Uint32Array(N + 1), lake = new Uint32Array(N + 1);
    for (let k = 1; k <= N; k++) {
      land[k] = k > step ? pixel(landColor(k)) : bare ? 0 : pixel(rgb(FLOODED));
      lake[k] = bare ? 0 : pixel(rgb(LAKE)); // water today stays the colour of water
    }
    return [land, lake];
  }
  /** The pixels of a picture of codes. */
  async function pixelsOf(url) {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, c.width, c.height);
  }
  /** A coloured copy of a picture of codes, as a local address. `where` is the part of the map it
   *  covers ([x, y, width, height] in map units). */
  function painted(data, step, bare, where) {
    const [land, lake] = palette(step, bare);
    const c = document.createElement('canvas');
    c.width = data.width; c.height = data.height;
    const ctx = c.getContext('2d');
    const out = ctx.createImageData(data.width, data.height);
    const px = new Uint32Array(out.data.buffer), src = data.data;
    for (let i = 0, j = 0; i < px.length; i++, j += 4) {
      if (src[j + 3] < 128) continue;
      const k = Math.min(N, Math.round(src[j] / 8));
      px[i] = src[j + 1] > 100 ? lake[k] : land[k];
    }
    ctx.putImageData(out, 0, 0);
    if (bare) {
      const [x, y, w, hh] = where, sx = data.width / w, sy = data.height / hh, res = md.res || 1;
      ctx.globalCompositeOperation = 'source-atop'; // on the land that is left, nowhere else
      ctx.setTransform(sx / res, 0, 0, sy / res, -x * sx, -y * sy);
      ctx.lineWidth = res / sx;
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.stroke(borders);
    }
    return new Promise((ok) => c.toBlob((b) => ok(URL.createObjectURL(b))));
  }

  const box = h('div.map-wrap.map-layer.map-picture.map-sea');
  const note = h('p.ml-state', { role: 'status' }, tr('Loading the picture…'));
  const after = h('div');
  const presets = [[0, tr('Today')], [1, '+1 m'], [5, '+5 m'], [66, tr('All ice melted')]];
  const water = segmented([['clear', tr('See-through water')], ['blue', tr('Blue water')]], clearWater ? 'clear' : 'blue', (v) => {
    clearWater = v === 'clear';
    setQuery({ water: clearWater ? '' : 'blue' });
    look();
  }, tr('How water looks'));
  const quick = segmented(presets.map(([v, label]) => [v, label]), LEVELS[at], (v) => { halt(); set(LEVELS.indexOf(v), true); }, tr('Sea level'));
  const label = yearOut('');
  const range = h('input.mv-range', { type: 'range', min: '0', max: String(N), step: '1', value: String(at), 'aria-label': tr('Sea level above today'),
    oninput: () => { halt(); set(Number(range.value)); }, onchange: () => save() });
  const play = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', 'aria-label': tr('Let the sea rise'), 'aria-pressed': 'false', html: icon('play'), onclick: () => {
    if (timer) { halt(); save(); return; }
    play.setAttribute('aria-pressed', 'true');
    play.innerHTML = icon('pause');
    if (at >= N) set(0);
    const tick = () => { if (gone) return; set(at + 1); if (at >= N) { halt(); save(); } else timer = setTimeout(tick, 900); };
    timer = setTimeout(tick, 300);
  } });
  function halt() { clearTimeout(timer); timer = 0; play.setAttribute('aria-pressed', 'false'); play.innerHTML = icon('play'); }
  const save = () => setQuery({ l: at ? LEVELS[at] : '' });
  const key = h('div.ml-zones.sea-key',
    h('span.sea-wet', h('i.ml-sw', { style: { background: FLOODED } }), tr('Land under water')),
    h('span', h('i.ml-sw', { style: { background: LAND[0][1] } }), tr('Low land')),
    h('span', h('i.ml-sw', { style: { background: LAND[3][1] } }), tr('Higher land')),
    h('span.sea-wet', h('i.ml-sw', { style: { background: LAKE } }), tr('Lakes and inland seas')),
    h('span', h('i.ml-sw.sea-gone-sw'), tr('Country wholly under water')));
  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', water, quick),
    h('div.ml-timeline', h('div.mv-years.ml-months', play, h('span.mv-y0', tr('Today')), range, h('span.mv-y1.sea-top', `+${number(LEVELS[N])} m`), label)),
    box, note, key, metaLine(m), after);

  let focus = null, sharp = null, base = null; // base: the codes of the world picture
  const map = createMap(box, { globe: true, exportable: true,
    onSelect: (id) => focus.select(id),
    onView: () => sharp?.refresh(),
    fill: () => 'transparent',
    under: () => `<image x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>`,
    overlay: () => '<path class="sea-gone"/>',
    probe: (x, y, id) => layerTip({ id, lines: said(x, y) }),
  });
  const img = box.querySelector('image');

  function said(x, y) {
    if (!base || x < 0 || y < 0 || x >= W || y >= H) return [];
    const i = (Math.floor((y / H) * base.height) * base.width + Math.floor((x / W) * base.width)) * 4;
    if (base.data[i + 3] < 128) return [tr('Sea today')];
    const k = Math.min(N, Math.round(base.data[i] / 8)), level = R.levels[k - 1];
    const water = base.data[i + 1] > 100 ? tr('Lake or inland sea today') : null;
    return k <= at ? [tr('Under the sea at {at}', { at: metres(LEVELS[at]) }), tr('The ocean reaches here from +{level} m', { level: number(level) })] : [water || tr('Dry land'), tr('The ocean reaches here at about +{level} m', { level: number(level) })];
  }

  // sharper tiles as the map is enlarged, coloured like the world picture
  const tiles = new Map(); // address → pixels
  let index = null, shownAt = null;
  function sharpen() {
    if (!index || !sharp || shownAt === shade()) return;
    shownAt = shade();
    const step = at, bare = clearWater;
    const held = Object.fromEntries(Object.entries(index).map(([z, ids]) => [z, new Set(ids)]));
    const u = (z, r, c) => (held[z]?.has(c * 2 ** z + r) ? assetURL(`sharp/sealevel/${z}/${c}-${r}.webp`) : '');
    u.load = async (src) => {
      if (!src) return '';
      if (!tiles.has(src)) {
        if (tiles.size > 24) tiles.delete(tiles.keys().next().value);
        tiles.set(src, await pixelsOf(src));
      }
      const [, z, c, r] = /sealevel\/(\d+)\/(\d+)-(\d+)\.webp/.exec(src).map(Number);
      // where the tile lies on the map (as tiles.js places it)
      const s = W / 2 ** z, R2 = W / (2 * Math.PI), off = W / 2 - R2 * Math.log(Math.tan(Math.PI / 4 + (md.latN * Math.PI) / 360));
      return painted(tiles.get(src), step, bare, [c * s, r * s - off, s, s]);
    };
    sharp.show(u, Math.max(...Object.keys(held).map(Number)));
  }
  loadLayer('sharp').then((all) => {
    if (gone || !all.sealevel) return;
    index = all.sealevel;
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', 'sharp-tiles');
    img.classList.add('coarse');
    img.after(g);
    const svg = box.querySelector('.map-svg');
    sharp = tileLayer(svg, g, { from: Math.min(...Object.keys(index).map(Number)), size: 1024, over: 5400, onSharp: (on) => svg.classList.toggle('sharp-ready', on) });
    shownAt = null;
    sharpen();
  }).catch(() => {});

  const worlds = new Map(); // step → address of the coloured world picture
  /** Colours the world picture for the level chosen; while one is being made, only the last asked
   *  for waits. */
  async function paint() {
    if (!base) return;
    if (painting) { wanted = true; return; }
    painting = true;
    const step = at, bare = clearWater, made = shade();
    if (!worlds.has(made)) worlds.set(made, await painted(base, step, bare, [0, 0, W, H]));
    painting = false;
    if (gone) return;
    img.setAttribute('href', worlds.get(made));
    note.textContent = '';
    if (wanted) { wanted = false; paint(); } else sharpen();
  }
  pixelsOf(pictureURL('sealevel')).then((data) => { if (gone) return; base = data; paint(); })
    .catch(() => { note.textContent = tr('This picture could not be loaded. Check the connection and open the map again.'); });

  const shareAt = (id, step) => (step ? R.countries[id]?.[step - 1] ?? 0 : 0);
  const percentText = (v) => (v >= GONE ? tr('all of it') : v && v < 0.1 ? tr('under 0.1%') : `${number(v, v < 10 ? 1 : 0)}%`);
  const first = (id, test) => { const i = R.countries[id].findIndex(test); return i < 0 ? tr('not in this range') : `+${number(R.levels[i])} m`; };
  function summary(id) {
    if (!R.countries) return null;
    if (!R.countries[id]) return { note: tr('Too small for this map: its land cannot be told apart from the sea.') };
    return {
      rows: [[at ? tr('Land under the sea at {at}', { at: metres(LEVELS[at]) }) : tr('Land under the sea today'), at ? percentText(shareAt(id, at)) : tr('None counted')],
        [tr('Half of its land goes under at'), first(id, (v) => v >= 50)], [tr('All of it is gone at'), first(id, (v) => v >= GONE)],
        [tr('Land lost with all ice melted (+66 m)'), percentText(shareAt(id, LEVELS.indexOf(66)))]],
      note: tr('Share of the country’s land on a grid of about 900 m, with no dikes or sea walls: places that are defended, like much of the Netherlands, count as lost.'),
    };
  }
  /** The countries that lose the most, and those that are gone, at the level shown. */
  function table() {
    clear(after);
    if (!at) { after.append(h('section.ml-top', h('p.muted', tr('Move the slider, or press play, to let the sea rise.')))); return; }
    if (!R.countries) return;
    const all = Object.keys(R.countries).filter((id) => DB.byId[id]).map((id) => [id, shareAt(id, at)]).filter(([, v]) => v > 0.05);
    const under = all.filter(([, v]) => v >= GONE);
    const most = all.filter(([, v]) => v < GONE).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const chip = (id) => h('button.chip', { type: 'button', onclick: () => { focus.select(id); box.scrollIntoView({ block: 'nearest' }); } }, flag(id, 'sm'), h('span', DB.byId[id].name));
    after.append(h('section.ml-top',
      h('h2', under.length ? tr('{countries} wholly under water at {level}', { countries: trn(under.length, '{n} country or territory', '{n} countries and territories'), level: metres(LEVELS[at]) }) : tr('Nothing wholly under water yet at {level}', { level: metres(LEVELS[at]) })),
      under.length ? h('div.chips', under.slice(0, 60).map(([id]) => chip(id)), under.length > 60 ? h('span.muted', tr('and {under} more', { under: number(under.length - 60) })) : null) : null,
      most.length ? [h('h2', tr('Losing the most land at {at}', { at: metres(LEVELS[at]) })), h('div.table-wrap', h('table.data',
        h('thead', h('tr', h('th', '#'), h('th', tr('Land under water')), h('th', tr('Country')), h('th', { 'aria-label': tr('Map') }))),
        h('tbody', most.map(([id, v], i) => h('tr', h('td.muted', String(i + 1)), h('td', h('b', percentText(v))), h('td', DB.byId[id].name),
          h('td.v', h('button.btn.btn-sm', { type: 'button', onclick: () => { focus.select(id); box.scrollIntoView({ block: 'nearest' }); } }, tr('Show'))))))))] : null));
    const outlines = under.map(([id]) => md.shapes[id]?.d || '').join('');
    const mark = box.querySelector('.sea-gone');
    mark.setAttribute('d', outlines);
    mark.setAttribute('transform', `scale(${1 / (md.res || 1)})`);
  }

  /** The water blue or see-through. */
  function look() {
    box.classList.toggle('sea-clear', clearWater);
    for (const el of key.querySelectorAll('.sea-wet')) el.hidden = clearWater;
    paint();
  }
  function set(step, keep) {
    at = Math.max(0, Math.min(N, step));
    range.value = String(at);
    label.textContent = LEVELS[at] ? `+${number(LEVELS[at])} m` : tr('Today');
    for (const b of quick.children) b.setAttribute('aria-pressed', String(Number(b.dataset.v) === LEVELS[at]));
    box.querySelector('.sea-gone')?.setAttribute('d', '');
    paint();
    table();
    focus?.refresh();
    if (keep) save();
  }
  focus = countryFocus(box, map, summary, route.query.country);
  look();
  set(at);
  loadTables().then(() => { if (!gone) { table(); focus.refresh(); } }).catch((err) => console.warn(err));

  return () => { gone = true; halt(); sharp?.clear(); for (const u of worlds.values()) URL.revokeObjectURL(u); };
}
