import { tr, LOCALE } from './i18n.js';
import { store } from './store.js';
import { normalize } from './data.js';
// Data that changes by the hour, asked for by the visitor's browser straight from the public
// source: no server of ours in between, no key. Nothing is requested until the visitor says so,
// and only the addresses listed here (the Content Security Policy allows their hosts).
const USGS = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/';
const SWPC = 'https://services.swpc.noaa.gov/';
const EONET = 'https://eonet.gsfc.nasa.gov/api/v3/events/geojson?status=all&days=';
const SSC = 'https://sscweb.gsfc.nasa.gov/WS/sscr/2/locations/iss/';
const CELESTRAK = 'https://celestrak.org/NORAD/elements/gp.php';
const GIBS = 'https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi';
const AIR = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const MARINE = 'https://marine-api.open-meteo.com/v1/marine';
const EUMETVIEW = 'https://view.eumetsat.int/geoserver/wms';

export const FEEDS = {
  quakesDay: `${USGS}2.5_day.geojson`,
  quakesWeek: `${USGS}2.5_week.geojson`,
  quakesMonth: `${USGS}4.5_month.geojson`,
  aurora: `${SWPC}json/ovation_aurora_latest.json`,
  kp: `${SWPC}products/noaa-planetary-k-index-forecast.json`,
  eventsWeek: `${EONET}7`,
  eventsMonth: `${EONET}30`,
};

/** Every server a live map can contact: allowed by the Content Security Policy and listed on /privacy. */
export const HOSTS = {
  connect: ['https://earthquake.usgs.gov', 'https://services.swpc.noaa.gov', 'https://eonet.gsfc.nasa.gov', 'https://sscweb.gsfc.nasa.gov', 'https://celestrak.org', 'https://api.gbif.org', 'https://air-quality-api.open-meteo.com', 'https://marine-api.open-meteo.com'],
  img: ['https://gibs.earthdata.nasa.gov', 'https://api.gbif.org', 'https://view.eumetsat.int'],
  owner: {
    'https://earthquake.usgs.gov': tr('U.S. Geological Survey: earthquakes'),
    'https://services.swpc.noaa.gov': tr('NOAA: aurora'),
    'https://eonet.gsfc.nasa.gov': tr('NASA: natural events'),
    'https://sscweb.gsfc.nasa.gov': tr('NASA: space station'),
    'https://celestrak.org': tr('CelesTrak: satellite orbits'),
    'https://gibs.earthdata.nasa.gov': tr('NASA: fires, rain, floods and satellite photos'),
    'https://api.gbif.org': tr('GBIF: where species have been recorded'),
    'https://air-quality-api.open-meteo.com': tr('Open-Meteo: air quality'),
    'https://marine-api.open-meteo.com': tr('Open-Meteo: waves'),
    'https://view.eumetsat.int': tr('EUMETSAT: clouds'),
  },
};

/** One of the feeds above, as JSON. */
export function loadFeed(name) {
  return ask(FEEDS[name]);
}
/** Asks for some feeds one after the other, so that they are there when the visitor goes to them. */
export async function warmFeeds(names) {
  for (const name of names) await loadFeed(name).catch(() => {});
}

