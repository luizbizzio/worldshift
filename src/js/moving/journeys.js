// The journeys of animals through the year (/maps/journeys?animal=…): the few of each species that went farthest, each on its own
// year, all shown on the same calendar.
import { mapData } from '../data.js';
import { h, clear } from '../ui.js';
import { setQuery } from '../router.js';
import { measure } from '../units-text.js';
import { loadLayer } from '../maplayers.js';
import { project } from '../map.js';
import { stage, playbar } from './stage.js';
import { tale } from './tale.js';
import { tr, td } from '../i18n.js';
import { amount, dateLang } from '../format.js';

const KINDS = { bird: [tr('Land and shore birds'), '#ffc857'], seabird: [tr('Sea birds'), '#6fd3ff'], whale: [tr('Whales'), '#9d8cff'], turtle: [tr('Sea turtles'), '#6fe39a'] };
/** A shade of its own for the nth species of a kind, so that two ways side by side are told apart. */
const shade = (hex, n) => { const f = [0, 0.38, -0.26, 0.62, -0.42, 0.2][n % 6], c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return `rgb(${c.map((v) => Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f)))})`; };
const DAY = 86400000, TAIL = 40; // how many days of its way an animal draws behind it
// seen from the side or from above, about 20 pixels wide, looking right
const SHAPES = {
  bird: new Path2D('M10 0C6 .2 3.6.8 1.6 1.8L-4-7l-2.6-.4L-3 1.8-8 3l-2-.6 1.6 2.4C-4 5.6 0 5.4 3 4.4 6.6 3.2 7.6 1.4 10 0Z'),
  whale: new Path2D('M10 1C9-3 5-5 0-4.4-4-4-6-1.6-8-1.4L-10.6-5l-1 .6.6 4-2 3 1 .4 4-1.6C-5 4.400 0 5.400 5 4.400 8 3.800 10 2.600 10 1Z'),
  turtle: new Path2D('M10 0C10-1.400 8.400-1.800 7-1.400 5.600-4 2-5 1.400-5L3-9 .6-8.600-2-4.400C-5-3.600-6.600-1.600-7-1L-9.600-3-9-.2-9.600 3-7 1C-6.600 1.600-5 3.600-2 4.400L.6 8.600 3 9 1.400 5C2 5 5.600 4 7 1.400 8.400 1.800 10 1.400 10 0Z'),
};
SHAPES.seabird = SHAPES.bird;

