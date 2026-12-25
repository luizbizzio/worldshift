// A tsunami spreading over the sea (/maps/tsunamis?era=wave&t=2004-…): the hours its first wave takes to every coast, worked out from
// the depth of the sea alone. As it reaches a coast, a circle opens there: of a wave that happened, as large as the highest water measured,
// and under the pointer what is told of the place (scripts/data/waves.mjs); of an imagined one, as large as the water guessed from its
// magnitude, and under the pointer what water that high can do (src/js/engine/tsunami.js).
import { DB } from '../data.js';
import { h, clear, flag } from '../ui.js';
import { setQuery } from '../router.js';
import { number, amount, lasting, compact } from '../format.js';
import { measure } from '../units-text.js';
import { loadLayer, loadPoints } from '../maplayers.js';
import { outlineLonLat } from '../geo.js';
import { Sea, onCoast, ceiling, atSea, harm, kmBetween, SPREAD } from '../engine/tsunami.js';
import { stage, playbar, shader, unpack, isLand } from './stage.js';
import { glField, spread } from './glfield.js';
import { tale, place, aimer } from './tale.js';
import { tr } from '../i18n.js';

const BANDS = [[2, '#ff5d5d'], [4, '#ff9a4a'], [7, '#ffd84f'], [10, '#a9e05a'], [14, '#3fcf9f'], [18, '#33a9e0'], [24, '#5a78e8'], [99, '#8b5fd0']];
const RGB = BANDS.map(([, c]) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
const metres = (v) => measure(v, 'm', v < 10 ? 1 : 0);
const WATER = '#ffffff';
// the radius of the circle of a height, in pixels: those of an imagined wave stand far apart, and have room to show how it grows with the magnitude
const wide = (height, own) => (own ? 0.8 + 2 * Math.sqrt(height) : 1.5 + 1.35 * Math.sqrt(height));
const HARM = [tr('Hardly noticed'), tr('Strong currents in harbours, boats break loose'), tr('Low shores flooded, wooden houses damaged'), tr('Wooden houses destroyed, boats thrown ashore'), tr('Villages half destroyed, brick houses fall'), tr('Towns by the sea destroyed, only concrete stands'), tr('Almost everything swept away, even concrete buildings')];
const GUESS = tr('A rough guess: the heights are those that past tsunamis of this magnitude left on coasts as far away. The shape of a bay can make them several times higher or lower.');
const SIZES = { 8: ['WS', 2009], 8.5: ['PE', 2001], 9: ['JP', 2011], 9.5: ['CL', 1960] }; // and an earthquake as strong that made one
const DAMAGE = [null, tr('Small damage'), tr('Moderate damage'), tr('Severe damage'), tr('Enormous damage')];
const CAN = tr('What water this high can do'), ROUGH = tr('Estimated water on the coast');
const some = (n) => (n < 0 ? `≥ ${number(-n)}` : number(n)); // below 0: as many as are told of its places, and there may be more
/** What is told of a place or a country: [what, how much]. */
const told = ([deaths, homes, harmed, damage]) => [deaths ? [tr('Deaths from the wave'), number(deaths)] : null, homes ? [tr('Homes destroyed'), some(homes)] : null, harmed ? [tr('Homes damaged'), some(harmed)] : null, damage ? [DAMAGE[damage]] : null].filter(Boolean);
const line = ([k, v]) => (v == null ? k : `${k}: ${v}`);
const between = (a, b) => (b < 0.1 ? `< ${measure(0.1, 'm', 1)}` : `${measure(a, 'm', a < 10 ? 1 : 0)} – ${measure(b, 'm', b < 10 ? 1 : 0)}`);
const hoursText = (t) => lasting(Math.round(t * 60));

export function wave(page, route, m) {
  let sea = null, hours = null, events = [], from = null, gone = false, layer = null, coasts = null, first = new Map(), done = null, places = [], hits = {}, now = null, off = 0;
  let size = Object.hasOwn(SIZES, route.query.m || '') ? Number(route.query.m) : 9;
  const worst = new Map();
  const key = (e) => `${e.year},${e.lat},${e.lon}`;
  const pick = h('select.select', { 'aria-label': tr('Tsunamis'), onchange: () => { const e = events[Number(pick.value)]; if (e) open(e); } });
  const mine = h('option', { value: '', hidden: true }, tr('An imagined tsunami'));
  const bar = playbar({ max: 24, step: 1 / 12, pace: 1.6, label: tr('Since the start'), text: (t) => hoursText(t) });
  const aim = aimer(tr('Imagine one elsewhere'), tr('Click on the sea'));
  const keys = BANDS.map(([to, c], i) => [c, i === 0 ? `< ${amount(to, 'hour', 0, 'short')}` : to === 99 ? `> ${amount(BANDS[i - 1][0], 'hour', 0, 'short')}` : `${number(BANDS[i - 1][0])} – ${amount(to, 'hour', 0, 'short')}`]);
  const power = h('select.select', { 'aria-label': tr('Magnitude'), hidden: true, onchange: () => { size = Number(power.value); setQuery({ m: size === 9 ? '' : String(size) }); worst.clear(); if (now?.own) { guess(); layer.redraw(); } tables(); T.focus.refresh(); } },
    Object.entries(SIZES).sort((a, b) => a[0] - b[0]).map(([v, [id, year]]) => h('option', { value: v }, `${tr('Magnitude {mag}', { mag: number(Number(v), 1) })} · ${DB.byId[id].name} ${year}`)));
  /** How high the wave would stand on a coast at a place: [usual, in the worst places], or null. A wave that happened follows what was measured near. */
  function height(lon, lat, t) {
    if (!(t < Infinity)) return null;
    const mag = now.own ? size : now.mag || 8.5, usual = onCoast(mag, kmBetween(...from, lon, lat), t);
    if (now.own) return [usual, Math.min(ceiling(mag), usual * SPREAD)];
    let sum = 0, all = 0.02;
    for (const p of places) { const d = kmBetween(lon, lat, p.lon, p.lat) / 250, w = 1 / (1 + d * d) ** 2; sum += w * p.off; all += w; }
    const v = usual * 10 ** ((sum + 0.02 * off) / all);
    return [v, Math.min(done.height, v * 2.2)].sort((a, b) => a - b);
  }
  /** The worst of a country, which is asked for again and again. */
  function worstOf(id) {
    if (!worst.has(id)) {
      let best = null;
      const cells = shores().get(id) || [], every = Math.max(1, Math.floor(cells.length / 150));
      for (let i = 0; i < cells.length; i += every) { const n = cells[i], v = height(((n % sea.w) + 0.5) * sea.step - 180, 90 - (Math.floor(n / sea.w) + 0.5) * sea.step, hours[n]); if (v && (!best || v[1] > best[1])) best = v; }
      worst.set(id, best);
    }
    return worst.get(id);
  }
  /** What the wave does in a country: [what, how much]. Of a real one, only what was recorded there. */
  function toll(id) {
    const c = done?.coast[id], v = now.own ? worstOf(id) : null, known = c ? told(c.slice(1)) : [];
    return [first.has(id) ? [tr('First wave after'), hoursText(first.get(id))] : null, c?.[0] ? [tr('Highest water'), metres(c[0])] : v ? [ROUGH, between(...v)] : null,
      ...known, v ? [CAN, HARM[harm(v[1])]] : null, c && !known.length ? [tr('No damage recorded there')] : null].filter(Boolean);
  }
  /** The circles of an imagined wave: along every coast, about 250 km apart, the highest water it may bring. */
  function guess() {
    const cells = new Map();
    for (const list of shores().values()) for (const n of list) {
      const t = hours[n], lon = ((n % sea.w) + 0.5) * sea.step - 180, lat = 90 - (Math.floor(n / sea.w) + 0.5) * sea.step, v = height(lon, lat, t);
      if (!v || v[1] < 0.5) continue; // less than that is hardly noticed
      const row = Math.floor(lat / 2.3), k = `${row},${Math.floor((lon * Math.cos((row + 0.5) * 2.3 * Math.PI / 180)) / 2.3)}`, old = cells.get(k);
      if (!old || v[1] > old.height) cells.set(k, { lon, lat, height: v[1], t });
    }
    places = [...cells.values()].sort((a, b) => a.height - b.height);
  }
  /** The place nearest to a point of the map whose water already stands on it: [height, how far]. */
  function measured(lon, lat) {
    const l = layer?.lens;
    if (!l || !done || !places.length || !l.spot(lon, lat)) return null;
    const x = l.x, y = l.y;
    let best = null, near = 7;
    for (const p of places) {
      if (p.t > bar.value || !l.spot(p.lon, p.lat)) continue;
      const d = Math.max(0, Math.hypot(l.x - x, l.y - y) - wide(p.height));
      if (d < near || (d === near && p.height > best.height)) { near = d; best = p; }
    }
    return best;
  }
  const T = tale(page, route, m, {
    aim, controls: [pick, power, aim.el], bar: bar.el, cls: '.map-day.map-wavefront',
    keys,
    at: (lon, lat, id) => {
      const p = measured(lon, lat);
      if (p) {
        const high = `${tr('Highest water')}: ${metres(p.height)}`, after = `${tr('First wave after')}: ${hoursText(p.t)}`;
        return p.told ? [p.told[0], high, after, ...told(p.told.slice(1)).map(line)] : [high, after];
      }
      if (!hours) return null;
      if (id) { const rows = toll(id); return [DB.byId[id].name, ...(rows.length ? rows.map(line) : [tr('The wave does not reach here')])]; }
      if (isLand(lon, lat)) return null;
      const t = sea.at(hours, lon, lat), n = sea.near(lon, lat, 1);
      if (t === Infinity || n < 0) return [place(lat, lon), tr('The wave does not reach here')];
      const root = sea.root[n] * sea.unit, depth = root * root, v = height(lon, lat, t);
      return [`${tr('First wave after')}: ${hoursText(t)}`, `${ROUGH}: ${between(...v)}`, `${CAN}: ${HARM[harm(v[1])]}`,
        `${tr('Out at sea')}: ${measure(atSea(v[0], depth), 'm', 1)}, ${measure(Math.sqrt(9.81) * root * 3.6, 'km/h')}`, `${tr('Depth')}: ${measure(Math.round(depth / 10) * 10 || Math.round(depth), 'm')}`];
    },
    press: (lon, lat, id) => { if (!aim.on) return false; if (!id && sea && !isLand(lon, lat)) { aim.set(false); open({ lon, lat, own: true }); } return true; },
    card: (id) => {
      if (!hours) return null;
      const rows = toll(id).map(([k, v]) => (v == null ? [tr('Damage'), k] : [k, v]));
      return rows.length ? { rows } : { note: tr('The wave does not reach here') };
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
    // the water measured on the coasts the wave has reached: circles that open as it arrives, the smallest over the largest
    ctx.lineWidth = 1.1 * size;
    for (let i = places.length - 1; i >= 0; i--) {
      const p = places[i];
      if (p.t > t || !lens.spot(p.lon, p.lat)) continue;
      ctx.beginPath(); ctx.arc(lens.x, lens.y, wide(p.height, now.own) * size * Math.min(1, (t - p.t) / 0.4 + 0.15), 0, 2 * Math.PI);
      ctx.fillStyle = 'rgba(255, 255, 255, .5)'; ctx.fill();
      ctx.strokeStyle = 'rgba(6, 12, 20, .85)'; ctx.stroke();
    }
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
    now = e;
    worst.clear();
    power.hidden = !e.own;
    power.value = String(size);
    done = e.own ? null : hits[key(e)] || null;
    places = [];
    for (let i = 0; done && i < done.places.length; i += 3) {
      const [lon, lat, height] = done.places.slice(i, i + 3), n = sea.near(lon, lat, 3);
      if (n >= 0 && hours[n] < Infinity) places.push({ lon, lat, height, t: hours[n], told: done.told[i / 3], off: Math.log10(height / onCoast(e.mag || 8.5, kmBetween(...from, lon, lat), hours[n])) });
    }
    off = places.length ? places.map((p) => p.off).sort((a, b) => a - b)[places.length >> 1] : 0;
    if (e.own) guess();
    T.setKeys([...keys, [WATER, done ? tr('Highest water measured on the coast: larger circles, higher water') : ROUGH]]);
    T.legend.dataset.about = title(e);
    mine.hidden = !e.own;
    pick.value = e.own ? '' : String(events.indexOf(e));
    setQuery(e.own ? { t: '', from: `${e.lat.toFixed(1)},${e.lon.toFixed(1)}`, m: size === 9 ? '' : String(size) } : { t: `${e.year},${e.lat},${e.lon}`, from: '', m: '' });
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
    tables();
  }
  function tables() {
    const e = now;
    clear(T.after);
    if (done) {
      const hit = Object.entries(done.coast).filter(([id]) => DB.byId[id]).sort((a, b) => b[1][1] - a[1][1] || b[1][0] - a[1][0]).slice(0, 15);
      const died = hit.some(([, c]) => c[1]);
      const sums = [[tr('Deaths from the wave'), e.deaths && number(e.deaths)], [tr('Missing'), done.missing && number(done.missing)], [tr('Injured'), done.injured && number(done.injured)], [tr('Homes destroyed'), done.homes && number(done.homes)],
        [tr('Homes damaged'), done.harmed && number(done.harmed)], [tr('Damage, in dollars of the time'), done.damage >= 1 && `$${compact(done.damage * 1e6)}`]].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
      const box = T.table(tr('Where it was worst'), [tr('Highest water'), tr('Country'), ...(died ? [tr('Deaths from the wave')] : [])], hit.map(([id, [high, deaths]]) => [high ? metres(high) : '–', h('span.row', flag(id), DB.byId[id].name), ...(died ? [deaths ? number(deaths) : '–'] : [])]),
        tr('The highest point the water reached where it was measured. Some countries have no known number of deaths.'));
      if (sums.length) box.querySelector('h2').after(h('p', sums.join(' · ')));
      T.after.append(box);
    }
    const rows = [...first].sort((a, b) => a[1] - b[1]).slice(0, 20).map(([id, t]) => [hoursText(t), h('span.row', flag(id), DB.byId[id].name), ...(e.own ? [worstOf(id) ? between(...worstOf(id)) : '–'] : [])]);
    T.after.append(T.table(tr('Where the wave arrives first'), [tr('Time'), tr('Country'), ...(e.own ? [ROUGH] : [])], rows, e.own ? GUESS : [title(e), e.height ? tr('Water up to {height}', { height: metres(e.height) }) : null].filter(Boolean).join(', ')));
  }
  Promise.all([loadLayer('seadepth'), loadPoints('tsunamis'), loadLayer('tsunamihits')]).then(([d, rows, all]) => {
    if (gone) return;
    sea = new Sea(d, unpack(d.grid));
    hits = all;
    // the ones that crossed a sea and were measured on several coasts (scripts/data/waves.mjs)
    events = rows.filter((r) => hits[key(r)] && sea.near(r.lon, r.lat) >= 0 && !rows.some((o) => o !== r && key(o) === key(r) && o.height > r.height)).sort((a, b) => b.year - a.year || b.height - a.height);
    pick.append(mine, ...events.map((e, i) => h('option', { value: String(i) }, [title(e), e.height ? measure(e.height, 'm', e.height < 10 ? 1 : 0) : ''].filter(Boolean).join(' · '))));
    const own = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(route.query.from || '');
    const wanted = events.find((e) => `${e.year},${e.lat},${e.lon}` === route.query.t);
    open(own ? { lat: Number(own[1]), lon: Number(own[2]), own: true } : wanted || events.find((e) => e.year === 2004 && e.deaths > 100000) || events[0]);
  }).catch((err) => { console.warn(err); if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; layer?.stop(); gpu?.stop?.(); };
}
