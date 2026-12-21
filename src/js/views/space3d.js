// More 3D maps: the third view (?view=3d) of the earthquakes (with the plates that sink), of the
// earthquake hazard and of the satellites; the Moon, Mars, Mercury and Venus (/map/moon, /map/mars, /map/mercury, /map/venus) and the
// stars near the Sun (/map/stars3d).
//   ?x= exaggeration  ?plates=1  ?p=week ?mag=7  ?g= satellite list  ?r= radius of the stars
import { DB } from '../data.js';
import { h, clear, segmented, showTip, hideTip } from '../ui.js';
import { setQuery, go } from '../router.js';
import { number } from '../format.js';
import { loadLayer, loadPoints, pictureURL, assetURL, PGA } from '../maplayers.js';
import { loadFeed } from '../live.js';
import { PERIODS } from './quakeperiods.js';
import { scene3d, direction } from '../gl3d.js';
import { nice } from '../mapscale.js';
import { bodyFacts } from './bodyfacts.js';
import { orbitOf, positionOf, minutes } from '../engine/satellite.js';
import { geodetic } from '../engine/orbit.js';
import { layerTip } from './layermap.js';
import { gate, statusBar, every, jumpSelect } from './livekit.js';
import { records, FRESH, GROUPS } from './satmap.js';
import { hex, ramp, bar, slider, within, loadGrid, nodeAt, place, frame, failed, reader, nodesOfPicture, NODES, drape } from './threekit.js';
import { tr, trn } from '../i18n.js';

/** A ball of one colour, for maps whose subject lies inside or above it. */
function plain(scene, colour) {
  const w = 180, hh = 91, colours = new Uint8Array(w * hh * 3);
  for (let i = 0; i < w * hh; i++) colours.set(colour, i * 3);
  scene.surface({ w, h: hh }, new Float32Array(w * hh), colours);
}

