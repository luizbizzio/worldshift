// A message in a bottle (/maps/currents?era=bottle): a hundred bottles dropped where the visitor clicks, carried by the mean current
// that drifting buoys have measured, with the small random steps that eddies give them. The whole trip is worked out at once,
// so the time line can go both ways.
import { DB, mapData } from '../data.js';
import { h, clear, flag } from '../ui.js';
import { setQuery } from '../router.js';
import { number, amount } from '../format.js';
import { measure } from '../units-text.js';
import { loadLayer } from '../maplayers.js';
import { project } from '../map.js';
import { stage, playbar, isLand, Field } from './stage.js';
import { tale, place } from './tale.js';
import { tr } from '../i18n.js';

const RAD = Math.PI / 180, DEG = 111195; // metres of a degree
const MANY = 100, DAYS = 10950, KEEP = 5; // bottles, days followed, and days between the places kept
const SPREAD = 2500; // m²/s: how fast eddies part two bottles dropped together
const SHADES = ['#ffd35a', '#ff9d6b', '#7fe0c0', '#8fc7ff'];

/** Random numbers that are always the same for the same start, so a link shows the same trip. */
export function dice(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** A little bottle, drawn around a point and leaning by `lean`. */
function bottle(ctx, x, y, size, colour, lean) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(lean); ctx.scale(size, size);
  ctx.beginPath();
  ctx.moveTo(-1.3, -7.5); ctx.lineTo(1.3, -7.5); ctx.lineTo(1.3, -4); ctx.quadraticCurveTo(3.2, -3, 3.2, -0.5); ctx.lineTo(3.2, 5); ctx.quadraticCurveTo(3.2, 6.3, 2, 6.3); ctx.lineTo(-2, 6.3); ctx.quadraticCurveTo(-3.2, 6.3, -3.2, 5); ctx.lineTo(-3.2, -0.5); ctx.quadraticCurveTo(-3.2, -3, -1.3, -4); ctx.closePath();
  ctx.fillStyle = colour; ctx.fill();
  ctx.strokeStyle = 'rgba(8, 18, 32, .8)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#fff8e2'; ctx.fillRect(-1.5, -0.5, 3, 4.5);
  ctx.restore();
}

/** Kilometres between two places. */
const far = (a, b, c, d) => 6371 * Math.acos(Math.max(-1, Math.min(1, Math.sin(b * RAD) * Math.sin(d * RAD) + Math.cos(b * RAD) * Math.cos(d * RAD) * Math.cos((c - a) * RAD))));

/** Where every bottle is, every KEEP days: { path: [lon, lat, …] of each, ashore: the day it stranded (or 0), km: how far from the start it ended }. */
export function drift(field, lon0, lat0, { many = MANY, days = DAYS, seed = 1, land = () => false } = {}) {
  const rnd = dice(seed), gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const kick = Math.sqrt(2 * SPREAD * 86400);
  return Array.from({ length: many }, () => {
    const path = new Float32Array((days / KEEP + 1) * 2);
    let lon = lon0, lat = lat0, ashore = 0, shoves = 0;
    for (let d = 0; d <= days; d++) {
      if (d % KEEP === 0) { path[(d / KEEP) * 2] = lon; path[(d / KEEP) * 2 + 1] = lat; }
      if (ashore) continue;
      const wet = field.at(lon, lat);
      const c = Math.max(0.1, Math.cos(lat * RAD));
      const dx = (wet ? field.u * 86400 : 0) + kick * gauss(), dy = (wet ? field.v * 86400 : 0) + kick * gauss();
      const x = ((lon + dx / DEG / c + 540) % 360) - 180, y = Math.max(-78, Math.min(82, lat + dy / DEG));
      if (land(x, y) || !field.at(x, y)) {
        // the shore: one time in four the bottle stays there, else the water takes it back
        if (land(x, y) && (rnd() < 0.25 || ++shoves > 40)) { ashore = d + 1; lon = x; lat = y; }
        continue;
      }
      lon = x; lat = y;
    }
    return { path, ashore, km: far(lon0, lat0, lon, lat) };
  });
}

/** The country a stranded bottle lies in: the one under it, or the nearest within two degrees. */
function shore(map, lon, lat) {
  const md = mapData();
  for (let r = 0; r <= 2; r += 0.4) for (let a = 0; a < 360; a += r ? 45 : 360) {
    const [x, y] = project(lon + r * Math.cos(a * RAD), Math.max(-80, Math.min(83, lat + r * Math.sin(a * RAD))), md.width, md.height);
    const id = map.countryAt(x, y);
    if (id && DB.byId[id]) return id;
  }
  return null;
}

