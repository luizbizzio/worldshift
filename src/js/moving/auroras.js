// Where the aurora stood overhead on any day since 1932, and on how many days of each year (/maps/aurora?era=past). NOAA keeps no
// archive of its forecast maps; this is worked out from the Kp index of the day, which says how far from the magnetic poles the
// aurora came.
import { DB } from '../data.js';
import { h, clear, segmented } from '../ui.js';
import { setQuery, go, globeQuery } from '../router.js';
import { number, amount, dateLang } from '../format.js';
import { loadLayer } from '../maplayers.js';
import { subsolar } from '../engine/sun.js';
import { stage, playbar, shader } from './stage.js';
import { tale, place } from './tale.js';
import { tr } from '../i18n.js';

// the magnetic latitude at which the aurora is overhead at midnight for each Kp (NOAA's Space Weather Prediction Center)
const EDGE = [66.5, 64.5, 62.4, 60.4, 58.3, 56.3, 54.2, 52.2, 50.1, 48.1];
/** The edge for a Kp in thirds (0 to 27). */
export const edgeOf = (thirds) => { const k = Math.min(9, thirds / 3), i = Math.min(8, Math.floor(k)); return EDGE[i] + (EDGE[i + 1] - EDGE[i]) * (k - i); };
const STEPS = [[1, '#2c4a7c'], [5, '#2f74a8'], [20, '#2fa3a0'], [50, '#45c96f'], [100, '#a9e34b'], [200, '#fff07a']];
const RGB = STEPS.map(([, c]) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
const DAY = 86400000;

export function auroras(page, route, m) {
  const daily = route.query.by === 'day';
  let days = null, start = 0, grid = null, gone = false, layer = null, tally = null, year = 0;
  const kp = (t) => { const c = days.charCodeAt(Math.round((t - start) / DAY)); return c >= 65 ? c - 65 : null; }; // in thirds
  const kpText = (v) => (v == null ? '–' : number(v / 3, 1));
  const dayText = (t, o = { day: 'numeric', month: 'long', year: 'numeric' }) => new Date(t).toLocaleDateString(dateLang(), { ...o, timeZone: 'UTC' });
  /** The magnetic latitude of a place, without its sign. */
  function magnetic(lon, lat) {
    const fx = ((((lon - grid.lon0) % 360) + 360) % 360) / grid.dlon, fy = Math.max(0, Math.min(grid.rows.length - 1.001, (grid.lat0 - lat) / grid.dlat));
    const i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, A = grid.rows[j], B = grid.rows[j + 1], n = A.length;
    return Math.abs((A[i % n] * (1 - a) + A[(i + 1) % n] * a) * (1 - b) + (B[i % n] * (1 - a) + B[(i + 1) % n] * a) * b);
  }
  const which = segmented([['', tr('The whole year')], ['day', tr('One day')]], daily ? 'day' : '', (v) => go('map', [m.id], { era: 'past', by: v, y: year || '', ...globeQuery() }), tr('What to show'));
  const pick = h('select.select.ml-year', { 'aria-label': tr('Year'), onchange: () => { if (daily) { open(Number(pick.value)); setQuery({ y: pick.value, d: '' }); } else { bar.play(false); bar.set(Number(pick.value)); setQuery({ y: pick.value }); } } });
  const at = () => Date.UTC(year, 0, 1) + Math.floor(bar.value) * DAY;
  const bar = daily
    ? playbar({ max: 365, step: 1, pace: 12, label: tr('Day'), start: false, text: (v) => (days ? `${dayText(Date.UTC(year, 0, 1) + Math.floor(v) * DAY, { day: 'numeric', month: 'short' })} · Kp ${kpText(kp(at()))}` : ''), onRest: () => { if (days) { setQuery({ d: new Date(at()).toISOString().slice(0, 10) }); T.focus.refresh(); } } })
    : playbar({ min: 1932, max: 2026, step: 1, pace: 3, label: tr('Year'), start: false, text: (v) => String(Math.round(v)), onChange: (v) => { if (Math.round(v) !== year) open(Math.round(v)); }, onRest: () => { if (days) { setQuery({ y: String(year) }); T.focus.refresh(); } } });
  const T = tale(page, route, m, {
    controls: [which, ...(daily ? [pick] : [])], bar: bar.el, cls: '.map-aurora-past',
    keys: daily ? [['#45e08a', tr('Overhead at night')], ['#2c6a78', tr('May be seen low over the horizon')]] : STEPS.map(([n, c], i) => [c, i === STEPS.length - 1 ? `≥ ${amount(n, 'day')}` : `${number(n)} – ${amount(STEPS[i + 1][0] - 1, 'day')}`]),
    at: (lon, lat) => {
      if (!days) return null;
      const g = magnetic(lon, lat);
      if (!daily) return [place(lat, lon), `${tr('Overhead at night')}: ${amount(count(g), 'day')}, ${year}`, `${tr('Magnetic latitude')}: ${number(g, 1)}°`];
      const k = kp(at()), edge = k == null ? 99 : edgeOf(k);
      return [place(lat, lon), k == null ? tr('Not measured') : g >= edge ? tr('Overhead at night') : g >= edge - 7 ? tr('May be seen low over the horizon') : tr('No aurora'), light(lat, at()) ? tr('The nights are too light to see it') : null, `${tr('Magnetic latitude')}: ${number(g, 1)}°`];
    },
    card: (id) => {
      const cap = DB.standards[id]?.capitals?.[0];
      if (!days || cap?.lat == null) return null;
      const g = magnetic(cap.lon, cap.lat), n = count(g);
      let last = null;
      for (let i = days.length - 1; i >= 0 && last == null; i--) { const c = days.charCodeAt(i) - 65; if (c >= 0 && edgeOf(c) <= g) last = start + i * DAY; }
      return { rows: [[tr('Capital'), cap.name], [`${tr('Overhead at night')}, ${year}`, amount(n, 'day')], [tr('Last day it was overhead'), last ? dayText(last) : '–']] };
    },
  });
  /** Whether no moment of the night is dark: the Sun never goes 6° under the horizon. */
  const light = (lat, t) => 90 - Math.abs(lat + subsolar(new Date(t)).lat) < 6;
  /** On how many days of the year the aurora came at least as far as a magnetic latitude. */
  function count(g) { let n = 0; for (let k = 0; k <= 27; k++) if (edgeOf(k) <= g) n += tally[k]; return n; }
  const fill = shader();
  function draw(ctx, lens, size) {
    if (!days) return;
    if (daily) {
      const t = at(), k = kp(t);
      if (k == null) return;
      const edge = edgeOf(k), decl = subsolar(new Date(t)).lat;
      fill(ctx, lens, (lon, lat, out) => {
        const g = magnetic(lon, lat), d = g - edge;
        if (d < -7) return;
        const dim = 90 - Math.abs(lat + decl) < 6 ? 0.35 : 1; // nights too light
        if (d < -0.6) { out[0] = 60; out[1] = 160; out[2] = 170; out[3] = 110 * (1 + d / 7) * dim; return; }
        const soft = d < 0.6 ? (d + 0.6) / 1.2 : 1; // no hard edge where the two meet
        const s = Math.max(0.25, 1 - Math.max(0, d - 4) / 14); // the ring is brightest near its outer edge, and thin over the pole
        out[0] = 70 + 60 * (1 - s); out[1] = 235 * s + 60 * (1 - s); out[2] = 140 + 60 * (1 - s); out[3] = (100 + (225 * s - 100) * soft) * dim;
      }, size);
      return;
    }
    // the count depends on the magnetic latitude alone: a table of tenths of a degree
    const table = new Uint8Array(901);
    for (let i = 0; i < 901; i++) { const n = count(i / 10); let s = 0; for (let j = 0; j < STEPS.length; j++) if (n >= STEPS[j][0]) s = j + 1; table[i] = s; }
    fill(ctx, lens, (lon, lat, out) => {
      const s = table[Math.min(900, Math.round(magnetic(lon, lat) * 10))];
      if (!s) return;
      [out[0], out[1], out[2]] = RGB[s - 1];
      out[3] = 185;
    }, size);
  }
  function open(y) {
    year = y;
    const a = Date.UTC(y, 0, 1), z = Math.min(Date.UTC(y, 11, 31), start + (days.length - 1) * DAY);
    tally = new Int32Array(28);
    const best = [];
    for (let t = a; t <= z; t += DAY) { const v = kp(t); if (v != null) { tally[v]++; best.push([v, t]); } }
    if (daily) { pick.value = String(y); bar.span(0, (z - a) / DAY); bar.set(bar.value); }
    best.sort((p, q) => q[0] - p[0] || p[1] - q[1]);
    clear(T.after);
    T.after.append(T.table(tr('Stormiest days of {year}', { year }), ['Kp', tr('Day'), tr('Magnetic latitude'), ''], best.slice(0, 10).map(([v, t]) => [kpText(v), dayText(t), `${number(edgeOf(v), 0)}°`,
      h('button.btn.btn-sm', { type: 'button', onclick: () => { const d = new Date(t).toISOString().slice(0, 10); if (daily) { bar.play(false); bar.set((t - a) / DAY); setQuery({ d }); page.scrollIntoView({ block: 'start' }); } else go('map', [m.id], { era: 'past', by: 'day', d, ...globeQuery() }); } }, tr('Show'))])));
    T.focus.refresh();
    layer?.redraw();
  }
  loadLayer('kp').then((d) => {
    if (gone) return;
    days = d.days; start = Date.parse(`${d.from}T00:00:00Z`); grid = d.magnetic;
    const newest = new Date(start + (days.length - 1) * DAY).getUTCFullYear(), day = Date.parse(`${route.query.d || ''}T00:00:00Z`);
    pick.append(...Array.from({ length: newest - 1931 }, (_, i) => h('option', { value: String(newest - i) }, String(newest - i))));
    const good = day >= start && day <= start + (days.length - 1) * DAY;
    // the great storm of May 2024, until another day is chosen
    const y = good && daily ? new Date(day).getUTCFullYear() : route.query.y >= 1932 && route.query.y <= newest ? Number(route.query.y) : daily ? 2024 : newest - 1;
    if (daily) { open(y); bar.set(good ? (day - Date.UTC(y, 0, 1)) / DAY : y === 2024 ? 131 : 0); }
    else { bar.span(1932, newest); bar.set(y); if (year !== y) open(y); }
    layer = stage(T.map, { draw, step: (dt) => bar.tick(dt) });
  }).catch((err) => { console.warn(err); if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; layer?.stop(); };
}