// Answers are data, never markup: the views write them as text (never as HTML) and check each
// field they use. Here an answer must be JSON and of a sane size.
const MAX_BYTES = 30e6;
const TRIES = 5; // a source that does not answer is asked again by itself, after 1, 2, 4 and 8 seconds
const pause = (i) => new Promise((ok) => { setTimeout(ok, 500 * 2 ** i); });
const answers = new Map(); // address → { at, promise }
const HELD = 4 * 60000; // an answer is reused for four minutes: going back to a map, or to a search, shows it at once
function ask(url, headers) {
  const held = answers.get(url);
  if (held && Date.now() - held.at < HELD) return held.promise;
  const promise = askFor(url, headers, TRIES);
  answers.delete(url);
  answers.set(url, { at: Date.now(), promise });
  if (answers.size > 120) answers.delete(answers.keys().next().value);
  promise.catch(() => { if (answers.get(url)?.promise === promise) answers.delete(url); });
  return promise;
}
function askFor(url, headers, tries) {
  return askOnce(url, headers).catch((e) => {
    if (e.refused || tries <= 1) throw e;
    return pause(TRIES + 1 - tries).then(() => askFor(url, headers, tries - 1));
  });
}
function askOnce(url, headers) {
  return fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache', headers, signal: AbortSignal.timeout?.(45000) })
    .then((r) => {
      // a plain no (wrong address, asked too often) stays a no; a server in trouble may answer later
      if (!r.ok) throw Object.assign(new Error(`${url}: ${r.status}`), { refused: r.status >= 400 && r.status < 500 && r.status !== 408 });
      if (Number(r.headers.get('content-length')) > MAX_BYTES) throw new Error(`${url}: answer too large`);
      return r.text();
    })
    .then((t) => {
      if (t.length > MAX_BYTES) throw new Error(`${url}: answer too large`);
      const v = JSON.parse(t);
      if (v === null || typeof v !== 'object') throw new Error(`${url}: not a JSON object or list`);
      return v;
    });
}
const finite = (v) => (v !== null && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');

const stamp = (ms) => `${new Date(ms).toISOString().slice(0, 16).replace(/[-:]/g, '')}00Z`;
/** Positions of the International Space Station, one a minute: [time, x, y, z] in km, turning with the Earth. */
export function loadStation(from, to) {
  return ask(`${SSC}${stamp(from)},${stamp(to)}/geo/`, { Accept: 'application/json' }).then((r) => {
    const data = r[1].Result[1].Data[1][0][1];
    const { X, Y, Z } = data.Coordinates[1][0][1];
    return data.Time[1].map((t, i) => [Date.parse(t[1]), finite(X[1][i]), finite(Y[1][i]), finite(Z[1][i])])
      .filter((p) => p.every(Number.isFinite));
  });
}

/** The air at each of the places [lat, lon], one answer for each, in the same order. */
export function loadAir(places) {
  const list = (i) => places.map((p) => Number(p[i]).toFixed(2)).join(',');
  return ask(`${AIR}?latitude=${list(0)}&longitude=${list(1)}&current=european_aqi,pm2_5,pm10&timezone=UTC`).then((r) => (Array.isArray(r) ? r : [r]));
}

/** The waves at each of the places [lat, lon], one answer for each, in the same order (nothing on land). */
export function loadWaves(places) {
  const list = (i) => places.map((p) => p[i]).join(',');
  return ask(`${MARINE}?latitude=${list(0)}&longitude=${list(1)}&current=wave_height,wave_direction,wave_period&timezone=UTC`).then((r) => (Array.isArray(r) ? r : [r]));
}

/**
 * Address maker of EUMETSAT's picture of the clouds of the whole world, in square tiles (Web Mercator):
 * (level, row, column) → URL. The server tells browsers to keep a picture for a week, so `hour` is part of the address.
 */
export function cloudTiles(hour) {
  const edge = 20037508.342789244;
  return (z, row, col) => {
    const side = (2 * edge) / 2 ** z, west = -edge + col * side, north = edge - row * side;
    const box = [west, north - side, west + side, north].map((v) => Math.round(v)).join(',');
    return `${EUMETVIEW}?service=WMS&request=GetMap&version=1.3.0&layers=mumi:worldcloudmap_ir108&styles=&crs=EPSG:3857&bbox=${box}&width=256&height=256&format=image/png&hour=${Math.trunc(hour)}`;
  };
}

/** Orbital elements of one of CelesTrak's lists of satellites. */
export function loadSatellites(group) {
  return ask(`${CELESTRAK}?FORMAT=JSON&GROUP=${encodeURIComponent(group)}`);
}

/**
 * Address maker of NASA's ready-made square tiles of a layer (Web Mercator, 256 pixels):
 * (level, row, column) → URL. `top` is the sharpest level the layer has.
 */
export function earthTiles(layer, day, top, ext = 'jpeg') {
  const base = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layer}/default/${day ? `${day}/` : ''}GoogleMapsCompatible_Level${top}`;
  return (z, row, col) => `${base}/${z}/${row}/${col}.${ext}`;
}

const GBIF = 'https://api.gbif.org/';
/** Tiles of GBIF's map of the records of a species (square bins, Web Mercator): every record under
 *  the three licences GBIF accepts. One of them forbids commercial use, so the map is marked so. */
export function speciesTiles(key) {
  const k = encodeURIComponent(String(Math.trunc(Number(key))));
  const url = (z, row, col) => `${GBIF}v2/map/occurrence/adhoc/${z}/${col}/${row}@1x.png?srs=EPSG:3857&taxonKey=${k}&${LICENCES}&bin=hex&hexPerTile=40&style=classic.poly`;
  // GBIF computes these squares on request and sometimes answers one with an error picture:
  // each is checked before it is drawn
  url.load = loadTile;
  return url;
}
const LICENCES = 'license=CC0_1_0&license=CC_BY_4_0&license=CC_BY_NC_4_0';

const tiles = new Map(); // address → Promise of a local address of the picture ('' when empty)
/** A map square asked for and checked: refused answers are tried again and never drawn. */
function loadTile(url) {
  let held = tiles.get(url);
  if (held) return held;
  const get = () => fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout?.(20000) }).then((r) => {
    if (!r.ok) throw new Error(`tile: ${r.status}`);
    if (r.status === 204) return '';
    return r.blob().then((b) => {
      if (!/^image\/png/.test(b.type) || b.size > MAX_BYTES) throw new Error('tile: not a picture');
      return URL.createObjectURL(b);
    });
  });
  const again = (i) => get().catch((e) => { if (i >= TRIES) throw e; return pause(i).then(() => again(i + 1)); });
  held = again(1);
  held.catch(() => tiles.delete(url)); // asked again next time
  tiles.set(url, held);
  if (tiles.size > 600) {
    const [first, old] = tiles.entries().next().value;
    tiles.delete(first);
    old.then((u) => u && URL.revokeObjectURL(u), () => {});
  }
  return held;
}
const BACKBONE = 'd7dddbf4-2cf0-4f39-9b2a-bb099caae36c'; // the GBIF Backbone Taxonomy
const VERNACULAR = { pt: 'por', es: 'spa', fr: 'fra', de: 'deu', it: 'ita', nl: 'nld', ru: 'rus', pl: 'pol', sv: 'swe', da: 'dan', nb: 'nob', fi: 'fin', cs: 'ces' };
const RANKS = ['SPECIES', 'GENUS', 'FAMILY', 'ORDER', 'CLASS', 'SUBSPECIES'];
/**
 * Species and groups for a search by English or scientific name (or the one with a GBIF key):
 * [{ key, name, label, rank }]. An exact English name comes first, then scientific names that
 * start with the text, then other English names that contain it.
 */
export function findSpecies(q, byKey = false) {
  // GBIF's common names in the visitor's language first, then in English
  const mine = VERNACULAR[LOCALE.split('-')[0]];
  const inLang = (list, code) => (Array.isArray(list) ? list : []).filter((v) => v?.language === code && typeof v.vernacularName === 'string').map((v) => v.vernacularName);
  const names = (x) => [...(mine ? inLang(x.vernacularNames, mine) : []), ...inLang(x.vernacularNames, 'eng')];
  const clean = (x, label) => {
    const name = str(x.canonicalName) || str(x.scientificName);
    return { key: Number(x.key || x.usageKey), name, label: str(label) || name, rank: str(x.rank, 20).toLowerCase(), kingdom: str(x.kingdom, 20) };
  };
  const good = (x) => Number.isSafeInteger(x.key) && x.key > 0 && x.name;
  if (byKey) {
    const k = Math.trunc(Number(q));
    if (!Number.isSafeInteger(k) || k <= 0) return Promise.resolve([]);
    const local = mine ? ask(`${GBIF}v1/species/${k}/vernacularNames?limit=200`).then((r) => inLang(r.results, mine)[0], () => null) : Promise.resolve(null);
    return Promise.all([ask(`${GBIF}v1/species/${k}`), local]).then(([x, own]) => Promise.all([clean(x, own || x.vernacularName)].filter(good).map((s) => countRecords(s).then((records) => ({ ...s, records })))));
  }
  const text = normalize(q.trim());
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  const common = ask(`${GBIF}v1/species/search?q=${encodeURIComponent(q)}&qField=VERNACULAR&status=ACCEPTED&limit=40&datasetKey=${BACKBONE}`).then((r) => list(r.results)).catch(() => []);
  const latin = ask(`${GBIF}v1/species/suggest?q=${encodeURIComponent(q)}&limit=8&datasetKey=${BACKBONE}`).then(list).catch(() => []);
  return Promise.all([common, latin]).then(([c, l]) => {
    const rank = (x) => { const i = RANKS.indexOf(x.rank); return i < 0 ? 9 : i; };
    const ok = (x) => x.key && RANKS.includes(x.rank);
    const exact = c.filter((x) => ok(x) && names(x).some((n) => normalize(n) === text)).sort((x, y) => rank(x) - rank(y))
      .map((x) => clean(x, names(x).find((n) => normalize(n) === text)));
    const near = c.filter((x) => ok(x) && !exact.some((e) => e.key === x.key)).sort((x, y) => rank(x) - rank(y))
      .map((x) => clean(x, (mine && inLang(x.vernacularNames, mine)[0]) || names(x).find((n) => normalize(n).includes(text))));
    // a species found by its scientific name takes its common name from the other answer, when it is there
    const sci = l.filter((x) => ok(x)).map((x) => clean(x, mine && inLang(c.find((y) => y.key === x.key)?.vernacularNames, mine)[0]));
    const out = [];
    for (const x of [...exact, ...sci, ...near]) if (good(x) && !out.some((o) => o.key === x.key)) out.push(x);
    return out.slice(0, 12);
  });
}
/** How many records with a place GBIF has of a species (null if unknown). Asked apart from the names: the list does not wait for it. */
export function countRecords(x) {
  return ask(`${GBIF}v1/occurrence/search?taxonKey=${x.key}&${LICENCES}&hasCoordinate=true&limit=0`).then((r) => finite(r.count), () => null);
}

/** Address of a picture of the day's fire detections for a box of Web Mercator metres. */
export function firePicture(day, [west, south, east, north], width, height) {
  const q = new URLSearchParams({
    SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: 'MODIS_Combined_Thermal_Anomalies_All', CRS: 'EPSG:3857',
    BBOX: [west, south, east, north].map((v) => Math.round(v)).join(','), WIDTH: String(width), HEIGHT: String(height),
    FORMAT: 'image/png', TRANSPARENT: 'TRUE', TIME: day,
  });
  return `${GIBS}?${q}`;
}

/** Hosts the visitor has agreed to in this visit (kept in memory only), unless they asked the browser to remember the choice. */
const agreed = new Set();
export const remembered = () => store.pref('liveRemember') === true;
export const hasAgreed = (host) => remembered() || agreed.has(host);
export const agree = (host, keep = false) => { agreed.add(host); if (keep) store.pref('liveRemember', true); };
/** Forgets the remembered choice: live maps ask again. */
export const forget = () => { store.pref('liveRemember', false); agreed.clear(); };

/** Opens the connection to a host ahead of the request, once. Only called when the visitor is about to agree. */
const warmed = new Set();
export function preconnect(host) {
  if (warmed.has(host) || !/^[a-z0-9.-]+$/.test(host)) return;
  warmed.add(host);
  const url = `https://${host}`;
  const anonymous = HOSTS.connect.includes(url); // requests with fetch use their own pool of connections, pictures another
  document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'preconnect', href: url, crossOrigin: anonymous ? 'anonymous' : null }));
}
