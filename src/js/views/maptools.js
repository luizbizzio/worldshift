// Map tools: day and night, and antipodes.
//   /map/daynight?t=2026-06-21T12:00 (UTC)     /map/antipodes
import { DB, mapData } from '../data.js';
import { h, icon, flag, yearOut } from '../ui.js';
import { createMap, project, unproject } from '../map.js';
import { setQuery } from '../router.js';
import { number } from '../format.js';
import { subsolar, sunAltitude, dayLength, darkRing, HORIZON } from '../engine/sun.js';
import { layerTip } from './layermap.js';
import { countryFocus } from './countrycard.js';
import { jumpSelect } from './livekit.js';
import { loadLayer } from '../maplayers.js';
import { holds } from '../engine/history.js';
import { tr } from '../i18n.js';

export function mapTool(page, route, m) {
  return m.id === 'daynight' ? dayNight(page, route, m) : antipodes(page, route, m);
}

const coord = (lon, lat) => `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`;
const pad = (n) => String(n).padStart(2, '0');
const hm = (hours) => { const t = Math.round(hours * 60); return `${Math.floor(t / 60)} h ${pad(t % 60)} min`; };
const dotPath = ([x, y]) => `M${x.toFixed(1)} ${y.toFixed(1)}h0`;

// twilight stages: how far the sun is below the horizon
const STAGES = [[HORIZON, tr('Civil twilight')], [-6, tr('Nautical twilight')], [-12, tr('Astronomical twilight')], [-18, tr('Night')]];
const stageOf = (alt) => (alt >= HORIZON ? tr('Day') : STAGES.filter(([a]) => alt < a).pop()[1]);

