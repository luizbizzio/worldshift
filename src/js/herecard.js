// "What's here?": a button on the maps of places on Earth. While it is on, a click on the map opens a card with what
// the site knows about that place (its climate, its crop, the way to a hospital...), each line leading to its map at the
// same place. The files of those maps are asked for with the first place chosen, never before.
import { DB } from './data.js';
import { h, clear, icon, flag, toast, ncBadge } from './ui.js';
import { MAPS, hiddenMap, rasterOf, pictureURL, loadPoints } from './maplayers.js';
import { levelReader } from './views/countrystats.js';
import { setQuery, globeQuery, EMBED } from './router.js';
import { number, MONTHS } from './format.js';
import { measure } from './units-text.js';
import { tr, td } from './i18n.js';

// the pictures read at a place on land and at sea, in the order of the card
export const LAND = ['climate', 'airtemp', 'topo', 'landcover', 'crops', 'popdensity', 'traveltime', 'healthreach', 'shaking', 'lightpollution'];
export const SEA = ['seatemp', 'salinity', 'ships'];
// the points of which the nearest one is named
export const NEAREST = [['eruptions', tr('Nearest volcano with a significant eruption')], ['heritage', tr('Nearest World Heritage site')], ['airports', tr('Nearest airport')]];

const files = new Map(); // the pictures as they came: one point of each is read for every place
const fileOf = (url) => { // (the one kind of request this module makes: a picture of this site)
  if (!files.has(url)) files.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.blob(); }).catch((e) => { files.delete(url); throw e; }));
  return files.get(url);
};

/** What the picture of a map says at a place (px, py: shares of the width and the height of the map): { label, text } or null. */
async function readPicture(m, px, py) {
  const R = rasterOf({ raster: m.variants ? Object.values(m.variants)[0][0] : m.raster || m.id });
  // a map of the months is read in this month, one of years or periods in the one it opens with
  const month = R.labels || R.frames.length !== 12 ? -1 : new Date().getMonth();
  const frame = month >= 0 ? R.frames[month] : R.frames.length ? R.frames[R.start ?? R.frames.length - 1] : '';
  const spot = await createImageBitmap(await fileOf(pictureURL(m.variants ? Object.values(m.variants)[0][0] : m.raster || m.id, frame)), Math.min(R.w - 1, Math.floor(px * R.w)), Math.min(R.h - 1, Math.floor(py * R.h)), 1, 1);
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const ctx = c.getContext('2d');
  ctx.drawImage(spot, 0, 0);
  spot.close();
  const i = levelReader(R).at(ctx.getImageData(0, 0, 1, 1).data, 0);
  const said = i != null ? (m.names ? m.names[R.values[i] - 1] : m.zones ? DB.extras.koppen[m.zones[R.values[i] - 1]] : m.value?.(R.values[i])) : m.blank;
  const text = [said].flat()[0];
  return text ? { label: month >= 0 ? `${m.label} (${MONTHS[month]})` : m.label, text, found: i != null } : null;
}