export function bottles(page, route, m) {
  let field = null, list = [], gone = false, layer = null, from = null, landed = new Map();
  const asked = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(route.query.from || '');
  const span = (d) => (d < 60 ? amount(Math.round(d), 'day') : d < 730 ? amount(Math.round(d / 30.4), 'month') : amount(d / 365, 'year', 1));
  const bar = playbar({ max: DAYS, step: KEEP, pace: 270, label: tr('Since the start'), text: span, onRest: () => sums() });
  const T = tale(page, route, m, {
    bar: bar.el, cls: '.map-day.map-bottles',
    keys: [[SHADES[0], tr('Bottle at sea')], ['#ff5d7a', tr('Washed ashore')], ['rgba(255,255,255,.5)', tr('The whole way'), 'line']],
    at: (lon, lat) => {
      let best = null, near = 9;
      const at = Math.round(bar.value / KEEP) * 2, l = layer?.lens;
      if (!l || !l.spot(lon, lat)) return null;
      const [x, y] = [l.x, l.y];
      for (const b of list) if (l.spot(b.path[at], b.path[at + 1])) { const d = Math.hypot(l.x - x, l.y - y); if (d < near) { near = d; best = b; } }
      if (!best) return isLand(lon, lat) ? null : [place(lat, lon), tr('Click to drop the bottles here')];
      const on = best.ashore && best.ashore <= bar.value;
      return [on ? `${tr('Washed ashore')}: ${span(best.ashore)}` : `${tr('Bottle at sea')}: ${span(bar.value)}`, landed.get(best) && on ? DB.byId[landed.get(best)].name : null];
    },
    press: (lon, lat, id) => { if (id || isLand(lon, lat)) return false; drop(lon, lat); return true; },
    card: (id) => {
      if (!list.length) return null;
      const mine = list.filter((b) => landed.get(b) === id);
      return mine.length ? { rows: [[tr('Washed ashore'), number(mine.length)]] } : { rows: [[tr('Washed ashore'), '0']] };
    },
  });
  function draw(ctx, lens, size) {
    if (!from) return;
    const now = bar.value / KEEP, i = Math.floor(now), t = now - i, back = Math.min(i, 73); // the last year of the way
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1 * size;
    for (const part of [0, 1, 2]) {
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.07 + part * 0.1})`;
      ctx.beginPath();
      for (const b of list) lens.trace(ctx, b.path, Math.max(0, i - Math.round(back * (1 - part / 3))) * 2, (i - Math.round(back * (1 - (part + 1) / 3)) + 1) * 2);
      ctx.stroke();
    }
    list.forEach((b, n) => {
      const on = b.ashore && b.ashore <= bar.value;
      const j = Math.min(i + 1, DAYS / KEEP), a = b.path[i * 2], c = b.path[j * 2], step = Math.abs(c - a) > 180 ? 0 : (c - a) * t;
      if (!lens.spot(a + step, b.path[i * 2 + 1] + (b.path[j * 2 + 1] - b.path[i * 2 + 1]) * t)) return;
      bottle(ctx, lens.x, lens.y, size, on ? '#ff5d7a' : SHADES[n % SHADES.length], on ? 1.1 : 0.35 * Math.sin(bar.value / 9 + n));
    });
    if (lens.spot(...from)) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * size;
      ctx.beginPath(); ctx.arc(lens.x, lens.y, 7 * size, 0, 7); ctx.moveTo(lens.x - 11 * size, lens.y); ctx.lineTo(lens.x + 11 * size, lens.y); ctx.moveTo(lens.x, lens.y - 11 * size); ctx.lineTo(lens.x, lens.y + 11 * size); ctx.stroke();
    }
  }
  function drop(lon, lat) {
    from = [Math.round(lon * 10) / 10, Math.round(lat * 10) / 10];
    if (!field.at(...from)) { from = null; return; }
    list = drift(field, ...from, { seed: Math.round((from[0] + 200) * 10) * 5003 + Math.round((from[1] + 100) * 10), land: isLand });
    landed = new Map(list.filter((b) => b.ashore).map((b) => [b, shore(T.map, b.path[b.path.length - 2], b.path[b.path.length - 1])]));
    setQuery({ from: `${from[1]},${from[0]}` }); // latitude first, as the other maps have it
    bar.set(0);
    bar.play(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (!bar.on) bar.set(DAYS);
    sums();
    T.focus.refresh();
    layer.redraw();
  }
  /** What became of the bottles in thirty years. */
  function sums() {
    clear(T.after);
    if (!from) return;
    const ashore = list.filter((b) => b.ashore), by = new Map();
    for (const b of ashore) { const id = landed.get(b); if (!id) continue; const r = by.get(id) || { n: 0, first: Infinity }; r.n++; r.first = Math.min(r.first, b.ashore); by.set(id, r); }
    const rows = [...by].sort((a, b) => b[1].n - a[1].n || a[1].first - b[1].first).slice(0, 12).map(([id, r]) => [h('span.row', flag(id), DB.byId[id].name), String(r.n), span(r.first)]);
    const note = tr('Dropped at {place}. In 30 years {n} of the {all} bottles came ashore. On average they ended {km} from where they were dropped.', { place: place(from[1], from[0]), n: ashore.length, all: MANY, km: measure(Math.round(list.reduce((s, b) => s + b.km, 0) / list.length / 100) * 100, 'km') });
    T.after.append(rows.length ? T.table(tr('Washed ashore'), [tr('Country'), tr('Bottles'), tr('Time')], rows, note) : h('p.ml-desc', note));
  }
  loadLayer(m.field).then((d) => {
    if (gone) return;
    field = new Field(d);
    layer = stage(T.map, { draw, step: (dt) => bar.tick(dt) });
    drop(...(asked ? [Number(asked[2]), Number(asked[1])] : [-60, 38]));
  }).catch(() => { if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; layer?.stop(); };
}