function dayNight(page, route, m) {
  const md = mapData(), W = md.width, H = md.height;
  const given = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(route.query.t || '') ? new Date(`${route.query.t}:00Z`) : null;
  let time = given && !Number.isNaN(+given) ? given : new Date();
  let live = !given, clockTimer = 0; // live: the map goes with the clock, until a time is chosen
  let timer = 0;
  const box = h('div.map-wrap.map-layer.map-day');
  const dateIn = h('input.input', { type: 'date', min: '1950-01-01', max: '2049-12-31', 'aria-label': tr('Date (UTC)'), onchange: () => {
    if (!dateIn.value) return;
    hold();
    const [y, mo, d] = dateIn.value.split('-').map(Number);
    time = new Date(Date.UTC(y, mo - 1, d, time.getUTCHours(), time.getUTCMinutes()));
    draw(true);
  } });
  const range = h('input.mv-range', { type: 'range', min: '0', max: '1439', step: '1', 'aria-label': tr('Time (UTC)'), oninput: () => {
    stop();
    hold();
    time = new Date(time);
    time.setUTCHours(0, Number(range.value), 0, 0);
    draw();
  }, onchange: () => draw(true) });
  const out = yearOut('');
  const playBtn = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', 'aria-label': tr('Play through the day'), 'aria-pressed': 'false', html: icon('play'), onclick: () => {
    if (timer) { stop(); draw(true); return; }
    hold();
    playBtn.setAttribute('aria-pressed', 'true');
    playBtn.innerHTML = icon('pause');
    timer = setInterval(() => { time = new Date(+time + 10 * 60000); draw(); }, 70);
  } });
  const stop = () => { clearInterval(timer); timer = 0; playBtn.setAttribute('aria-pressed', 'false'); playBtn.innerHTML = icon('play'); };
  const overhead = h('span');
  const nowBtn = h('button.btn.btn-sm.dn-now', { type: 'button', 'aria-pressed': String(live), title: tr('Moves with the clock'), onclick: () => goTo() }, tr('Now'));
  const hold = (on = false) => { live = on; nowBtn.setAttribute('aria-pressed', String(on)); };
  const goTo = (month, day) => {
    stop();
    hold(!month);
    time = month ? new Date(Date.UTC(time.getUTCFullYear(), month - 1, day, 12)) : new Date();
    draw(!!month);
    if (!month) setQuery({ t: '' });
  };
  // with the clock: the hour every second, the shadow every ten (it moves a quarter of a degree in a minute)
  let tick = 0;
  const run = () => {
    if (!live || document.hidden) return;
    time = new Date();
    if (tick % 10 === 0) draw(false, tick % 60 !== 0); else said();
    tick++;
  };
  const key = (cls, text) => h('span.ml-keytext', h(`i.ml-sw.${cls}`), text);
  page.append(h('p.ml-desc', m.desc),
    h('div.ml-controls', dateIn, nowBtn,
      jumpSelect(tr('Jump to…'), [[[6, 21], tr('June solstice')], [[12, 21], tr('December solstice')]], ([mo, d]) => goTo(mo, d))),
    h('div.ml-timeline', h('div.mv-years.ml-months', playBtn, range, out)),
    box,
    h('div.ml-legend', key('dn-day', tr('Day')), key('dn-civil', tr('Civil twilight')), key('dn-nautical', tr('Nautical twilight')), key('dn-astro', tr('Astronomical twilight')), key('dn-night', tr('Night')), key('dn-sun', overhead)),
    h('p.ml-meta', tr('Computed in your browser from the position of the sun. Day ends when the top edge of the sun sets; civil, nautical and astronomical twilight end when the sun is 6°, 12° and 18° below the horizon.')));

  let focus = null;
  const map = createMap(box, { globe: true, exportable: true, details: false,
    onSelect: (id) => focus.select(id),
    fill: () => '#3c6a58',
    overlay: () => `${STAGES.map(() => '<path class="dn-shade"/>').join('')}<path class="dn-glow"/><path class="dn-dot"/>`,
    probe: (x, y, id) => {
      const [lon, lat] = unproject(x, y, W, H);
      const sun = subsolar(time), alt = sunAltitude(sun, lon, lat), len = dayLength(lat, sun.lat);
      return layerTip({ id, lines: [stageOf(alt), alt >= 0 ? tr('Sun {deg}° above the horizon', { deg: number(Math.abs(alt)) }) : tr('Sun {deg}° below the horizon', { deg: number(Math.abs(alt)) }),
        len >= 24 ? tr('The sun does not set on this day') : len <= 0 ? tr('The sun does not rise on this day') : tr('{len} of daylight on this day', { len: hm(len) })] });
    },
  });
  const shades = [...box.querySelectorAll('.dn-shade')];
  function said() { out.textContent = `${pad(time.getUTCHours())}:${pad(time.getUTCMinutes())}${live ? `:${pad(time.getUTCSeconds())}` : ''} UTC`; }
  function draw(save = false, quiet = false) {
    const sun = subsolar(time);
    STAGES.forEach(([alt], i) => {
      const ring = darkRing(sun, alt).map(([lon, lat]) => project(lon, lat, W, H));
      // copies one world apart cover the edges of the map
      shades[i].setAttribute('d', [-W, 0, W].map((dx) => 'M' + ring.map(([x, y]) => `${(x + dx).toFixed(0)} ${y.toFixed(0)}`).join('L') + 'Z').join(''));
    });
    const d = dotPath(project(sun.lon, sun.lat, W, H));
    for (const p of box.querySelectorAll('.dn-dot, .dn-glow')) p.setAttribute('d', d);
    range.value = String(time.getUTCHours() * 60 + time.getUTCMinutes());
    const iso = time.toISOString().slice(0, 10), clock = `${pad(time.getUTCHours())}:${pad(time.getUTCMinutes())}`;
    dateIn.value = iso;
    said();
    overhead.textContent = tr('Sun overhead at {lat}', { lat: coord(sun.lon, sun.lat) });
    if (save) setQuery({ t: `${iso}T${clock}` });
    if (!quiet) focus?.refresh();
  }
  draw();
  focus = countryFocus(box, map, sunAt, route.query.country);
  clockTimer = setInterval(run, 1000);
  return () => { stop(); clearInterval(clockTimer); };

  /** Sun over the capital of a country on the chosen day. */
  function sunAt(id) {
    const cap = DB.standards[id]?.capitals?.[0];
    if (cap?.lat == null) return { note: tr('No capital to measure from.') };
    const sun = subsolar(time), alt = sunAltitude(sun, cap.lon, cap.lat), len = dayLength(cap.lat, sun.lat);
    // the capital's own day: 24 hours around its solar noon on the chosen date
    const start = Date.UTC(time.getUTCFullYear(), time.getUTCMonth(), time.getUTCDate()) - (cap.lon / 15) * 3600000;
    let rise = null, set = null, up = sunAltitude(subsolar(new Date(start)), cap.lon, cap.lat) >= HORIZON;
    for (let i = 1; i <= 1440; i++) {
      const t = new Date(start + i * 60000);
      const now = sunAltitude(subsolar(t), cap.lon, cap.lat) >= HORIZON;
      if (now !== up) { if (now) rise = t; else set = t; up = now; }
    }
    const utc = (t) => (t ? `${t.toISOString().slice(11, 16)} UTC` : tr('None'));
    return {
      rows: [[tr('Capital'), cap.name], [tr('At the time shown'), stageOf(alt)], [tr('Sunrise'), utc(rise)], [tr('Sunset'), utc(set)], [tr('Daylight'), len >= 24 ? tr('All day') : len <= 0 ? tr('None') : hm(len)]],
    };
  }
}