/** The point of `list` [{ at, … }] drawn under the pointer, or null. */
function under(scene, box, list, e, reach = 9) {
  const b = box.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
  let best = null, bd = reach;
  for (const p of list) {
    const [sx, sy, front] = scene.screen(p.at);
    const d = Math.hypot(sx - x, sy - y) - front * 0.5;
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

/** Names floating over the globe: list of { at, text }, the most important first (one that would
 *  cover an earlier one is left out); `seen(depth)` says whether a place shows at all.
 *  Returns { el, set(list), place() }. */
function labels(sceneOf, seen = () => true) {
  const el = h('div.td-labels', { 'aria-hidden': 'true' });
  let list = [];
  function place() {
    const scene = sceneOf();
    if (!scene) return;
    const taken = [];
    for (const l of list) {
      const [x, y, front] = scene.screen(l.at);
      const box = [x + 6, y - 9, x + 22 + l.text.length * 6.2, y + 9];
      const show = seen(front) && !taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
      l.node.hidden = !show;
      if (!show) continue;
      taken.push(box);
      l.node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }
  return {
    el,
    place,
    set(next) { clear(el); list = next.map((l) => ({ ...l, node: h('span.td-label', l.text) })); el.append(...list.map((l) => l.node)); place(); },
  };
}

// ── Earthquakes at their depth, and the plates that sink ──────────────────

const DEEP = [[0, '#ffe066'], [100, '#ff9f43'], [250, '#f2545b'], [450, '#b45cd6'], [700, '#4b7bec']];
const DEPTHS = [[tr('Under 70 km deep'), 0, '#ffd35a'], [tr('70 to 300 km'), 70, '#ff7a45'], [tr('300 km or deeper'), 300, '#b77dff']];

export function quakes(page, route, m) {
  const period = PERIODS.find((p) => p[0] === route.query.p) || null; // none: every strong one since 1950
  const live = period ? { ...m, host: m.live.host } : null;
  let times = within(route.query.x, 1, 4, 2), plates = route.query.plates === '1', least = ['7', '8'].includes(route.query.mag) ? Number(route.query.mag) : 6.5;
  let scene = null, slabs = null, rows = null, shown = [], gone = false, stopTimer = () => {};
  const again = (patch) => go('map', ['earthquakes'], { ...Object.fromEntries(new URLSearchParams(location.search)), ...patch }, { replace: true });
  const legend = h('div.map-legend'), count = h('div.ml-legend');
  const picker = h('span.td-pick');
  const status = period ? statusBar(() => load()) : null;
  const controls = [
    segmented([...PERIODS.map((p) => [p[0], p[1]]), ['', tr('Since 1950')]], period ? period[0] : '', (v) => again({ p: v }), tr('Period')),
    period ? null : segmented([['6.5', tr('6.5 and up')], ['7', tr('7 and up')], ['8', tr('8 and up')]], String(least), (v) => { least = Number(v); setQuery({ mag: v === '6.5' ? '' : v }); plot(); }, tr('Magnitude')),
    segmented([['', tr('Earthquakes')], ['1', tr('With sinking plates')]], plates ? '1' : '', (v) => { plates = v === '1'; setQuery({ plates: v }); if (plates) loadPlates(); plot(); }, tr('Show')),
    picker,
    slider(tr('Depths exaggerated'), { min: 1, max: 4, step: 0.5, value: times }, (v) => (v === 1 ? tr('True to scale') : tr('{a} times', { a: v })), (v) => { times = v; plot(); }, (v) => setQuery({ x: v === 2 ? '' : v })),
    status?.el,
  ].filter(Boolean);
  const { box, state } = frame(page, period ? { ...m, when: '' } : m, controls, legend);
  legend.after(count);
  const at = (lat, lon, depth) => { const k = Math.max(0.05, 1 - (depth * times) / 6371); return direction(lat, lon).map((v) => v * k); };
  const deep = ramp(DEEP);
  const when = (q) => (q.time ? `${new Date(q.time).toISOString().slice(0, 16).replace('T', ' ')} UTC` : String(q.year));
  scene = scene3d(box, { translucent: true, start: [150, 10], label: tr('Earthquakes at their depth in 3D'),
    onPoint: (e) => {
      const p = scene && under(scene, box, shown, e);
      if (!p) { hideTip(); return; }
      showTip(layerTip(p.quake ? { title: tr('Magnitude {mag}, {quake}', { mag: p.quake.mag.toFixed(1), quake: when(p.quake) }), lines: [p.quake.place, tr('{depth} km deep', { depth: number(p.quake.depth) })] } : { title: p.region, lines: [tr('Top of the plate {depth} km down', { depth: number(p.depth) })] }), e.clientX, e.clientY);
    },
    onLeave: hideTip });
  if (!scene) { state.textContent = ''; return () => {}; }
  plain(scene, [62, 92, 140]);
  function plot() {
    const list = (rows || []).filter((q) => (period || q.mag >= least) && Number.isFinite(q.depth));
    const under700 = plates && slabs ? slabs.rows.map(([lon, lat, depth, r]) => ({ at: at(lat, lon, depth), size: 2.1, colour: deep(depth), depth, region: slabs.regions[r] })) : [];
    // over the coloured plates the earthquakes are white; alone they show their depth by colour
    const dots = list.map((q) => ({ at: at(q.lat, q.lon, q.depth), quake: q,
      size: period ? Math.max(2.4, 2.4 + (q.mag - 2.5) * 1.5) : 3.2 + (q.mag - 6.5) * (plates ? 2.4 : 4),
      colour: plates ? [255, 255, 255] : hex(DEPTHS.findLast(([, from]) => q.depth >= from)?.[2] || DEPTHS[0][2]) }));
    shown = under700.concat(dots);
    scene.points(shown);
    clear(legend); clear(count);
    if (plates) legend.append(...bar(DEEP, [0, 100, 250, 450, 700], tr('plates: kilometres down'), [tr('plates: miles down'), 0.621371]).childNodes);
    else count.append(...DEPTHS.map(([label, from, c], i) => h('span.ml-keytext', h('i.ml-sw', { style: { background: c } }), `${label} `, h('span.muted', number(list.filter((q) => q.depth >= from && (i === DEPTHS.length - 1 || q.depth < DEPTHS[i + 1][1])).length)))));
    if (rows) count.append(h('span.ml-hint', `${trn(list.length, '{n} earthquake', '{n} earthquakes')}${plates ? tr(', in white') : ''}`));
  }
  function loadPlates() {
    if (slabs) return;
    loadLayer('slabs').then((d) => {
      if (gone) return;
      slabs = d;
      plot();
      // the middle of each region, to turn the globe to it
      const sums = d.regions.map(() => [0, 0, 0]);
      for (const [lon, lat, , r] of d.rows) direction(lat, lon).forEach((v, i) => { sums[r][i] += v; });
      const middle = (r) => { const [x, y, z] = sums[r], n = Math.hypot(x, y, z); return [(Math.atan2(x, z) * 180) / Math.PI, (Math.asin(y / n) * 180) / Math.PI]; };
      clear(picker);
      picker.append(jumpSelect(tr('Turn to a region'), d.regions.map((name, i) => [i, name]).sort((a, b) => a[1].localeCompare(b[1])), (r) => scene.turnTo(...middle(r))));
    }).catch(failed(state));
  }
  function load() {
    if (!period) {
      loadPoints('earthquakes').then((r) => { if (gone) return; rows = r; plot(); state.textContent = ''; }).catch(failed(state));
      return;
    }
    status.set(tr('Asking for the latest earthquakes…'), false);
    loadFeed(period[2]).then((feed) => {
      if (gone) return;
      rows = feed.features.filter((f) => f.properties.type === 'earthquake' && Number.isFinite(f.properties.mag)).map((f) => ({
        lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], depth: Math.max(0, f.geometry.coordinates[2]),
        mag: f.properties.mag, time: f.properties.time, place: String(f.properties.place || tr('Unnamed place')),
      }));
      plot();
      status.set(tr('{quakes} of {period}.', { quakes: trn(rows.length, '{n} earthquake', '{n} earthquakes'), period: period[3] }));
    }).catch(() => { if (!gone) status.set(tr('{host} did not answer. Check the connection and try again.', { host: live.host })); });
  }
  if (plates) loadPlates();
  if (period) { state.textContent = ''; gate(box, live, () => { load(); stopTimer = every(5, load); }); } else load();
  return () => { gone = true; stopTimer(); hideTip(); scene.destroy(); };
}

// ── Earthquake hazard as terrain ──────────────────────────────────────────

export function shaking(page, route, m) {
  const R = DB.extras.layers.rasters.seismic, rgb = R.colors.map(hex);
  let times = within(route.query.x, 0, 30, 14), scene = null, values = null, gone = false;
  const key = bar(R.colors.map((c, i) => [i, c]), [], tr('calm to violent shaking'));
  const { box, state } = frame(page, m, [slider(tr('Height'), { min: 0, max: 30, step: 1, value: times }, (v) => (v ? `${v}` : tr('Flat')),
    (v) => { times = v; scene?.scale(times / 100); }, (v) => setQuery({ x: v === 14 ? '' : v }))], key);
  const text = (v) => { const i = Math.max(0, PGA.findIndex((x) => x > v) - 1); return tr('{a} to {b} g', { a: PGA[i], b: PGA[i + 1] ?? PGA[i] }); };
  scene = scene3d(box, { start: [100, 20], label: tr('The earthquake hazard in 3D'), ...reader(() => scene, (at) => {
    if (!values) return null;
    const v = nodeAt(NODES, values, at.lat, at.lon);
    return { title: Number.isNaN(v) ? tr('Not modelled here') : tr('About {a}', { a: text(v) }), lines: [place(at.lat, at.lon)] };
  }) });
  if (!scene) { state.textContent = ''; return () => {}; }
  Promise.all([nodesOfPicture(R, pictureURL('seismic')), drape(R, pictureURL('seismic'))]).then(([v, skin]) => {
    if (gone) return;
    values = v;
    const heights = new Float32Array(v.length), colours = new Uint8Array(v.length * 3);
    v.forEach((x, i) => {
      if (Number.isNaN(x)) { colours.set([20, 30, 48], i * 3); return; }
      heights[i] = Math.min(x, 0.9) / 0.9;
      let l = 0;
      while (l < R.values.length - 1 && R.values[l] < x) l++;
      colours.set(rgb[l], i * 3);
    });
    scene.surface(NODES, heights, colours);
    scene.picture(skin); // the colours at the picture's own detail
    scene.scale(times / 100);
    state.textContent = '';
  }).catch(failed(state));
  return () => { gone = true; hideTip(); scene.destroy(); };
}

// ── Satellites at their true height ───────────────────────────────────────

const STATION = 25544; // the International Space Station in the catalogue of satellites
const HEIGHTS = [[0, tr('Under 2,000 km'), '#8fe3c0'], [2000, tr('2,000 to 35,000 km'), '#ffd27a'], [35000, tr('Geostationary and higher'), '#ff8a80']];
const EARTH = 6378.137;

export function satellites(page, route, m) {
  const group = GROUPS.some(([k]) => k === route.query.g) ? route.query.g : '';
  const list = group || 'stations'; // the space station alone is taken from the list of stations
  let sats = [], shown = [], path = [], picked = group ? Number(route.query.sat) || 0 : STATION, scene = null, gone = false, timer = 0, at = 0, started = false;
  const status = statusBar(() => load());
  const legend = h('div.ml-legend');
  const info = h('p.iss-now', { 'aria-live': 'polite' });
  const choose = segmented(GROUPS, group, (g) => go('map', ['orbits'], { g, view: '3d', country: new URLSearchParams(location.search).get('country') || '' }, { replace: true }), tr('Which satellites'));
  const { box, state } = frame(page, m, [choose, status.el], legend);
  state.textContent = '';
  legend.after(info);
  const position = (pos) => [pos[1] / EARTH, pos[2] / EARTH, pos[0] / EARTH];
  scene = scene3d(box, { start: [-30, 25], land: 'rgba(104, 138, 112, .95)', label: tr('Satellites around the Earth in 3D'),
    onPoint: (e) => {
      const p = scene && under(scene, box, shown, e);
      if (e.type === 'pointerup') { picked = p ? p.sat.o.id : 0; tick(); }
      if (p) showTip(layerTip({ title: p.sat.o.name, lines: [tr('{height} km up', { height: number(p.sat.height) }), tr('Once round the Earth in {sat} minutes', { sat: number(minutes(p.sat.o)) })] }), e.clientX, e.clientY); else hideTip();
    },
    onLeave: hideTip });
  if (!scene) return () => {};
  plain(scene, [46, 78, 122]);
  function tick() {
    if (document.hidden || !sats.length) return;
    const now = Date.now(), count = HEIGHTS.map(() => 0);
    shown = [];
    for (const s of sats) {
      const pos = positionOf(s.o, now);
      s.height = geodetic(pos).height;
      if (!(s.height > 80 && s.height < 100000)) continue;
      const k = HEIGHTS.findLastIndex(([from]) => s.height >= from);
      count[k]++;
      shown.push({ at: position(pos), size: s.o.id === picked ? 11 : sats.length > 2000 ? 2.2 : 5.2, colour: s.o.id === picked ? [255, 255, 255] : hex(HEIGHTS[k][2]), sat: s });
    }
    const chosen = sats.find((s) => s.o.id === picked);
    path = [];
    if (chosen) {
      // one revolution ahead, as the Earth turns under it
      const span = Math.min(minutes(chosen.o), 1440) * 60000;
      for (let i = 1; i <= 220; i++) path.push({ at: position(positionOf(chosen.o, now + (span * i) / 220)), size: 2, colour: [235, 240, 250] });
    }
    scene.points([...path, ...shown]);
    clear(legend);
    legend.append(...HEIGHTS.map(([, label, c], i) => (count[i] ? h('span.ml-keytext', h('i.ml-sw', { style: { background: c } }), `${label} `, h('span.muted', number(count[i]))) : null)).filter(Boolean));
    info.textContent = chosen ? tr('{name}: {height} km up, once round the Earth in {chosen} minutes. The dotted line is its next revolution.', { name: chosen.o.name, height: number(chosen.height), chosen: number(minutes(chosen.o)) }) : tr('Press a dot to follow a satellite.');
  }
  function load() {
    started = true;
    status.set(tr('Asking for the orbits…'), false);
    records(list).then((r) => {
      if (gone) return;
      at = r.at;
      sats = r.list.map((x) => ({ o: orbitOf(x) })).filter((s) => s.o && (group || s.o.id === STATION));
      // the view stands back far enough for the highest of the list (the few strays aside)
      const radii = sats.map((s) => s.o.a / EARTH).sort((a, b) => a - b);
      scene.frame(Math.min(7.4, (radii[Math.floor(radii.length * 0.97)] || 1) * 1.1));
      status.set(`${trn(sats.length, '{n} satellite', '{n} satellites')} · ${new Date(at).toISOString().slice(11, 16)} UTC`); // the heights are said to be true on the page already
      tick();
    }).catch(() => { if (!gone) status.set(tr('{host} did not answer. It limits how often lists are asked for: try again later.', { host: m.host })); });
  }
  gate(box, m, () => {
    load();
    timer = setInterval(tick, 2000);
  });
  const stop = every(30, () => { if (started && Date.now() - at >= FRESH) load(); });
  return () => { gone = true; clearInterval(timer); stop(); hideTip(); scene.destroy(); };
}

// ── The Moon and Mars ─────────────────────────────────────────────────────

const BODIES = {
  moon: { grid: 'moon', radius: 1737.4, start: [0, 8], name: tr('The Moon'), first: [tr('Statio Tranquillitatis'), tr('Mare Imbrium'), tr('Tycho'), tr('Copernicus'), tr('Mare Crisium'), tr('Oceanus Procellarum')], from: tr('from the mean radius'), above: (m) => tr('{m} m above the mean radius', { m }), below: (m) => tr('{m} m below the mean radius', { m }), ticks: [-8000, -4000, 0, 4000, 8000] },
  mars: { grid: 'mars', radius: 3389.5, start: [-100, 5], name: tr('Mars'), first: [tr('Olympus Mons'), tr('Valles Marineris'), tr('Hellas Planitia'), tr('Jezero'), tr('Gale'), tr('Elysium Mons'), tr('Arsia Mons'), tr('Argyre Planitia'), tr('Utopia Planitia'), tr('Syrtis Major Planum')], from: tr('from the level surface of Mars'), above: (m) => tr('{m} m above the level surface of Mars', { m }), below: (m) => tr('{m} m below the level surface of Mars', { m }), ticks: [-5000, 0, 5000, 10000, 20000] },
  // (the names of the features are official Latin ones, the same in every language)
  mercury: { grid: 'mercury', radius: 2439.4, start: [160, 20], name: tr('Mercury'), first: ['Caloris Planitia', 'Borealis Planitia', 'Rachmaninoff', 'Rembrandt', 'Beethoven', 'Tolstoj', 'Kuiper', 'Caloris Montes'], from: tr('from the mean radius'), above: (m) => tr('{m} m above the mean radius', { m }), below: (m) => tr('{m} m below the mean radius', { m }), ticks: [-4000, -2000, 0, 2000, 4000] }, // i18n-ignore
  venus: { grid: 'venus', radius: 6051.8, start: [40, 30], name: tr('Venus'), first: ['Maxwell Montes', 'Ishtar Terra', 'Aphrodite Terra', 'Lada Terra', 'Beta Regio', 'Atalanta Planitia', 'Maat Mons', 'Sif Mons', 'Alpha Regio'], from: tr('from the mean radius'), above: (m) => tr('{m} m above the mean radius', { m }), below: (m) => tr('{m} m below the mean radius', { m }), ticks: [-2000, 0, 3000, 6000, 9000] }, // i18n-ignore
};
const KINDS = { Statio: tr('Landing place'), Mare: tr('Sea of lava'), Oceanus: tr('Ocean of lava'), Crater: tr('Crater'), Mons: tr('Mountain'), Vallis: tr('Valley'), Planitia: tr('Plain'), Planum: tr('Plateau'), Terra: tr('Highland'), Rima: tr('Channel'), Chasma: tr('Canyon'), Patera: tr('Volcanic hollow'), Tholus: tr('Dome'), Fossa: tr('Trench'), Mensa: tr('Table mountain'), Chaos: tr('Broken ground'), Rupes: tr('Cliff'), Dorsum: tr('Ridge'), Catena: tr('Chain of craters'), Lacus: tr('Lake of lava'), Sinus: tr('Bay of lava'), Palus: tr('Marsh of lava') };

export function planet(page, route, m) {
  const body = BODIES[m.id];
  let times = within(route.query.x, 1, 20, 8), scene = null, grid = null, names = [], gone = false;
  const picker = h('span.td-pick');
  // Mercury has a second photograph, its colours enhanced to tell the rocks apart
  const kinds = [['photo', m.id === 'venus' ? tr('Radar') : tr('Photo')], ...(m.id === 'mercury' ? [['rocks', tr('Rocks')]] : []), ['height', tr('Height colours')]];
  let look = kinds.some(([v]) => v === route.query.look) ? route.query.look : 'photo';
  let sharp = false; // the finer photographs, once the visitor has come close
  const legend = h('div.map-legend');
  const looks = segmented(kinds, look, (v) => { look = v; setQuery({ look: v === 'photo' ? '' : v }); paint(); }, tr('Surface'));
  const { box, state } = frame(page, m, [looks, picker, slider(tr('Heights exaggerated'), { min: 1, max: 20, step: 1, value: times }, (v) => (v === 1 ? tr('True to scale') : tr('{a} times', { a: v })),
    (v) => { times = v; scene?.scale(times / (body.radius * 1000)); mark(); }, (v) => setQuery({ x: v === 8 ? '' : v }))], legend);
  legend.after(bodyFacts(m.id));
  state.textContent = ''; // the ball comes with its picture in a moment: only a failure is worth a line
  const pictures = {};
  const load = (want) => (pictures[want] ||= new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => { delete pictures[want]; fail(new Error(want)); };
    img.src = assetURL(`${body.grid}-${want}.webp`);
  }));
  /** The photograph, or the heights in colour with their finer shading. */
  function paint() {
    legend.hidden = look !== 'height';
    if (!scene) return;
    const want = sharp && look !== 'height' ? `${look}-sharp` : look, asked = look;
    load(want).then((img) => { if (!gone && look === asked && (sharp || want === asked)) { scene.picture(img); state.textContent = ''; } }).catch(() => { if (!gone) failed(state)(); });
  }
  const lift = (lat, lon) => 1 + (grid ? (nodeAt(grid, grid.heights, lat, lon) * times) / (body.radius * 1000) : 0);
  const spot = (n) => direction(n.lat, n.lon).map((v) => v * (lift(n.lat, n.lon) + 0.012));
  const overlay = labels(() => scene, (front) => front > 0.45);
  /** The smallest named feature the place lies in. */
  const feature = (at) => {
    const d = direction(at.lat, at.lon);
    let best = null;
    for (const n of names) {
      const reach = Math.max(0.012, n.km / 2 / body.radius);
      if (d[0] * n.d[0] + d[1] * n.d[1] + d[2] * n.d[2] >= Math.cos(reach) && (!best || n.km < best.km)) best = n;
    }
    return best;
  };
  scene = scene3d(box, { start: body.start, earth: false, radius: body.radius,
    // not on a phone or a card that cannot hold a picture of 8192 pixels
    onClose: (most) => { if (most >= 8192 && !matchMedia('(max-width: 900px)').matches) { sharp = true; paint(); } }, label: tr('{name} in 3D', { name: body.name }), onRender: () => overlay.place(), ...reader(() => scene, (at) => {
    if (!grid) return null;
    const v = nodeAt(grid, grid.heights, at.lat, at.lon), n = feature(at);
    const m10 = number(Math.abs(Math.round(v / 10) * 10));
    const height = v < 0 ? body.below(m10) : body.above(m10);
    return { title: n ? n.name : place(at.lat, at.lon), lines: [n ? tr('{kind}, {km} km across', { kind: KINDS[n.kind] || n.kind, km: number(n.km) }) : null, height, n ? place(at.lat, at.lon) : null] };
  }) });
  if (!scene) { state.textContent = ''; return () => {}; }
  box.append(overlay.el);
  function mark() {
    // the best known first, then the widest, each kept clear of the others
    const chosen = [];
    for (const n of [...body.first.map((name) => names.find((x) => x.name === name)).filter(Boolean), ...names]) {
      if (chosen.length >= 22) break;
      if (!chosen.some((c) => c.d[0] * n.d[0] + c.d[1] * n.d[1] + c.d[2] * n.d[2] > Math.cos(0.24))) chosen.push(n);
    }
    overlay.set(chosen.map((n) => ({ at: spot(n), text: n.name })));
  }
  Promise.all([loadGrid(body.grid, 'planets'), loadLayer(`${body.grid}-names`),
    // the first picture too: the ball is not shown in the plain colours of its heights and then changed
    load(look).catch(() => {})]).then(([g, found]) => {
    if (gone) return;
    clear(legend);
    legend.append(...bar(g.ramp, body.ticks, tr('metres {from}', { from: body.from }), [tr('feet {from}', { from: body.from }), 3.28084]).childNodes);
    // a small screen gets every second node: a quarter of the triangles
    if (matchMedia('(max-width: 900px)').matches) {
      const w = g.w / 2, hh = (g.h + 1) / 2, half = new Float32Array(w * hh);
      for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) half[j * w + i] = g.heights[j * 2 * g.w + i * 2];
      grid = { w, h: hh, heights: half };
    } else grid = g;
    names = found.rows.map(([name, lat, lon, km, kind]) => ({ name, lat, lon, km, kind, d: direction(lat, lon) }));
    const colour = ramp(g.ramp), colours = new Uint8Array(grid.w * grid.h * 3);
    grid.heights.forEach((v, i) => colours.set(colour(v), i * 3));
    scene.surface(grid, grid.heights, colours);
    paint();
    scene.scale(times / (body.radius * 1000));
    mark();
    const worth = [...new Set([...names.filter((n) => n.kind === 'Statio' || body.first.includes(n.name)), ...names.slice(0, 60)])].sort((a, b) => a.name.localeCompare(b.name));
    picker.append(jumpSelect(tr('Turn to a place'), worth.map((n) => [n, n.name]), (n) => scene.turnTo(n.lon, n.lat)));
  }).catch(failed(state));
  legend.hidden = look !== 'height';
  return () => { gone = true; hideTip(); scene.destroy(); };
}

