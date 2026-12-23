// The live maps: the latest earthquakes, natural events, the aurora forecast and the fires seen by
// satellite (satellites and the space station are in satmap.js and issmap.js).
// Each one waits for the visitor before contacting its source (src/js/live.js).
//   /map/earthquakes?p=week (and its history)     /map/aurora?view=3d or above     /map/fires?d=2026-12-02
import { DB, mapData, normalize } from '../data.js';
import { h, clear, flag, icon, segmented, showTip, hideTip } from '../ui.js';
import { createMap, placeViews, project, unproject } from '../map.js';
import { go, setQuery, globeQuery } from '../router.js';
import { number, dateLang } from '../format.js';
import { loadFeed, warmFeeds, firePicture, earthTiles, cloudTiles, speciesTiles, findSpecies, countRecords } from '../live.js';
import { tileLayer, onScreen } from './tiles.js';
import { loadLayer, loadPoints } from '../maplayers.js';
import { subsolar, sunAltitude, darkRing, HORIZON } from '../engine/sun.js';
import { pointMap, layerTip, metaLine } from './layermap.js';
import { countryFocus } from './countrycard.js';
import { gate, statusBar, persist, every } from './livekit.js';
import { scene3d } from '../gl3d.js';
import { frame, reader, plain } from './threekit.js';
import { satMap } from './satmap.js';
import { PERIODS } from './quakeperiods.js';
import { air } from './livefeeds.js';
import { waves } from './wavemap.js';
import { addCanvasExport } from '../sceneexport.js';
import { tr, trn, LOCALE } from '../i18n.js';

// the ranks of GBIF the search can answer with (src/js/live.js)
const RANK_NAMES = { species: tr('species'), genus: tr('genus'), family: tr('family'), order: tr('order'), class: tr('class'), subspecies: tr('subspecies') };

export function liveMap(page, route, m) {
  if (m.tiles) return liveTiles(page, route, m);
  return { earthquakes, aurora, fires, events, photo, orbits: satMap, species, air, waves }[m.id](page, route, m);
}

