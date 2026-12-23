// A tsunami spreading over the sea (/maps/tsunamis?era=wave&t=2004-…): the hours its first wave takes to every coast, worked out from
// the depth of the sea alone (src/js/engine/tsunami.js).
import { DB } from '../data.js';
import { h, clear, flag } from '../ui.js';
import { setQuery } from '../router.js';
import { number, amount, lasting } from '../format.js';
import { measure } from '../units-text.js';
import { loadLayer, loadPoints } from '../maplayers.js';
import { outlineLonLat } from '../geo.js';
import { Sea } from '../engine/tsunami.js';
import { stage, playbar, shader, unpack, isLand } from './stage.js';
import { glField, spread } from './glfield.js';
import { tale, place, aimer } from './tale.js';
import { tr } from '../i18n.js';

const BANDS = [[2, '#ff5d5d'], [4, '#ff9a4a'], [7, '#ffd84f'], [10, '#a9e05a'], [14, '#3fcf9f'], [18, '#33a9e0'], [24, '#5a78e8'], [99, '#8b5fd0']];
const RGB = BANDS.map(([, c]) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
const hoursText = (t) => lasting(Math.round(t * 60));

export function wave(page, route, m) {
  let sea = null, hours = null, events = [], from = null, gone = false, layer = null, coasts = null, first = new Map();
  const pick = h('select.select', { 'aria-label': tr('Tsunamis'), onchange: () => { const e = events[Number(pick.value)]; if (e) open(e); } });
  const mine = h('option', { value: '', hidden: true }, tr('An imagined tsunami'));
  const bar = playbar({ max: 24, step: 1 / 12, pace: 1.6, label: tr('Since the start'), text: (t) => hoursText(t) });
  const aim = aimer(tr('Imagine one elsewhere'), tr('Click on the sea'));
  const T = tale(page, route, m, {
    aim, controls: [pick, aim.el], bar: bar.el, cls: '.map-day.map-wavefront',
    keys: BANDS.map(([to, c], i) => [c, i === 0 ? `< ${amount(to, 'hour', 0, 'short')}` : to === 99 ? `> ${amount(BANDS[i - 1][0], 'hour', 0, 'short')}` : `${number(BANDS[i - 1][0])} – ${amount(to, 'hour', 0, 'short')}`]),
    at: (lon, lat, id) => {
      if (!hours || id || isLand(lon, lat)) return null;
      const t = sea.at(hours, lon, lat), n = sea.near(lon, lat, 1);
      if (t === Infinity || n < 0) return [place(lat, lon), tr('The wave does not reach here')];
      const root = sea.root[n] * sea.unit;
      return [`${tr('First wave after')}: ${hoursText(t)}`, `${tr('Depth')}: ${measure(Math.round((root * root) / 10) * 10 || Math.round(root * root), 'm')}`, `${tr('Speed')}: ${measure(Math.sqrt(9.81) * root * 3.6, 'km/h')}`];
    },
    press: (lon, lat, id) => { if (!aim.on) return false; if (!id && sea && !isLand(lon, lat)) { aim.set(false); open({ lon, lat, own: true }); } return true; },
    card: (id) => {
      if (!hours) return null;
      return first.has(id) ? { rows: [[tr('First wave after'), hoursText(first.get(id))]] } : { note: tr('The wave does not reach here') };
    },
  });
  let gpu = null;
  const fill = shader({ sea: true });
  function draw(ctx, lens, size) {
    if (!hours) return;
    const t = bar.value;
    if (gpu) gpu.fill(ctx, lens, { t });
    else fill(ctx, lens, (lon, lat, out) => {
      const v = sea.at(hours, lon, lat);
      if (v > t + 0.08 || v === Infinity) return;
      const band = BANDS.findIndex(([to]) => v < to), c = RGB[band], f = v % 1;
      // darker at every full hour, and bright where the front is
      const edge = Math.min(f, 1 - f) < 0.05 ? 0.62 : 1, front = Math.max(0, 1 - Math.max(0, t - v) / 0.35), fade = Math.min(1, (t + 0.08 - v) / 0.16);
      out[0] = c[0] * edge + (255 - c[0] * edge) * front; out[1] = c[1] * edge + (255 - c[1] * edge) * front; out[2] = c[2] * edge + (255 - c[2] * edge) * front;
      out[3] = (175 + 60 * front) * fade;
    }, size);
    if (from && lens.spot(...from)) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5 * size;
      for (const r of [5, 11]) { ctx.beginPath(); ctx.arc(lens.x, lens.y, r * size, 0, 7); ctx.stroke(); }
      ctx.fillStyle = '#e5265f'; ctx.beginPath(); ctx.arc(lens.x, lens.y, 4 * size, 0, 7); ctx.fill();
    }
  }
  /** The hours as the graphics card reads them, carried a little into the land to meet the coasts. */
  function paintHours() {
    const n = sea.w * sea.h, data = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) if (hours[i] < Infinity) { data[i * 4] = hours[i]; data[i * 4 + 1] = 1; }
    spread(data, sea.w, sea.h, 4, (i) => data[i * 4 + 1] > 0, 3);
    const vec = ([r, g, b]) => `vec3(${r}., ${g}., ${b}.) / 255.`; // i18n-ignore
    if (gpu) gpu.load(0, data);
    else if (gpu === null) gpu = glField({ w: sea.w, h: sea.h, step: sea.step, lon0: -180 + sea.step / 2, lat0: 90 - sea.step / 2, layers: [data], extra: 'uniform float t;', shade: `
      vec4 g = smooth4(g0, ll);
      if (g.y < .02) return vec4(0.);
      float v = g.x / g.y;
      if (v > t + .08) return vec4(0.);
      vec3 q = ${vec(RGB[RGB.length - 1])};
      ${BANDS.map(([to], i) => [to, i]).reverse().slice(1).map(([to, i]) => `if (v < ${to}.) q = ${vec(RGB[i])};`).join('\n      ')}
      float px = max(fwidth(v), 1e-5), line = 1. - smoothstep(.6, 1.6, abs(fract(v + .5) - .5) / px), front = max(0., 1. - max(0., t - v) / .35);
      if (v < .5 || px > .12) line = 0.;
      q = mix(q * (1. - .42 * line), vec3(1.), front);
      return vec4(q, (.72 + .22 * front) * min(1., (t + .08 - v) / .16));` }) || false;
  }
  /** The squares of sea along the coast of every country. */
  function shores() {
    if (coasts) return coasts;
    coasts = new Map();
    for (const e of DB.entities) {
      const set = new Set();
      for (const ring of outlineLonLat(e.id) || []) for (const [lon, lat] of ring) { const n = sea.near(lon, lat, 1.5); if (n >= 0) set.add(n); }
      if (set.size) coasts.set(e.id, [...set]);
    }
    return coasts;
  }
  const title = (e) => (e.own ? tr('A wave from {place}', { place: place(e.lat, e.lon) }) : `${e.year} · ${e.place}`);
  /** Turns the globe to where the wave starts. */
  const face = () => { if (from && T.map.isGlobe()) T.map.turnTo(from[0], Math.max(-50, Math.min(50, from[1]))); };
  T.map.update({ onGlobe: (on) => { if (on) face(); } });
  function open(e) {
    from = [e.lon, e.lat];
    hours = sea.spread(e.lon, e.lat);
    if (!hours) return;
    paintHours();
    mine.hidden = !e.own;
    pick.value = e.own ? '' : String(events.indexOf(e));
    setQuery(e.own ? { t: '', from: `${e.lat.toFixed(1)},${e.lon.toFixed(1)}` } : { t: `${e.year},${e.lat},${e.lon}`, from: '' });
    first = new Map();
    for (const [id, list] of shores()) { let best = Infinity; for (const n of list) if (hours[n] < best) best = hours[n]; if (best < 60) first.set(id, best); }
    face();
    bar.span(0, 24);
    bar.set(0);
    bar.play(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (!bar.on) bar.set(24);
    layer ||= stage(T.map, { draw, step: (dt) => bar.tick(dt) });
    layer.redraw();
    T.focus.refresh();
    clear(T.after);
    const rows = [...first].sort((a, b) => a[1] - b[1]).slice(0, 20).map(([id, t]) => [hoursText(t), h('span.row', flag(id), DB.byId[id].name)]);
    T.after.append(T.table(tr('Where the wave arrives first'), [tr('Time'), tr('Country')], rows, e.own ? tr('This map works out only how long the wave takes. That depends on the depth of the sea, not on its size, so nothing here says how high it would be.') : [title(e), e.height ? tr('Water up to {height}', { height: measure(e.height, 'm', e.height < 10 ? 1 : 0) }) : null, e.deaths ? tr('{deaths} deaths from the wave', { deaths: number(e.deaths) }) : null].filter(Boolean).join(', ')));
  }
  Promise.all([loadLayer('seadepth'), loadPoints('tsunamis')]).then(([d, rows]) => {
    if (gone) return;
    sea = new Sea(d, unpack(d.grid));
    // the ones that crossed a sea: strong earthquakes and great eruptions, not landslides into a bay
    events = rows.filter((r) => r.year >= 1850 && ((r.mag >= 8 && r.height >= 3) || (/^Volcano/.test(r.cause) && r.height >= 15) || r.deaths >= 1000) && r.cause !== 'Landslide' && sea.near(r.lon, r.lat) >= 0).sort((a, b) => b.year - a.year || b.height - a.height);
    pick.append(mine, ...events.map((e, i) => h('option', { value: String(i) }, [title(e), e.height ? measure(e.height, 'm', e.height < 10 ? 1 : 0) : ''].filter(Boolean).join(' · '))));
    const own = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(route.query.from || '');
    const wanted = events.find((e) => `${e.year},${e.lat},${e.lon}` === route.query.t);
    open(own ? { lat: Number(own[1]), lon: Number(own[2]), own: true } : wanted || events.find((e) => e.year === 2004 && e.deaths > 100000) || events[0]);
  }).catch((err) => { console.warn(err); if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; layer?.stop(); gpu?.stop?.(); };
}