// ── Stars near the Sun ────────────────────────────────────────────────────

const LY = 3.2616; // light-years in a parsec
const RADII = [['5', tr('Within 16 light-years')], ['', tr('Within 33')], ['25', tr('Within 82')]];
// the colour of a star by its colour index B−V: blue and hot to orange-red and cool
const BV = [[-0.3, '#9bb2ff'], [0, '#cad8ff'], [0.4, '#f8f7ff'], [0.65, '#fff1df'], [1, '#ffd9a8'], [1.4, '#ffbd7a'], [2, '#ff9a5c']];

const AU = 1 / 206265; // the distance from the Earth to the Sun, in parsecs
// the lengths of light the scale of the stars may be written in, in light-years
const LIGHT = [
  [1, (n) => trn(n, '{n} light-year', '{n} light-years')],
  [1 / 365.25, (n) => trn(n, '{n} light-day', '{n} light-days')],
  [1 / 8766, (n) => trn(n, '{n} light-hour', '{n} light-hours')],
  [1 / 525960, (n) => trn(n, '{n} light-minute', '{n} light-minutes')],
];
function lightBar(longest) {
  const [size, say] = LIGHT.find(([s]) => longest >= s) || LIGHT.at(-1);
  const n = nice(longest / size);
  return { length: n * size, text: say(n) };
}

