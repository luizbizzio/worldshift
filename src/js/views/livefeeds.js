// The live maps drawn as points: the air in the capitals and the waves at sea (Open-Meteo). Like the
// other live maps, each waits for the visitor before contacting its source (src/js/live.js).
import { DB } from '../data.js';
import { h } from '../ui.js';
import { number } from '../format.js';
import { loadAir, loadWaves } from '../live.js';
import { pointMap } from './layermap.js';
import { gate, statusBar, every } from './livekit.js';
import { tr, trn } from '../i18n.js';

const clock = (ms) => `${new Date(ms).toISOString().slice(11, 16)} UTC`;
const latest = (rows) => clock(Math.max(...rows.map((r) => r.time).filter(Number.isFinite)));
const num = (v) => (Number.isFinite(v) && v >= 0 ? v : null);

/** A point map of rows asked for now: `ask()` → rows, `said(rows)` the status line, asked again every `minutes`. */
function feed(page, route, m, { ask, asking, said, minutes }) {
  let rows = [], stopTimer = () => {};
  const status = statusBar(() => refresh());
  const points = pointMap(page, route, m, {
    load: () => ask().then((list) => (rows = list)),
    wait: true,
    onRows: () => status.set(rows.length ? said(rows) : tr('The answer had no figures.')),
    onFail: () => status.set(tr('{host} did not answer. Check the connection and try again.', { host: m.host })),
  });
  page.querySelector(':scope > .ml-timeline').before(h('div.ml-controls', status.el));
  function refresh() { status.set(asking, false); points.reload(); }
  gate(points.box, m, () => { refresh(); stopTimer = every(minutes, () => points.reload()); });
  return () => { stopTimer(); points.stop(); };
}

const capital = (id) => DB.standards[id]?.capitals?.[0];

export function air(page, route, m) {
  const capitals = DB.entities.map((e) => ({ id: e.id, cap: capital(e.id) })).filter((x) => x.cap?.lat != null);
  return feed(page, route, m, {
    minutes: 30,
    asking: tr('Asking for the air in the capitals…'),
    ask: () => loadAir(capitals.map((x) => [x.cap.lat, x.cap.lon])).then((list) => {
      if (list.length !== capitals.length) throw new Error('air: the answer does not match the question');
      return capitals.map(({ id, cap }, i) => {
        const now = list[i]?.current || {};
        return { id, lon: cap.lon, lat: cap.lat, name: cap.name, aqi: num(now.european_aqi), pm25: num(now.pm2_5), pm10: num(now.pm10), time: Date.parse(`${now.time}Z`) };
      }).filter((r) => r.aqi != null).sort((a, b) => a.aqi - b.aqi); // the worst are drawn on top
    }),
    said: (rows) => tr('{capitals}, as of {time}. {n} with poor air or worse.', { capitals: trn(rows.length, '{n} capital', '{n} capitals'), time: latest(rows), n: number(rows.filter((r) => r.aqi > 60).length) }),
  });
}

// an even grid over the oceans: the places on land get no answer and are left out
const SEA = [];
for (let lat = -60; lat <= 60; lat += 10) for (let lon = -180; lon < 180; lon += 12) SEA.push([lat, lon]);

export function waves(page, route, m) {
  return feed(page, route, m, {
    minutes: 60,
    asking: tr('Asking for the waves…'),
    ask: () => loadWaves(SEA).then((list) => {
      if (list.length !== SEA.length) throw new Error('waves: the answer does not match the question');
      return SEA.map(([lat, lon], i) => {
        const now = list[i]?.current || {};
        const real = typeof now.wave_height === 'number';
        return { lat, lon, height: real ? num(now.wave_height) : null, period: num(now.wave_period), from: num(now.wave_direction), time: Date.parse(`${now.time}Z`) };
      }).filter((r) => r.height != null).sort((a, b) => a.height - b.height);
    }),
    said: (rows) => tr('{n} places at sea, as of {time}. Highest waves: {h} m.', { n: number(rows.length), time: latest(rows), h: number(rows[rows.length - 1].height, 1) }),
  });
}

