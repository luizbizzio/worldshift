// The live maps: the latest earthquakes, natural events, the aurora forecast and the fires seen by
// satellite (satellites and the space station are in satmap.js and issmap.js).
// Each one waits for the visitor before contacting its source (src/js/live.js).
//   /map/earthquakes?p=week (and its history)     /map/aurora     /map/fires?d=2026-12-02
import { DB, mapData } from '../data.js';
import { h, clear, flag, icon, segmented, showTip, hideTip } from '../ui.js';
import { createMap } from '../map.js';
import { go, setQuery, globeQuery } from '../router.js';
import { number, dateLang } from '../format.js';
import { loadFeed, firePicture, earthTiles, cloudTiles, speciesTiles, findSpecies } from '../live.js';
import { tileLayer, onScreen } from './tiles.js';
import { loadLayer, loadPoints } from '../maplayers.js';
import { subsolar, sunAltitude } from '../engine/sun.js';
import { pointMap, layerTip, metaLine } from './layermap.js';
import { countryFocus } from './countrycard.js';
import { gate, statusBar, every } from './livekit.js';
import { satMap } from './satmap.js';
import { PERIODS } from './quakeperiods.js';
import { air, waves } from './livefeeds.js';
import { addCanvasExport } from '../sceneexport.js';
import { tr, trn } from '../i18n.js';

// the ranks of GBIF the search can answer with (src/js/live.js)
const RANK_NAMES = { species: tr('species'), genus: tr('genus'), family: tr('family'), order: tr('order'), class: tr('class'), subspecies: tr('subspecies') };

export function liveMap(page, route, m) {
  if (m.tiles) return liveTiles(page, route, m);
  return { earthquakes, aurora, fires, events, photo, orbits: satMap, species, air, waves }[m.id](page, route, m);
}

