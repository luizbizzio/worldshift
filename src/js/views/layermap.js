// The point maps and picture maps of /map (registry in maplayers.js).
//   /map/earthquakes   /map/rain?m=7 (month)   /map/languages?by=status
import { DB, mapData, inRegion } from '../data.js';
import { regionSelect, zoomRegion } from './common.js';
import { convert } from '../units.js';
import { measure } from '../units-text.js';
import { h, clear, icon, flagHTML, esc, segmented, yearOut } from '../ui.js';
import { createMap, project, unproject } from '../map.js';
import { setQuery, go, globeQuery } from '../router.js';
import { dayText, loadPoints, loadLayer, pictureURL, rasterOf, assetURL, loadTables } from '../maplayers.js';
import { tileLayer, onScreen } from './tiles.js';
import { preload } from '../preload.js';
import { countryFocus } from './countrycard.js';
import { speakerMap } from './speakmap.js';
import { signMap } from './signmap.js';
import { pointSummary, pictureSummary, levelReader } from './countrystats.js';
import { number } from '../format.js';
import { REST, standOut } from '../engine/scale.js';
import { flowLines } from '../moving/flow.js';
import { placesOf } from '../moving/then.js';
import { tr, td } from '../i18n.js';

const MONTHS = [tr('January'), tr('February'), tr('March'), tr('April'), tr('May'), tr('June'), tr('July'), tr('August'), tr('September'), tr('October'), tr('November'), tr('December')];

/** Tooltip: an optional title (country with its flag, or any text) and value lines. */
export function layerTip({ id, title, lines, photo }) {
  const rows = lines.filter(Boolean);
  if (!id && !title && !rows.length) return null;
  return h('div', photo ? h('figure.tt-photo', photo.img, h('figcaption', photo.credit)) : null, id ? h('div.tt-title', { html: `${flagHTML(id)}<span>${esc(DB.byId[id].name)}</span>` }) : title ? h('div.tt-title', title) : null,
    rows.map((t, i) => h('div.tt-row', i === 0 ? h('b', t) : t)));
}

/** Source, licence and note of a map. */
/** What a map shows. The last sentences of some (m.how: how many) tell how to use the page: a saved picture leaves them out. */
export const descLine = (m) => h('p.ml-desc', { dataset: { how: m.how || '' } }, m.desc);
export function metaLine(m) {
  const s = DB.sources[m.src];
  const lines = m.lineSrc ? DB.sources[m.lineSrc] : null;
  const when = m.when === true ? dayText(s.version) : m.when; // true: the day the file was made
  return h('p.ml-meta', when ? `${when}${when.endsWith('.') ? '' : '.'} ` : null, m.note ? `${m.note} ` : null,
    // some publishers ask for the licence to be linked beside the map (m.linkLicense)
    tr('Source: '), h('a', { href: s.url, target: '_blank', rel: 'noopener' }, td(s.name)),
    m.linkLicense ? [' (', h('a', { href: s.licenseUrl, target: '_blank', rel: 'license noopener' }, td(s.license)), ')'] : ` (${td(s.license)})`, // i18n-ignore
    lines ? [tr('; plates: '), h('a', { href: lines.url, target: '_blank', rel: 'noopener' }, td(lines.name)), ` (${td(lines.license)})`] : null,
    // a second source the map draws from: [source, what it gives]
    // one such source, or a list of them
    (m.also ? (Array.isArray(m.also[0]) ? m.also : [m.also]) : []).map(([key, what]) => [`; ${what}: `, h('a', { href: DB.sources[key].url, target: '_blank', rel: 'noopener' }, DB.sources[key].name), ` (${td(DB.sources[key].license)})`]), '. ',
    s.nc ? h('strong.nc-text', tr('Non-commercial use only; not in the API. ')) : null,
    h('a', { href: `#/sources?s=${m.src}` }, tr('About the data')));
}

export function layerMap(page, route, m) {
  if (m.kind === 'speakers') return speakerMap(page, route, m);
  if (m.kind === 'signs') return signMap(page, route, m);
  return m.kind === 'picture' ? pictureMap(page, route, m) : pointMap(page, route, m).stop;
}

// ── Points ────────────────────────────────────────────────────────────────

/** A map of points. Options: load() → rows, wait (load only on reload()), onRows(), onFail().
 *  Returns { box, reload, stop }. */