function antipodes(page, route, m) {
  const md = mapData(), W = md.width, H = md.height;
  const yEq = project(0, 0, W, H)[1];
  // the other maps stop at 56°S; the far side of the northern countries lies beyond, so this one
  // reaches as far south as it does north
  const tall = 2 * yEq;
  // the same frame as the other maps: a piece of the world is repeated on the right to fill it
  const wide = tall * (W / H), wrap = ((wide - W) / W) * 360;
  const south = (lon, lat) => [((lon + 180) / 360) * W, yEq - (W / (2 * Math.PI)) * Math.log(Math.tan(Math.PI / 4 + (Math.max(-80, lat) * Math.PI) / 360))];
  let antarctica = [];
  const farName = (there, lon, lat) => (there ? DB.byId[there].name : antarctica.some((ring) => holds([ring], lon, lat)) ? tr('Antarctica') : tr('sea'));
  const land = Object.values(md.shapes).map((s) => s.d).join('') + md.background.map((b) => b.d).join('');
  const k = 1 / (md.res || 1);
  /** The opposite point: half a turn of longitude, and the latitude mirrored on the equator. */
  const opposite = (x, y) => [(x + W / 2) % W, 2 * yEq - y];
  const box = h('div.map-wrap.map-layer.map-anti');
  const key = (cls, text) => h('span.ml-keytext', h(`i.ml-sw.${cls}`), text);
  // how strongly the opposite side is drawn over the map (?o=0 to 100)
  const strength = Number.isFinite(Number(route.query.o)) && route.query.o !== '' ? Math.max(0, Math.min(100, Number(route.query.o))) : 42;
  // set on the drawing, which the globe watches: the ball is painted again as the slider moves
  const shade = (v) => box.querySelector('.overlay').style.setProperty('--an-fill', (v / 100).toFixed(2));
  const fade = h('input.mv-range.an-fade', { type: 'range', min: '0', max: '100', step: '1', value: String(strength), 'aria-label': tr('Opacity of the opposite side'),
    oninput: (e) => shade(Number(e.target.value)), onchange: (e) => setQuery({ o: Number(e.target.value) === 42 ? '' : e.target.value }) });
  // on the globe, turn it half a turn to face the point straight through the Earth
  const flip = h('button.btn.btn-sm', { type: 'button', hidden: true, onclick: () => {
    const [lon, lat] = map.facing() || [10, 15];
    map.turnTo(lon > 0 ? lon - 180 : lon + 180, -lat);
  } }, tr('Turn to the other side'));
  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', h('label.an-fade-l', h('span.ml-label', tr('Opposite side')), fade), flip), box,
    h('div.ml-legend', key('an-here', tr('Land')), key('an-there', tr('Land on the opposite side')), key('an-both', tr('Land on both sides'))),
    h('p.ml-meta', tr('Computed in your browser. Country shapes: Natural Earth (public domain). '), h('a', { href: '#/sources' }, tr('About the data'))));
  const mark = (cls, p) => { const o = box.querySelector(cls); o.style.display = p ? '' : 'none'; if (p) o.setAttribute('d', dotPath(p)); };
  const pin = (p) => { mark('.an-a', p); mark('.an-b', p && opposite(...p)); };
  // mirrored on the equator and shifted by half a world, once for each half of the map
  const mirror = (dx) => `<path class="an-land" transform="translate(${dx} ${tall.toFixed(2)}) scale(${k} ${-k})" d="${land}"/><path class="an-land an-ant" transform="translate(${dx} ${tall.toFixed(2)}) scale(1 -1)"/>`;
  let pinned = null, focus = null;
  const map = createMap(box, { globe: true, exportable: true, details: false,
    onGlobe: (on) => { flip.hidden = !on; },
    onSelect: (id) => focus.select(id),
    fill: () => '#2f4a63',
    height: tall,
    wrap,
    under: () => '<path class="an-base"/>',
    overlay: () => `<clipPath id="an-clip"><rect width="${wide.toFixed(0)}" height="${tall.toFixed(0)}"/></clipPath><g clip-path="url(#an-clip)">${mirror(W / 2)}${mirror(-W / 2)}${mirror((3 * W) / 2)}</g><path class="an-a" style="display:none"/><path class="an-b" style="display:none"/>`,
    probe: (x, y, id) => {
      if (x < 0 || x >= wide || y < 0 || y > tall) { pin(pinned); return null; }
      pin([x, y]);
      const [ox, oy] = opposite(x % W, y);
      const there = map.countryAt(ox, oy);
      const [lon, lat] = unproject(ox, oy, W, H);
      const [hlon, hlat] = unproject(x % W, y, W, H);
      return layerTip({ id, title: antarctica.some((ring) => holds([ring], hlon, hlat)) ? tr('Antarctica') : tr('Sea'), lines: [tr('Opposite side: {lat}', { lat: farName(there, lon, lat) }), coord(lon, lat)] });
    },
    onLeave: () => pin(pinned),
  });

  focus = countryFocus(box, map, (id) => {
    const cap = DB.standards[id]?.capitals?.[0];
    if (cap?.lat == null) return { note: tr('No capital to measure from.') };
    const p = project(cap.lon, cap.lat, W, H);
    const [ox, oy] = opposite(...p);
    const there = map.countryAt(ox, oy);
    const [lon, lat] = unproject(ox, oy, W, H);
    pinned = p;
    pin(p);
    return { rows: [[tr('Capital'), cap.name], [tr('Opposite side'), farName(there, lon, lat).replace(/^s/, 'S')], [tr('Coordinates'), coord(lon, lat)]] };
  }, route.query.country, { still: true });

  shade(strength);
  let gone = false;
  loadLayer('polar').then((d) => {
    if (gone) return;
    // Antarctica and its islands: the rings that lie wholly beyond the crop of the other maps
    antarctica = d.south.filter((ring) => ring.every(([, lat]) => lat < -56));
    const path = antarctica.map((ring) => `M${ring.map(([lon, lat]) => south(lon, lat).map((v) => v.toFixed(0)).join(' ')).join('L')}Z`).join('');
    for (const p of box.querySelectorAll('.an-base, .an-ant')) p.setAttribute('d', path);
    focus.refresh();
  }).catch(() => {});

  // capitals with land on the other side of the world
  const pairs = [];
  for (const e of DB.entities) {
    const c = DB.standards[e.id]?.capitals?.[0];
    if (c?.lat == null) continue;
    const p = project(c.lon, c.lat, W, H);
    const to = map.countryAt(...opposite(...p));
    if (to) pairs.push({ id: e.id, city: c.name, to, p });
  }
  pairs.sort((a, b) => DB.byId[a.id].name.localeCompare(DB.byId[b.id].name));
  page.append(h('section.ml-top.an-top', h('h2', tr('Capitals with land on the opposite side')),
    h('p.ml-desc', tr('Most capitals have the sea on the opposite side. These {pairs} have another country.', { pairs: pairs.length })),
    h('div.an-list', pairs.map(({ id, city, to, p }) => h('button.an-pair', { type: 'button', title: tr('Show on the map'), onclick: () => {
      pinned = p;
      pin(p);
      map.reset();
      box.scrollIntoView({ block: 'nearest' });
    } }, flag(id), h('span', h('b', city), h('span.muted', DB.byId[id].name)), h('span.an-arrow', { html: icon('swap') }), flag(to), h('span', DB.byId[to].name))))));
  return () => { gone = true; };
}
