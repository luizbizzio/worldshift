// The live map of the air in the capitals (Open-Meteo), drawn as points. Like the other live maps, it
// waits for the visitor before contacting its source (src/js/live.js).
import { DB } from '../data.js';
import { number } from '../format.js';
import { loadAir } from '../live.js';
import { pointMap } from './layermap.js';
import { gate, statusBar, every } from './livekit.js';
import { tr, trn } from '../i18n.js';

const clock = (ms) => `${new Date(ms).toISOString().slice(11, 16)} UTC`;
const latest = (rows) => clock(Math.max(...rows.map((r) => r.time).filter(Number.isFinite)));
const num = (v) => (Number.isFinite(v) && v >= 0 ? v : null);

/** A point map of rows asked for now: `ask()` → rows, `said(rows)` the status line, asked again every `minutes`. */
function feed(page, route, m, { ask, asking, said, minutes }) {
  let rows = [], stopTimer = () => {};
  const status = statusBar();
  const points = pointMap(page, route, m, {
    load: () => ask().then((list) => (rows = list)),
    wait: true,
    onRows: () => (rows.length ? status.done(said(rows)) : status.fail(tr('The answer had no figures.'), refresh)),
    onFail: () => status.fail(tr('No answer from the source after several tries. Check the connection.'), refresh),
  });
  status.over(points.box);
  function refresh() { status.ask(asking); points.reload(); }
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
