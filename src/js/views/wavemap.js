// Waves now (/map/waves): the height of the waves as a field of colour over all the oceans, with crests that move the
// way the waves go. The figures are those of a model at some 450 places of the sea (Open-Meteo), asked for by the
// visitor's browser (src/js/live.js); between them the field is worked out here.
import { mapData } from '../data.js';
import { h, clear } from '../ui.js';
import { createMap, project, unproject } from '../map.js';
import { number } from '../format.js';
import { loadWaves } from '../live.js';
import { layerTip, metaLine } from './layermap.js';
import { countryFocus, ringsOf } from './countrycard.js';
import { gate, statusBar, every } from './livekit.js';
import { stage, calm } from '../moving/stage.js';
import { tr } from '../i18n.js';

const RAD = Math.PI / 180;
const STEP = 7.5, SOUTH = -60, NORTH = 82.5; // degrees between the places asked about: the same distance in kilometres at every latitude
const ROWS = Array.from({ length: Math.round((NORTH - SOUTH) / STEP) + 1 }, (_, j) => { const lat = SOUTH + j * STEP; return { lat, n: Math.max(1, Math.round((360 * Math.cos(lat * RAD)) / STEP)) }; });
// height in metres → colour
const TOP = 12;
const COLOURS = [[0, [18, 46, 84]], [1, [28, 98, 138]], [2, [38, 152, 148]], [3, [108, 190, 122]], [4, [226, 210, 98]], [6, [238, 138, 66]], [9, [212, 58, 92]], [TOP, [170, 90, 214]]];
const TICKS = [0, 1, 2, 3, 4, 6, 9];
function colourOf(v) {
  let i = 1;
  while (i < COLOURS.length - 1 && v > COLOURS[i][0]) i++;
  const [a, ca] = COLOURS[i - 1], [b, cb] = COLOURS[i], t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return ca.map((c, k) => c + (cb[k] - c) * t);
}
const coord = (lat, lon) => `${Math.abs(lat).toFixed(0)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(0)}°${lon >= 0 ? 'E' : 'W'}`;
const num = (v) => (Number.isFinite(v) && v >= 0 ? v : null);

/** Whether a point of the map is land, from the shapes of the map drawn once on a small canvas. */
let land = null;
function isLand(x, y) {
  const md = mapData(), w = 1600, k = w / md.width, hh = Math.round(md.height * k);
  if (!land) {
    const c = document.createElement('canvas');
    c.width = w; c.height = hh;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.scale(k / (md.res || 1), k / (md.res || 1));
    for (const s of [...Object.values(md.shapes), ...md.background]) ctx.fill(new Path2D(s.d), 'evenodd');
    const px = ctx.getImageData(0, 0, w, hh).data;
    land = new Uint8Array(w * hh);
    for (let i = 0; i < land.length; i++) land[i] = px[i * 4 + 3] > 100 ? 1 : 0;
  }
  const i = Math.floor((((x % md.width) + md.width) % md.width) * k), j = Math.floor(y * k);
  return j >= 0 && j < hh && land[j * w + i] === 1;
}

/** The waves at any place, from those at the places asked about: { height, period, dx, dy } (dx, dy: the way they go), or null. */
function fieldOf(rows) {
  const at = ([j, i]) => { const r = rows[j]; return r && r.list[((i % r.n) + r.n) % r.n]; };
  // a place without an answer beside one that has (the coast, the edge of the ice) takes the mean of its neighbours
  for (const [j, r] of rows.entries()) for (let i = 0; i < r.n; i++) {
    if (r.list[i]) continue;
    const near = [at([j, i - 1]), at([j, i + 1]), ...[j - 1, j + 1].flatMap((k) => { const o = rows[k]; if (!o) return []; const f = (i / r.n) * o.n; return [at([k, Math.floor(f)]), at([k, Math.floor(f) + 1])]; })].filter((p) => p && !p.guess);
    if (near.length) r.list[i] = { guess: true, ...mix(near.map((p) => [p, 1 / near.length])) };
  }
  function mix(parts) {
    const out = { height: 0, period: 0, dx: 0, dy: 0 };
    for (const [p, w] of parts) for (const k in out) out[k] += p[k] * w;
    return out;
  }
  return (lon, lat) => {
    const y = Math.max(0, Math.min(rows.length - 1, (lat - SOUTH) / STEP)), j = Math.min(rows.length - 2, Math.floor(y)), fy = y - j;
    const parts = [];
    let sum = 0;
    for (const [k, wy] of [[j, 1 - fy], [j + 1, fy]]) {
      const f = ((((lon + 180) % 360) + 360) % 360) / 360 * rows[k].n, i = Math.floor(f);
      for (const [p, wx] of [[at([k, i]), 1 - (f - i)], [at([k, i + 1]), f - i]]) if (p && wx * wy > 0) { parts.push([p, wx * wy]); sum += wx * wy; }
    }
    if (sum < 0.2) return null;
    return mix(parts.map(([p, w]) => [p, w / sum]));
  };
}

