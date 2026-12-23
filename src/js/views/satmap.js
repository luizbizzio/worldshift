// /map/orbits: satellites where they are now. The space station alone comes from NASA (issmap.js),
// the lists of satellites from the orbits CelesTrak publishes.
//   ?g=starlink   ?sat=25544
import { DB, mapData } from '../data.js';
import { h, segmented } from '../ui.js';
import { createMap, project } from '../map.js';
import { go, setQuery, globeQuery } from '../router.js';
import { issMap, stationRows } from './issmap.js';
import { number } from '../format.js';
import { loadSatellites } from '../live.js';
import { orbitOf, positionOf, minutes } from '../engine/satellite.js';
import { geodetic, place, elevation } from '../engine/orbit.js';
import { layerTip, metaLine } from './layermap.js';
import { countryFocus } from './countrycard.js';
import { gate, statusBar, every } from './livekit.js';
import { tr, trn } from '../i18n.js';

export const GROUPS = [['', tr('Space station')], ['stations', tr('All stations')], ['visual', tr('Brightest')], ['gnss', tr('Navigation')], ['weather', tr('Weather')], ['geo', tr('Geostationary')], ['starlink', tr('Starlink')]];
// CelesTrak asks for one download of a list per update, which comes every two hours
export const FRESH = 2 * 60 * 60 * 1000;
const held = {};

function kept(group) {
  if (held[group]) return held[group];
  try { return JSON.parse(localStorage.getItem(`ws-sat-${group}`)); } catch { return null; }
}
export async function records(group) {
  const old = kept(group);
  if (old && Date.now() - old.at < FRESH) return old;
  const fresh = { at: Date.now(), list: await loadSatellites(group) };
  held[group] = fresh;
  try { localStorage.setItem(`ws-sat-${group}`, JSON.stringify(fresh)); } catch { /* too large for this browser: kept in memory */ }
  return fresh;
}

/**
 * Asks for the other lists one after the other, so that each is there when it is chosen: the largest last, and none
 * for a visitor who saves data. A list younger than two hours is not asked for again.
 */
let warming = false;
export async function warmOrbits() {
  if (warming || navigator.connection?.saveData) return;
  warming = true;
  try {
    for (const [group] of GROUPS) await (group ? records(group) : stationRows());
  } catch { /* the source limits how often it is asked: the rest waits until it is chosen */ } finally { warming = false; }
}