export function pointMap(page, route, m, { load = () => loadPoints(m.file || m.id), wait = false, onRows, onFail } = {}) {
  const md = mapData(), W = md.width, H = md.height;
  let view = m.views ? (m.views[route.query.by] ? route.query.by : Object.keys(m.views)[0]) : null;
  const classes = () => (view ? m.views[view].classes : m.classes);
  const box = h(`div.map-wrap.map-layer.map-points${m.see ? '.map-see' : ''}`);
  const legendEl = h('div.ml-legend');
  const after = h('div');
  page.append(descLine(m));
  // m.play: a button that takes the visitor to a station chosen by chance and plays it
  const randomBtn = m.play ? h('button.btn.rp-random', { type: 'button', disabled: true, title: tr('Fly to a station chosen by chance and play it'), onclick: () => randomStation() },
    h('span', { html: icon('shuffle') }), tr('Random station')) : null;
  if (view) {
    page.append(h('div.ml-controls', h('span.ml-label', tr('Colour by')),
      segmented(Object.entries(m.views).map(([k, v]) => [k, v.label]), view, (v) => { view = v; off.clear(); setQuery({ by: v === Object.keys(m.views)[0] ? '' : v }); if (rows) draw(); }, tr('Colour by')), randomBtn));
  } else if (randomBtn) page.append(h('div.ml-controls', randomBtn));
  // maps of events over many years (m.decades) get a timeline by decade: ?d=1990
  const timeEl = h('div.ml-timeline.ml-time', { hidden: true });
  let decade = route.query.d === 'all' ? null : Number(route.query.d) || m.decade || null, timer = 0;
  // maps of things in several states (m.states: [key, label]) show one state at a time: ?s=planned
  let state = m.states ? (m.states.find(([k]) => k === route.query.s) || m.states[0])[1] : null;
  // m.everyYear: the slider goes year by year, over rows that have a year each
  const span = m.yearly || m.everyYear ? 1 : 10;
  // m.yearly: rows carry what happened in each year (r.years), and the slider goes year by year
  const dated = (r) => (m.yearly ? !!r.years[decade] : r.year != null && (m.cumulative ? r.year < decade + span : r.year >= decade && r.year < decade + span));
  // m.regions: a box beside the other choices shows the places of one continent or part of it alone: ?r=c:Asia
  let region = m.regions ? route.query.r || '' : '';
  const inPlace = (r) => {
    if (!region) return true;
    if (r.land === undefined) r.land = DB.byId[r.country] ? r.country : landOf(r.x, r.y);
    return !!r.land && inRegion(DB.byId[r.land], region);
  };
  /** The country of a place whose data does not say it: the one under it, or the nearest within some 60 km (piers, islands). */
  const landOf = (x, y) => {
    for (const d of [0, 2, 5, 9, 14]) for (let i = 0; i < (d ? 8 : 1); i++) { const id = map.countryAt(x + d * Math.cos((i * Math.PI) / 4), y + d * Math.sin((i * Math.PI) / 4)); if (id) return id; }
    return null;
  };
  const inTime = (r) => (decade == null || dated(r)) && (state == null || r.state === state) && inPlace(r);
  const stamp = () => { if (m.yearly) for (const r of rows) { r.now = decade == null ? null : r.years[decade] || null; r.when = decade; } };
  if (m.states) {
    page.append(h('div.ml-controls', segmented(m.states.map(([k, label]) => [k, td(label)]), m.states.find(([, label]) => label === state)[0], (k) => {
      state = m.states.find(([key]) => key === k)[1];
      setQuery({ s: k === m.states[0][0] ? '' : k });
      pinned = spot = null;
      if (rows) { timeline(); ring(); draw(); topList(); }
    }, tr('Which ones'))));
  }
  if (m.eras) {
    const eras = segmented(m.eras, m.era || m.eras[0][0], (v) => go('map', [m.id], { era: v === m.eras[0][0] ? '' : v, country: focus?.id || '', ...globeQuery() }), m.erasLabel || tr('Which view'));
    const row = page.querySelector(':scope > .ml-controls');
    if (row) row.prepend(eras); else page.append(h('div.ml-controls', eras)); // first, where the moving view has it too
  }
  if (m.regions) {
    const where = regionSelect(region, (v) => { region = v; setQuery({ r: v }); pinned = spot = null; map.update({}); if (rows) { ring(); draw(); topList(); } zoomRegion(map, region); });
    const row = page.querySelector(':scope > .ml-controls');
    if (row) row.append(where); else page.append(h('div.ml-controls', where));
  }
  const creditsEl = h('div');
  // m.play: the stations of a radio map are played from here
  const player = m.play ? radioPlayer(() => randomStation()) : null;
  page.append(timeEl, box, legendEl, metaLine(m), after, creditsEl);

  // m.parts: the world view gathers nearby places; enlarged, the files of the part on screen are
  // asked for and every single place is drawn (declared before the map, which reports its view as it is made)
  let gathered = null, shownParts = '', partsSoon = 0;
  const off = new Set(); // hidden legend entries
  // m.photo: the photograph of a place, from this site, with its credit; one picture element for each, kept so that
  // moving the pointer along a dot does not load it again
  const shots = new Map();
  const shot = ([q, author, licence]) => {
    if (!shots.has(q)) shots.set(q, h('img.tt-img', { src: assetURL(`photos/${q}.webp`), alt: '', width: 240, height: 180, decoding: 'async' }));
    return { img: shots.get(q), credit: tr('Photo: {author}, {licence}', { author, licence: td(licence) }) };
  };
  let rows = null, gone = false, spot = null, pinned = null, focus = null, flow = null;
  let linesPath = '';

  const ring = () => {
    const o = box.querySelector('.ml-ring');
    const r = spot || pinned;
    if (!o) return;
    o.style.display = r ? '' : 'none';
    o.classList.toggle('ml-ring-line', !!(r?.pts || r?.rings));
    if (r) o.setAttribute('d', r.rings ? r.rings.map(outline).join('') : r.pts ? trace(r.pts) : `M${r.x.toFixed(1)} ${r.y.toFixed(1)}h0`);
  };
  /** A line of projected points as a path, lifted where it crosses the edge of the map. */
  function trace(p) {
    let d = '';
    for (let i = 0; i < p.length; i += 2) d += `${i === 0 || Math.abs(p[i] - p[i - 2]) > W / 2 ? 'M' : 'L'}${p[i].toFixed(1)} ${p[i + 1].toFixed(1)}`;
    return d;
  }
  // an area's ring is never broken: a long edge of one (along the top of the map) is a real edge
  const outline = (p) => { let d = ''; for (let i = 0; i < p.length; i += 2) d += `${i ? 'L' : 'M'}${p[i].toFixed(1)} ${p[i + 1].toFixed(1)}`; return `${d}Z`; };
  const spread = (r) => (r.box[2] - r.box[0]) * (r.box[3] - r.box[1]);
  /** Is a projected point inside one of the rings of an area row? */
  function inside(r, x, y) {
    if (x < r.box[0] || x > r.box[2] || y < r.box[1] || y > r.box[3]) return false;
    let hit = false;
    for (const p of r.rings) {
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        if ((p[i + 1] > y) !== (p[j + 1] > y) && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit;
      }
    }
    return hit;
  }
  function nearest(x, y, scale) {
    let best = null, bd = 7, area = null;
    for (const r of rows || []) {
      if (off.has(r.k) || !inTime(r)) continue;
      // of the areas under the pointer, the smallest
      if (r.rings) { if (inside(r, x, y) && (!area || spread(r) < spread(area))) area = r; continue; }
      if (r.pts) {
        // a line: its nearest point
        const p = r.pts, box2 = r.box;
        if (x < box2[0] - bd * scale * 4 || x > box2[2] + bd * scale * 4 || y < box2[1] - bd * scale * 4 || y > box2[3] + bd * scale * 4) continue;
        for (let i = 0; i < p.length; i += 2) {
          const d = Math.max(0, Math.hypot(p[i] - x, p[i + 1] - y) / scale - r.size / 2);
          if (d <= bd) { best = r; bd = d; }
        }
        continue;
      }
      // between touching points the one drawn on top (the later one) wins
      const d = Math.max(0, Math.hypot(r.x - x, r.y - y) / scale - r.size / 2);
      if (d <= bd) { best = r; bd = d; }
    }
    return best || area;
  }
  const map = createMap(box, { globe: true, urlView: true, exportable: true,
    fill: (id) => (inRegion(DB.byId[id], region) ? '#243040' : '#18202b'),
    overlay: () => '<g class="ml-fills"></g><path class="ml-areas"/><path class="ml-lines"/><g class="ml-tracks"></g><g class="ml-dots"></g><path class="ml-ring" style="display:none"/>',
    // dots grow a little with the zoom and shrink on small screens
    onView: (k) => {
      box.style.setProperty('--dot', (Math.min(3.6, k ** 0.42) * Math.max(0.55, Math.min(1, (box.clientWidth || 820) / 760))).toFixed(2));
      if (m.parts) { clearTimeout(partsSoon); partsSoon = setTimeout(detail, 200); }
    },
    probe: (x, y, id, scale) => {
      spot = nearest(x, y, scale);
      ring();
      if (spot) return layerTip({ title: m.title(spot), lines: m.rows(spot), photo: m.photo && spot.photo ? shot(spot.photo) : null });
      return id ? layerTip({ id, lines: [] }) : null;
    },
    onLeave: () => { spot = null; ring(); },
    // a click on a country opens its card; a tap on a dot only shows what the dot is
    onPoint: (x, y, id, scale, pointer) => {
      const dot = nearest(x, y, scale);
      if (dot && player) { listen(dot); return; }
      if (id && id !== focus.id && !(pointer === 'touch' && dot)) focus.select(id);
    },
  });
  if (player) box.appendChild(player.el); // a card over the map, at the lower right, once a station is chosen
  focus = countryFocus(box, map, (id) => (rows ? pointSummary(m.file || m.id, rows, id) : null), route.query.country);
  const overlay = box.querySelector('.overlay');
  /** A station chosen by chance among those on the map that can be played here (and not hidden in the legend): the map goes to it and it plays. */
  function randomStation() {
    if (!rows || !player) return;
    const pool = rows.filter((r) => r !== pinned && !off.has(r.k) && player.canPlay(r));
    if (!pool.length) return;
    const r = pool[Math.floor(Math.random() * pool.length)];
    show(r);
    player.play(r, DB.byId[r.country]?.name || '');
  }
  /** Plays a station and rings it on the map. */
  function listen(r) {
    pinned = r;
    ring();
    player.play(r, DB.byId[r.country]?.name || '');
  }
  /** Rings a point and brings it into view. */
  function show(r) {
    pinned = r;
    ring();
    map.zoomTo([r.x - 330, r.y - 190, r.x + 330, r.y + 190]);
    box.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  function draw() {
    const c = classes();
    const total = {};
    for (const r of rows) {
      r.k = c.key(r);
      r.size = c.size ? c.size(r) : c.list.find((x) => x.label === r.k)?.size ?? 3;
      if (inTime(r)) total[r.k] = (total[r.k] || 0) + 1;
    }
    // one path per class and size: thousands of points stay a handful of elements
    const groups = new Map(), tracks = new Map(), fills = new Map();
    for (const r of rows) {
      if (off.has(r.k) || !inTime(r)) continue;
      const key = `${r.k}|${r.size}`;
      const to = r.rings ? fills : r.pts ? tracks : groups;
      if (!to.has(key)) to.set(key, { k: r.k, size: r.size, d: '' });
      to.get(key).d += r.rings ? r.rings.map(outline).join('') : r.pts ? trace(r.pts) : `M${r.x.toFixed(1)} ${r.y.toFixed(1)}h0`;
    }
    const order = c.list.map((x) => x.label);
    const color = Object.fromEntries(c.list.map((x) => [x.label, x.color]));
    const sorted = (m) => [...m.values()].sort((a, b) => a.size - b.size || order.indexOf(a.k) - order.indexOf(b.k));
    overlay.querySelector('.ml-dots').innerHTML = sorted(groups).map((g) => `<path class="ml-dot-edge" data-gdot d="${g.d}" style="--s:${g.size}"/><path class="ml-dot" data-gdot d="${g.d}" style="--s:${g.size};stroke:${color[g.k]}"/>`).join('');
    // m.edge: neighbouring areas are told apart by a line of that colour around each
    overlay.querySelector('.ml-fills').innerHTML = [...fills.values()].map((g) => `<path class="ml-fill${m.edge ? ' ml-edged' : ''}" d="${g.d}" style="fill:${color[g.k]};stroke:${m.edge || color[g.k]}"/>`).join('');
    overlay.querySelector('.ml-tracks').innerHTML = sorted(tracks).map((g) => `<path class="ml-track" d="${g.d}" style="--s:${g.size};stroke:${color[g.k]}"/>`).join('');
    overlay.querySelector('.ml-lines').setAttribute('d', off.has('#lines') ? '' : linesPath);
    clear(legendEl);
    const toggle = (k, label, swatch, n) => h(`button.ml-key${off.has(k) ? '.off' : ''}`, { type: 'button', 'aria-pressed': String(!off.has(k)), title: off.has(k) ? tr('Show on the map') : tr('Hide from the map'),
      onclick: () => {
        if (off.has(k)) off.delete(k); else off.add(k);
        const at = [...legendEl.querySelectorAll('button')].indexOf(document.activeElement);
        draw();
        legendEl.querySelectorAll('button')[at]?.focus();
      } }, swatch, h('span', label), n == null ? null : h('span.muted', number(n)));
    const dot = (x) => { const s = `${Math.max(9, Math.min(14, (x.size || 5) * 1.2))}px`; return h('i.ml-sw', { style: { background: x.color, width: s, height: s } }); };
    if (m.legend) legendEl.append(h('span.ml-label', m.legend));
    legendEl.append(...c.list.filter((x) => total[x.label]).map((x) => toggle(x.label, x.label, dot(x), total[x.label])));
    if (m.lines) legendEl.append(toggle('#lines', m.lines.label, h('i.ml-ln')));
    if (flow) legendEl.append(flow.key);
  }

  function detail() {
    if (gone || !gathered?.parts) return;
    const [[vx, vy, vw, vh]] = onScreen(box.querySelector('.map-svg'));
    const wanted = [];
    if (vw < W / 8) {
      const [west, north] = unproject(vx, Math.max(0, vy), W, H), [east, south] = unproject(vx + vw, Math.min(H, vy + vh), W, H);
      const span = ((east - west + 360) % 360) || 360;
      const have = new Set(gathered.parts);
      for (let lon = Math.floor(west / 10) * 10; lon < west + span; lon += 10) {
        for (let lat = Math.floor(south / 10) * 10; lat < north; lat += 10) {
          const key = `${Math.floor(((((lon + 180) % 360) + 360) % 360) / 10)}_${Math.floor((lat + 90) / 10)}`;
          if (have.has(key)) wanted.push(key);
        }
      }
    }
    const key = wanted.join(' ');
    if (key === shownParts) return;
    shownParts = key;
    const use = (list) => {
      rows = list;
      rows.countries = gathered.countries;
      for (const r of rows) [r.x, r.y] = project(r.lon, r.lat, W, H);
      pinned = spot = null;
      ring();
      draw();
    };
    if (!wanted.length) { use(gathered); return; }
    Promise.all(wanted.map((p) => loadPoints(`${m.parts}/${p}`))).then((lists) => { if (!gone && key === shownParts) use(lists.flat()); })
      .catch((err) => { console.warn(err); shownParts = ''; });
  }

  function topList() {
    clear(after);
    // m.top: one table, or a list of them
    for (const top of [].concat(m.top || [])) table(top);
  }
  function table(top) {
    const list = [...rows].filter((r) => top.by(r) > 0 && inTime(r)).sort((a, b) => top.by(b) - top.by(a)).slice(0, 10);
    if (!list.length) return;
    const when = decade == null || m.cumulative ? top.title
      : top.inYear ? top.inYear(decade, rows)
      : m.yearly ? tr('{title} in {decade}, of {n} launches', { title: top.title, decade, n: number(rows.reduce((s, r) => s + (r.years[decade]?.[0] || 0), 0)) })
        : tr('{title} in the {decade}s', { title: top.title.replace(/ (since|from) \d{4}.*$/, ''), decade });
    after.appendChild(h('section.ml-top', h('h2', when),
      h('div.table-wrap', h('table.data',
        h('thead', h('tr', h('th', '#'), top.head.map((t) => h('th', t)), h('th', { 'aria-label': tr('Map') }))),
        h('tbody', list.map((r, i) => h('tr', h('td.muted', String(i + 1)), top.cells(r).map((t, j) => h('td', j === 0 ? h('b', t) : Array.isArray(t) ? [t[0], h('div.muted', t[1])] : t)),
          h('td.v', r.url ? h('a.ml-more', { href: r.url, target: '_blank', rel: 'noopener noreferrer' }, tr('Details')) : null,
            player && player.canPlay(r) ? h('button.btn.btn-sm', { type: 'button', onclick: () => listen(r) }, tr('Listen')) : null,
            h('button.btn.btn-sm', { type: 'button', onclick: () => show(r) }, tr('Show'))))))))));
  }

  /** The list of photograph credits: author and licence of each, with links, built when it is opened. */
  function credits() {
    clear(creditsEl);
    const list = m.photo ? rows.filter((r) => r.photo).sort((a, b) => String(a.name).localeCompare(String(b.name))) : [];
    if (!list.length) return;
    const body = h('div.table-wrap');
    const link = (href, text) => (href ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text) : text);
    const details = h('details.ml-credits', h('summary', tr('Photo credits ({n})', { n: number(list.length) })), body);
    details.addEventListener('toggle', () => {
      if (!details.open || body.firstChild) return;
      body.append(h('table.data', h('thead', h('tr', [tr('Place'), tr('Photo by'), tr('Licence'), ''].map((t) => h('th', t)))),
        h('tbody', list.map((r) => h('tr', h('td', r.name || tr('Not named')), h('td', r.photo[1]), h('td', link(r.photo[3], td(r.photo[2]))), h('td', link(r.photo[4], tr('Photo page'))))))));
    });
    creditsEl.append(details);
  }

  let asked = 0;
  function reload() {
    const n = ++asked;
    if (!rows) legendEl.textContent = tr('Loading the data…');
    Promise.all([load(), m.lines?.file ? loadLayer(m.lines.file) : null]).then(([pts, lines]) => {
      if (gone || n !== asked) return;
      rows = pts;
      pinned = spot = null;
      ring();
      for (const r of rows) {
        [r.x, r.y] = project(r.lon, r.lat, W, H);
        if (r.area) {
          // filled areas: rings of [lon, lat, lon, lat, …]
          const b = [Infinity, Infinity, -Infinity, -Infinity];
          r.rings = r.area.map((ring) => {
            const p = new Array(ring.length);
            for (let i = 0; i < ring.length; i += 2) {
              [p[i], p[i + 1]] = project(ring[i], ring[i + 1], W, H);
              b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]);
            }
            return p;
          });
          r.box = b;
          continue;
        }
        if (!r.line) continue;
        const p = new Array(r.line.length);
        const b = [Infinity, Infinity, -Infinity, -Infinity];
        for (let i = 0; i < r.line.length; i += 2) {
          [p[i], p[i + 1]] = project(r.line[i], r.line[i + 1], W, H);
          b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]);
        }
        r.pts = p; r.box = b;
      }
      overlay.querySelector('.ml-areas').setAttribute('d', (pts.areas || []).map((a) => trace(a.flatMap((v, i) => (i % 2 ? [] : project(v, a[i + 1], W, H)))) + 'Z').join(''));
      linesPath = '';
      for (const l of lines || pts.lines || []) {
        l.forEach(([lon, lat], i) => {
          const [x, y] = project(lon, lat, W, H);
          linesPath += `${i === 0 || Math.abs(lon - l[i - 1][0]) > 180 ? 'M' : 'L'}${x.toFixed(0)} ${y.toFixed(0)}`;
        });
    }
      timeline();
      draw();
      topList();
      credits();
      if (randomBtn) randomBtn.disabled = false;
      if (region) { zoomRegion(map, region); }
      focus.refresh();
      onRows?.();
      if (m.parts) { gathered = rows; shownParts = ''; detail(); }
    }).catch((err) => {
      if (gone || n !== asked) return;
      // a fault in drawing is a bug, not a connection problem: keep it visible in the console
      if (rows) console.error(err);
      if (!rows) legendEl.textContent = onFail ? '' : tr('This map could not be loaded. Check the connection and open it again.');
      onFail?.();
    });
  }
  const decadeName = () => (decade == null ? tr('All years') : m.yearly ? String(decade) : m.cumulative ? tr('Up to {year}', { year: decade + span - 1 }) : span === 1 ? String(decade) : `${decade}s`);
  // ?d= is left out for what the map opens on
  function saveDecade() { setQuery({ d: decade === (m.decade || null) ? '' : decade ?? 'all' }); }
  /** The decade slider: "All years", then each decade with events, and a play button. */
  function timeline() {
    clear(timeEl);
    clearTimeout(timer);
    timer = 0;
    // m.undated: the timeline stands even where many places have no year (they show under All years)
    const mine = state == null ? rows : rows.filter((r) => r.state === state);
    // m.timed: the states whose years are known well enough for a timeline
    const ys = m.yearly ? mine.flatMap((r) => Object.keys(r.years).map(Number)) : m.decades && (!m.timed || m.timed.includes(state)) ? mine.map((r) => r.year).filter(Number.isFinite) : [];
    if (!ys.length || (!m.undated && !m.yearly && ys.length < mine.length * 0.9) || Math.max(...ys) - Math.min(...ys) < 20) { timeEl.hidden = true; decade = null; return; }
    const by = span;
    const first = Math.max(m.since || -Infinity, Math.floor(Math.min(...ys) / by) * by), lastD = Math.floor(Math.max(...ys) / by) * by;
    const steps = [null];
    for (let d = first; d <= lastD; d += by) steps.push(d);
    if (!steps.includes(decade)) decade = null;
    stamp();
    const label = yearOut('');
    const range = h('input.mv-range', { type: 'range', min: '0', max: String(steps.length - 1), step: '1', value: String(steps.indexOf(decade)), 'aria-label': span === 1 ? tr('Year') : tr('Decade') });
    const set = (i, save) => {
      decade = steps[i];
      range.value = String(i);
      label.textContent = decadeName();
      pinned = spot = null;
      stamp();
      ring();
      draw();
      topList();
      if (save) saveDecade();
    };
    const halt = () => { clearTimeout(timer); timer = 0; play.setAttribute('aria-pressed', 'false'); play.innerHTML = icon('play'); };
    const play = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', 'aria-label': (span === 1 ? tr('Play through the years') : tr('Play through the decades')), 'aria-pressed': 'false', html: icon('play'), onclick: () => {
      if (timer) { halt(); saveDecade(); return; }
      play.setAttribute('aria-pressed', 'true');
      play.innerHTML = icon('pause');
      const tick = () => {
        if (gone) return;
        const i = steps.indexOf(decade);
        set(i >= steps.length - 1 ? 1 : i + 1);
        timer = setTimeout(tick, m.everyYear ? 450 : m.yearly ? 700 : 1200);
      };
      tick();
    } });
    range.addEventListener('input', () => { halt(); set(Number(range.value)); });
    range.addEventListener('change', saveDecade);
    label.textContent = decadeName();
    timeEl.append(h('div.mv-years.ml-months', play, h('span.mv-y0', tr('All')), range, h('span.mv-y1', span === 1 ? String(lastD) : `${lastD}s`), label));
    timeEl.hidden = false;
  }

  // m.flow: little lines that run over the map
  flow = m.flow ? flowLines(map, legendEl, m.flow) : null;
  if (!wait) reload();
  return { box, reload, stop: () => { gone = true; flow?.stop(); clearTimeout(timer); clearTimeout(partsSoon); player?.stop(); } };
}