const utc = (d) => `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const coord = (lon, lat) => `${Math.abs(lat).toFixed(0)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(0)}°${lon >= 0 ? 'E' : 'W'}`;
function ago(time) {
  const min = Math.max(0, Math.round((Date.now() - time) / 60000));
  if (min < 60) return tr('{time} ago', { time: trn(min, '{n} minute', '{n} minutes') });
  if (min < 48 * 60) return tr('{time} ago', { time: trn(Math.round(min / 60), '{n} hour', '{n} hours') });
  return tr('{time} ago', { time: trn(Math.round(min / 1440), '{n} day', '{n} days') });
}

// ── Earthquakes ───────────────────────────────────────────────────────────


const safeLink = (url) => (typeof url === 'string' && url.startsWith('https://earthquake.usgs.gov/') ? url : null);

/** One map for the earthquakes: the latest from the live feeds, or every strong one since 1950. */
/** The row of choices of a map drawn by pointMap: above its time line, if it has one, else above the map. */
function controlsBefore(box, row) {
  (box.parentElement.querySelector(':scope > .ml-timeline') || box).before(row);
}

function earthquakes(page, route, m) {
  const period = PERIODS.find((p) => p[0] === route.query.p);
  const deadliest = route.query.p === 'deaths';
  const choose = segmented([...PERIODS.map((p) => [p[0], p[1]]), ['', tr('Since 1950')], ['deaths', tr('Deadliest ever')]], period ? period[0] : deadliest ? 'deaths' : '',
    (v) => go('map', ['earthquakes'], { p: v, country: new URLSearchParams(location.search).get('country') || '', ...globeQuery() }, { replace: true }), tr('Period'));
  if (!period) {
    const shown = deadliest ? { ...m, ...m.deadliest } : m;
    const history = pointMap(page, route, shown, { load: () => loadPoints(shown.file || shown.id) });
    controlsBefore(history.box, h('div.ml-controls', choose));
    return history.stop;
  }
  const live = { ...m, when: '', ...m.live };
  let generated = null, count = 0;
  const status = statusBar(() => refresh());
  const load = () => loadFeed(period[2]).then((feed) => {
    generated = new Date(feed.metadata.generated);
    const rows = feed.features.filter((f) => f.properties.type === 'earthquake' && Number.isFinite(f.properties.mag)).map((f) => ({
      lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], depth: f.geometry.coordinates[2],
      mag: f.properties.mag, time: f.properties.time, place: String(f.properties.place || tr('Unnamed place')), url: safeLink(f.properties.url),
    })).sort((a, b) => a.mag - b.mag);
    count = rows.length;
    return rows;
  });
  const points = pointMap(page, route, live, {
    load,
    wait: true,
    onRows: () => status.set(tr('{quakes} of {period}. Feed of {time}.', { quakes: trn(count, '{n} earthquake', '{n} earthquakes'), period: period[3], time: utc(generated) })),
    onFail: () => status.set(tr('{host} did not answer. Check the connection and try again.', { host: live.host })),
  });
  controlsBefore(points.box, h('div.ml-controls', choose, status.el));
  function refresh() { status.set(tr('Asking for the latest earthquakes…'), false); points.reload(); }
  let stopTimer = () => {};
  gate(points.box, live, () => { refresh(); stopTimer = every(5, () => points.reload()); });
  return () => { stopTimer(); points.stop(); };
}

// ── Natural events ────────────────────────────────────────────────────────

const middle = (ring) => { const n = ring.length - 1 || 1; return ring.slice(0, n).reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n], [0, 0]); };
const webLink = (url) => (/^https:\/\//.test(url || '') ? url : null);
const UNITS = { kts: 'knots', 'NM^2': tr('square nautical miles'), hectare: 'hectares' };

/** NASA's list of events: the latest position of each, and the path of those that move. */
function events(page, route, m) {
  const name = route.query.p === 'week' ? 'eventsWeek' : 'eventsMonth';
  const choose = segmented([['', tr('Past month')], ['week', tr('Past week')]], name === 'eventsWeek' ? 'week' : '',
    (v) => go('map', ['events'], { p: v, country: new URLSearchParams(location.search).get('country') || '', ...globeQuery() }, { replace: true }), tr('Period'));
  const status = statusBar(() => refresh());
  let count = 0;
  const load = () => loadFeed(name).then((feed) => {
    const by = new Map();
    for (const f of feed.features) {
      const p = f.properties, g = f.geometry;
      const at = g?.type === 'Point' ? g.coordinates : g?.type === 'Polygon' ? middle(g.coordinates[0]) : null;
      if (!at || !Number.isFinite(at[0]) || !p.date) continue; // a line repeats the points
      if (!by.has(p.id)) by.set(p.id, []);
      by.get(p.id).push({ at, date: p.date, value: p.magnitudeValue, unit: p.magnitudeUnit, title: String(p.title), kind: p.categories?.[0]?.title || '', closed: p.closed, url: webLink(p.sources?.[0]?.url) });
    }
    const rows = [];
    rows.lines = [];
    for (const list of by.values()) {
      list.sort((a, b) => (a.date < b.date ? -1 : 1));
      const e = list[list.length - 1];
      rows.push({ lon: e.at[0], lat: e.at[1], time: Date.parse(e.date), title: e.title, kind: e.kind, closed: e.closed, url: e.url, size: e.value ? `${number(e.value)} ${UNITS[e.unit] || e.unit}` : null });
      if (list.length > 1 && list.length < 400) rows.lines.push(list.map((x) => x.at));
    }
    count = rows.length;
    return rows.sort((a, b) => a.time - b.time);
  });
  const points = pointMap(page, route, m, {
    load, wait: true,
    onRows: () => status.set(tr('{events} listed by NASA.', { events: trn(count, '{n} event', '{n} events') })),
    onFail: () => status.set(tr('{host} did not answer. Check the connection and try again.', { host: m.host })),
  });
  controlsBefore(points.box, h('div.ml-controls', choose, status.el));
  function refresh() { status.set(tr('Asking for the latest events…'), false); points.reload(); }
  let stopTimer = () => {};
  gate(points.box, m, () => { refresh(); stopTimer = every(30, () => points.reload()); });
  return () => { stopTimer(); points.stop(); };
}

// ── Aurora ────────────────────────────────────────────────────────────────

const SIZE = 640, EDGE = 40; // pixels of a polar disc, and the latitude at its rim
const RAD = Math.PI / 180;
// chance of aurora overhead (%) → colour and opacity
const GLOW = [[2, [40, 130, 110], 0.25], [10, [60, 200, 120], 0.6], [30, [150, 235, 90], 0.82], [50, [240, 220, 80], 0.9], [75, [240, 130, 60], 0.94], [100, [225, 60, 80], 0.96]];
function glow(v) {
  if (v < GLOW[0][0]) return null;
  let i = 1;
  while (i < GLOW.length - 1 && v > GLOW[i][0]) i++;
  const [a, ca, oa] = GLOW[i - 1], [b, cb, ob] = GLOW[i];
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return [...ca.map((c, k) => c + (cb[k] - c) * t), (oa + (ob - oa) * t) * 255];
}

/** Azimuthal equidistant around a pole (`north` = 1 or -1), 0° longitude pointing at the bottom in the north. */
const polar = (lon, lat, north) => {
  const r = ((90 - lat * north) / (90 - EDGE)) * (SIZE / 2);
  return [SIZE / 2 + r * Math.sin(lon * RAD), SIZE / 2 + north * r * Math.cos(lon * RAD)];
};
const unpolar = (x, y, north) => {
  const dx = x - SIZE / 2, dy = y - SIZE / 2, r = Math.hypot(dx, dy);
  if (r > SIZE / 2) return null;
  return [Math.atan2(dx, north * dy) / RAD, north * (90 - (r / (SIZE / 2)) * (90 - EDGE))];
};

/** The forecast grid as a function of longitude and latitude (bilinear). */
function grid(coordinates) {
  const v = new Uint8Array(360 * 181);
  for (const [lon, lat, a] of coordinates) v[(((lon % 360) + 360) % 360) + (lat + 90) * 360] = a;
  return (lon, lat) => {
    const x = ((lon % 360) + 360) % 360, y = Math.max(0, Math.min(180, lat + 90));
    const x0 = Math.floor(x), y0 = Math.min(179, Math.floor(y)), fx = x - x0, fy = y - y0;
    const at = (i, j) => v[(i % 360) + j * 360];
    return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
  };
}

function drawDisc(canvas, north, land, chance, sun) {
  const c = canvas.getContext('2d');
  const trace = (ring) => ring.forEach(([lon, lat], i) => { const [x, y] = polar(lon, lat, north); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
  c.clearRect(0, 0, SIZE, SIZE);
  c.save();
  c.beginPath();
  c.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, 2 * Math.PI);
  c.clip();
  c.fillStyle = '#0d1724';
  c.fillRect(0, 0, SIZE, SIZE);
  c.beginPath();
  for (const ring of land) { trace(ring); c.closePath(); }
  c.fillStyle = '#263240';
  c.fill('evenodd');
  // daylight and aurora, one pixel at a time
  const layer = document.createElement('canvas');
  layer.width = layer.height = SIZE;
  const lc = layer.getContext('2d');
  const day = lc.createImageData(SIZE, SIZE);
  const light = lc.createImageData(SIZE, SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const p = unpolar(x + 0.5, y + 0.5, north);
      if (!p) continue;
      const k = (y * SIZE + x) * 4;
      if (sun) {
        const alt = sunAltitude(sun, p[0], p[1]);
        if (alt > -12) day.data.set([150, 185, 225, Math.min(1, (alt + 12) / 12) * 62], k);
      }
      const col = chance && glow(chance(p[0], p[1]));
      if (col) light.data.set(col, k);
    }
  }
  for (const img of [day, light]) { lc.putImageData(img, 0, 0); c.drawImage(layer, 0, 0); }
  c.beginPath();
  for (const ring of land) trace(ring);
  c.strokeStyle = 'rgba(190, 210, 235, .38)';
  c.lineWidth = 1;
  c.stroke();
  c.strokeStyle = 'rgba(190, 210, 235, .16)';
  for (const lat of [50, 60, 70, 80]) { c.beginPath(); c.arc(SIZE / 2, SIZE / 2, ((90 - lat) / (90 - EDGE)) * (SIZE / 2), 0, 2 * Math.PI); c.stroke(); }
  for (let lon = 0; lon < 360; lon += 45) { c.beginPath(); c.moveTo(SIZE / 2, SIZE / 2); c.lineTo(...polar(lon, EDGE, north)); c.stroke(); }
  c.restore();
}

const KP = (k) => (k >= 7 ? tr('strong storm') : k >= 5 ? tr('geomagnetic storm') : k >= 4 ? tr('active') : tr('quiet'));
const KP_COLOR = (k) => (k >= 7 ? '#d8404f' : k >= 5 ? '#f2813f' : k >= 4 ? '#e8d84a' : '#58b96b');
const DAY_NAME = new Intl.DateTimeFormat(dateLang(), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** NOAA's list of the planetary K index, three hours a step: measured, then forecast. */
function kpSteps(list) {
  if (!Array.isArray(list)) return [];
  return list.map((x) => ({ time: Date.parse(`${x?.time_tag}Z`), k: Number(x?.kp), predicted: x?.observed === 'predicted' }))
    .filter((s) => Number.isFinite(s.time) && s.k >= 0 && s.k <= 9);
}

/** The last three days of the index and the three to come, as bars. */
function kpChart(steps) {
  const measured = steps.filter((s) => !s.predicted).slice(-24), coming = steps.filter((s) => s.predicted).slice(0, 24);
  const all = [...measured, ...coming];
  if (!all.length) return null;
  const label = (s) => `${DAY_NAME.format(s.time)} ${new Date(s.time).toISOString().slice(11, 16)} UTC: Kp ${number(s.k, 1)}, ${KP(s.k)}${s.predicted ? tr(' (forecast)') : ''}`;
  const worst = coming.reduce((a, b) => (b.k > a.k ? b : a), coming[0]);
  return h('section.kp-box', h('h2', tr('Storms in the magnetic field')),
    worst ? h('p.ml-desc', tr('Highest forecast: Kp {worst} ({worst2}), {time}.', { worst: number(worst.k, 1), worst2: KP(worst.k), time: DAY_NAME.format(worst.time) })) : null,
    h('div.kp-bars', { role: 'img', 'aria-label': tr('Planetary K index of the last three days and the forecast') },
      all.map((s) => h(`span.kp-bar${s.predicted ? '.kp-next' : ''}`, { title: label(s) }, h('i', { style: { height: `${Math.max(3, (s.k / 9) * 100)}%`, background: KP_COLOR(s.k) } }),
        new Date(s.time).getUTCHours() === 0 ? h('span.kp-day', DAY_NAME.format(s.time).replace(/,? \w+$/, '')) : null))),
    h('p.small.muted', tr('The planetary K index in steps of three hours, from 0 to 9: from 5 it is a geomagnetic storm, and aurora reaches farther from the poles. Faded bars are NOAA’s forecast.')));
}

function aurora(page, route, m) {
  let land = null, chance = null, sun = null, gone = false, forecast = '', busy = false;
  const status = statusBar(() => refresh());
  const after = h('div'), activity = h('div');
  const discs = [[1, tr('Northern hemisphere')], [-1, tr('Southern hemisphere')]].map(([north, label]) => {
    const canvas = h('canvas.au-canvas', { width: SIZE, height: SIZE, role: 'img', 'aria-label': tr('Aurora forecast, {label}', { label: label.toLowerCase() }) });
    const probe = (e) => {
      const r = canvas.getBoundingClientRect();
      const p = unpolar(((e.clientX - r.left) / r.width) * SIZE, ((e.clientY - r.top) / r.height) * SIZE, north);
      if (!p) { hideTip(); return; }
      const alt = sun && sunAltitude(sun, p[0], p[1]);
      showTip(layerTip({ title: coord(...p), lines: chance ? [tr('Chance of aurora overhead: {a}%', { a: number(chance(...p)) }), alt < -12 ? tr('Dark sky') : alt < 0 ? tr('Twilight') : 'Daylight: not visible'] : [tr('No forecast loaded yet')] }), e.clientX, e.clientY);
    };
    canvas.addEventListener('pointermove', probe);
    canvas.addEventListener('pointerdown', (e) => setTimeout(() => probe(e), 30));
    canvas.addEventListener('pointerleave', hideTip);
    return { north, canvas, el: h('figure.au-disc', canvas, h('figcaption', label)) };
  });
  const box = h('div.au-box', discs.map((d) => d.el));
  const scale = h('div.mv-legend.ml-scale', h('div.mv-bar-wrap',
    h('div.mv-bar', { style: { background: `linear-gradient(90deg, ${GLOW.map(([v, c]) => `rgb(${c.join(',')}) ${v}%`).join(', ')})` } }),
    h('div.mv-ticks.ml-ticks', [10, 30, 50, 75, 95].map((v) => h('span', { style: { left: `${v}%` } }, `${v}%`)))),
    h('span.mv-unit', tr('chance of aurora overhead')), h('span.ml-keytext', h('i.ml-sw.au-day'), tr('Daylight')));
  const row = h('div.ml-controls', status.el);
  page.append(h('p.ml-desc', m.desc), row, box, scale, activity, metaLine(m), after);
  addCanvasExport(row, page, () => discs.map((d) => [d.canvas, d.el.querySelector('figcaption').textContent]));

  const paint = () => { if (land) for (const d of discs) drawDisc(d.canvas, d.north, land[d.north > 0 ? 'north' : 'south'], chance, sun); };
  loadLayer('polar').then((p) => { if (gone) return; land = p; paint(); }).catch(() => status.set(tr('The map could not be loaded.'), false));

  function capitals() {
    const list = [];
    for (const e of DB.entities) {
      const cap = DB.standards[e.id]?.capitals?.[0];
      if (cap?.lat == null) continue;
      const v = chance(cap.lon, cap.lat);
      if (v >= 2) list.push({ id: e.id, city: cap.name, v, dark: sunAltitude(sun, cap.lon, cap.lat) < -6 });
    }
    list.sort((a, b) => b.v - a.v);
    clear(after);
    after.appendChild(h('section.ml-top', h('h2', tr('Capitals under the aurora')),
      list.length ? h('div.an-list', list.slice(0, 12).map((x) => h('div.an-pair', flag(x.id), h('span', h('b', x.city), h('span.muted', DB.byId[x.id].name)), h('span.au-v', h('b', `${number(x.v)}%`), h('span.muted', x.dark ? tr('dark sky') : tr('too bright'))))))
        : h('p.ml-desc', tr('No capital has aurora overhead in this forecast. It can still show low on the horizon of places closer to the poles.'))));
  }

  function refresh() {
    if (busy) return;
    busy = true;
    status.set(tr('Asking for the latest forecast…'), false);
    Promise.all([loadFeed('aurora'), loadFeed('kp').catch(() => null)]).then(([a, kp]) => {
      if (gone) return;
      chance = grid(a.coordinates);
      const when = new Date(a['Forecast Time']); // i18n-ignore
      sun = subsolar(when);
      forecast = tr('Forecast for {when}.', { when: utc(when) });
      const steps = kpSteps(kp);
      const last = steps.filter((s) => !s.predicted).pop();
      status.set(`${forecast}${last ? tr(' Planetary K index {last} of 9 ({last2}).', { last: number(last.k, 1), last2: KP(last.k) }) : ''}`);
      paint();
      capitals();
      clear(activity);
      const chart = kpChart(steps);
      if (chart) activity.append(chart);
    }).catch(() => { if (!gone) status.set(`${m.host} did not answer. Check the connection and try again.${forecast ? tr(' Showing the earlier one. {forecast}', { forecast }) : ''}`); })
      .finally(() => { busy = false; });
  }
  let stopTimer = () => {};
  gate(box, m, () => { refresh(); stopTimer = every(5, refresh); });
  return () => { gone = true; stopTimer(); hideTip(); };
}

// ── Photographs from space ────────────────────────────────────────────────
// the satellites that took the daily pictures, newest first: [first day, layer, name]
const DAILY = [['2018-01-05', 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', tr('the NOAA-20 satellite')], ['2000-02-24', 'MODIS_Terra_CorrectedReflectance_TrueColor', tr('NASA’s Terra satellite')]];
const SPAN = 365; // days on the time slider

/** NASA's pictures: the cloudless Blue Marble, or what a satellite saw on any day since 2000. */
function photo(page, route, m) {
  const first = DAILY[DAILY.length - 1][0], last = dayString(1);
  const days = Array.from({ length: SPAN }, (_, i) => dayString(SPAN - i)); // the slider, oldest first
  const valid = (d) => /^\d{4}-\d\d-\d\d$/.test(d || '') && d >= first && d <= last;
  let view = route.query.v === 'day' ? 'day' : 'marble';
  let day = valid(route.query.d) ? route.query.d : last;
  let borders = route.query.b === '1';
  let started = false, gone = false, timer = 0, playing = false, focus = null;
  const status = statusBar(null); // a photo of a past day does not change
  const box = h('div.map-wrap.map-layer.map-photo');
  const sourceOf = (d) => DAILY.find(([from]) => d >= from);
  const layer = () => (view === 'day' ? earthTiles(sourceOf(day)[1], day, 9) : earthTiles('BlueMarble_ShadedRelief_Bathymetry', null, 8));
  const at = (d) => days.indexOf(d);

  // the time line: a slider over the last year, a play button and a date field for any day
  const label = h('output.mv-year');
  const range = h('input.mv-range', { type: 'range', min: '0', max: String(SPAN - 1), step: '1', 'aria-label': tr('Day'),
    oninput: (e) => { pause(); pick(days[Number(e.target.value)], false); }, onchange: () => save() });
  // a date typed by hand reports each digit: the picture is asked once the typing pauses
  let typing = 0;
  const field = h('input.input.ph-date', { type: 'date', min: first, max: last, 'aria-label': tr('Day (UTC)'), onchange: () => {
    clearTimeout(typing);
    typing = setTimeout(() => { if (!gone && valid(field.value) && field.value !== day) { pause(); pick(field.value); } }, 800);
  } });
  const playBtn = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', 'aria-label': tr('Play day by day'), 'aria-pressed': 'false', html: icon('play'), onclick: () => (playing ? pause() : play()) });
  const line = h('div.mv-years.ph-line', playBtn, h('span.mv-y0', tr('A year ago')), range, h('span.mv-y1', tr('Yesterday')), label, field);
  const check = h('label.check', h('input', { type: 'checkbox', checked: borders || undefined, onchange: (e) => { borders = e.target.checked; setQuery({ b: borders ? 1 : '' }); box.classList.toggle('with-borders', borders); } }), h('span', tr('Borders')));
  const choose = segmented([['marble', tr('Without clouds')], ['day', tr('One day')]], view, (v) => { view = v; pause(); setQuery({ v: v === 'day' ? 'day' : '' }); line.hidden = v !== 'day'; if (started) show(); }, tr('Which picture'));
  line.hidden = view !== 'day';
  box.classList.toggle('with-borders', borders);
  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', choose, check, status.el), h('div.ml-timeline', line), box, h('div.ml-legend', h('span.ph-unseen', tr('On one day, the dim parts were not photographed: the winter pole in its long night, and gaps between passes.')), h('span.ml-hint', tr('Zoom in for a sharper picture'))), metaLine(m));

  let tiles = null, beneath = null; // the map reports its view while it is being made
  const map = createMap(box, { globe: true, exportable: true,
    onSelect: (id) => focus.select(id),
    fill: () => 'transparent',
    maxZoom: 128,
    // what a day's satellite did not see is black: under it lies the cloudless picture, darkened
    under: () => '<g class="ph-under"></g><g class="ph-tiles"></g>',
    probe: (x, y, id) => (id ? layerTip({ id, lines: [] }) : null),
    onView: () => { tiles?.refresh(); beneath?.refresh(); },
  });
  tiles = tileLayer(box.querySelector('.map-svg'), box.querySelector('.ph-tiles'));
  beneath = tileLayer(box.querySelector('.map-svg'), box.querySelector('.ph-under'));
  let marble = false;
  function underlay() {
    box.classList.toggle('one-day', view === 'day');
    if (view !== 'day') { beneath.clear(); marble = false; } else if (!marble) { marble = true; beneath.show(earthTiles('BlueMarble_ShadedRelief_Bathymetry', null, 8), 8); }
  }

  function save() { setQuery({ d: day === last ? '' : day }); }
  function mark() {
    const i = at(day);
    range.value = String(i < 0 ? 0 : i);
    range.classList.toggle('off', i < 0);
    label.textContent = day === last ? tr('Yesterday') : day;
    field.value = day;
  }
  function pick(d, keep = true) { day = d; mark(); if (keep) save(); if (started) show(); }
  function show() {
    const asked = `${view} ${day}`;
    status.set(tr('Asking NASA for the picture…'), false);
    const top = view === 'day' ? 9 : 8;
    underlay();
    return tiles.show(layer(), top).then((ok) => {
      if (gone || asked !== `${view} ${day}`) return false;
      if (!ok) { status.set(view === 'day' ? tr('{host} sent no picture for {day}. Try another day, or again later.', { host: m.host, day }) : tr('{host} sent no picture. Try another day, or again later.', { host: m.host })); return false; }
      status.set(view === 'day' ? tr('Seen on {day} (UTC) by {day2}.', { day, day2: sourceOf(day)[2] }) : tr('A year without clouds, put together by NASA.'));
      return true;
    });
  }
  // day by day, each one shown once its picture is in, with the next one asked for meanwhile
  function play() {
    if (at(day) < 0 || day === last) day = days[0];
    playing = true;
    playBtn.setAttribute('aria-pressed', 'true');
    playBtn.innerHTML = icon('pause');
    const step = () => {
      if (!playing || gone) return;
      mark();
      const next = days[at(day) + 1];
      if (next) tiles.preload(earthTiles(sourceOf(next)[1], next, 9), 9);
      show().then(() => {
        if (!playing || gone) return;
        if (!next) { pause(); save(); return; }
        timer = setTimeout(() => { day = next; step(); }, 700);
      });
    };
    step();
  }
  function pause() {
    if (!playing) return;
    playing = false;
    clearTimeout(timer);
    playBtn.setAttribute('aria-pressed', 'false');
    playBtn.innerHTML = icon('play');
    save();
  }
  mark();
  focus = countryFocus(box, map, () => ({ note: tr('A photograph: there are no figures for each country.') }), route.query.country);
  gate(box, m, () => { started = true; show(); });
  return () => { gone = true; playing = false; clearTimeout(timer); clearTimeout(typing); tiles.clear(); beneath.clear(); };
}

// ── Fires ─────────────────────────────────────────────────────────────────

const EARTH = 2 * Math.PI * 6378137;
const dayString = (back) => new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);

function fires(page, route, m) {
  const md = mapData(), W = md.width, H = md.height;
  const days = Array.from({ length: 8 }, (_, i) => dayString(i));
  let day = days.includes(route.query.d) ? route.query.d : days[1];
  let started = false, gone = false, timer = 0, wanted = 0, view = '';
  const status = statusBar(() => whole());
  const box = h('div.map-wrap.map-layer.map-fire');
  const select = h('select.select', { 'aria-label': tr('Day (UTC)'), onchange: () => { day = select.value; setQuery({ d: day === days[1] ? '' : day }); if (started) whole(); } },
    days.map((d, i) => h('option', { value: d, selected: d === day }, i === 0 ? tr('{a} (today, still arriving)', { a: d }) : i === 1 ? tr('{a} (yesterday)', { a: d }) : d)));
  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', select, status.el), box, h('div.ml-legend', h('span.ml-keytext', h('i.ml-sw.fi-dot'), tr('Heat detected')), h('span.ml-hint', tr('Zoom in for a sharper picture'))), metaLine(m));

  let focus = null;
  const map = createMap(box, { globe: true, exportable: true,
    onSelect: (id) => focus.select(id),
    fill: () => '#243040',
    overlay: () => `<image class="fi-world coarse" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/><image class="fi-near sharp-tiles" preserveAspectRatio="none" style="display:none"/>`,
    probe: (x, y, id) => (id ? layerTip({ id, lines: [] }) : null),
    onView: () => { clearTimeout(timer); timer = setTimeout(near, 600); },
  });
  const svg = box.querySelector('.map-svg'), world = box.querySelector('.fi-world'), close = box.querySelector('.fi-near');

  /** The box in Web Mercator metres of a rectangle in map units. */
  const metres = ([x, y, w, hh]) => {
    const unit = EARTH / W;
    const top = (EARTH / (2 * Math.PI)) * Math.log(Math.tan(Math.PI / 4 + (md.latN * Math.PI) / 360));
    return [x * unit - EARTH / 2, top - (y + hh) * unit, (x + w) * unit - EARTH / 2, top - y * unit];
  };
  /** Loads a picture and shows it only if nothing newer was asked for meanwhile. */
  function picture(rect, width, done, fail) {
    const url = firePicture(day, metres(rect), width, Math.round((width * rect[3]) / rect[2]));
    const img = new Image();
    img.onload = () => { if (!gone) done(url); };
    img.onerror = () => { if (!gone) fail?.(); };
    img.src = url;
  }
  function whole() {
    const asked = ++wanted;
    view = '';
    close.style.display = 'none';
    svg.classList.remove('sharp-ready');
    world.removeAttribute('href');
    status.set(tr('Asking for the fires of {day}…', { day }), false);
    picture([0, 0, W, H], 2000, (url) => {
      if (asked !== wanted) return;
      world.setAttribute('href', url);
      status.set(tr('Heat detected on {day} (UTC).', { day }));
      near();
    }, () => { if (asked === wanted) status.set(tr('{host} sent no picture for {day}. Try another day, or again later.', { host: m.host, day })); });
  }
  /** When zoomed in, asks for a picture of just the part on screen. */
  function near() {
    if (!started || gone || !world.getAttribute('href')) return;
    const rect = onScreen(svg)[0].slice();
    rect[0] = Math.max(0, Math.min(W - rect[2], rect[0]));
    const key = `${day} ${rect.join(' ')}`;
    if (rect[2] > W / 2) { close.style.display = 'none'; svg.classList.remove('sharp-ready'); view = ''; return; }
    if (key === view) return;
    view = key;
    close.style.display = 'none';
    svg.classList.remove('sharp-ready');
    picture(rect, 1600, (url) => {
      if (key !== view) return;
      for (const [k, v] of [['x', rect[0]], ['y', rect[1]], ['width', rect[2]], ['height', rect[3]]]) close.setAttribute(k, String(v));
      close.setAttribute('href', url);
      close.style.display = '';
      svg.classList.add('sharp-ready'); // the whole world's picture makes way (CSS; the globe keeps it)
    });
  }
  focus = countryFocus(box, map, () => ({ note: tr('The fire picture comes ready from NASA, so there is no count for each country. Zoom in to look at this one.') }), route.query.country);
  gate(box, m, () => { started = true; whole(); });
  return () => { gone = true; clearTimeout(timer); };
}

// ── NASA layers drawn from square tiles: rain now, floods ─────────────────

/**
 * A NASA layer of the latest hours or of a recent day (m.tiles: { layer, top, days, legend }),
 * drawn over the land in square tiles that get sharper as the map is zoomed.
 */
/** Bars of colour on a shared logarithmic scale of millimetres an hour, one for each kind. */
function rateScales(T) {
  const all = T.scales[0][1];
  const lo = Math.log10(all[0][0]), hi = Math.log10(all[all.length - 1][0]);
  const at = (v) => `${(((Math.log10(v) - lo) / (hi - lo)) * 100).toFixed(1)}%`;
  return h('div.rt-scales',
    T.scales.map(([label, stops]) => h('div.rt-row', h('span.rt-name', label), h('div.rt-bar', { style: { background: `linear-gradient(90deg, ${stops.map(([v, c]) => `${c} ${at(v)}`).join(', ')})` } }))),
    h('div.rt-row', h('span.rt-name'), h('div.rt-ticks', T.ticks.map((v) => h('span', { style: { left: at(v) } }, String(v))))),
    h('div.rt-row', h('span.rt-name'), h('span.muted', tr('millimetres an hour, melted water for snow'))));
}

// how solid each of 32 steps of grey is drawn: dark ground and sea not at all, the last step (no data) not either
const CLOUD_ALPHA = Array.from({ length: 32 }, (_, i) => (i === 31 ? 0 : Math.min(0.95, Math.max(0, (i - 9) / 14)).toFixed(2))).join(' ');

function liveTiles(page, route, m) {
  const T = m.tiles;
  const days = T.days ? Array.from({ length: T.days }, (_, i) => dayString(i + 1)) : null;
  let day = days?.includes(route.query.d) ? route.query.d : days?.[0] ?? null;
  let started = false, gone = false, focus = null, refresh = () => {};
  const status = statusBar(days ? null : () => show());
  const box = h('div.map-wrap.map-layer.map-tiles');
  const select = days ? h('select.select', { 'aria-label': tr('Day (UTC)'), onchange: () => { day = select.value; setQuery({ d: day === days[0] ? '' : day }); if (started) show(); } },
    days.map((d, i) => h('option', { value: d, selected: d === day }, i === 0 ? tr('{a} (yesterday)', { a: d }) : d))) : null;
  // the legend: the classes the layer keeps (T.key), or its scales of colour (T.scales)
  const legend = h('div.ml-legend', T.scales ? rateScales(T) : null, T.key?.map(([c, label]) => h('span.ml-keytext', h('i.ml-sw', { style: `background:${c}` }), label)), h('span.ml-hint', tr('Zoom in for a sharper picture')));
  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', select, status.el), box, legend, metaLine(m));
  let tiles = null, drawnDay;
  const map = createMap(box, { globe: true, exportable: true,
    onSelect: (id) => focus.select(id),
    fill: () => '#243040',
    maxZoom: 2 ** Math.max(0, T.top - 2),
    // 'warm': keeps the red and yellow of a picture (alpha = 4 × (red − blue)), drops blue and grey,
    // and widens each pixel to about a screen pixel and a half, so a small flood still shows on the
    // whole world (grow() below)
    overlay: () => (T.only === 'warm'
      ? '<defs><filter id="lt-warm" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 4 0 -4 0 0"/><feMorphology operator="dilate" radius="6"/></filter></defs><g class="lt-tiles" filter="url(#lt-warm)"></g>'
      : T.only === 'clouds'
        // a grey infrared picture: the brighter, the colder and higher the cloud. Only that is painted, in white,
        // and the pure white EUMETSAT paints where no satellite sees (the poles) is left out
        ? `<defs><filter id="lt-cloud" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 1 0 0 0 0"/><feComponentTransfer><feFuncA type="discrete" tableValues="${CLOUD_ALPHA}"/></feComponentTransfer></filter></defs><g class="lt-tiles" filter="url(#lt-cloud)"></g>`
        : '<g class="lt-tiles"></g>'),
    probe: (x, y, id) => (id ? layerTip({ id, lines: [] }) : null),
    onView: () => { tiles?.refresh(); grow(); },
  });
  tiles = tileLayer(box.querySelector('.map-svg'), box.querySelector('.lt-tiles'));
  function grow() {
    const svg = box.querySelector('.map-svg'), m = box.querySelector('#lt-warm feMorphology');
    if (!m || !svg.clientWidth) return;
    m.setAttribute('radius', ((0.75 * svg.viewBox.baseVal.width) / svg.clientWidth).toFixed(2));
  }
  grow();
  function show() {
    const asked = day;
    status.set(T.only === 'clouds' ? tr('Asking EUMETSAT for the picture…') : tr('Asking NASA for the picture…'), false);
    // these pictures are see-through: another day's leaves before the new one arrives
    if (drawnDay !== undefined && drawnDay !== day) tiles.clear();
    drawnDay = day;
    const urls = T.only === 'clouds' ? cloudTiles(Math.floor(Date.now() / 3600000)) : earthTiles(T.layer, day, T.top, 'png');
    return tiles.show(urls, T.top).then((ok) => {
      if (gone || asked !== day) return;
      // the days on each side are asked ahead (only those: the pictures come from NASA's servers)
      if (days) for (const k of [days.indexOf(day) - 1, days.indexOf(day) + 1]) if (days[k]) tiles.preload(earthTiles(T.layer, days[k], T.top, 'png'), T.top);
      status.set(ok ? (day ? tr('Seen on {day} (UTC).', { day }) : T.now) : tr('{host} sent no picture. Try again later.', { host: m.host }));
    });
  }
  focus = countryFocus(box, map, () => ({ note: tr('A picture from satellites: there are no figures for each country.') }), route.query.country);
  gate(box, m, () => {
    started = true;
    show();
    if (!days) refresh = every(30, show);
  });
  return () => { gone = true; refresh(); tiles.clear(); };
}