/** Where the Earth is seen from the Sun at an ecliptic longitude of the Sun (radians), in the axes of the picture. */
function earthAt(sun, far) {
  const tilt = 23.439 * (Math.PI / 180);
  return [-Math.sin(sun) * Math.cos(tilt) * far, -Math.sin(sun) * Math.sin(tilt) * far, -Math.cos(sun) * far];
}
/** The ecliptic longitude of the Sun today, to a hundredth of a degree. */
function sunToday(date = new Date()) {
  const days = date.getTime() / 86400000 - 10957.5, rad = Math.PI / 180, g = (357.528 + 0.9856003 * days) * rad;
  return (280.46 + 0.9856474 * days + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
}

export function stars(page, route, m) {
  const chosen = ['5', '25'].includes(route.query.r) ? route.query.r : '';
  const parsecs = Number(chosen || 10);
  let scene = null, shown = [], gone = false;
  const legend = h('div.ml-legend');
  const choose = segmented(RADII, chosen, (r) => go('map', ['stars3d'], { r }, { replace: true }), tr('How far out'));
  const unit = 1.18 / parsecs; // parsecs to the units of the picture
  const far = AU * unit, atEarth = 0.836 / far; // the zoom at which the Earth's orbit fills the picture well
  let view = 'stars', apart = null;
  const views = h('span');
  const chooseView = () => { clear(views); views.append(segmented([['stars', tr('The stars')], ['earth', tr('The Earth')]], view, (v) => { view = v; scene?.zoomTo(v === 'earth' ? atEarth : 1); }, tr('Fly to'))); };
  chooseView();
  const { box, state } = frame(page, m, [choose, views], legend);
  state.textContent = ''; // drawn in a moment: only a failure is worth a line
  const overlay = labels(() => scene);
  const sun = { at: [0, 0, 0], size: 12, colour: [255, 214, 90], star: { name: tr('The Sun'), sun: true } };
  // the Earth at its true place today: from among the stars it is one point with the Sun
  const earth = { at: earthAt(sunToday(), far), size: 5, colour: [86, 156, 255], star: { name: tr('The Earth'), earth: true } };
  let named = [];
  /** One name for the two while they are one point, two names once the zoom has parted them. */
  function placeLabels() {
    if (!scene) return;
    const [ax, ay] = scene.screen(sun.at), [bx, by] = scene.screen(earth.at);
    const now = scene.zoom > atEarth / 40 && Math.hypot(ax - bx, ay - by) > 8;
    if (now !== apart) {
      apart = now;
      overlay.set([...(now ? [{ at: sun.at, text: tr('Sun') }, { at: earth.at, text: tr('Earth') }] : [{ at: sun.at, text: tr('Sun and Earth') }]), ...named]);
    }
    overlay.place();
  }
  scene = scene3d(box, { start: [25, 22], earth: false, label: tr('The stars near the Sun in 3D'),
    span: { per: LY / unit, pick: lightBar }, onRender: placeLabels, maxZoom: atEarth * 3,
    onPoint: (e) => {
      const p = scene && under(scene, box, shown, e);
      if (!p?.star) { hideTip(); return; }
      const s = p.star;
      showTip(layerTip({ title: s.name || tr('A star without a name'), lines: s.sun ? [tr('Our own star, at the centre')] : s.earth ? [tr('Where it is today, 8 light-minutes from the Sun')] : [tr('{LY} light-years away', { LY: number(s.dist * LY, 1) }), s.where ? tr('In {where}', { where: s.where }) : null, s.spect ? tr('Spectral type {spect}', { spect: s.spect }) : null, s.mag <= 6 ? tr('Seen with the naked eye') : tr('Needs a telescope or binoculars')] }), e.clientX, e.clientY);
    },
    onLeave: hideTip });
  if (!scene) { state.textContent = ''; return () => {}; }
  box.append(overlay.el);
  const tone = ramp(BV);
  Promise.all([loadLayer('stars3d'), loadLayer('sky')]).then(([data, sky]) => {
    if (gone) return;
    const constellation = Object.fromEntries(sky.list.map((c) => [c.id, c.name]));
    const rows = data.rows.map((r) => Object.fromEntries(data.cols.map((c, i) => [c, r[i]]))).filter((s) => s.dist <= parsecs);
    // the catalogue's axes (to the spring equinox, 6 hours, the north pole) onto those of the globe
    shown = rows.map((s) => ({ at: [s.y * unit, s.z * unit, s.x * unit], size: Math.max(2.4, Math.min(11, 9.5 - s.absmag * 0.5)) * (parsecs > 10 ? 0.75 : 1), colour: tone(s.ci ?? 0.65), star: { ...s, where: constellation[s.con] } }));
    // faint circles in the plane of the Earth's equator, halfway and at the edge
    const rings = [];
    for (const r of [parsecs / 2, parsecs]) for (let i = 0; i < 240; i++) { const a = (i / 240) * 2 * Math.PI; rings.push({ at: [Math.sin(a) * r * unit, 0, Math.cos(a) * r * unit], size: 1.7, colour: [84, 108, 144] }); }
    const orbit = [];
    for (let i = 0; i < 360; i++) orbit.push({ at: earthAt((i * Math.PI) / 180, far), size: 1.5, colour: [86, 156, 255] });
    scene.points([...rings, ...shown, earth, sun, ...orbit]);
    // stars with a name or a Greek letter, the brightest in our sky first
    const bright = shown.filter((p) => p.star.name && !/^(\d|HIP|HD|Gl|GJ|NN|Wo)/.test(p.star.name)).sort((a, b) => a.star.mag - b.star.mag).slice(0, 18);
    named = bright.map((p) => ({ at: p.at, text: p.star.name }));
    shown = [...shown, sun, earth];
    apart = null;
    scene.render();
    clear(legend);
    legend.append(h('span.ml-keytext', h('i.ml-sw', { style: { background: '#cad8ff' } }), tr('Hot, blue-white')), h('span.ml-keytext', h('i.ml-sw', { style: { background: '#fff1df' } }), tr('Like the Sun')), h('span.ml-keytext', h('i.ml-sw', { style: { background: '#ffbd7a' } }), tr('Cool, orange-red')),
      h('span.ml-hint', tr('{stars} · circles at {a} and {b} light-years', { stars: trn(rows.length, '{n} star', '{n} stars'), a: number((parsecs / 2) * LY), b: number(parsecs * LY) })));
    state.textContent = '';
  }).catch(failed(state));
  return () => { gone = true; hideTip(); scene.destroy(); };
}
