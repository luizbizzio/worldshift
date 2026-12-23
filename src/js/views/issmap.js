// The space station on /map/orbits: where it is, its path, and when it passes over a capital.
import { DB, mapData } from '../data.js';
import { h } from '../ui.js';
import { createMap, project } from '../map.js';
import { number, dateLang } from '../format.js';
import { loadStation } from '../live.js';
import { subsolar, sunAltitude, darkRing, HORIZON } from '../engine/sun.js';
import { circle } from '../engine/sky.js';
import { geodetic, place, sunlit, positionAt, passes, EARTH } from '../engine/orbit.js';
import { layerTip, metaLine } from './layermap.js';
import { countryFocus } from './countrycard.js';
import { gate, statusBar, every } from './livekit.js';
import { tr } from '../i18n.js';

const RAD = Math.PI / 180, MIN = 60000;
const coord = ({ lon, lat }) => `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`;

const HOUR = 60 * MIN;
let kept = null; // the last answer { at, rows }: two days of positions, good for some hours

/** `after`: what to ask for once the station is on the map. */
export function issMap(page, route, m, choose = null, after = () => {}) {
  const md = mapData(), W = md.width, H = md.height;
  let rows = null, gone = false, timer = 0, asked = 0, busy = false;
  const status = statusBar();
  const box = h('div.map-wrap.map-layer.map-day.map-iss');
  const now = h('p.iss-now', { 'aria-live': 'off' });
  const key = (cls, text) => h('span.ml-keytext', h(`i.ml-sw.${cls}`), text);
  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', choose), box,
    h('div.ml-legend', key('iss-k-dot', tr('Space station')), h('span.ml-keytext', h('i.iss-k-line'), tr('Next 90 minutes')), h('span.ml-keytext', h('i.iss-k-line.past'), tr('Last 45 minutes')), key('iss-k-ring', tr('Above the horizon here')), key('dn-night', tr('Night'))),
    now, metaLine(m));

  let focus = null;
  const map = createMap(box, { globe: true, exportable: true,
    onSelect: (id) => focus.select(id),
    fill: () => '#3c6a58',
    overlay: () => '<path class="dn-shade"/><path class="iss-ring"/><path class="iss-path past"/><path class="iss-path"/><path class="iss-glow"/><path class="iss-dot"/>',
    probe: (x, y, id) => (id ? layerTip({ id, lines: [] }) : null),
  });
  status.over(box);
  const el = (c) => box.querySelector(c);
  const worlds = (d) => [-W, 0, W].map(d).join('');
  /** Path of a stretch of the orbit, broken where it leaves one side of the map. */
  function stretch(from, to) {
    let d = '', last = null;
    for (let t = from; t <= to; t += 30000) {
      const pos = positionAt(rows, t);
      if (!pos) continue;
      const g = geodetic(pos);
      const [x, y] = project(g.lon, g.lat, W, H);
      d += `${last === null || Math.abs(x - last) > W / 2 ? 'M' : 'L'}${x.toFixed(0)} ${y.toFixed(0)}`;
      last = x;
    }
    return d;
  }
  let drawn = 0;
  function tick() {
    if (!rows || document.hidden) return;
    const t = Date.now(), pos = positionAt(rows, t);
    if (!pos) { refresh(); return; }
    const g = geodetic(pos);
    const [x, y] = project(g.lon, g.lat, W, H);
    const dot = `M${x.toFixed(1)} ${y.toFixed(1)}h0`;
    el('.iss-dot').setAttribute('d', dot);
    el('.iss-glow').setAttribute('d', dot);
    const ring = circle(g, Math.acos(EARTH / (EARTH + g.height)) / RAD).map(([lon, lat]) => project(lon, lat, W, H));
    el('.iss-ring').setAttribute('d', worlds((dx) => `M${ring.map(([a, b]) => `${(a + dx).toFixed(0)} ${b.toFixed(0)}`).join('L')}Z`));
    const over = map.countryAt(x, y);
    const next = positionAt(rows, t + 10000) || pos;
    // speed along the orbit: the axes turn with the Earth, so that turn is added back
    const w = 7.2921159e-5, v = pos.map((p, i) => (next[i] - p) / 10);
    const speed = Math.hypot(v[0] - w * pos[1], v[1] + w * pos[0], v[2]) * 3600;
    now.textContent = tr('Over {place} ({coord}), {height} km up, at {speed} km/h, in {light}.', { place: over ? DB.byId[over].name : tr('the sea'), coord: coord(g), height: number(g.height), speed: number(Math.round(speed / 100) * 100), light: sunlit(pos, subsolar(new Date(t))) ? tr('sunlight') : tr('the shadow of the Earth') });
    if (t - drawn > 30000) {
      drawn = t;
      el('.iss-path.past').setAttribute('d', stretch(t - 45 * MIN, t));
      el('.iss-path:not(.past)').setAttribute('d', stretch(t, t + 90 * MIN));
      const night = darkRing(subsolar(new Date(t)), HORIZON).map(([lon, lat]) => project(lon, lat, W, H));
      el('.dn-shade').setAttribute('d', worlds((dx) => `M${night.map(([a, b]) => `${(a + dx).toFixed(0)} ${b.toFixed(0)}`).join('L')}Z`));
    }
  }

  function refresh() {
    if (busy || Date.now() - asked < 20000) return;
    busy = true;
    asked = Date.now();
    status.ask(tr('Asking for the path of the station…'));
    stationRows().then((r) => {
      if (gone) return;
      rows = r;
      drawn = 0;
      status.done(tr('Positions from NASA for the next two days.'));
      tick();
      focus.refresh();
      after();
    }).catch(() => { if (!gone) status.fail(tr('No answer from the source after several tries. Check the connection.'), () => { asked = 0; refresh(); }); })
      .finally(() => { busy = false; });
  }

  /** Next passes over the capital of a country. */
  function summary(id) {
    if (!rows) return null;
    const cap = DB.standards[id]?.capitals?.[0];
    if (cap?.lat == null) return { note: tr('No capital to look from.') };
    const list = passes(rows, place(cap.lon, cap.lat), Date.now());
    const zone = DB.standards[id]?.capitalZone?.zone;
    const at = (t) => new Intl.DateTimeFormat(dateLang(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: zone || 'UTC' }).format(t);
    const seen = (p) => [p.start, p.time, p.end].some((t) => { const s = subsolar(new Date(t)); return sunAltitude(s, cap.lon, cap.lat) < -6 && sunlit(positionAt(rows, t), s); });
    const good = list.filter(seen);
    const line = (p) => tr('{start}: {MIN} min, up to {top}° high', { start: at(p.start), MIN: Math.round((p.end - p.start) / MIN) || 1, top: Math.round(p.top) });
    return {
      rows: [[tr('Seen from'), cap.name], [tr('Passes in two days'), list.length ? String(list.length) : tr('None')], [tr('Of them visible to the eye'), list.length ? String(good.length) : tr('None')]],
      list: (good.length ? good : list).slice(0, 6).map(line),
      note: `${good.length ? tr('The visible passes') : list.length ? tr('The next passes, all in daylight or in the shadow of the Earth') : tr('The orbit does not pass near enough')}. ${list.length ? tr('Times at {zone}; 90° is straight overhead. ', { zone: zone ? tr('the capital') : 'UTC' }) : ''}${tr('Calculated by WorldShift from NASA’s positions, counting passes above 10°. A pass is visible when the sky is dark and the station is in sunlight.')}`,
    };
  }
  focus = countryFocus(box, map, summary, route.query.country);
  let stopTimer = () => {};
  gate(box, m, () => { refresh(); timer = setInterval(tick, 1000); stopTimer = every(360, () => { asked = 0; refresh(); }); });
  return () => { gone = true; clearInterval(timer); stopTimer(); };
}

/** The positions of the station, from the last answer while it is fresh. */
export function stationRows() {
  if (kept && Date.now() - kept.at < 3 * HOUR) return Promise.resolve(kept.rows);
  const at = Date.now();
  return loadStation(at - 50 * MIN, at + 48 * HOUR).then((rows) => { kept = { at, rows }; return rows; });
}