// The sound level stays as the visitor set it while the site is open
const SOUND = { level: 0.8, muted: false };

/**
 * The player of a map of radio stations (m.play), our own: a button, the sound level and what is known about the
 * station. The sound is asked for by the visitor's browser straight from the station, never through this site, and
 * only a plain https address is ever played. A stream is live, so "pause" drops the connection and play joins it again.
 */
function radioPlayer(onRandom) {
  const audio = h('audio', { preload: 'none' });
  audio.volume = SOUND.level;
  audio.muted = SOUND.muted;
  const name = h('b.rp-name');
  const place = h('span.rp-place');
  const state = h('span.rp-state', { role: 'status' });
  const site = h('span.rp-site');
  const toggle = h('button.rp-toggle', { type: 'button' });
  const mute = h('button.icon-btn.rp-mute', { type: 'button' });
  const level = h('input.mv-range.rp-level', { type: 'range', min: '0', max: '100', step: '1', 'aria-label': tr('Volume') });
  const bars = h('span.rp-bars', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));
  const el = h('aside.rp-card', { hidden: true, 'aria-label': tr('Radio player') },
    h('div.rp-head', toggle, h('div.rp-text', name, place, h('span.rp-line', state, site)),
      h('div.rp-tools',
        h('button.icon-btn', { type: 'button', 'aria-label': tr('Another station, by chance'), title: tr('Another station, by chance'), html: icon('shuffle'), onclick: onRandom }),
        h('button.icon-btn', { type: 'button', 'aria-label': tr('Stop and close'), title: tr('Stop and close'), html: icon('close'), onclick: () => { halt(); current = ''; el.hidden = true; clearSession(); } }))),
    h('div.rp-foot', mute, level, h('span.rp-live', bars, tr('Live'))), audio);
  let current = '', wanted = false;
  // HLS streams play natively in Safari only
  const hls = !!audio.canPlayType('application/vnd.apple.mpegurl');
  const address = (r) => {
    if (!r.url || (r.hls && !hls)) return null;
    try {
      const u = new URL(`https://${r.url}`);
      return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
    } catch { return null; }
  };
  const sync = () => {
    toggle.innerHTML = icon(wanted ? 'pause' : 'play');
    toggle.setAttribute('aria-label', wanted ? tr('Stop') : tr('Play'));
    toggle.title = wanted ? tr('Stop') : tr('Play');
    toggle.disabled = !current;
    mute.innerHTML = icon(SOUND.muted || !SOUND.level ? 'volumeoff' : 'volume');
    mute.setAttribute('aria-label', SOUND.muted ? tr('Unmute') : tr('Mute'));
    mute.title = SOUND.muted ? tr('Unmute') : tr('Mute');
    level.value = String(SOUND.muted ? 0 : Math.round(SOUND.level * 100));
    el.classList.toggle('is-live', wanted && !audio.paused && audio.readyState > 2);
  };
  const clearSession = () => { if ('mediaSession' in navigator) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; } };
  const connect = () => {
    wanted = true;
    state.textContent = tr('Connecting…');
    audio.src = current;
    audio.play().catch(() => { if (audio.getAttribute('src') === current) { wanted = false; state.textContent = tr('Press play to listen.'); sync(); } });
    sync();
  };
  const halt = () => { wanted = false; audio.pause(); audio.removeAttribute('src'); audio.load(); sync(); };
  toggle.addEventListener('click', () => {
    if (wanted) { halt(); state.textContent = tr('Stopped'); } else if (current) connect();
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = wanted ? 'playing' : 'paused';
  });
  mute.addEventListener('click', () => { SOUND.muted = !SOUND.muted; audio.muted = SOUND.muted; sync(); });
  level.addEventListener('input', () => {
    SOUND.level = Number(level.value) / 100;
    SOUND.muted = SOUND.level === 0;
    audio.volume = SOUND.level;
    audio.muted = SOUND.muted;
    sync();
  });
  audio.addEventListener('playing', () => { state.textContent = tr('Playing'); sync(); });
  audio.addEventListener('waiting', () => { if (wanted) { state.textContent = tr('Buffering…'); sync(); } });
  audio.addEventListener('error', () => { if (audio.getAttribute('src')) { wanted = false; state.textContent = tr('This station does not answer right now. Try another one.'); sync(); } });
  return {
    el,
    canPlay: (r) => !!address(r),
    play(r, countryName) {
      name.textContent = r.name;
      el.hidden = false;
      place.textContent = [countryName, r.genre, r.lang].filter((x) => x && !/^(Other or not|Not stated)/.test(x)).map((x) => td(x)).join(' · ');
      // the station's own website
      clear(site);
      const page = r.site ? (/^https?:\/\//.test(r.site) ? r.site : `https://${r.site}`) : null;
      if (page) site.append(h('a', { href: page, target: '_blank', rel: 'noopener noreferrer' }, tr('Station website')));
      const src = address(r);
      current = src || '';
      if (!src) {
        halt();
        state.textContent = tr('This browser cannot play this kind of stream.');
        return;
      }
      connect();
      // the media keys and the lock screen of the device show and control the station
      if ('mediaSession' in navigator && typeof MediaMetadata === 'function') {
        navigator.mediaSession.metadata = new MediaMetadata({ title: r.name, artist: countryName, album: tr('WorldShift radio') });
        navigator.mediaSession.playbackState = 'playing';
        navigator.mediaSession.setActionHandler('play', () => { if (!wanted && current) connect(); });
        navigator.mediaSession.setActionHandler('pause', () => { if (wanted) { halt(); state.textContent = tr('Stopped'); } });
      }
    },
    stop() { halt(); clearSession(); },
  };
}