export function satMap(page, route, m) {
  const group = GROUPS.some(([k]) => k === route.query.g) ? route.query.g : '';
  const choose = segmented(GROUPS, group, (g) => go('map', ['orbits'], { g, country: new URLSearchParams(location.search).get('country') || '', ...globeQuery() }, { replace: true }), tr('Which satellites'));
  if (!group) return issMap(page, route, { ...m, ...m.iss }, choose, warmOrbits);
  const md = mapData(), W = md.width, H = md.height;
  let picked = Number(route.query.sat) || 0;
  let list = [], at = 0, gone = false, timer = 0, focus = null, started = false;
  const status = statusBar();
  const box = h('div.map-wrap.map-layer.map-day.map-sat');
  const names = h('datalist', { id: 'sat-names' });
  const find = h('input.input.sat-find', { type: 'search', list: 'sat-names', placeholder: tr('Find a satellite'), 'aria-label': tr('Find a satellite'), disabled: true, onchange: () => { const s = list.find((x) => x.o.name === find.value); if (s) pick(s.o.id); } });
  const info = h('p.iss-now', { 'aria-live': 'polite' });
  page.append(h('p.ml-desc', m.desc),
    h('div.ml-controls', choose, find, names),
    box, info, metaLine(m));

  const map = createMap(box, { globe: true, exportable: true,
    fill: () => '#3c6a58',
    overlay: () => '<path class="sat-track"/><path class="sat-dots"/><path class="sat-pick"/>',
    probe: (x, y, id) => {
      const s = nearest(x, y);
      if (s) return layerTip({ title: s.o.name, lines: [tr('{height} km up', { height: number(s.g.height) }), tr('Once round the Earth in {a} minutes', { a: number(minutes(s.o)) })] });
      return id ? layerTip({ id, lines: [] }) : null;
    },
    onPoint: (x, y, id, scale) => {
      const s = nearest(x, y, scale);
      if (s) pick(s.o.id);
      else if (id) focus.select(id);
    },
  });
  status.over(box);
  const el = (c) => box.querySelector(c);
  const spot = (lon, lat) => project(lon, lat, W, H);
  const shown = (g) => g.lat <= md.latN + 2 && g.lat >= md.latS - 2;
  function nearest(x, y, scale = 1) {
    let best = null, bd = 9 * Math.max(1, scale);
    for (const s of list) {
      if (!s.xy) continue;
      const d = Math.hypot(s.xy[0] - x, s.xy[1] - y);
      if (d < bd) { best = s; bd = d; }
    }
    return best;
  }

  /** Path of the next revolution of one satellite. */
  function track(o, from) {
    let d = '', last = null;
    const span = Math.min(minutes(o), 24 * 60) * 60000;
    for (let k = 0; k <= 180; k++) {
      const g = geodetic(positionOf(o, from + (span * k) / 180));
      if (!shown(g)) { last = null; continue; }
      const [x, y] = spot(g.lon, g.lat);
      d += `${last === null || Math.abs(x - last) > W / 2 ? 'M' : 'L'}${x.toFixed(0)} ${y.toFixed(0)}`;
      last = x;
    }
    return d;
  }
  function tick() {
    if (document.hidden || !list.length) return;
    const now = Date.now();
    let d = '';
    for (const s of list) {
      s.pos = positionOf(s.o, now);
      s.g = geodetic(s.pos);
      s.xy = s.g.height > 80 && shown(s.g) ? spot(s.g.lon, s.g.lat) : null;
      if (s.xy) d += `M${s.xy[0].toFixed(1)} ${s.xy[1].toFixed(1)}h0`;
    }
    el('.sat-dots').setAttribute('d', d);
    box.classList.toggle('sat-many', list.length > 800);
    const s = list.find((x) => x.o.id === picked);
    el('.sat-pick').setAttribute('d', s?.xy ? `M${s.xy[0].toFixed(1)} ${s.xy[1].toFixed(1)}h0` : '');
    el('.sat-track').setAttribute('d', s ? track(s.o, now) : '');
    info.textContent = s ? tr('{name}: {height} km up, once round the Earth in {c} minutes. The line is its next revolution.', { name: s.o.name, height: number(s.g.height), c: number(minutes(s.o)) }) : tr('Click a dot, or find a satellite by name, to see its path.');
  }
  function pick(id) {
    picked = id;
    setQuery({ sat: id });
    tick();
  }

  function load() {
    started = true;
    status.ask(tr('Asking for the orbits…'));
    records(group).then((r) => {
      if (gone) return;
      at = r.at;
      list = r.list.map((x) => ({ o: orbitOf(x) })).filter((s) => s.o);
      names.textContent = '';
      names.append(...list.map((s) => s.o.name).sort().map((n) => h('option', { value: n })));
      find.disabled = false;
      status.done(`${trn(list.length, '{n} satellite', '{n} satellites')} · ${new Date(at).toISOString().slice(11, 16)} UTC`);
      tick();
      focus.refresh();
      warmOrbits();
    }).catch(() => { if (!gone) status.fail(tr('{host} did not answer. It limits how often lists are asked for: try again later.', { host: m.host }), load); });
  }

  /** What is above the capital of a country now. */
  function summary(id) {
    if (!list.length) return null;
    const cap = DB.standards[id]?.capitals?.[0];
    if (cap?.lat == null) return { note: tr('No capital to look from.') };
    const here = place(cap.lon, cap.lat);
    const up = list.filter((s) => s.pos).map((s) => ({ s, e: elevation(here, s.pos) })).filter((x) => x.e > 10).sort((a, b) => b.e - a.e);
    return {
      rows: [[tr('Seen from'), cap.name], [tr('Above it now'), up.length ? number(up.length) : tr('None')]],
      list: up.slice(0, 6).map((x) => tr('{name}: {b}° high', { name: x.s.o.name, b: number(x.e) })),
      note: tr('Satellites of the chosen list more than 10° above the horizon of the capital, day or night. Calculated by WorldShift.'),
    };
  }
  focus = countryFocus(box, map, summary, route.query.country);
  gate(box, m, () => {
    load();
    timer = setInterval(tick, 2000);
  });
  const stop = every(30, () => { if (started && Date.now() - at >= FRESH) load(); });
  return () => { gone = true; clearInterval(timer); stop(); };
}