export function journeys(page, route, m) {
  let data = null, tracks = [], gone = false, layer = null, one = -1;
  const year = new Date().getUTCFullYear(), dayText = (t, o) => new Date(t).toLocaleDateString(dateLang(), { ...o, timeZone: 'UTC' });
  const name = (s) => td(data.species[s].name), colour = (s) => data.species[s].colour;
  const slug = (s) => data.species[s].latin.toLowerCase().replace(/ /g, '-');
  const pick = h('select.select', { 'aria-label': tr('Animal'), onchange: () => choose(Number(pick.value), true) });
  const bar = playbar({ max: 365, step: 1, pace: 15, label: tr('Day of the year'), text: (v) => dayText(Date.UTC(year, 0, 1) + Math.min(364, Math.floor(v)) * DAY, { day: 'numeric', month: 'short' }) });
  const shown = () => (one < 0 ? tracks : tracks.filter((t) => t.s === one));
  /** Where an animal is on the day shown: leaves lon, lat and the length of its way so far, or says no. */
  const spot = { lon: 0, lat: 0, i: 0, t: 0, west: false, still: false };
  function at(k) {
    const t = (((bar.value - k.day) % 365) + 365) % 365, p = k.p;
    // the tracker fell silent before the year was out: the animal waits, faded, where it was last heard of
    if (t > p[p.length - 3]) { const e = p.length - 3; spot.lon = p[e + 1]; spot.lat = p[e + 2]; spot.i = e - 3; spot.t = p[e]; spot.west = !!k.west; spot.still = true; return true; }
    spot.still = false;
    let i = 0;
    while (i + 3 < p.length - 3 && p[i + 3] <= t) i += 3;
    const f = (t - p[i]) / Math.max(1e-6, p[i + 3] - p[i]);
    const d = ((p[i + 4] - p[i + 1] + 540) % 360) - 180;
    spot.lon = p[i + 1] + d * f; spot.lat = p[i + 2] + (p[i + 5] - p[i + 2]) * f; spot.i = i; spot.t = t;
    if (Math.abs(d) > 0.05) k.west = d < 0;
    spot.west = !!k.west;
    return true;
  }
  const T = tale(page, route, m, {
    controls: [pick], bar: bar.el, cls: '.map-journeys', keys: Object.values(KINDS).map(([t, c]) => [c, t]),
    at: (lon, lat) => { const k = nearest(lon, lat); return k ? said(k) : null; },
    press: (lon, lat) => { const k = nearest(lon, lat); if (!k) return false; choose(one === k.s ? -1 : k.s); return true; },
  });
  const said = (k) => { at(k); return [name(k.s), data.species[k.s].latin, spot.still ? tr('Last signal of its tracker') : null, dayText(Date.UTC(k.year, 0, 1 + k.day) + spot.t * DAY, { day: 'numeric', month: 'long', year: 'numeric' }), `${tr('Along the way')}: ${measure(k.far, 'km')}, ${amount(k.p[k.p.length - 3], 'day')}`]; };
  function nearest(lon, lat) {
    const l = layer?.lens;
    if (!l || !l.spot(lon, lat)) return null;
    const x = l.x, y = l.y;
    let best = null, near = 18;
    for (const k of shown()) { if (!at(k) || !l.spot(spot.lon, spot.lat)) continue; const d = Math.hypot(l.x - x, l.y - y); if (d < near) { near = d; best = k; } }
    return best;
  }
  function draw(ctx, lens, size) {
    if (!data) return;
    const boxes = [], big = lens.w / size > 560;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // the whole way of each animal, faint
    for (const k of shown()) { ctx.beginPath(); lens.trace(ctx, k.line); ctx.strokeStyle = colour(k.s); ctx.globalAlpha = one < 0 ? 0.36 : 0.32; ctx.lineWidth = 1.2 * size; ctx.stroke(); }
    const here = [];
    for (const k of shown()) {
      if (!at(k)) continue;
      if (spot.still) { if (lens.spot(spot.lon, spot.lat)) here.push([lens.x, lens.y, k, spot.west, true]); continue; }
      const p = k.p, pts = [spot.lon, spot.lat];
      for (let i = spot.i; i >= 0; i -= 3) {
        const old = spot.t - p[i];
        if (old <= TAIL) { pts.push(p[i + 1], p[i + 2]); continue; }
        const f = (TAIL - (spot.t - (p[i + 3] ?? spot.t))) / Math.max(1e-6, (p[i + 3] ?? spot.t) - p[i]), d = ((p[i + 1] - p[i + 4] + 540) % 360) - 180;
        if (i < spot.i && f > 0) pts.push(p[i + 4] + d * f, p[i + 5] + (p[i + 2] - p[i + 5]) * f);
        break;
      }
      ctx.strokeStyle = colour(k.s);
      // fainter towards the end of the tail
      const n = pts.length / 2;
      for (let i = 0; i + 1 < n; i++) { ctx.beginPath(); lens.trace(ctx, pts, i * 2, i * 2 + 4); ctx.globalAlpha = 0.85 * (1 - i / n); ctx.lineWidth = 2.2 * size; ctx.stroke(); }
      if (lens.spot(spot.lon, spot.lat)) here.push([lens.x, lens.y, k, spot.west]);
    }
    ctx.globalAlpha = 1;
    here.sort((a, b) => !!b[4] - !!a[4]); // those on their way over those that wait
    for (const [x, y, k, west, still] of here) {
      ctx.save();
      ctx.globalAlpha = still ? 0.45 : 1;
      ctx.translate(x, y);
      const s = (big ? 1.14 : 0.8) * size;
      ctx.scale(west ? -s : s, s);
      const shape = SHAPES[data.species[k.s].kind];
      ctx.strokeStyle = 'rgba(8, 14, 22, .9)'; ctx.lineWidth = 2.4; ctx.stroke(shape);
      ctx.fillStyle = colour(k.s); ctx.fill(shape);
      ctx.restore();
    }
    if (!big) return;
    ctx.font = `600 ${12 * size}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = 3 * size; ctx.strokeStyle = 'rgba(8, 14, 22, .85)'; ctx.fillStyle = '#fff';
    const named = new Set();
    for (const [x, y, k] of here) {
      if (named.has(k.s)) continue;
      // under the animal, over it or beside it, wherever there is room
      const text = name(k.s), half = ctx.measureText(text).width / 2 + 4 * size;
      const free = [[x, y + 22 * size], [x, y - 14 * size], [x + half + 12 * size, y + 4 * size], [x - half - 12 * size, y + 4 * size]].find(([X, Y]) => !boxes.some(([p, q, r]) => Math.abs(p - X) < r + half && Math.abs(q - Y) < 14 * size));
      if (!free) continue;
      named.add(k.s);
      boxes.push([...free, half]);
      ctx.strokeText(text, ...free); ctx.fillText(text, ...free);
    }
  }
  /** Brings the ways of a species into view. */
  function frame() {
    const md = mapData(), list = shown(), lats = list.flatMap((k) => k.line.filter((_, i) => i % 2)).sort((a, b) => a - b);
    // the flat map ends before the Antarctic
    if (lats[lats.length >> 1] < md.latS && !T.map.isGlobe()) T.map.showGlobe(true);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, base = null;
    for (const k of list) for (let i = 0; i < k.line.length; i += 2) {
      base ??= k.line[i];
      const [x, y] = project(k.line[i], k.line[i + 1], md.width, md.height), u = x + Math.round((base - k.line[i]) / 360) * md.width;
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    // a way across the date line is in two halves on the flat map: all of it is shown
    if (!T.map.isGlobe() && (x0 < 0 || x1 > md.width)) { T.map.reset(); return; }
    const wide = Math.max(x1 - x0, (y1 - y0) * 2, 500) * 0.62, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    T.map.zoomTo([cx - wide, cy - wide * 0.5, cx + wide, cy + wide * 0.5]);
  }
  function choose(s, move = true) {
    one = s;
    pick.value = String(s);
    setQuery({ animal: s < 0 ? '' : slug(s) });
    T.setKeys(s < 0 ? [...Object.values(KINDS).map(([t, c]) => [c, t]), ['#98a3b6', tr('The whole way'), 'line']] : [[colour(s), name(s)], [colour(s), tr('The whole way'), 'line']]);
    if (move) { if (s < 0) T.map.reset(); else frame(); }
    table();
    layer?.redraw();
  }
  function table() {
    clear(T.after);
    const when = (k) => { const a = Date.UTC(k.year, 0, 1 + k.day), o = { day: 'numeric', month: 'short', year: 'numeric' }; return `${dayText(a, o)} – ${dayText(a + k.p[k.p.length - 3] * DAY, o)}`; };
    const animal = (s) => h('button.btn.btn-sm', { type: 'button', onclick: () => { choose(s); T.box.scrollIntoView({ block: 'nearest' }); } }, name(s));
    const list = one < 0 ? data.species.map((_, s) => tracks.filter((k) => k.s === s).sort((a, b) => b.reach - a.reach)[0]).sort((a, b) => b.reach - a.reach) : shown();
    T.after.append(T.table(one < 0 ? tr('How far they go') : `${name(one)}: ${tr('How far they go')}`,
      [...(one < 0 ? [tr('Animal')] : []), tr('Farthest from the start'), tr('Along the way'), tr('Time')].map((t) => t),
      list.map((k) => [...(one < 0 ? [animal(k.s)] : []), measure(k.reach, 'km'), measure(k.far, 'km'), when(k)]),
      tr('The way is measured between daily places, so the real one is longer.')));
    const credits = (one < 0 ? data.species : [data.species[one]]).map((s) => { const c = data.studies[s.study]; return h('li', `${td(s.name)} (`, h('i', s.latin), '): ', h('a', { href: c.url, target: '_blank', rel: 'noopener' }, c.title), ` (${c.licence})`); }); // i18n-ignore
    T.after.append(h('section.ml-top', h('h2', tr('Sources')), h('ul.small.muted.ml-credits', credits)));
  }
  loadLayer('journeys').then((d) => {
    if (gone) return;
    data = d;
    const count = {};
    for (const s of d.species) { count[s.kind] ??= 0; s.colour = shade(KINDS[s.kind][1], count[s.kind]++); }
    tracks = d.tracks.map(([s, y, day, far, reach, p]) => ({ s, year: y, day, far, reach, p, line: p.filter((_, i) => i % 3) }));
    pick.append(h('option', { value: '-1' }, tr('All the animals')), ...Object.entries(KINDS).map(([k, [t]]) => h('optgroup', { label: t }, d.species.map((s, i) => [s, i]).filter(([s]) => s.kind === k).map(([, i]) => h('option', { value: String(i) }, name(i))))));
    layer = stage(T.map, { draw, step: (dt) => bar.tick(dt) });
    const wanted = d.species.findIndex((_, i) => slug(i) === route.query.animal);
    choose(wanted, wanted >= 0 && !route.query.v);
  }).catch((err) => { console.warn(err); if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; layer?.stop(); };
}