const REGION = new Intl.DisplayNames(['en'], { type: 'region' });
const flagName = (code) => (code === '?' ? tr('Flag not identified') : DB.byId[code]?.name || REGION.of(code));

// ── Pictures ──────────────────────────────────────────────────────────────

function pictureMap(page, route, m) {
  const md = mapData(), W = md.width, H = md.height;
  // a map may offer a choice of pictures (m.variants: { key: [raster, label] }), kept in ?by=
  const variant = m.variants ? (m.variants[route.query.by] ? route.query.by : Object.keys(m.variants)[0]) : null;
  if (m.per) m = { ...m, ...m.per[variant] };
  const name = variant ? m.variants[variant][0] : m.raster || m.id;
  const R = rasterOf({ raster: name });
  // frames are the twelve months (?m=7), or years and periods (?y=2005), each with its label
  const frames = R.frames;
  const years = !!R.labels;
  const last = frames.length - 1;
  const labelOf = (i) => (years ? R.labels[i] : MONTHS[i]);
  // a time line of one year (m.byMonth): the whole year first, then its months, kept in ?m=
  const key = m.byMonth ? 'm' : 'y';
  let frame = !frames.length ? 0 : years ? Math.max(0, frames.indexOf(route.query[key]) >= 0 ? frames.indexOf(route.query[key]) : R.start ?? last)
    : Math.min(11, Math.max(0, (Number(route.query.m) || 1) - 1));
  let gone = false, timer = 0;
  let label, range, playBtn; // month controls
  // monthly maps with more than one year (R.history: { year: months }): ?y=2010; R.year is the one
  // whose pictures carry no year in their name
  const past = !years && R.history ? R.history : null;
  // the maps open on the newest year that has (nearly) all its months, not on the one the pictures were first made for
  const newest = past ? Object.keys(past).filter((y) => past[y].length >= 10).sort().pop() || R.year : null;
  let year = past ? (past[route.query.y] ? String(route.query.y) : newest) : null;
  const urlIn = (y, f) => (!frames.length ? pictureURL(name) : pictureURL(name, past && y !== R.year ? `${y}-${frames[f]}` : frames[f]));
  const urlOf = (f) => urlIn(year, f);
  /** The sharper tiles that belong to a frame: those of the picture itself, which for a map with
   *  years or periods are those of its newest (or m.sharpFrame); the other frames have none. */
  const sharpName = (f) => (!frames.length ? name : frames[f] === (m.sharpFrame ?? frames[R.start ?? last]) && (!past || year === R.year) ? name : '');
  /** Whether NASA has a picture for the frame (some months of the earlier years are missing). */
  const has = (f) => !past || past[year].includes(frames[f]);
  const when = (f) => (past ? `${MONTHS[f]} ${year}` : labelOf(f));
  const levels = levelReader(R);
  const shareEls = []; // where the legend writes how much of the area each class takes

  const box = h('div.map-wrap.map-layer.map-picture');
  const note = h('p.ml-state', { role: 'status' });
  page.append(descLine(m));
  const looks = m.eras ? segmented(m.eras, m.era || m.eras[0][0], (v) => go('map', [m.id], { era: v === m.eras[0][0] ? '' : v, ...globeQuery() }), m.erasLabel || tr('Which view')) : null;
  const which = variant ? segmented(Object.entries(m.variants).map(([k, v]) => [k, v[1]]), variant,
      (v) => go('map', [m.id], { era: m.era || '', by: v === Object.keys(m.variants)[0] ? '' : v, country: focus?.id || '', ...globeQuery() }), m.variantLabel || tr('Which network')) : null;
  if (looks || which) page.append(h('div.ml-controls', looks, which));
  if (frames.length) page.append(frameControls());
  // places with pictures of their own over the years, laid on the map (m.places)
  const own = m.places ? placesOf(route) : null;
  if (own) page.append(...own.rows);
  const colours = legend();
  if (own) colours.append(...own.keys);
  page.append(box, note, colours, ...(own ? [own.story] : []), metaLine(m));
  // single places worth knowing (m.spots; R.spots: [name, longitude, latitude, value]), marked and listed under the map
  const spots = (m.spots && R.spots ? R.spots : []).map(([k, lon, lat, v]) => { const [x, y] = project(lon, lat, W, H); return { name: m.spots.names?.[k] || k, v, x, y }; }).sort((a, b) => b.v - a.v);
  if (spots.length) page.append(h('section.ml-top', h('h2', m.spots.title), h('div.table-wrap', h('table.data',
    h('thead', h('tr', h('th', '#'), m.spots.head.map((t) => h('th', t)), h('th', { 'aria-label': tr('Map') }))),
    h('tbody', spots.map((r, i) => h('tr', h('td.muted', String(i + 1)), h('td', h('b', m.spots.value?.(r.v) ?? measure(r.v, 'km'))), h('td', r.name),
      h('td.v', h('button.btn.btn-sm', { type: 'button', onclick: () => { map.zoomTo([r.x - 330, r.y - 190, r.x + 330, r.y + 190]); box.scrollIntoView({ block: 'nearest' }); } }, tr('Show'))))))))));

  const land = Object.values(md.shapes).map((s) => s.d).join('') + md.background.map((b) => b.d).join('');
  const zoneText = (z) => `${DB.extras.koppen[z] || z} (${z})`;
  let focus = null, sharp = null; // sharper tiles of the picture (m.sharp), shown as it is enlarged
  let used = false; // a click that a place took is not one on the country under it
  const map = createMap(box, { globe: true, urlView: true, exportable: true, facing: m.facing, maxZoom: own ? 1500 : undefined, deepGlobe: own ? 1500 : undefined, onGlobe: () => own?.turn(),
    onPoint: own ? (x, y, id, scale) => { used = own.press(x, y, scale); } : undefined,
    onSelect: (id) => { if (!used) focus.select(id); used = false; },
    onView: () => sharp?.refresh(),
    fill: () => 'transparent',
    // what the picture leaves empty is hatched like "No data" on the country maps: the land (the usual case), the sea
    // (m.gapOn = 'sea', for the maps of the sea) or both (m.gapOn = 'all', for fields that cover everything)
    under: () => `<pattern id="gap" patternUnits="userSpaceOnUse" width="44" height="44" patternTransform="rotate(45)"><rect width="44" height="44" fill="#242c37"/><line x1="0" y1="0" x2="0" y2="44" stroke="#46536a" stroke-width="16"/></pattern>${m.gap && (m.gapOn === 'sea' || m.gapOn === 'all') ? `<rect x="0" y="0" width="${W}" height="${H}" fill="url(#gap)"/>` : ''}<path class="ml-land" transform="scale(${1 / (md.res || 1)})" d="${land}" style="${m.gap && m.gapOn !== 'sea' ? 'fill:url(#gap)' : m.land ? `fill:${m.land}` : ''}"/><image x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>${spots.length ? `<path class="ml-dot-edge" data-gdot d="${spots.map((r) => `M${r.x.toFixed(1)} ${r.y.toFixed(1)}h0`).join('')}" style="--s:9"/><path class="ml-dot" data-gdot d="${spots.map((r) => `M${r.x.toFixed(1)} ${r.y.toFixed(1)}h0`).join('')}" style="--s:9;stroke:#fff"/>` : ''}`,
    probe: (x, y, id, scale) => {
      const place = own?.probe(x, y, scale || 1);
      if (place) return layerTip(place);
      const spot = spots.find((r) => Math.hypot(r.x - x, r.y - y) < 9 * Math.min(1.2, scale || 1));
      if (spot) return layerTip({ title: spot.name, lines: [m.value(spot.v)] });
      const i = levelAt(x, y);
      // m.blank: what an uncoloured place of the picture means, where that is a finding too
      const said = i != null ? (m.names ? m.names[R.values[i] - 1] : m.zones ? zoneText(m.zones[R.values[i] - 1]) : m.value ? m.value(R.values[i]) : null) : ctx && y >= 0 && y < H && x >= 0 && x < W ? m.blank : null;
      return layerTip({ id, lines: [...[said].flat(), ...(m.flagsAt && (!id || i != null) ? flagLines(x, y) : [])] });
    },
  });
  const img = box.querySelector('image');
  // sharper tiles of the picture, asked for as the map is enlarged (scripts/python/build_sharp.py); the
  // index says which pictures have them, and which squares of each hold anything
  let sharpOf = () => {};
  loadLayer('sharp').then((index) => {
    if (gone) return;
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', 'sharp-tiles');
    img.classList.add('coarse');
    img.after(g);
    const svg = box.querySelector('.map-svg');
    let held = null, drawn = '';
    sharpOf = (which) => {
      if (which === drawn) return;
      drawn = which;
      sharp?.clear();
      sharp = null;
      if (!index[which]) return;
      const { wide = 0, ...found } = index[which];
      held = Object.fromEntries(Object.entries(found).map(([z, ids]) => [z, new Set(ids)]));
      const levels = Object.keys(held).map(Number);
      // only the tiles the index lists exist; the others are empty and are not asked for
      const u = (z, r, c) => (held[z]?.has(c * 2 ** (z === wide ? z - 1 : z) + r) ? assetURL(`sharp/${which}/${z}/${c}-${r}.webp`) : '');
      u.load = (src) => Promise.resolve(src);
      sharp = tileLayer(svg, g, { from: Math.min(...levels), size: 1024, over: 5400, wide, onSharp: (on) => svg.classList.toggle('sharp-ready', on) });
      sharp.show(u, Math.max(...levels));
    };
    sharpOf(sharpName(frame));
  }).catch(() => {}); // the picture stays

  // whose flags fish in the square under the pointer (m.flagsAt): one file for each frame, asked
  // for when its picture is shown
  const squares = {};
  const partOf = (f) => frames[f] || 'year';
  function loadSquares(f) {
    const part = partOf(f);
    if (squares[part] !== undefined) return;
    squares[part] = null;
    loadLayer(`${m.flagsAt}-${part}`).then((d) => {
      const at = new Map();
      for (let i = 0; i < d.cells.length; i += 7) at.set(d.cells[i], [1, 3, 5].filter((j) => d.cells[i + j] >= 0).map((j) => [d.flags[d.cells[i + j]], d.cells[i + j + 1]]));
      squares[part] = { per: d.per, at };
    }).catch(() => { delete squares[part]; });
  }
  function flagLines(x, y) {
    const d = squares[partOf(frame)];
    if (!d) return [];
    const [lon, lat] = unproject(x, y, W, H);
    const found = d.at.get(Math.floor((lat + 90) * d.per) * 360 * d.per + Math.floor((lon + 180) * d.per));
    return found ? [tr('Flags fishing around here:'), ...found.map(([code, share]) => `${flagName(code)} ${share}%`)] : [];
  }

  // the value under the pointer is read back from the colour of the picture
  let ctx = null, drawn = 0; // the pixels of the picture on screen, and its month

  // ── one class alone: with twenty colours on a map, the surest way to see where one of them is ──
  let alone = null, alonePicture = '';
  const bytes = (hex) => { const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)); return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0; }; // as the canvas keeps them, last to first
  /** The picture with every class but one in dark grey, and that one in a colour that shows, as an address the map can show. */
  function pictureOf(i) {
    const c = document.createElement('canvas');
    c.width = R.w; c.height = R.h;
    const to = c.getContext('2d'), data = ctx.getImageData(0, 0, R.w, R.h), px = new Uint32Array(data.data.buffer);
    const kept = bytes(R.colors[i]), shown = bytes(standOut(R.colors[i])), rest = bytes(REST);
    for (let at = 0; at < px.length; at++) if (px[at] >>> 24) px[at] = px[at] === kept ? shown : rest;
    to.putImageData(data, 0, 0);
    return new Promise((ok) => c.toBlob((blob) => ok(URL.createObjectURL(blob)), 'image/png'));
  }
  async function showAlone(i) {
    if (!ctx) return;
    alone = alone === i ? null : i;
    [...page.querySelectorAll('.ml-zones > button')].forEach((b, j) => {
      b.setAttribute('aria-pressed', String(j === alone));
      b.querySelector('.ml-sw').style.background = j === alone ? standOut(R.colors[j]) : R.colors[j]; // the legend and the map agree
    });
    const wanted = alone, url = wanted == null ? '' : await pictureOf(wanted);
    if (gone || wanted !== alone) { if (url) URL.revokeObjectURL(url); return; }
    if (alonePicture) URL.revokeObjectURL(alonePicture);
    alonePicture = url;
    img.setAttribute('href', url || urlOf(frame));
    sharpOf(url ? '' : sharpName(frame)); // the sharper tiles hold every class
  }
  // how much of the area in colour each class takes: a pixel covers less ground the further it is from the equator,
  // so its row says how much it counts for. Every second pixel of every second row is plenty for a whole number.
  function shares() {
    if (gone || !ctx || !shareEls.length) return;
    // the shares counted on the full data, where the picture draws small things larger than they are
    if (R.share) { shareEls.forEach((e, i) => { e.textContent = ` ${number(R.share[i], R.share[i] < 10 ? 1 : 0)}%`; }); return; }
    const sum = new Float64Array(R.values.length);
    for (let row = 0; row < R.h; row += 2) {
      const lat = unproject(0, ((row + 0.5) / R.h) * H, W, H)[1], area = Math.cos((lat * Math.PI) / 180) ** 2;
      const data = ctx.getImageData(0, row, R.w, 1).data;
      for (let i = 0; i < data.length; i += 8) { const at = levels.at(data, i); if (at !== null) sum[at] += area; }
    }
    const all = sum.reduce((a, b) => a + b, 0);
    shareEls.forEach((e, i) => { const pc = all ? (sum[i] / all) * 100 : 0; e.textContent = ` ${pc && pc < 0.5 ? `<${number(1)}` : number(pc)}%`; });
  }
  /** A class of the legend, as a button that shows it alone. */
  function classKey(i, ...text) {
    return h('button', { type: 'button', 'aria-pressed': 'false', title: tr('Click a class to see it alone'), onclick: () => showAlone(i) }, h('i.ml-sw', { style: { background: R.colors[i] } }), ...text, shareEls[i] = h('span.ml-share', { title: tr('%: share of the area in colour') }));
  }

  function levelAt(x, y) {
    if (!ctx || x < 0 || y < 0 || x >= W || y >= H) return null;
    return levels.at(ctx.getImageData(Math.floor((x / W) * R.w), Math.floor((y / H) * R.h), 1, 1).data, 0);
  }
  const read = (pixels) => levels.read(ctx, pixels);
  const loaded = {};
  // the other pictures of the time line are asked ahead: the months of this year, then of the years
  // closest to it
  let ahead = () => {};
  function lookAhead() {
    ahead();
    if (!frames.length) return;
    const of = (y) => frames.map((_, i) => i).filter((i) => !past || past[y].includes(frames[i])).map((i) => urlIn(y, i));
    const list = past ? Object.keys(past).sort((a, b) => Math.abs(a - year) - Math.abs(b - year)).flatMap(of) : of(null);
    ahead = preload(list.filter((u) => !loaded[u]));
  }
  function load(f) {
    const url = urlOf(f);
    const held = Object.keys(loaded);
    if (held.length > 30) delete loaded[held[0]]; // the pictures stay in the browser's cache
    return (loaded[url] ||= new Promise((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => { delete loaded[url]; fail(new Error(url)); };
      i.src = url;
    }));
  }
  let waitNote = 0;
  function show(f) {
    frame = f;
    if (m.flagsAt) loadSquares(f);
    sharpOf(sharpName(f));
    if (range) { range.value = String(f); label.textContent = labelOf(f); }
    if (frames.length && !has(f)) {
      clearTimeout(waitNote);
      img.removeAttribute('href');
      ctx = null;
      note.textContent = tr('NASA has no picture for {a}.', { a: when(f) });
      focus.refresh();
      return Promise.resolve();
    }
    const url = urlOf(f);
    // the picture on screen stays until the next one is ready; a note only for a first
    // picture that takes a while, so moving the slider never makes text blink under the map
    clearTimeout(waitNote);
    if (!ctx && !loaded[url]) waitNote = setTimeout(() => { if (!ctx && !gone) note.textContent = tr('Loading the picture…'); }, 600);
    return load(f).then((i) => {
      if (gone || frame !== f || url !== urlOf(f)) return;
      clearTimeout(waitNote);
      note.textContent = '';
      // the months on each side are fetched ahead, so the slider and playback do not wait
      if (frames.length) for (const g of [(f + 1) % frames.length, (f + last) % frames.length]) if (has(g)) load(g).catch(() => {});
      img.setAttribute('href', url);
      const c = document.createElement('canvas');
      c.width = R.w; c.height = R.h;
      ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(i, 0, 0);
      drawn = f;
      setTimeout(shares, 0);
      if (alone !== null) { const i = alone; alone = null; showAlone(i); } // the class looked at alone, in the picture of this year
      focus.refresh();
    }).catch(() => { if (!gone) note.textContent = tr('This picture could not be loaded. Check the connection and open the map again.'); });
  }

  // months, or years
  function stop() { clearTimeout(timer); timer = 0; if (playBtn) { playBtn.setAttribute('aria-pressed', 'false'); playBtn.innerHTML = icon('play'); } }
  function frameControls() {
    const save = () => setQuery(years ? { [key]: frame === (R.start ?? last) ? '' : frames[frame] } : { m: frame ? frame + 1 : '', ...(past ? { y: year === newest ? '' : year } : {}) });
    const pickYear = past ? h('select.select.ml-year', { 'aria-label': tr('Year'), onchange: () => { stop(); year = pickYear.value; save(); show(frame); lookAhead(); } },
      Object.keys(past).sort().reverse().map((y) => h('option', { value: y, selected: y === year }, y))) : null;
    label = yearOut('', '', frames.map((_, i) => labelOf(i)));
    range = h('input.mv-range', { type: 'range', min: '0', max: String(last), step: '1', value: String(frame), 'aria-label': years && !m.byMonth ? tr('Year') : tr('Month'), oninput: (e) => { stop(); show(Number(e.target.value)); }, onchange: save });
    playBtn = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', 'aria-label': years && !m.byMonth ? tr('Play through the years') : tr('Play through the months'), 'aria-pressed': 'false', html: icon('play'), onclick: () => {
      if (timer) { stop(); save(); return; }
      playBtn.setAttribute('aria-pressed', 'true');
      playBtn.innerHTML = icon('pause');
      const tick = () => {
        // the months NASA lacks are passed over, and so is the whole year among its months
        let next = (frame + 1) % frames.length;
        while ((!has(next) || ((m.byMonth || m.frameEnds) && next === 0)) && next !== frame) next = (next + 1) % frames.length;
        const after = (next + 1) % frames.length;
        if (has(after)) load(after).catch(() => {});
        show(next).then(() => { if (timer && !gone) timer = setTimeout(tick, years ? 1100 : 750); });
      };
      timer = setTimeout(tick, 60);
    } });
    const ends = m.frameEnds === 'labels' ? [R.labels[0], R.labels[last]] : m.frameEnds ? m.frameEnds : m.byMonth ? [tr('Year'), tr('Dec')] : years ? [R.labels[0].slice(0, 4), R.labels[last].slice(0, 4)] : [tr('Jan'), tr('Dec')];
    return h('div.ml-timeline', pickYear, h('div.mv-years.ml-months', playBtn, h('span.mv-y0', ends[0]), range, h('span.mv-y1', ends[1]), label));
  }
  focus = countryFocus(box, map, (id) => (ctx ? pictureSummary(m, R, id, read, frames.length ? when(drawn) : null) : null), route.query.country);
  if (R.tables || m.id === 'cells') loadTables().then(() => { if (!gone) focus.refresh(); }).catch((err) => console.warn(err));
  const flow = m.flow ? flowLines(map, page.querySelector(':scope > .mv-legend'), { ...m.flow, frame: () => frame }) : null;
  own?.start(map, box, !!route.query.v);
  show(frame);
  lookAhead();

  function legend() {
    const gap = m.gap ? h('span.mv-nodata', h('i.hatch-sw'), m.gap) : null;
    if (m.names) {
      return h('div.ml-zones', R.values.map((v, i) => classKey(i, m.names[v - 1])), gap);
    }
    if (m.zones) {
      return h('div.ml-zones', R.values.map((v, i) => classKey(i, DB.extras.koppen[m.zones[v - 1]], h('span.muted', m.zones[v - 1]))), gap);
    }
    // a last level with a colour of its own (the ice caps) is not part of the scale
    const n = R.values.length - (m.cap ? 1 : 0);
    const cap = m.cap ? h('span.mv-nodata', h('i.ml-cap', { style: { background: R.colors[n] } }), m.cap) : null;
    /** Where a value sits along the bar: the bar gives every level the same width. */
    const at = (v) => {
      let i = R.values.slice(0, n).findIndex((x) => x >= v);
      if (i < 0) i = n - 1;
      const a = R.values[Math.max(0, i - 1)], b = R.values[i];
      return Math.max(0, Math.min(1, (b > a ? i - 1 + (v - a) / (b - a) : i) / (n - 1)));
    };
    const k = Math.min(n, 32);
    const bar = `linear-gradient(90deg, ${Array.from({ length: k }, (_, j) => R.colors[Math.round((j * (n - 1)) / (k - 1))]).join(', ')})`;
    return h('div.mv-legend.ml-scale', m.ends ? h('span.mv-end', m.ends[0]) : null,
      h('div.mv-bar-wrap', h('div.mv-bar', { style: { background: bar } }),
        m.ticks ? h('div.mv-ticks.ml-ticks', m.ticks.map((v) => h('span', { style: { left: `${(at(v) * 100).toFixed(1)}%` } }, m.tick ? m.tick(v) : number(convert(v, m.unit).v, Math.min(2, (String(v).split('.')[1] || '').length))))) : null),
      m.ends ? h('span.mv-end', m.ends[1]) : h('span.mv-unit', convert(0, m.unit).unit), cap, gap);
  }
  return () => { gone = true; own?.stop(); flow?.stop(); stop(); ahead(); sharp?.clear(); if (alonePicture) URL.revokeObjectURL(alonePicture); };
}
