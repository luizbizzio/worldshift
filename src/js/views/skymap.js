// /map/constellations: from where a constellation can be seen, at one moment or over the year.
//   ?c=scorpius   ?d=03-21 (another day, at the present time of day)   ?year=1
import { DB, mapData } from '../data.js';
import { h, clear, segmented, esc, icon } from '../ui.js';
import { createMap, project, unproject } from '../map.js';
import { setQuery } from '../router.js';
import { loadLayer } from '../maplayers.js';
import { number, dateLang } from '../format.js';
import { subsolar, sunAltitude, darkRing } from '../engine/sun.js';
import { declinations, seesAll, seesSome, neverSets, highest, under, eveningDay, circle, apart } from '../engine/sky.js';
import { layerTip, metaLine } from './layermap.js';
import { countryFocus } from './countrycard.js';
import { tr, trc, translated } from '../i18n.js';

const QUICK = ['Orion', 'Crux', 'Ursa Major', 'Scorpius']; // i18n-ignore
// the constellations are named in Latin in the data; each language has its own names for them
const CONSTELLATIONS = {
  'Andromeda': tr('Andromeda'),
  'Antlia': tr('Antlia'),
  'Apus': tr('Apus'),
  'Aquarius': tr('Aquarius'),
  'Aquila': tr('Aquila'),
  'Ara': tr('Ara'),
  'Aries': tr('Aries'),
  'Auriga': tr('Auriga'),
  'Boötes': tr('Boötes'),
  'Caelum': tr('Caelum'),
  'Camelopardalis': tr('Camelopardalis'),
  'Cancer': tr('Cancer'),
  'Canes Venatici': tr('Canes Venatici'),
  'Canis Major': tr('Canis Major'),
  'Canis Minor': tr('Canis Minor'),
  'Capricornus': tr('Capricornus'),
  'Carina': tr('Carina'),
  'Cassiopeia': tr('Cassiopeia'),
  'Centaurus': tr('Centaurus'),
  'Cepheus': tr('Cepheus'),
  'Cetus': tr('Cetus'),
  'Chamaeleon': tr('Chamaeleon'),
  'Circinus': tr('Circinus'),
  'Columba': tr('Columba'),
  'Coma Berenices': tr('Coma Berenices'),
  'Corona Australis': tr('Corona Australis'),
  'Corona Borealis': tr('Corona Borealis'),
  'Corvus': tr('Corvus'),
  'Crater': trc('constellation', 'Crater'),
  'Crux': tr('Crux'),
  'Cygnus': tr('Cygnus'),
  'Delphinus': tr('Delphinus'),
  'Dorado': tr('Dorado'),
  'Draco': tr('Draco'),
  'Equuleus': tr('Equuleus'),
  'Eridanus': tr('Eridanus'),
  'Fornax': tr('Fornax'),
  'Gemini': tr('Gemini'),
  'Grus': tr('Grus'),
  'Hercules': tr('Hercules'),
  'Horologium': tr('Horologium'),
  'Hydra': tr('Hydra'),
  'Hydrus': tr('Hydrus'),
  'Indus': tr('Indus'),
  'Lacerta': tr('Lacerta'),
  'Leo': tr('Leo'),
  'Leo Minor': tr('Leo Minor'),
  'Lepus': tr('Lepus'),
  'Libra': tr('Libra'),
  'Lupus': tr('Lupus'),
  'Lynx': tr('Lynx'),
  'Lyra': tr('Lyra'),
  'Mensa': tr('Mensa'),
  'Microscopium': tr('Microscopium'),
  'Monoceros': tr('Monoceros'),
  'Musca': tr('Musca'),
  'Norma': tr('Norma'),
  'Octans': tr('Octans'),
  'Ophiuchus': tr('Ophiuchus'),
  'Orion': tr('Orion'),
  'Pavo': tr('Pavo'),
  'Pegasus': tr('Pegasus'),
  'Perseus': tr('Perseus'),
  'Phoenix': tr('Phoenix'),
  'Pictor': tr('Pictor'),
  'Pisces': tr('Pisces'),
  'Piscis Austrinus': tr('Piscis Austrinus'),
  'Puppis': tr('Puppis'),
  'Pyxis': tr('Pyxis'),
  'Reticulum': tr('Reticulum'),
  'Sagitta': tr('Sagitta'),
  'Sagittarius': tr('Sagittarius'),
  'Scorpius': tr('Scorpius'),
  'Sculptor': tr('Sculptor'),
  'Scutum': tr('Scutum'),
  'Serpens': tr('Serpens'),
  'Sextans': tr('Sextans'),
  'Taurus': tr('Taurus'),
  'Telescopium': tr('Telescopium'),
  'Triangulum': tr('Triangulum'),
  'Triangulum Australe': tr('Triangulum Australe'),
  'Tucana': tr('Tucana'),
  'Ursa Major': tr('Ursa Major'),
  'Ursa Minor': tr('Ursa Minor'),
  'Vela': tr('Vela'),
  'Virgo': tr('Virgo'),
  'Volans': tr('Volans'),
  'Vulpecula': tr('Vulpecula'),
};
const conName = (c) => CONSTELLATIONS[c.name] || c.name;
/** The name of a constellation with what it means: where the language has its own name for it, that name alone. */
const conFull = (c, sep) => (!c.en || translated(c.name === 'Crater' ? 'constellation|Crater' : c.name) ? conName(c) : `${c.name}${sep}`);
const DARK = -12, LOW = 10; // a dark sky: sun 12° down; well up: 10° over the horizon
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/ /g, '-');
const latText = (v) => `${number(Math.abs(Math.round(v)))}°${v > 0.5 ? 'N' : v < -0.5 ? 'S' : ''}`;
const DAY = new Intl.DateTimeFormat(dateLang(), { day: 'numeric', month: 'long', timeZone: 'UTC' });
const YEAR = new Date().getUTCFullYear();
const DAYS = (Date.UTC(YEAR + 1, 0, 1) - Date.UTC(YEAR, 0, 1)) / 86400000;
const dayOf = (d) => Math.floor((Date.UTC(YEAR, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(YEAR, 0, 1)) / 86400000);
/** The present time of day on another day of this year. */
function onDay(n) {
  const now = new Date();
  return new Date(Date.UTC(YEAR, 0, 1 + n, now.getUTCHours(), now.getUTCMinutes()));
}

export function skyMap(page, route, m) {
  const md = mapData(), W = md.width, H = md.height;
  let data = null, gone = false, con = null, dec = null, mid = null, timer = 0, playing = 0, focus = null;
  let mode = route.query.year ? 'year' : 'now';
  const asked = /^(\d\d)-(\d\d)$/.exec(route.query.d || '');
  let day = asked ? dayOf(new Date(Date.UTC(YEAR, asked[1] - 1, +asked[2]))) : null; // null: today
  const moment = () => (day === null ? new Date() : onDay(day));
  let time = moment();
  const label = h('output.mv-year.sky-when');
  const range = h('input.mv-range', { type: 'range', min: '0', max: String(DAYS - 1), step: '1', 'aria-label': tr('Day of the year'), oninput: () => { stop(); setDay(Number(range.value)); }, onchange: () => save() });
  const playBtn = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', 'aria-label': tr('Play through the year'), 'aria-pressed': 'false', html: icon('play'), onclick: () => (playing ? (stop(), save()) : play()) });
  const today = h('button.btn.btn-sm', { type: 'button', onclick: () => { stop(); setDay(null); save(); } }, tr('Now'));
  const days = h('div.ml-timeline.sky-days', h('div.mv-years.ml-months', playBtn, h('span.mv-y0', tr('Jan')), range, h('span.mv-y1', tr('Dec')), label), h('div.ml-jumps', today));
  const save = () => setQuery({ d: day === null ? '' : onDay(day).toISOString().slice(5, 10) });
  function setDay(n) { day = n; time = moment(); draw(); }
  function stop() { clearInterval(playing); playing = 0; playBtn.setAttribute('aria-pressed', 'false'); playBtn.innerHTML = icon('play'); }
  function play() {
    playBtn.setAttribute('aria-pressed', 'true');
    playBtn.innerHTML = icon('pause');
    playing = setInterval(() => setDay(((day ?? dayOf(new Date())) + 2) % DAYS), 120);
  }
  const select = h('select.select.sp-select', { 'aria-label': tr('Constellation'), disabled: true, onchange: () => pick(select.value) });
  const quick = h('div.sp-quick', { role: 'group', 'aria-label': tr('Well-known constellations') });
  const box = h('div.map-wrap.map-layer.map-sky');
  const legend = h('div.ml-legend', tr('Loading the data…'));
  const after = h('div');
  page.append(h('p.ml-desc', m.desc),
    h('div.ml-controls', select, quick, segmented([['now', tr('Right now')], ['year', tr('Over the year')]], mode, (v) => { mode = v; stop(); setQuery({ year: v === 'year' ? 1 : '' }); time = moment(); draw(); }, tr('When'))),
    days, box, legend, metaLine(m), after);

  const rect = (cls) => `<rect class="${cls}" x="0" width="${W}" y="0" height="0"/>`;
  const map = createMap(box, { globe: true, exportable: true, details: false, scale: false,
    onSelect: (id) => focus.select(id),
    fill: () => '#2c3644',
    overlay: () => `${rect('sky-some')}${rect('sky-all')}${rect('sky-ever n')}${rect('sky-ever s')}<clipPath id="sky-dark"><path/></clipPath><path class="sky-up" clip-path="url(#sky-dark)"/><path class="sky-day" fill-rule="evenodd"/>`, // i18n-ignore
    probe: (x, y, id) => {
      if (!con) return null;
      const [lon, lat] = unproject(x, y, W, H);
      return layerTip({ id, title: latText(lat), lines: lines(lon, lat) });
    },
  });
  const el = (c) => box.querySelector(c);
  const inside = ([a, b], lat) => lat >= a && lat <= b;

  const state = (lat) => (neverSets(dec, lat) ? tr('Never sets: up all night, all year') : inside(seesAll(dec), lat) ? tr('All of it can be seen') : inside(seesSome(dec), lat) ? tr('Only part of it clears the horizon') : tr('Never seen'));
  function nowAt(lon, lat) {
    const up = 90 - apart(under(...mid, time), { lon, lat });
    const sun = sunAltitude(subsolar(time), lon, lat);
    return { up, light: sun < DARK ? tr('dark sky') : sun < 0 ? tr('twilight') : tr('daylight') };
  }
  function lines(lon, lat) {
    if (mode === 'year') return [state(lat), inside(seesSome(dec), lat) ? tr('Its middle rises to {lat}° at most', { lat: number(Math.max(0, highest(mid[1], lat))) }) : null];
    const s = nowAt(lon, lat);
    return [s.up < 0 ? tr('Below the horizon') : tr('{up}° over the horizon', { up: number(s.up) }), s.light[0].toUpperCase() + s.light.slice(1)];
  }

  function band(cls, [south, north]) {
    const top = Math.max(0, project(0, Math.min(89, north), W, H)[1]), bottom = Math.min(H, project(0, Math.max(-89, south), W, H)[1]);
    el(cls).setAttribute('y', top.toFixed(0));
    el(cls).setAttribute('height', Math.max(0, bottom - top).toFixed(0));
  }
  // copies one world apart cover the edges of the map
  const area = (ring) => { const p = ring.map(([lon, lat]) => project(lon, lat, W, H)); return [-W, 0, W].map((dx) => `M${p.map(([x, y]) => `${(x + dx).toFixed(0)} ${y.toFixed(0)}`).join('L')}Z`).join(''); };

  function draw() {
    if (!con) return;
    const key = (cls, text) => h('span.ml-keytext', h(`i.ml-sw.${cls}`), text);
    clear(legend);
    clearInterval(timer);
    days.hidden = mode !== 'now';
    range.value = String(day ?? dayOf(new Date()));
    label.textContent = DAY.format(time);
    range.setAttribute('aria-valuetext', label.textContent);
    today.disabled = day === null;
    for (const c of ['.sky-some', '.sky-all', '.sky-ever.n', '.sky-ever.s']) el(c).setAttribute('height', '0');
    for (const c of ['#sky-dark path', '.sky-up', '.sky-day']) el(c).setAttribute('d', '');
    if (mode === 'year') {
      const [a, b] = seesAll(dec);
      band('.sky-some', seesSome(dec));
      if (a < b) band('.sky-all', [a, b]);
      if (dec[0] > 0) band('.sky-ever.n', [90 - dec[0], 90]);
      if (dec[1] < 0) band('.sky-ever.s', [-90, -90 - dec[1]]);
      legend.append(key('sky-k-all', tr('All of it can be seen')), key('sky-k-some', tr('Part of it')), key('sky-k-ever', tr('Never sets')), key('sky-k-none', tr('Never seen')));
    } else {
      const sun = subsolar(time);
      el('#sky-dark path').setAttribute('d', area(darkRing(sun, DARK)));
      el('.sky-up').setAttribute('d', area(circle(under(...mid, time), 90 - LOW)));
      // day and twilight: everything that is not dark (a circle round the sun would hold both
      // poles near the equinoxes, and its outline would then enclose the wrong side)
      el('.sky-day').setAttribute('d', `M${-3 * W} 0H${4 * W}V${H}H${-3 * W}Z${area(darkRing(sun, DARK))}`);
      legend.append(key('sky-k-all', tr('Well up in a dark sky')), key('sky-k-day', tr('Day or twilight')), key('sky-k-none', tr('Dark, but low or below the horizon')), h('span.ml-hint', tr('{day} at {time} UTC', { day: DAY.format(time), time: time.toISOString().slice(11, 16) })));
      if (!playing) timer = setInterval(() => { if (!document.hidden) { time = moment(); draw(); } }, 60000);
    }
    focus?.refresh();
  }
  const best = () => DAY.format(new Date(Date.UTC(2026, 0, 1 + eveningDay(mid[0]))));

  /** What to expect from the capital of a country. */
  function summary(id) {
    if (!con) return null;
    const cap = DB.standards[id]?.capitals?.[0];
    if (cap?.lat == null) return { note: tr('No capital to look from.') };
    const seen = inside(seesSome(dec), cap.lat), s = nowAt(cap.lon, cap.lat);
    const figures = data.list.map((c) => ({ name: c.name, d: declinations(c.lines) }));
    const never = figures.filter((c) => !inside(seesSome(c.d), cap.lat));
    return {
      rows: [[tr('Seen from'), cap.name], [conName(con), state(cap.lat)],
        seen ? [tr('Highest'), tr('{lat}° over the horizon', { lat: number(Math.max(0, highest(mid[1], cap.lat))) })] : null,
        seen ? [tr('Best evenings'), tr('around {a}', { a: best() })] : null,
        seen ? [day === null ? tr('Right now') : tr('On {day}', { day: DAY.format(time) }), s.up < 0 ? tr('Below the horizon') : tr('{up}° up, {light}', { up: number(s.up), light: s.light })] : null,
        [tr('Constellations seen whole'), tr('{n} of {total}', { n: figures.filter((c) => inside(seesAll(c.d), cap.lat)).length, total: figures.length })]],
      list: never.length ? [tr('Never seen from here: {names}{more}', { names: never.slice(0, 8).map(conName).join(', '), more: never.length > 8 ? tr(' and {never} more', { never: never.length - 8 }) : '' })] : [],
      note: tr('From the latitude of the capital, with a flat horizon. Best evenings: when it stands highest at nine by the sun.'),
    };
  }

  // ── the figure ──
  function chart() {
    const RAD = Math.PI / 180, S = 420;
    const s0 = Math.sin(mid[1] * RAD), c0 = Math.cos(mid[1] * RAD);
    /** Gnomonic view from inside the sphere: north up, east on the left. */
    const at = ([ra, d]) => {
      const l = (ra - mid[0]) * RAD, p = d * RAD, z = Math.sin(p) * s0 + Math.cos(p) * c0 * Math.cos(l);
      return z < 0.2 ? null : [-(Math.cos(p) * Math.sin(l)) / z, -(Math.sin(p) * c0 - Math.cos(p) * s0 * Math.cos(l)) / z];
    };
    const pts = con.lines.flat().map(at).filter(Boolean);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const ox = (Math.min(...xs) + Math.max(...xs)) / 2, oy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const reach = Math.max(0.07, ...xs.map((x) => Math.abs(x - ox)), ...ys.map((y) => Math.abs(y - oy))) * 1.25;
    const px = (p) => p && [S / 2 + ((p[0] - ox) / reach) * (S / 2), S / 2 + ((p[1] - oy) / reach) * (S / 2)];
    const path = con.lines.map((l) => l.map(at).map(px).filter(Boolean).map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')).join('');
    let dots = '', names = '';
    for (const [ra, d, mag, , name] of data.stars) {
      const p = px(at([ra, d]));
      if (!p || p[0] < 0 || p[1] < 0 || p[0] > S || p[1] > S) continue;
      dots += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${Math.max(0.8, 4.6 - mag * 0.75).toFixed(1)}"/>`;
      const left = p[0] > S - 90;
      if (name) names += `<text x="${(p[0] + (left ? -8 : 8)).toFixed(0)}" y="${(p[1] + 4).toFixed(0)}"${left ? ' text-anchor="end"' : ''}>${esc(name)}</text>`;
    }
    return h('figure.sky-chart', h('div', { html: `<svg viewBox="0 0 ${S} ${S}" role="img" aria-label="${esc(tr('Stars and lines of {name}', { name: conName(con) }))}"><path class="sky-fig" d="${path}"/><g class="sky-stars">${dots}</g><g class="sky-names">${names}</g></svg>` }), h('figcaption', tr('North is up and east is on the left, as in the sky. Larger dots are brighter stars.')));
  }
  function details() {
    const [a, b] = seesAll(dec), some = seesSome(dec);
    const own = data.stars.filter((s) => s[3] === con.id);
    const brightest = [...own].sort((x, y) => x[2] - y[2])[0];
    const range = ([x, y]) => (x <= -89.5 && y >= 89.5 ? 'everywhere' : x <= -89.5 ? tr('south of {a}', { a: latText(y) }) : y >= 89.5 ? tr('north of {a}', { a: latText(x) }) : tr('from {a} to {b}', { a: latText(x), b: latText(y) }));
    clear(after);
    after.appendChild(h('section.ml-top.sky-details', chart(), h('div', h('h2', conFull(con, con.en ? `, ${con.en}` : '')),
      h('dl.sky-facts', [[tr('All of it'), a < b ? tr('Seen {a}', { a: range([a, b]) }) : tr('Never seen whole from one place')], [tr('Part of it'), tr('Seen {some}', { some: range(some) })], [tr('Best evenings'), tr('Around {a}', { a: best() })],
        [tr('Stars to magnitude 5'), number(own.length)], brightest?.[4] ? [tr('Brightest star'), tr('{brightest} (magnitude {brightest2})', { brightest: brightest[4], brightest2: number(brightest[2], 1) })] : null].filter(Boolean).map(([k, v]) => h('div', h('dt', k), h('dd', v)))))));
  }

  function pick(id) {
    con = data.list.find((c) => c.id === id) || data.list.find((c) => c.name === 'Orion');
    dec = declinations(con.lines);
    mid = con.at;
    select.value = con.id;
    for (const b of quick.children) b.setAttribute('aria-pressed', String(b.dataset.v === con.id));
    setQuery({ c: con.name === 'Orion' ? '' : slug(con.name) });
    draw();
    details();
  }
  focus = countryFocus(box, map, summary, route.query.country);
  loadLayer('sky').then((d) => {
    if (gone) return;
    data = d;
    select.append(...d.list.map((c) => h('option', { value: c.id }, conFull(c, c.en ? ` (${c.en})` : ''))));
    select.disabled = false;
    quick.append(...QUICK.map((n) => d.list.find((c) => c.name === n)).filter(Boolean).map((c) => h('button.btn.btn-sm', { type: 'button', dataset: { v: c.id }, onclick: () => pick(c.id) }, c.name === 'Crux' ? tr('Southern Cross') : conName(c))));
    pick(d.list.find((c) => slug(c.name) === route.query.c)?.id);
  }).catch(() => { if (!gone) legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; clearInterval(timer); clearInterval(playing); };
}