// ── Species: where a plant or animal has been recorded (GBIF) ─────────────

// the kingdom of a name → its icon in the search list
const KINDS = { Animalia: ['paw', tr('Animal')], Plantae: ['leaf', tr('Plant')], Fungi: ['mushroom', tr('Fungus')] };

function species(page, route, m) {
  let key = Number(route.query.s) || 0, name = '', records = null;
  let started = false, gone = false, focus = null, asked = 0;
  const status = statusBar(null);
  const box = h('div.map-wrap.map-layer.map-tiles');
  const list = h('div.sp-found');
  const input = h('input.input.sp-search', { type: 'search', placeholder: tr('A plant or animal, e.g. jaguar or Quercus'), 'aria-label': tr('Search for a species'), autocomplete: 'off' });
  let wait = 0;
  input.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(search, 300); });
  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', h('div.sp-box', input, list), status.el), box,
    h('div.ml-legend', h('span.ml-keytext', h('i.ml-sw.sp-few')), tr('Few records'), h('span.ml-keytext', h('i.ml-sw.sp-many')), tr('Many records'), h('span.ml-hint', tr('Each hexagon counts the records made there'))), metaLine(m));
  let tiles = null;
  const map = createMap(box, { globe: true, exportable: true,
    onSelect: (id) => focus.select(id),
    fill: () => '#243040',
    maxZoom: 64,
    overlay: () => '<g class="lt-tiles"></g>',
    probe: (x, y, id) => (id ? layerTip({ id, lines: [] }) : null),
    onView: () => tiles?.refresh(),
  });
  tiles = tileLayer(box.querySelector('.map-svg'), box.querySelector('.lt-tiles'));
  function search() {
    const q = input.value.trim();
    clear(list);
    if (q.length < 2) return;
    if (!started) { list.append(h('p.muted', tr('Press “Load live data” on the map first: the search asks GBIF.'))); return; }
    const n = ++asked;
    findSpecies(q).then((found) => {
      if (gone || n !== asked) return;
      clear(list);
      if (!found.length) { list.append(h('p.muted', tr('Nothing with openly licensed records found.'))); return; }
      for (const f of found.slice(0, 8)) {
        const [ic, kind] = KINDS[f.kingdom] || ['microbe', tr('Other living thing')];
        list.append(h('button.sp-hit', { type: 'button', onclick: () => { key = f.key; name = f.name; records = f.records; input.value = f.label; clear(list); setQuery({ s: key }); show(); } },
          h(`span.sp-kind.sp-${ic}`, { html: icon(ic), title: kind, role: 'img', 'aria-label': kind }),
          h('span.sp-text', h('b', f.label), f.label !== f.name ? h('span.muted', ` ${f.name}`) : null, h('span.muted', ` · ${RANK_NAMES[f.rank] || f.rank}`)),
          f.records != null ? h('span.sp-n', trn(f.records, '{n} record', '{n} records')) : null));
      }
    }).catch(() => { if (!gone && n === asked) list.append(h('p.muted', tr('The search did not answer. Try again.'))); });
  }
  function show() {
    if (!key) { status.set(''); return; }
    if (records === 0) { tiles.clear(); status.set(tr('GBIF has no records of {name} with a place.', { name: name || tr('this species') })); return; }
    status.set(tr('Asking GBIF for the records…'), false);
    tiles.clear(); // the species shown before leaves first
    const asked2 = key;
    tiles.show(speciesTiles(key), 7).then((ok) => {
      if (gone || asked2 !== key) return;
      // GBIF answers an empty tile with no picture, so "nothing" means no open records or no answer.
      // A map that shows says nothing: only trouble is told.
      status.set(ok ? '' : tr('GBIF has no records of {name} to map, or did not answer.', { name: name || tr('this species') }));
    });
  }
  focus = countryFocus(box, map, () => ({ note: tr('Records of a species: there are no figures for each country here.') }), route.query.country);
  gate(box, m, () => {
    started = true;
    if (key) findSpecies(String(key), true).then((f) => { if (gone) return; name = f[0]?.name || ''; records = f[0]?.records ?? null; input.value = f[0]?.label || ''; if (records === 0) show(); }).catch(() => {});
    else if (input.value.trim().length > 1) search(); // typed before agreeing
    show();
  });
  return () => { gone = true; tiles.clear(); };
}