const utc = (d) => `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const coord = (lon, lat) => `${Math.abs(lat).toFixed(0)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(0)}°${lon >= 0 ? 'E' : 'W'}`;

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
  const status = statusBar();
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
    onRows: () => { status.done(tr('{quakes} of {period}. Feed of {time}.', { quakes: trn(count, '{n} earthquake', '{n} earthquakes'), period: period[3], time: utc(generated) })); warmFeeds(PERIODS.map((p) => p[2])); }, // the other periods are there when they are chosen
    onFail: () => status.fail(tr('No answer from the source after several tries. Check the connection.'), refresh),
  });
  controlsBefore(points.box, h('div.ml-controls', choose));
  status.over(points.box);
  function refresh() { status.ask(tr('Asking for the latest earthquakes…')); points.reload(); }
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
  const status = statusBar();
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
    onRows: () => { status.done(tr('{events} listed by NASA.', { events: trn(count, '{n} event', '{n} events') })); warmFeeds(['eventsMonth', 'eventsWeek']); },
    onFail: () => status.fail(tr('No answer from the source after several tries. Check the connection.'), refresh),
  });
  controlsBefore(points.box, h('div.ml-controls', choose));
  status.over(points.box);
  function refresh() { status.ask(tr('Asking for the latest events…')); points.reload(); }
  let stopTimer = () => {};
  gate(points.box, m, () => { refresh(); stopTimer = every(30, () => points.reload()); });
  return () => { stopTimer(); points.stop(); };
}

// ── Aurora ────────────────────────────────────────────────────────────────

const SIZE = 640, EDGE = 40; // pixels of a polar disc, and the latitude at its rim
const RAD = Math.PI / 180;
// chance of aurora overhead (%) → colour and opacity
const GLOW = [[1, [40, 130, 110], 0], [4, [44, 150, 112], 0.3], [10, [60, 200, 120], 0.6], [30, [150, 235, 90], 0.82], [50, [240, 220, 80], 0.9], [75, [240, 130, 60], 0.94], [100, [225, 60, 80], 0.96]];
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

/** The flat map, reaching as far south as it does north: the southern lights stand over Antarctica, beyond the edge of the other maps. */
function auroraFlat(page, m, views, scale, tip) {
  const md = mapData(), W = md.width, H = md.height;
  const yEq = project(0, 0, W, H)[1], tall = 2 * yEq;
  // the frame of the other maps: a piece of the world is repeated on the right to fill it
  const wide = tall * (W / H), wrap = ((wide - W) / W) * 360;
  // the projection of the map, which project() ends a little beyond its southern edge
  const spot = (lon, lat) => [((lon + 180) / 360) * W, yEq - (W / (2 * Math.PI)) * Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360))];
  const box = h('div.map-wrap.map-layer.map-day.map-aurora');
  page.append(h('p.ml-desc', m.desc), box, scale, metaLine(m));
  const both = (make) => [0, W].map((dx) => `<g transform="translate(${dx} 0)">${make()}</g>`).join('');
  const map = createMap(box, { exportable: true, height: tall, wrap, poles: true,
    fill: () => '#33453f',
    under: () => `<rect class="au-sea" y="${(H - 2).toFixed(1)}" width="${W}" height="${(tall - H + 2).toFixed(1)}"/><path class="au-south"/>`,
    overlay: () => `<clipPath id="au-clip"><rect width="${wide.toFixed(0)}" height="${tall.toFixed(0)}"/></clipPath><g clip-path="url(#au-clip)"><path class="dn-shade"/><path class="dn-shade"/>${both(() => `<image class="au-light" x="0" y="0" width="${W}" height="${tall.toFixed(1)}" preserveAspectRatio="none"/>`)}</g>`,
    probe: (x, y) => (x < 0 || x >= wide || y < 0 || y > tall ? null : layerTip(tip(...unproject(x % W, y, W, H)))),
  });
  box.append(views);
  loadLayer('polar').then((d) => {
    const lands = d.south.filter((ring) => ring.every(([, lat]) => lat < -56));
    const path = lands.map((ring) => `M${ring.map(([lon, lat]) => spot(lon, lat).map((v) => v.toFixed(0)).join(' ')).join('L')}Z`).join('');
    for (const p of box.querySelectorAll('.au-south')) p.setAttribute('d', path);
  }).catch(() => {});
  return {
    box,
    paint(chance, sun) {
      [HORIZON, -12].forEach((alt, i) => {
        const ring = darkRing(sun, alt).map(([lon, lat]) => spot(lon, lat));
        box.querySelectorAll('.dn-shade')[i].setAttribute('d', [-W, 0, W, 2 * W].map((dx) => `M${ring.map(([x, y]) => `${(x + dx).toFixed(0)} ${y.toFixed(0)}`).join('L')}Z`).join(''));
      });
      if (!chance) return;
      const c = document.createElement('canvas');
      c.width = 1440; c.height = Math.round((1440 * tall) / W);
      const x = c.getContext('2d'), img = x.createImageData(c.width, c.height);
      for (let j = 0, k = 0; j < c.height; j++) {
        const lat = unproject(0, ((j + 0.5) / c.height) * tall, W, H)[1];
        for (let i = 0; i < c.width; i++, k += 4) { const v = Math.abs(lat) > 35 && glow(chance(((i + 0.5) / c.width) * 360 - 180, lat)); if (v) img.data.set(v, k); }
      }
      x.putImageData(img, 0, 0);
      const url = c.toDataURL();
      for (const el of box.querySelectorAll('.au-light')) el.setAttribute('href', url);
    },
    stop() { map.el.remove(); },
  };
}

/** The two discs, each seen from above its pole. */
function auroraDiscs(page, m, views, scale, tip) {
  let land = null, last = [null, null];
  const discs = [[1, tr('Northern hemisphere')], [-1, tr('Southern hemisphere')]].map(([north, label]) => {
    const canvas = h('canvas.au-canvas', { width: SIZE, height: SIZE, role: 'img', 'aria-label': tr('Aurora forecast, {label}', { label: label.toLowerCase() }) });
    const probe = (e) => {
      const r = canvas.getBoundingClientRect();
      const p = unpolar(((e.clientX - r.left) / r.width) * SIZE, ((e.clientY - r.top) / r.height) * SIZE, north);
      if (p) showTip(layerTip(tip(...p)), e.clientX, e.clientY); else hideTip();
    };
    canvas.addEventListener('pointermove', probe);
    canvas.addEventListener('pointerdown', (e) => setTimeout(() => probe(e), 30));
    canvas.addEventListener('pointerleave', hideTip);
    return { north, canvas, el: h('figure.au-disc', canvas, h('figcaption', label)) };
  });
  const controls = h('div.map-controls');
  const box = h('div.au-box', discs.map((d) => d.el), controls, views);
  page.append(h('p.ml-desc', m.desc), box, scale, metaLine(m));
  addCanvasExport(controls, page, () => discs.map((d) => [d.canvas, d.el.querySelector('figcaption').textContent]));
  const paint = (chance, sun) => { last = [chance, sun]; if (land) for (const d of discs) drawDisc(d.canvas, d.north, land[d.north > 0 ? 'north' : 'south'], chance, sun); };
  loadLayer('polar').then((p) => { land = p; paint(...last); }).catch(() => {});
  return { box, paint, stop() {} };
}

/** The Earth with its day and its night, and the aurora standing over it at about its real height (100 to 400 km). */
function auroraGlobe(page, m, views, scale, tip, south) {
  // straight to one pole or the other
  const pole = segmented([['', tr('Northern hemisphere')], ['south', tr('Southern hemisphere')]], south ? 'south' : '', (v) => { setQuery({ pole: v }); scene?.turnTo(-60, v ? -62 : 62); }, tr('Which pole'));
  const { box, state } = frame(page, m, [pole], scale);
  box.append(views);
  state.textContent = '';
  const scene = scene3d(box, { start: [-60, south ? -62 : 62], land: 'rgba(140, 168, 150, .3)', line: 'rgba(190, 210, 235, .3)', label: tr('Aurora'), ...reader(() => scene, (at) => tip(at.lon, at.lat)) });
  if (!scene) return null;
  plain(scene, [13, 22, 36]);
  scene.frame(1.1);
  /** A picture of the whole ball, `w` × `w / 2`, from a colour [r, g, b, a] for each place. */
  const sheet = (w, colour) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = w / 2;
    const x = c.getContext('2d'), img = x.createImageData(w, w / 2);
    for (let j = 0, k = 0; j < w / 2; j++) for (let i = 0; i < w; i++, k += 4) { const v = colour(((i + 0.5) / w) * 360 - 180, 90 - ((j + 0.5) / w) * 360); if (v) img.data.set(v, k); }
    x.putImageData(img, 0, 0);
    return c;
  };
  const NIGHT = [13, 22, 36], DAY = [66, 104, 152];
  return {
    box,
    paint(chance, sun) {
      scene.picture(sheet(720, (lon, lat) => { const f = Math.max(0, Math.min(1, (sunAltitude(sun, lon, lat) + 12) / 20)); return [...NIGHT.map((v, i) => v + (DAY[i] - v) * f), 255]; }));
      if (chance) scene.shells(sheet(1440, (lon, lat) => (Math.abs(lat) > 35 ? glow(chance(lon, lat)) : null)), 1.016, 1.075);
    },
    stop() { scene.destroy(); },
  };
}

function aurora(page, route, m) {
  let chance = null, sun = subsolar(new Date()), gone = false, busy = false;
  const status = statusBar();
  const after = h('div'), activity = h('div');
  // (?v= is how older links say it)
  const old = { south: '3d', poles: 'above' }[route.query.v];
  let view = ['3d', 'above'].includes(route.query.view) ? route.query.view : old || '';
  const viewsOf = (now) => Object.assign(segmented([['', tr('Map')], ['3d', '3D'], ['above', tr('From above')]], now, (v) => go('map', ['aurora'], { view: v }, { replace: true }), tr('Show as')), { className: 'seg map-views' }); // i18n-ignore
  const scale = h('div.mv-legend.ml-scale', h('div.mv-bar-wrap',
    h('div.mv-bar', { style: { background: `linear-gradient(90deg, ${GLOW.map(([v, c]) => `rgb(${c.join(',')}) ${v}%`).join(', ')})` } }),
    h('div.mv-ticks.ml-ticks', [10, 30, 50, 75, 95].map((v) => h('span', { style: { left: `${v}%` } }, `${v}%`)))),
    h('span.mv-unit', tr('chance of aurora overhead')), h('span.ml-keytext', h('i.ml-sw.au-day'), tr('Daylight')));
  /** What is told of a place pointed at. */
  const tip = (lon, lat) => {
    const alt = sunAltitude(sun, lon, lat);
    return { title: coord(lon, lat), lines: chance ? [tr('Chance of aurora overhead: {a}%', { a: number(chance(lon, lat)) }), alt < -12 ? tr('Dark sky') : alt < 0 ? tr('Twilight') : tr('Daylight')] : [tr('No forecast loaded yet')] };
  };
  let views = viewsOf(view);
  let picture = view === '3d' ? auroraGlobe(page, m, views, scale, tip, route.query.pole === 'south' || route.query.v === 'south') : view ? null : auroraFlat(page, m, views, scale, tip);
  if (!picture) { clear(page); view = 'above'; views = viewsOf(view); picture = auroraDiscs(page, m, views, scale, tip); } // also where 3D graphics are missing
  // the forecast of now, or what the magnetic index says of the years since 1932 (m.eras)
  const eras = segmented(m.eras, 'now', (v) => go('map', ['aurora'], { era: v === 'now' ? '' : v, view: view ? '' : new URLSearchParams(location.search).get('view') || '' }), m.erasLabel || tr('Which view'));
  const row = page.querySelector(':scope > .ml-controls');
  if (row) row.prepend(eras); else page.querySelector('.ml-desc').after(h('div.ml-controls', eras));
  placeViews(views, picture.box);
  const { box, paint } = picture;
  status.over(box);
  page.append(activity, after);
  paint(null, sun);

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
    if (!chance) status.ask(tr('Asking for the latest forecast…'));
    Promise.all([loadFeed('aurora'), loadFeed('kp').catch(() => null)]).then(([a, kp]) => {
      if (gone) return;
      chance = grid(a.coordinates);
      const when = new Date(a['Forecast Time']); // i18n-ignore
      sun = subsolar(when);
      const steps = kpSteps(kp);
      const last = steps.filter((s) => !s.predicted).pop();
      status.done(`${tr('Forecast for {when}.', { when: utc(when) })}${last ? tr(' Planetary K index {last} of 9 ({last2}).', { last: number(last.k, 1), last2: KP(last.k) }) : ''}`);
      paint(chance, sun);
      capitals();
      clear(activity);
      const chart = kpChart(steps);
      if (chart) activity.append(chart);
    }).catch(() => { if (!gone) status.fail(tr('No answer from the source after several tries. Check the connection.'), refresh); })
      .finally(() => { busy = false; });
  }
  let stopTimer = () => {};
  gate(box, m, () => { refresh(); stopTimer = every(5, refresh); });
  return () => { gone = true; stopTimer(); hideTip(); picture.stop(); };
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
  const status = statusBar(); // a photo of a past day does not change
  let missed = '';
  const box = h('div.map-wrap.map-layer.map-photo');
  const sourceOf = (d) => DAILY.find(([from]) => d >= from);
  const layer = () => (view === 'day' ? earthTiles(sourceOf(day)[1], day, 9) : earthTiles('BlueMarble_ShadedRelief_Bathymetry', null, 8));
  const at = (d) => days.indexOf(d);

  // the time line: a slider over the last year, a play button and a date field for any day
  // (the date stands in the field: the same words for a reader of the screen and for the saved picture)
  const label = h('output.mv-year.sr-only');
  const range = h('input.mv-range', { type: 'range', min: '0', max: String(SPAN - 1), step: '1', 'aria-label': tr('Day'),
    oninput: (e) => { pause(); pick(days[Number(e.target.value)], false); }, onchange: () => save() });
  // a date typed by hand reports each digit: the picture is asked once the typing pauses
  let typing = 0;
  const field = h('input.input.ph-date', { type: 'date', min: first, max: last, 'aria-label': tr('Day (UTC)'), onchange: () => {
    clearTimeout(typing);
    typing = setTimeout(() => { if (!gone && valid(field.value) && field.value !== day) { pause(); pick(field.value); } }, 800);
  } });
  const playBtn = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', 'aria-label': tr('Play day by day'), 'aria-pressed': 'false', html: icon('play'), onclick: () => (playing ? pause() : play()) });
  const line = h('div.mv-years.ph-line', playBtn, range, field, label);
  const check = h('label.check', h('input', { type: 'checkbox', checked: borders || undefined, onchange: (e) => { borders = e.target.checked; setQuery({ b: borders ? 1 : '' }); box.classList.toggle('with-borders', borders); } }), h('span', tr('Borders')));
  const choose = segmented([['marble', tr('Without clouds')], ['day', tr('One day')]], view, (v) => { view = v; pause(); setQuery({ v: v === 'day' ? 'day' : '' }); line.hidden = v !== 'day'; if (started) show(); }, tr('Which picture'));
  line.hidden = view !== 'day';
  box.classList.toggle('with-borders', borders);
  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', choose, check), h('div.ml-timeline', line), box, h('div.ml-legend', h('span.ph-unseen', tr('On one day, the dim parts were not photographed: the winter pole in its long night, and gaps between passes.')), h('span.ml-hint', tr('Zoom in for a sharper picture'))), metaLine(m));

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
  status.over(box);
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
    label.textContent = day;
    range.setAttribute('aria-valuetext', day);
    field.value = day;
  }
  function pick(d, keep = true) { day = d; missed = ''; mark(); if (keep) save(); if (started) show(); }
  function show() {
    const asked = `${view} ${day}`;
    status.ask(tr('Asking NASA for the picture…'));
    const top = view === 'day' ? 9 : 8;
    underlay();
    const mine = () => !gone && asked === `${view} ${day}`;
    const older = view === 'day' && at(day) >= SPAN - 2 ? days[at(day) - 1] : null; // the newest pictures may not be out yet
    return persist(() => tiles.show(layer(), top), mine, playing ? 1 : older ? 2 : 5).then((ok) => {
      if (!mine()) return false;
      if (!ok && older && !playing) { missed ||= day; day = older; mark(); return show(); }
      if (!ok) { status.fail(view === 'day' ? tr('{host} sent no picture for {day}. Try another day, or again later.', { host: m.host, day }) : tr('{host} sent no picture. Try again later.', { host: m.host }), show); return false; }
      status.done(view === 'day' ? `${missed ? `${tr('There is no picture of {day} yet, so this is the last one there is.', { day: missed })} ` : ''}${tr('Seen on {day} (UTC) by {day2}.', { day, day2: sourceOf(day)[2] })}` : tr('A year without clouds, put together by NASA.'));
      // the days on each side are asked ahead
      if (view === 'day' && !playing && at(day) >= 0) for (const d of [days[at(day) - 1], days[at(day) + 1]]) if (d) tiles.preload(earthTiles(sourceOf(d)[1], d, 9), 9);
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
  let started = false, gone = false, timer = 0, wanted = 0, view = '', missed = ''; // missed: the day asked for that has no picture yet
  const status = statusBar();
  const box = h('div.map-wrap.map-layer.map-fire');
  const select = h('select.select.ml-day', { 'aria-label': tr('Day (UTC)'), onchange: () => { day = select.value; missed = ''; setQuery({ d: day === days[1] ? '' : day }); if (started) whole(); } },
    days.map((d, i) => h('option', { value: d, selected: d === day }, i === 0 ? tr('{a} (today, still arriving)', { a: d }) : i === 1 ? tr('{a} (yesterday)', { a: d }) : d)));
  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', select), box, h('div.ml-legend', h('span.ml-keytext', h('i.ml-sw.fi-dot'), tr('Heat detected')), h('span.ml-hint', tr('Zoom in for a sharper picture'))), metaLine(m));

  let focus = null;
  const map = createMap(box, { globe: true, exportable: true,
    onSelect: (id) => focus.select(id),
    fill: () => '#243040',
    overlay: () => `<image class="fi-world coarse" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/><image class="fi-near sharp-tiles" preserveAspectRatio="none" style="display:none"/>`,
    probe: (x, y, id) => (id ? layerTip({ id, lines: [] }) : null),
    onView: () => { clearTimeout(timer); timer = setTimeout(near, 600); },
  });
  status.over(box);
  const svg = box.querySelector('.map-svg'), world = box.querySelector('.fi-world'), close = box.querySelector('.fi-near');

  /** The box in Web Mercator metres of a rectangle in map units. */
  const metres = ([x, y, w, hh]) => {
    const unit = EARTH / W;
    const top = (EARTH / (2 * Math.PI)) * Math.log(Math.tan(Math.PI / 4 + (md.latN * Math.PI) / 360));
    return [x * unit - EARTH / 2, top - (y + hh) * unit, (x + w) * unit - EARTH / 2, top - y * unit];
  };
  /** Loads a picture and shows it only if nothing newer was asked for meanwhile. */
  function picture(rect, width, done, fail, still, tries = 5) {
    const url = firePicture(day, metres(rect), width, Math.round((width * rect[3]) / rect[2]));
    const img = new Image();
    img.onload = () => { if (!gone) done(url); };
    // up to five times, then it is said
    img.onerror = () => { if (gone) return; if (tries > 1) setTimeout(() => { if (!gone && still()) picture(rect, width, done, fail, still, tries - 1); }, tries === 2 ? 700 : 500 * 2 ** (6 - tries)); else fail?.(); };
    img.src = url;
  }
  function whole() {
    const asked = ++wanted;
    view = '';
    close.style.display = 'none';
    svg.classList.remove('sharp-ready');
    world.removeAttribute('href');
    status.ask(tr('Asking for the fires of {day}…', { day }));
    // NASA puts out a day's picture some hours into it: the last days are asked twice, and then the day before is shown
    const older = days[days.indexOf(day) + 1], fresh = days.indexOf(day) < 3 && older;
    picture([0, 0, W, H], 2000, (url) => {
      if (asked !== wanted) return;
      world.setAttribute('href', url);
      status.done(`${missed ? `${tr('There is no picture of {day} yet, so this is the last one there is.', { day: missed })} ` : ''}${tr('Heat detected on {day} (UTC).', { day })}`);
      near();
      // the days on each side are asked ahead
      for (const d of [days[days.indexOf(day) - 1], days[days.indexOf(day) + 1]]) if (d) new Image().src = firePicture(d, metres([0, 0, W, H]), 2000, Math.round((2000 * H) / W));
    }, () => {
      if (asked !== wanted) return;
      if (fresh) { missed ||= day; day = select.value = older; whole(); return; }
      status.fail(tr('{host} sent no picture for {day}. Try another day, or again later.', { host: m.host, day }), whole);
    }, () => asked === wanted, fresh ? 2 : 5);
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
  let started = false, gone = false, focus = null, turn = 0, refresh = () => {}, missed = '';
  const status = statusBar();
  const box = h('div.map-wrap.map-layer.map-tiles');
  const select = days ? h('select.select.ml-day', { 'aria-label': tr('Day (UTC)'), onchange: () => { day = select.value; missed = ''; setQuery({ d: day }); if (started) show(); } },
    days.map((d, i) => h('option', { value: d, selected: d === day }, i === 0 ? tr('{a} (yesterday)', { a: d }) : d))) : null;
  // the legend: the classes the layer keeps (T.key), or its scales of colour (T.scales)
  const legend = h('div.ml-legend', T.scales ? rateScales(T) : null, T.key?.map(([c, label]) => h('span.ml-keytext', h('i.ml-sw', { style: `background:${c}` }), label)), h('span.ml-hint', tr('Zoom in for a sharper picture')));
  page.append(...[h('p.ml-desc', m.desc), select && h('div.ml-controls', select), box, legend, metaLine(m)].filter(Boolean));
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
  status.over(box);
  tiles = tileLayer(box.querySelector('.map-svg'), box.querySelector('.lt-tiles'));
  function grow() {
    const svg = box.querySelector('.map-svg'), m = box.querySelector('#lt-warm feMorphology');
    if (!m || !svg.clientWidth) return;
    m.setAttribute('radius', ((0.75 * svg.viewBox.baseVal.width) / svg.clientWidth).toFixed(2));
  }
  grow();
  function show() {
    status.ask(T.only === 'clouds' ? tr('Asking EUMETSAT for the picture…') : tr('Asking NASA for the picture…'));
    // these pictures are see-through: another day's leaves before the new one arrives
    if (drawnDay !== undefined && drawnDay !== day) tiles.clear();
    drawnDay = day;
    const urls = T.only === 'clouds' ? cloudTiles(Math.floor(Date.now() / 3600000)) : earthTiles(T.layer, day, T.top, 'png');
    const n = ++turn, mine = () => !gone && n === turn;
    // the newest days may not be out yet: they are asked twice, and then the day before is shown
    const older = days?.[days.indexOf(day) + 1], fresh = days?.indexOf(day) < 3 && older;
    return persist(() => tiles.show(urls, T.top), mine, fresh ? 2 : 5).then((ok) => {
      if (!mine()) return;
      if (!ok && fresh) { missed ||= day; day = select.value = older; show(); return; }
      // the days on each side are asked ahead (only those: the pictures come from NASA's servers)
      if (days) for (const k of [days.indexOf(day) - 1, days.indexOf(day) + 1]) if (days[k]) tiles.preload(earthTiles(T.layer, days[k], T.top, 'png'), T.top);
      if (ok) status.done(day ? `${missed ? `${tr('There is no picture of {day} yet, so this is the last one there is.', { day: missed })} ` : ''}${tr('Seen on {day} (UTC).', { day })}` : T.now);
      else status.fail(tr('{host} sent no picture. Try again later.', { host: m.host }), show);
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

/** The most recorded species with their names in the language of the page and in English: [{ key, name, label, rank, kingdom, records, find }]. */
async function loadSpecies() {
  const { rows, kingdoms, languages } = await loadLayer('species');
  const [own, en] = await Promise.all([languages.includes(LOCALE) && LOCALE !== 'en' ? loadLayer(`species-${LOCALE}`) : [], loadLayer('species-en')]);
  return rows.map(([key, name, kingdom, records], i) => {
    const names = [own[i], en[i]].filter(Boolean).flatMap((v) => v.split('|'));
    return { key, name, label: names[0] || name, rank: 'species', kingdom: kingdoms[kingdom], records, names, find: [...names, name].map(normalize) };
  });
}

function species(page, route, m) {
  let key = Number(route.query.s) || 0, name = '', records = null;
  let started = false, gone = false, focus = null, asked = 0;
  const status = statusBar();
  const box = h('div.map-wrap.map-layer.map-tiles');
  const list = h('div.sp-found');
  const input = h('input.input.sp-search', { type: 'search', placeholder: tr('A plant or animal, e.g. jaguar or Quercus'), 'aria-label': tr('Search for a species'), autocomplete: 'off' });
  // the scientific name of the species chosen, beside its common name in the box (an unseen copy of that keeps its place)
  const latin = h('span.sp-latin', { id: 'sp-latin' });
  input.setAttribute('aria-describedby', 'sp-latin');
  const put = (label, sci) => { input.value = label; input.title = sci && sci !== label ? `${label} (${sci})` : ''; input.dataset.chosen = input.title || label; clear(latin); if (input.title) latin.append(h('span.sp-gap', { 'aria-hidden': 'true' }, label), h('i', { lang: 'la', dir: 'ltr' }, sci)); };
  let asking = 0;
  input.addEventListener('input', () => { clear(latin); input.title = ''; delete input.dataset.chosen; search(); });
  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', h('div.sp-box', input, latin, list)), box,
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
  status.over(box);
  tiles = tileLayer(box.querySelector('.map-svg'), box.querySelector('.lt-tiles'));
  const met = new Map(); // every species the searches of this visit found on GBIF: key → species
  let common = []; // the most recorded species, kept on this site: they answer the search at once
  loadSpecies().then((all) => { if (gone) return; common = all; if (document.activeElement === input && input.value.trim().length > 1) search(); }).catch(() => {});
  /** Those at hand whose names have the text: the exact name first, then names and words that start with it, the most recorded of each before. */
  const known = (q) => {
    const t = normalize(q), hits = [];
    const fit = (n) => (n === t ? 0 : n.startsWith(t) ? 1 : n.includes(` ${t}`) ? 2 : t.length > 2 && n.includes(t) ? 3 : 9);
    for (const f of common) {
      // by its first name before its other ones; the name that has the text is the one shown
      let best = 9, at = 0;
      f.find.forEach((n, i) => { const w = fit(n) + (i ? 0.5 : 0); if (w < best) { best = w; at = i; } });
      if (best < 9) hits.push([best, at && at < f.names.length ? { ...f, label: f.names[at] } : f]);
    }
    for (const f of met.values()) if (!hits.some(([, o]) => o.key === f.key)) { const w = Math.min(fit(normalize(f.label)), fit(normalize(f.name))); if (w < 9) hits.push([w + 0.5, f]); }
    return hits.sort((x, y) => x[0] - y[0]).slice(0, 8).map(([, f]) => f);
  };
  function offer(found, more = false) {
    if (!more) clear(list);
    for (const f of found) {
      const [ic, kind] = KINDS[f.kingdom] || ['microbe', tr('Other living thing')];
      const count = h('span.sp-n');
      const hit = h('button.sp-hit', { type: 'button', onclick: () => { asked++; key = f.key; name = f.name; records = f.records; put(f.label, f.name); clear(list); setQuery({ s: key }); if (started) show(); } },
        h(`span.sp-kind.sp-${ic}`, { html: icon(ic), title: kind, role: 'img', 'aria-label': kind }),
        h('span.sp-text', h('b', f.label), f.label !== f.name ? h('span.muted', ` ${f.name}`) : null, h('span.muted', ` · ${RANK_NAMES[f.rank] || f.rank}`)),
        count);
      list.append(hit);
      // the count comes after the name, and a name with nothing to map leaves the list
      const say = (n) => { f.records = n; if (n === 0) { hit.remove(); if (!list.children.length) list.append(h('p.muted', tr('Nothing with openly licensed records found.'))); } else if (n != null) count.textContent = trn(n, '{n} record', '{n} records'); };
      if (f.records != null) say(f.records); else countRecords(f).then(say);
    }
  }
  function search() {
    const q = input.value.trim(), n = ++asked;
    clearTimeout(asking);
    clear(list);
    if (q.length < 2) return;
    const at = known(q);
    if (at.length) offer(at);
    if (at.length >= 8) return;
    if (!started) { if (!at.length) list.append(h('p.muted', tr('Press “Just once” or “Always” on the map first: the search asks GBIF.'))); return; }
    // the rest of GBIF's names, after a pause in the typing
    if (!at.length) list.append(h('p.muted', tr('Searching…')));
    asking = setTimeout(() => findSpecies(q).then((found) => {
      if (gone || n !== asked) return;
      for (const f of found) if (!met.has(f.key)) met.set(f.key, f);
      const more = found.filter((f) => !at.some((o) => o.key === f.key)).slice(0, 8 - at.length);
      if (!at.length) clear(list);
      if (more.length) offer(more, true); else if (!at.length) list.append(h('p.muted', tr('Nothing with openly licensed records found.')));
    }).catch(() => { if (!gone && n === asked && !at.length) { clear(list); list.append(h('p.muted', tr('The search did not answer. Try again.'))); } }), 250);
  }
  function show() {
    if (!key) { status.done(); return; }
    if (records === 0) { tiles.clear(); status.fail(tr('GBIF has no records of {name} with a place.', { name: name || tr('this species') })); return; }
    status.ask(tr('Asking GBIF for the records…'));
    tiles.clear(); // the species shown before leaves first
    const asked2 = key;
    // GBIF draws some squares slowly: the notice leaves with the first one, and the others join as they come
    tiles.show(speciesTiles(key), 7, () => { if (!gone && asked2 === key) status.done(); }).then((ok) => {
      if (gone || asked2 !== key) return;
      // GBIF answers an empty tile with no picture, so "nothing" means no open records or no answer.
      // A map that shows says nothing: only trouble is told.
      if (ok) status.done();
      else status.fail(tr('GBIF has no records of {name} to map, or did not answer.', { name: name || tr('this species') }), show);
    });
  }
  focus = countryFocus(box, map, () => ({ note: tr('Records of a species: there are no figures for each country here.') }), route.query.country);
  gate(box, m, () => {
    started = true;
    if (key) findSpecies(String(key), true).then((f) => { if (gone) return; name = f[0]?.name || ''; records = f[0]?.records ?? null; put(f[0]?.label || '', name); if (records === 0) show(); }).catch(() => {});
    else if (input.value.trim().length > 1) search(); // typed before agreeing
    show();
  });
  return () => { gone = true; tiles.clear(); };
}