const RAD = Math.PI / 180;
/** Kilometres between two places. */
export function distance(lat1, lon1, lat2, lon2) {
  const a = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Adds the button to `controls` and the card to `host`. `at(x, y)` is told of every click on the map (map units) while
 * `on` is true. The place is kept in the address (?here=latitude,longitude), so that it goes along to the next map.
 */
export function whatsHere({ host, el, svg, controls, W, H, project, unproject, countryAt }) {
  const name = tr('What’s here?');
  const button = h('button.btn.btn-icon.btn-sm.map-here', { type: 'button', title: name, 'aria-label': name, 'aria-pressed': 'false', html: icon('pin'), onclick: () => turn(!api.on) });
  // on a phone the row of buttons under the map is full: this one stands in the corner of the map
  const phone = matchMedia('(max-width: 640px)');
  const stand = () => {
    if (!el.isConnected && host.isConnected) { phone.removeEventListener('change', stand); return; }
    if (phone.matches && !EMBED) el.append(button); else controls.prepend(button);
  };
  phone.addEventListener('change', stand);
  stand();
  const card = h('aside.mx-card.here-card', { hidden: true, 'aria-live': 'polite', 'aria-label': name });
  // two dots of the map, drawn as any other: the globe shows them too
  const marks = [['here-edge', 15], ['here-dot', 9]].map(([cls, size]) => {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('class', cls);
    p.setAttribute('data-gdot', '');
    p.style.setProperty('--s', String(size));
    return p;
  });
  let asked = 0;
  const api = { on: false, at, place: null };

  function turn(on) {
    api.on = on;
    button.setAttribute('aria-pressed', String(on));
    el.classList.toggle('map-asking', on);
    if (on) { toast(tr('Choose a place on the map to see what is there.')); return; }
    asked++;
    api.place = null;
    card.hidden = true;
    card.remove();
    marks.forEach((p) => p.remove());
    setQuery({ here: '' });
  }

  function row(m, label, text, to) {
    return h('a.here-row', { href: to }, h('span.here-ic', { html: icon(m.icon) }), h('span.here-text', h('span.here-label', label, ncBadge(m.src, { short: true })), h('b', text)));
  }

  async function at(x, y, { quiet = false, side = 0 } = {}) {
    x = ((x % W) + W) % W;
    if (y < 0 || y > H) return;
    const mine = ++asked;
    const [lon, lat] = unproject(x, y, W, H);
    api.place = [lon, lat];
    const here = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    const id = countryAt(x, y);
    const link = (map, zoom) => `#/map/${map}?${new URLSearchParams({ here, ...(zoom > 1.05 ? { v: `${here},${zoom.toFixed(1)}` } : {}), ...globeQuery() })}`;
    setQuery({ here, country: '' });
    for (const p of marks) { p.setAttribute('d', `M${x.toFixed(1)} ${y.toFixed(1)}h0`); svg.appendChild(p); }

    const title = h('h2', id ? DB.byId[id].name : '');
    const rows = h('div.here-rows');
    const wait = h('p.mx-card-note', tr('Loading the data…'));
    clear(card).append(
      h('div.mx-card-head', id ? flag(id, 'md') : h('span.here-pin', { html: icon('pin') }), title,
        h('button.icon-btn', { type: 'button', 'aria-label': tr('Close'), title: tr('Close'), html: icon('close'), onclick: () => { turn(false); button.focus(); } })),
      h('p.here-place', `${number(lat, 2)}°, ${number(lon, 2)}°`), rows, wait);
    host.appendChild(card);
    card.hidden = false;
    // never over the place itself: the card stands on the other half of the map
    const box = svg.getBoundingClientRect(), dot = marks[1].getBoundingClientRect();
    card.classList.toggle('here-right', (side || (dot.left + dot.width / 2 - box.left) / box.width) < 0.5);
    card.scrollTop = 0;
    if (!quiet && getComputedStyle(card).position !== 'absolute') card.scrollIntoView({ block: 'nearest' });

    // every line keeps its place while it is read, so that nothing jumps as the answers come
    const say = (map, work) => {
      const slot = h('div.here-slot');
      rows.append(slot);
      return work.then((r) => { if (mine === asked && r) slot.append(row(MAPS[map], r.label, r.text, link(map, r.zoom || 12))); return r; }).catch(() => null);
    };
    const pictures = (list) => Promise.all(list.filter((k) => !hiddenMap(MAPS[k])).map((k) => say(k, readPicture(MAPS[k], x / W, y / H))));
    // where no country is drawn the climate tells the land (Antarctica, small islands) from the sea
    const land = !!id || (await readPicture(MAPS.climate, x / W, y / H).catch(() => null))?.found;
    if (mine !== asked) return;
    if (!id) title.textContent = land ? tr('On land') : tr('At sea');
    const near = NEAREST.filter(([k]) => !hiddenMap(MAPS[k]));
    const found = await Promise.all([pictures(land ? LAND : SEA), ...near.map(([k, label]) => say(k, loadPoints(k).then((list) => {
      let best = null, km = Infinity;
      for (const r of list) if (r.name) { const d = distance(lat, lon, r.lat, r.lon); if (d < km) { km = d; best = r; } }
      return best && { label, text: `${td(best.name)}, ${measure(km, 'km')}`, zoom: Math.min(12, 40000 / (4 * Math.max(1, km))) };
    })))]);
    if (mine !== asked) return;
    wait.textContent = found.flat().some(Boolean) ? tr('Read from the maps of this site. Each value stands for an area 10 km wide or more, not for the exact point.') : tr('The data could not be loaded. Check the connection and open the map again.');
  }

  // a link to a place, or the place chosen on the map before
  const asks = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(new URLSearchParams(location.search).get('here') || '');
  if (asks && Math.abs(asks[1]) <= 85 && Math.abs(asks[2]) <= 180) {
    requestAnimationFrame(() => {
      if (!el.isConnected) return;
      api.on = true;
      button.setAttribute('aria-pressed', 'true');
      el.classList.add('map-asking');
      at(...project(Number(asks[2]), Number(asks[1]), W, H), { quiet: true });
    });
  }
  host.addEventListener('keydown', (e) => { if (e.key === 'Escape' && api.on) { e.preventDefault(); turn(false); } });
  return api;
}