export function waves(page, route, m) {
  const md = mapData(), W = md.width, H = md.height;
  let field = null, places = [], gone = false, stopTimer = () => {}, focus = null, layer = null, clock = 0;
  const status = statusBar();
  const box = h('div.map-wrap.map-layer.map-waves');
  const after = h('div');
  const legend = h('div.mv-legend.ml-scale', h('div.mv-bar-wrap',
    h('div.mv-bar', { style: { background: `linear-gradient(90deg, ${COLOURS.map(([v, c]) => `rgb(${c.join(',')}) ${((v / TOP) * 100).toFixed(1)}%`).join(', ')})` } }),
    h('div.mv-ticks.ml-ticks', TICKS.map((v) => h('span', { style: { left: `${((v / TOP) * 100).toFixed(1)}%` } }, String(v))))),
    h('span.mv-unit', tr('height of the waves, in metres')), h('span.ml-keytext', h('i.ml-sw.wv-key'), tr('The crests move the way the waves go')));
  page.append(h('p.ml-desc', m.desc), box, legend, metaLine(m), after);

  const PHASES = 4; // the crests come and go in four turns, so that there are always some
  const map = createMap(box, { globe: true, urlView: true, exportable: true,
    onSelect: (id) => focus.select(id),
    fill: () => '#2a3442',
    under: () => `<image class="wv-field" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>`,
    probe: (x, y, id) => {
      if (id) return layerTip({ id, lines: [] });
      const [lon, lat] = unproject(x, y, W, H), v = field && !isLand(x, y) ? field(lon, lat) : null;
      return v ? layerTip({ title: coord(lat, lon), lines: [tr('Waves of {h} m', { h: number(v.height, 1) }), tr('One every {s} seconds', { s: number(v.period, 0) })] }) : null;
    },
  });
  status.over(box);

  /** The field as a picture in the shape of the map; the land is drawn over it. */
  function paint() {
    const c = document.createElement('canvas');
    c.width = 900; c.height = Math.round((900 * H) / W);
    const ctx = c.getContext('2d'), img = ctx.createImageData(c.width, c.height);
    for (let j = 0, k = 0; j < c.height; j++) {
      const lat = unproject(0, ((j + 0.5) / c.height) * H, W, H)[1];
      for (let i = 0; i < c.width; i++, k += 4) { const v = field(((i + 0.5) / c.width) * 360 - 180, lat); if (v) img.data.set([...colourOf(v.height), 255], k); }
    }
    ctx.putImageData(img, 0, 0);
    box.querySelector('.wv-field').setAttribute('href', c.toDataURL('image/webp', 0.92));
  }

  /** The crest of one point of a grid over the sea, a little off it (always the same way), or null: { lon, lat, ux, uy: the way it goes, half, way: its size and the way it makes, in pixels }. */
  function crest(i, j, spot) {
    const a = Math.abs(Math.sin(i * 127.1 + j * 311.7) * 43758.5) % 1, b = Math.abs(Math.sin(i * 269.5 + j * 183.3) * 43758.5) % 1;
    const at = spot(i + a, j + b);
    if (!at || isLand(...project(at[0], at[1], W, H))) return null;
    const v = field(at[0], at[1]), r = v && Math.hypot(v.dx, v.dy);
    if (!v || r < 0.2 || v.height < 0.15) return null;
    return { lon: at[0], lat: at[1], ux: v.dx / r, uy: v.dy / r, half: Math.min(13, 3.2 + v.height * 1.7), way: Math.min(26, 6 + v.period * 1.3), turn: Math.floor(((a + b) * 7919) % PHASES) };
  }
  let kept = new Map(), grid = ''; // the crests worked out for the grid in use
  const round = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;
  /** The crests in sight, evenly spread at one size on the screen however far the map is enlarged. */
  function crests(lens, size) {
    const list = [], gap = 2 ** (Math.round(Math.log2((26 * size) / (lens.globe ? lens.per : lens.k)) * 4) / 4), key = `${lens.globe} ${gap}`; // in degrees on the globe, in units on the flat map
    if (key !== grid || kept.size > 20000) { grid = key; kept = new Map(); }
    const add = (i, j, spot) => { const k = i * 100003 + j; let c = kept.get(k); if (c === undefined) kept.set(k, c = crest(i, j, spot)); if (c) list.push(c); };
    if (!lens.globe) {
      const [x0, y0, w, hh] = lens.view, spot = (i, j) => (j * gap < H && i * gap < W ? unproject(i * gap, j * gap, W, H) : null);
      for (let j = Math.max(0, Math.floor(y0 / gap)); j * gap < Math.min(H, y0 + hh); j++) for (let i = Math.max(0, Math.floor(x0 / gap)); i * gap < Math.min(W, x0 + w); i++) add(i, j, spot);
      return list;
    }
    // on the globe in rows, each with as many as its circle has room for; only the part of the ball in the frame
    const reach = Math.asin(Math.min(1, Math.hypot(lens.w, lens.h) / 2 / lens.r)) / RAD;
    for (let j = Math.floor(Math.max(-78, lens.lat0 - reach) / gap); j * gap < Math.min(84, lens.lat0 + reach); j++) {
      const c = Math.max(0.05, Math.cos(j * gap * RAD)), n = Math.max(1, Math.floor((360 * c) / gap)), wide = Math.min(180, reach >= 80 ? 180 : reach / Math.max(0.02, Math.cos(Math.min(89, Math.abs(lens.lat0) + reach) * RAD)));
      const spot = (i, q) => [round((i * 360) / n), q * gap];
      const from = Math.floor(((lens.lon0 - wide) * n) / 360), to = Math.min(from + n - 1, Math.ceil(((lens.lon0 + wide) * n) / 360));
      for (let i = from; i <= to; i++) add(((i % n) + n) % n, j, spot);
    }
    return list;
  }
  /** Each crest comes up, moves on the way the waves go and fades, in its turn. */
  function draw(ctx, lens, size) {
    if (!field) return;
    const list = crests(lens, size), at = Array.from({ length: PHASES }, (_, k) => (calm() ? 0.5 : (clock / 3.2 + k / PHASES) % 1)), wide = 60 * size;
    ctx.lineCap = 'round'; ctx.lineWidth = 1.5 * size; ctx.strokeStyle = '#f2f8ff';
    for (let k = 0; k < PHASES; k++) {
      ctx.globalAlpha = 0.85 * Math.sin(Math.PI * at[k]);
      ctx.beginPath();
      for (const c of list) {
        if (c.turn !== k) continue;
        const cl = Math.max(0.05, Math.cos(c.lat * RAD)), u = (lens.globe ? size : size * cl) / lens.per, s = (at[k] - 0.5) * c.way; // u: degrees of latitude in a pixel
        const to = (along, side) => lens.spot(c.lon + ((c.ux * along - c.uy * side) * u) / cl, c.lat - (c.uy * along + c.ux * side) * u);
        if (!to(s, -c.half)) continue;
        const x0 = lens.x, y0 = lens.y;
        if (!to(s + c.half * 0.75, 0)) continue;
        const x1 = lens.x, y1 = lens.y;
        if (!to(s, c.half) || Math.abs(lens.x - x0) > wide || Math.abs(x1 - x0) > wide) continue; // over the edge of the map
        ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x1, y1, lens.x, lens.y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function table() {
    clear(after);
    const list = [...places].sort((a, b) => b.height - a.height).slice(0, 10);
    after.append(h('section.ml-top', h('h2', tr('Highest waves now')), h('div.table-wrap', h('table.data',
      h('thead', h('tr', h('th', '#'), h('th', tr('Height')), h('th', tr('Place')), h('th', { 'aria-label': tr('Map') }))),
      h('tbody', list.map((r, i) => h('tr', h('td.muted', String(i + 1)), h('td', h('b', `${number(r.height, 1)} m`)), h('td', coord(r.lat, r.lon)),
        h('td.v', h('button.btn.btn-sm', { type: 'button', onclick: () => {
          const [x, y] = project(r.lon, r.lat, W, H);
          map.zoomTo([x - 400, y - 230, x + 400, y + 230]);
          box.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
        } }, tr('Show'))))))))));
  }

  // the places of the sea, and an answer for each in the same order
  const asked = ROWS.flatMap(({ lat, n }, j) => Array.from({ length: n }, (_, i) => ({ j, i, lat, lon: Math.round((-180 + (360 * i) / n) * 10) / 10 })))
    .filter((p) => { const [x, y] = project(p.lon, p.lat, W, H); return !isLand(x, y); });
  function load() {
    return loadWaves(asked.map((p) => [p.lat, p.lon])).then((list) => {
      if (gone) return;
      if (list.length !== asked.length) throw new Error('waves: the answer does not match the question');
      const rows = ROWS.map(({ n }) => ({ n, list: new Array(n).fill(null) }));
      places = [];
      let time = 0;
      asked.forEach((p, k) => {
        const now = list[k]?.current || {}, height = typeof now.wave_height === 'number' ? num(now.wave_height) : null, from = num(now.wave_direction);
        if (height == null || from == null) return;
        time = Math.max(time, Date.parse(`${now.time}Z`) || 0);
        rows[p.j].list[p.i] = { height, period: num(now.wave_period) ?? 0, dx: -Math.sin(from * RAD), dy: Math.cos(from * RAD) }; // where they come from → where they go, y down
        places.push({ lat: p.lat, lon: p.lon, height });
      });
      if (!places.length) { status.fail(tr('The answer had no figures.'), refresh); return; }
      field = fieldOf(rows);
      status.done(tr('{n} places at sea, as of {time}. Highest waves: {h} m.', { n: number(places.length), time: `${new Date(time).toISOString().slice(11, 16)} UTC`, h: number(Math.max(...places.map((p) => p.height)), 1) }));
      paint();
      kept = new Map();
      layer ||= stage(map, { draw, step: (dt) => { if (calm()) return false; clock += dt; return true; } });
      layer.redraw();
      table();
      focus.refresh();
    }).catch(() => { if (!gone) status.fail(tr('No answer from the source after several tries. Check the connection.'), refresh); });
  }
  function refresh() { status.ask(tr('Asking for the waves…')); load(); }

  /** The highest waves off the coast of a country: about 150 km out, all along its outline. */
  function coast(id) {
    if (!field) return null;
    let best = null;
    for (const ring of ringsOf(id)) {
      for (let i = 0; i < ring.length; i += Math.max(1, Math.floor(ring.length / 200))) {
        const [lon, lat] = unproject(...ring[i], W, H);
        for (let a = 0; a < 360; a += 45) {
          const la = lat + 1.4 * Math.sin(a * RAD), lo = lon + (1.4 * Math.cos(a * RAD)) / Math.cos(lat * RAD), [x, y] = project(lo, la, W, H);
          if (y < 0 || y > H || isLand(x, y)) continue;
          const v = field(lo, la);
          if (v && (!best || v.height > best.height)) best = v;
        }
      }
    }
    return best ? { rows: [[tr('Highest waves off its coast'), `${number(best.height, 1)} m`], [tr('Time between waves'), tr('{s} seconds', { s: number(best.period, 0) })]] } : { note: tr('No sea of the model near this country.') };
  }
  focus = countryFocus(box, map, coast, route.query.country);
  gate(box, m, () => { refresh(); stopTimer = every(60, load); });
  return () => { gone = true; layer?.stop(); stopTimer(); };
}
