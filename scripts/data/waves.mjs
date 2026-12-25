// What each great tsunami did (NCEI/WDS Global Historical Tsunami Database): the highest water measured along every coast, the deaths of
// each country and the damage. Read by "Follow a wave" (src/js/moving/wave.js).
import path from 'node:path';
import { RAW, readJSON } from '../lib/util.mjs';

const deg = (v) => Math.round(Number(v) * 100) / 100;
// the database's own names of countries that Natural Earth writes another way; territories are found by where they lie
const NAMES = { USA: 'US', UK: 'GB', RUSSIA: 'RU', 'SOUTH KOREA': 'KR', 'NORTH KOREA': 'KP', TURKEY: 'TR', 'MYANMAR (BURMA)': 'MM', 'EAST TIMOR': 'TL', NAOERO: 'NR', UAE: 'AE', TANZANIA: 'TZ', 'CAPE VERDE': 'CV', FRANCE: 'FR', NORWAY: 'NO', PORTUGAL: 'PT', TUVALU: 'TV' };
// "HILO, HAWAII, HI" is Hilo, Hawaii here
const titled = (s) => String(s || '').replace(/, [A-Z]{2}$/, '').toLowerCase().replace(/(^|[\s(\-/.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/\b(Of|The|And|De|Del|La)\b/g, (w, _, i) => (i ? w.toLowerCase() : w)).replace(/ \([\d.]+\)/, '').trim();
const EVERY = 5; // squares to a degree: of the places in one, the highest water stays

/** The great tsunamis since 1850 that crossed a sea: strong earthquakes, great eruptions, and whatever killed a thousand. */
export const great = (e) => e.eventValidity >= 3 && e.year >= 1850 && e.latitude != null && e.longitude != null && e.causeCode !== 8
  && ((e.eqMagnitude >= 8 && e.maxWaterHeight >= 3) || ([4, 5, 6, 7].includes(e.causeCode) && e.maxWaterHeight >= 15) || e.deaths >= 1000);

/** The country a place on or off a coast belongs to: that of the nearest point of any outline within a degree and a half. */
function nearest(ids) {
  const at = new Map();
  for (const f of readJSON(path.join(RAW, 'naturalearth', 'ne_50m_admin_0_countries.geojson')).features) {
    const id = f.properties.ISO_A2_EH;
    if (!ids.has(id)) continue;
    for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) for (const [x, y] of poly[0]) {
      const k = `${Math.floor(x)},${Math.floor(y)}`;
      if (!at.has(k)) at.set(k, []);
      at.get(k).push([x, y, id]);
    }
  }
  return (lon, lat) => {
    let best = null, near = 1.5;
    const c = Math.cos((lat * Math.PI) / 180);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const x0 = ((Math.floor(lon) + a + 540) % 360) - 180;
      for (const [x, y, id] of at.get(`${x0},${Math.floor(lat) + b}`) || []) {
        const d = Math.hypot((((x - lon + 540) % 360) - 180) * c, y - lat);
        if (d < near) { near = d; best = id; }
      }
    }
    return best;
  };
}

export function buildWaves(events, runups, entities) {
  const ids = new Set(entities.map((e) => e.id)), find = nearest(ids);
  const named = new Map([...entities.map((e) => [e.name.toUpperCase(), e.id]), ...Object.entries(NAMES)]);
  const by = new Map();
  for (const r of runups) { if (r.doubtful === 'y' || !r.publish) continue; if (!by.has(r.tsunamiEventId)) by.set(r.tsunamiEventId, []); by.get(r.tsunamiEventId).push(r); }
  const out = {};
  for (const e of events.filter(great)) {
    const list = by.get(e.id) || [], squares = new Map(), told = new Map(), coast = {};
    for (const r of list) {
      const whole = /^ALL OF /.test(r.locationName || ''), here = r.latitude != null && r.longitude != null;
      const id = named.get(r.country) || (/ TERRITORY$/.test(r.country) && ids.has(r.area) ? r.area : here ? find(r.longitude, r.latitude) : null);
      if (id) {
        const c = (coast[id] ||= { height: 0, places: 0, all: 0, homes: 0, allHomes: 0, harmed: 0, allHarmed: 0, worst: 0 });
        if (r.runupHt > c.height) c.height = r.runupHt;
        if (whole) c.all += r.deaths || 0; else c.places += r.deaths || 0;
        c[whole ? 'allHomes' : 'homes'] += r.housesDestroyed || 0;
        c[whole ? 'allHarmed' : 'harmed'] += r.housesDamaged || 0;
        c.worst = Math.max(c.worst, r.damageAmountOrder || 0, r.housesDestroyedAmountOrder || 0);
      }
      if (!here || whole || !(r.runupHt >= 0.1)) continue;
      const k = `${Math.round(r.longitude * EVERY)},${Math.round(r.latitude * EVERY)}`, old = squares.get(k);
      if (!old || r.runupHt > old[2]) squares.set(k, [deg(r.longitude), deg(r.latitude), Math.round(r.runupHt * 10) / 10]);
      // what is told of the square: [name, deaths, homes destroyed, homes damaged, how great the damage]
      const now = [r.deaths || 0, r.housesDestroyed || 0, r.housesDamaged || 0, Math.max(r.damageAmountOrder || 0, r.housesDestroyedAmountOrder || 0)];
      if (now.some(Boolean)) { const t = told.get(k); told.set(k, t ? [now[0] > t[1] ? titled(r.locationName) : t[0], ...now.map((v, i) => Math.max(v, t[i + 1]))] : [titled(r.locationName), ...now]); }
    }
    if (squares.size < 5) continue;
    const lands = Object.entries(coast);
    // of a country, the total the source gives, or that of its places
    let deaths = Object.fromEntries(lands.map(([id, c]) => [id, c.all || c.places]).filter(([, n]) => n));
    const sum = Object.values(deaths).reduce((a, b) => a + b, 0), most = e.deaths || 0;
    // places counted twice, or most of them missing: then no country has a number
    if (sum > most * 1.1 + 5 || sum < most * 0.6) deaths = {};
    // and when they are told of no other country, all belong to the one where the wave began
    const home = named.get(e.country) || null, abroad = lands.some(([id, c]) => id !== home && (c.all || c.places));
    if (most && home && !Object.keys(deaths).length && !abroad && coast[home]) deaths[home] = most;
    // the homes of a country: the total of the source, or as many as are told of its places, below 0 for "at least"
    const houses = (id, c) => [[id === home && e.housesDestroyed, c.allHomes, c.homes], [id === home && e.housesDamaged, c.allHarmed, c.harmed]].map(([total, whole, some]) => total || whole || -some || 0);
    const places = [...squares.entries()].sort(([, a], [, b]) => a[2] - b[2] || a[0] - b[0]);
    out[`${e.year},${deg(e.latitude)},${deg(e.longitude)}`] = {
      height: Math.max(e.maxWaterHeight || 0, ...lands.map(([, c]) => c.height)) || null, injured: e.injuries || null, missing: e.missing || null, homes: e.housesDestroyed || null, harmed: e.housesDamaged || null, damage: e.damageMillionsDollars || null, measured: list.filter((r) => r.runupHt > 0).length,
      coast: Object.fromEntries(lands.filter(([id, c]) => c.height >= 0.1 || deaths[id] || c.worst).map(([id, c]) => [id, [Math.round(c.height * 10) / 10 || null, deaths[id] || 0, ...houses(id, c), c.worst]])),
      places: places.flatMap(([, p]) => p),
      told: Object.fromEntries(places.map(([k], i) => [i, told.get(k)]).filter(([, t]) => t)),
    };
  }
  return out;
}
