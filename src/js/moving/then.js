// Places whose water changed, in satellite pictures taken every few years since 1985 (/maps/waterchange?of=aral), laid on the map where they
// were taken. The pictures are made by scripts/python/build_landsat.py. The first one can be laid over the last, with an edge to drag between them.
import { DB, mapData } from '../data.js';
import { h, clear, icon, flag } from '../ui.js';
import { setQuery } from '../router.js';
import { measure } from '../units-text.js';
import { assetURL } from '../maplayers.js';
import { project } from '../map.js';
import { stage, playbar, calm } from './stage.js';
import { tr } from '../i18n.js';

const FIVE = [1985, 1990, 1995, 2000, 2005, 2010, 2015, 2020, 2025];
// [id, name, countries, longitude, latitude, degrees across, years, what happened]
const GONE = [
  ['aral', tr('Aral Sea'), ['KZ', 'UZ'], 59.9, 45, 6.4, FIVE, tr('Until the 1960s it was the fourth largest lake on Earth. Its rivers were led to the cotton fields, and nine tenths of its water is gone.')],
  ['urmia', tr('Lake Urmia'), ['IR'], 45.4, 37.7, 2.5, FIVE, tr('Once the largest lake of the Middle East. Dams, wells and droughts took almost all its water.')],
  ['poopo', tr('Lake Poopó'), ['BO'], -67.05, -18.75, 1.6, FIVE, tr('It dried up in the 1990s and again in 2015, and comes back for a while in wet years.')],
  ['deadsea', tr('Dead Sea'), ['IL', 'JO', 'PS'], 35.47, 31.25, 0.95, FIVE, tr('It falls about a metre a year, because little of the Jordan still reaches it. The south is only ponds where minerals are taken from the water.')],
  ['saltlake', tr('Great Salt Lake'), ['US'], -112.45, 41.2, 2.3, [...FIVE.slice(0, -1), 2024], tr('In 2022 it was the smallest ever measured, less than a third of its size in 1987. A railway cuts it in two, and the saltier north turns red.')],
  ['mead', tr('Lake Mead'), ['US'], -114.45, 36.25, 1.1, FIVE, tr('The largest reservoir of the United States was nearly full in 2000. In 2022 little more than a quarter of its water was left.')],
  ['aculeo', tr('Lake Aculeo'), ['CL'], -70.92, -33.84, 0.2, FIVE, tr('It dried up completely in 2018, after years of drought and of pumping. The rains of 2023 and 2024 brought water back.')],
  ['kakhovka', tr('Kakhovka Reservoir'), ['UA'], 34.1, 47.25, 2.2, [1990, 1995, 2000, 2010, 2015, 2020, 2025], tr('The dam was destroyed in June 2023, during the war, and the lake emptied within days.')],
  ['razazah', tr('Lake Razazah'), ['IQ'], 43.7, 32.7, 1.1, FIVE, tr('It was filled with floods of the Euphrates. Little water is let in now, and what is left turns salty and red.')],
  ['marshes', tr('Mesopotamian Marshes'), ['IQ', 'IR'], 47.2, 31, 2, [1985, 1990, 1995, 2000, 2015, 2020, 2025], tr('Canals dug in the 1990s drained nearly all of these wetlands. Part came back after 2003, and droughts dry it again.')],
  ['hamoun', tr('Hamun lakes'), ['IR', 'AF'], 61.3, 31.2, 1.9, FIVE.filter((y) => y !== 2005), tr('Shallow lakes at the end of the Helmand River. Dams and fields take its water, and now they fill only in wet years.')],
  ['caspian', tr('Northeast of the Caspian Sea'), ['KZ'], 52.8, 45.5, 3, FIVE, tr('The sea rose until 1995 and has fallen since. It is so shallow here that the shore moves by tens of kilometres.')],
  ['burdur', tr('Lake Burdur'), ['TR'], 30.18, 37.74, 0.55, FIVE, tr('Dams and wells take the water that fed it, and it shrinks year after year.')],
];
const COME = [
  ['serra', 'Serra da Mesa', ['BR'], -48.35, -14, 1.35, FIVE, tr('The dam was closed in 1996. No other reservoir in Brazil holds as much water.')], // i18n-ignore
  ['toshka', tr('Toshka Lakes'), ['EG'], 30.65, 23.2, 1.9, FIVE, tr('In the late 1990s water from the full reservoir of Aswan was let out into the desert. The lakes shrank, and have filled again since 2019.')],
  ['gerd', tr('Grand Ethiopian Renaissance Dam'), ['ET'], 35.15, 10.95, 1.2, [2000, 2010, 2015, 2019, 2020, 2021, 2022, 2023, 2024], tr('The lake of the largest hydroelectric dam in Africa began to fill in 2020.')],
  ['ataturk', tr('Atatürk Dam'), ['TR'], 38.6, 37.55, 1.5, FIVE, tr('It has held back the Euphrates since 1990, and its water made fields of dry plains.')],
  ['siling', tr('Siling Lake'), ['CN'], 88.95, 31.8, 1.7, [1990, 1995, 2005, 2010, 2015, 2020, 2025], tr('More rain and melting ice make the lakes of Tibet grow. This one is over a third larger than in the 1970s.')],
  ['karabogaz', 'Garabogazköl', ['TM'], 53.4, 41.35, 3, FIVE.filter((y) => y !== 2005), tr('A dam cut this bay off from the Caspian Sea in 1980, and it dried into salt. The dam was opened in 1992 and the sea came back.')], // i18n-ignore
  ['ilisu', tr('Ilısu Dam'), ['TR'], 41.6, 37.65, 1, FIVE.filter((y) => y !== 1985), tr('Its lake on the Tigris began to fill in 2019 and covered Hasankeyf, a town thousands of years old.')],
  ['devils', tr('Devils Lake'), ['US'], -98.9, 48.05, 1.1, FIVE, tr('No river leaves it. Since 1993 rain has made it grow over fields, roads and homes.')],
];
const LAND = [
  ['dubai', tr('Islands of Dubai'), ['AE'], 55.1, 25.1, 0.55, FIVE.filter((y) => y !== 2005), tr('Islands in the shape of palms and of a map of the world, built since 2001 with sand from the bottom of the sea.')],
  ['caofeidian', 'Caofeidian', ['CN'], 118.5, 39.03, 0.8, FIVE, tr('A sandbank that became a port and a steelworks in less than ten years.')], // i18n-ignore
  ['yellowriver', tr('Mouth of the Yellow River'), ['CN'], 119.1, 37.7, 0.8, FIVE, tr('The river brings so much silt that it builds land into the sea. Its mouth was moved in 1996, and a new tip grew there.')],
  ['incheon', tr('Incheon Airport'), ['KR'], 126.5, 37.43, 0.5, [1985, 2000, 2005, 2010, 2015, 2020, 2025], tr('The sea between two islands was filled in during the 1990s, and the airport opened there in 2001.')],
  ['maasvlakte', 'Maasvlakte', ['NL'], 4.05, 51.95, 0.25, FIVE.filter((y) => y !== 2000), tr('The port of Rotterdam grew into the North Sea. The newest part was built with sand between 2008 and 2013.')], // i18n-ignore
];
const KINDS = [['gone', tr('Water that is gone'), GONE, '#e8604c'], ['come', tr('New water'), COME, '#7fe08a'], ['land', tr('Land won from the sea'), LAND, '#ffe08a']];
export const PLACES = KINDS.flatMap(([kind, , list, colour]) => list.map(([id, name, countries, lon, lat, wide, years, text]) => ({ id, kind, colour, name, countries, lon, lat, wide, years, text })));

const RAD = Math.PI / 180, PW = 960, PH = 640; // the size of the pictures
/** The latitude `part` of the way down a picture (0 its upper edge): they are in the projection of the map. */
const up = (p, part) => { const y = Math.log(Math.tan(Math.PI / 4 + (p.lat * RAD) / 2)) + (0.5 - part) * p.wide * RAD * (PH / PW); return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / RAD; };
const across = (p, part) => p.lon + (part - 0.5) * p.wide;

/**
 * The places on a map that is already drawn. Its page gets a choice of places and a time line; `probe` and `press` answer the pointer in map units.
 * Returns { rows, start(map, box), story, probe(x, y, scale), press(x, y, scale), stop() }.
 */
export function placesOf(route) {
  const md = mapData();
  let at = PLACES.find((p) => p.id === route.query.of) || null, map = null, box = null, layer = null, edge = 0.5, both = false, pics = [], sheet = null, drawn = '';
  const bar = playbar({ max: 8, step: 0.05, value: 0, pace: 1.1, start: false, label: tr('Year'), text: (v) => String(at?.years[Math.round(v)] ?? ''), onRest: () => bar.set(Math.round(bar.value)) });
  const pick = h('select.select', { 'aria-label': tr('Place'), onchange: () => { if (pick.value) open(PLACES.find((p) => p.id === pick.value)); else { close(); map.reset(); } } },
    h('option', { value: '' }, tr('Whole world')), KINDS.map(([kind, label]) => h('optgroup', { label }, PLACES.filter((p) => p.kind === kind).map((p) => h('option', { value: p.id }, p.name)))));
  const compare = h('button.btn.st-aim.st-both', { type: 'button', title: tr('Compare with the first year'), 'aria-label': tr('Compare with the first year'), 'aria-pressed': 'false', onclick: () => split(!both) }, h('span', { html: icon('compare') }), h('span', tr('Compare with the first year')));
  const line = h('div.st-edge', { hidden: true, tabindex: '0', role: 'slider', 'aria-label': tr('Compare with the first year'), 'aria-valuemin': '0', 'aria-valuemax': '100' });
  const wait = h('p.ml-state', { role: 'status' }), story = h('div.st-story', wait);
  const loaded = (p) => p?.complete && p.naturalWidth > 0;
  compare.hidden = bar.el.hidden = !at;

  function split(on) {
    both = on;
    compare.setAttribute('aria-pressed', String(on));
    line.hidden = !on;
    if (on) { bar.play(false); bar.set(at.years.length - 1); cut(0.5); }
    layer?.redraw();
  }
  function cut(x) {
    edge = Math.max(0, Math.min(1, x));
    line.setAttribute('aria-valuenow', String(Math.round(edge * 100)));
    layer?.redraw();
  }
  line.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); line.setPointerCapture(e.pointerId); });
  line.addEventListener('pointermove', (e) => {
    if (!line.hasPointerCapture(e.pointerId)) return;
    const r = map.el.getBoundingClientRect(), l = layer.lens;
    if (l.where(e.clientX - r.left, e.clientY - r.top)) cut(0.5 + ((((l.lon - at.lon) % 360) + 540) % 360 - 180) / at.wide);
  });
  line.addEventListener('keydown', (e) => { const d = { ArrowLeft: -0.03, ArrowRight: 0.03 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); cut(edge + d); } });

  /** The part of the map a place takes, with some land round it. */
  function frame(p) {
    const [x0, y0] = project(across(p, 0), up(p, 0), md.width, md.height), [x1, y1] = project(across(p, 1), up(p, 1), md.width, md.height);
    return [x0, y0, x1, y1];
  }
  /** Another place: its pictures, and what happened there. */
  function open(p, look = true) {
    at = p;
    pick.value = p.id;
    setQuery({ of: p.id });
    compare.hidden = bar.el.hidden = false;
    pics = p.years.map((y) => { const img = new Image(); img.src = assetURL(`water/${p.id}-${y}.webp`); return img; });
    drawn = '';
    bar.span(0, p.years.length - 1);
    bar.set(0);
    wait.textContent = '';
    pics[0].addEventListener('error', () => { if (at === p) wait.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
    clear(story).append(wait,
      h('h2', p.name, h('span.st-where', p.countries.map((c) => h('span.row', flag(c), DB.byId[c]?.name || c)))),
      h('p', p.text),
      h('p.small.muted', tr('The picture is about {km} wide.', { km: measure(Math.round(p.wide * 111.32 * Math.cos(p.lat * RAD) / 5) * 5, 'km') })));
    if (look) { map.zoomTo(frame(p), false, 0.1); box.scrollIntoView({ block: 'nearest' }); }
    split(both);
    if (!both && !bar.on && !calm()) bar.play(true);
  }
  function close() {
    at = null; pics = []; both = false;
    pick.value = '';
    setQuery({ of: '' });
    bar.play(false);
    compare.hidden = bar.el.hidden = line.hidden = true;
    clear(story).append(wait);
    layer?.redraw();
  }

  /** The picture of the moment: between two years the later one comes up over the earlier; compared, the first year up to the edge. */
  function mix() {
    const v = bar.value, i = Math.floor(v), f = v - i, soft = Math.min(1, Math.max(0, (f - 0.55) / 0.45)), key = `${at.id} ${i} ${soft.toFixed(2)} ${both ? edge.toFixed(4) : ''} ${pics.map((p) => (loaded(p) ? 1 : 0)).join('')}`;
    if (key === drawn) return;
    sheet ||= Object.assign(document.createElement('canvas'), { width: PW, height: PH });
    const c = sheet.getContext('2d');
    c.globalAlpha = 1;
    c.clearRect(0, 0, PW, PH);
    if (loaded(pics[i])) c.drawImage(pics[i], 0, 0);
    if (soft && loaded(pics[i + 1])) { c.globalAlpha = soft; c.drawImage(pics[i + 1], 0, 0); c.globalAlpha = 1; }
    if (both && loaded(pics[0])) c.drawImage(pics[0], 0, 0, PW * edge, PH, 0, 0, PW * edge, PH);
    drawn = key;
  }
  /** The picture where it was taken: as it is on the flat map, bent with the ball on the globe. */
  function lay(ctx, lens) {
    const spot = (a, b) => (lens.spot(across(at, a), up(at, b)) ? [lens.x, lens.y] : null);
    if (!lens.globe) { const p = spot(0, 0), q = spot(1, 1); ctx.drawImage(sheet, p[0], p[1], q[0] - p[0], q[1] - p[1]); return; }
    const n = 12, m = 8;
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const p = spot(i / n, j / m), q = spot((i + 1) / n, j / m), r = spot(i / n, (j + 1) / m);
      if (!p || !q || !r) continue;
      ctx.save();
      ctx.transform((q[0] - p[0]) / (PW / n), (q[1] - p[1]) / (PW / n), (r[0] - p[0]) / (PH / m), (r[1] - p[1]) / (PH / m), p[0], p[1]);
      // a little over the next piece, so that no line shows between them
      const w = PW / n + (i < n - 1 ? 1 : 0), hh = PH / m + (j < m - 1 ? 1 : 0);
      ctx.drawImage(sheet, (i * PW) / n, (j * PH) / m, w, hh, 0, 0, w, hh);
      ctx.restore();
    }
  }
  function draw(ctx, lens, size) {
    ctx.textBaseline = 'middle';
    const write = (text, x, y, px, align) => {
      ctx.font = `700 ${px * size}px system-ui, sans-serif`;
      ctx.textAlign = align;
      ctx.lineJoin = 'round'; ctx.lineWidth = 3.5 * size; ctx.strokeStyle = 'rgba(8, 14, 22, .88)'; ctx.fillStyle = '#fff';
      ctx.strokeText(text, x, y); ctx.fillText(text, x, y);
    };
    let near = false; // the place chosen fills enough of the screen to be a picture and not a dot
    if (at) {
      mix();
      lay(ctx, lens);
      const side = [];
      for (let k = 0; k <= 32; k++) { const t = (k % 8) / 8, s = Math.floor(k / 8) % 4, [a, b] = s === 0 ? [t, 0] : s === 1 ? [1, t] : s === 2 ? [1 - t, 1] : [0, 1 - t]; side.push(across(at, a), up(at, b)); }
      ctx.beginPath(); lens.trace(ctx, side); ctx.strokeStyle = 'rgba(255, 255, 255, .75)'; ctx.lineWidth = 1.5 * size; ctx.stroke();
      const corner = (a, b) => (lens.spot(across(at, a), up(at, b)) ? [lens.x, lens.y] : null), p = corner(0, 0), q = corner(1, 0);
      near = !!p && !!q && q[0] - p[0] > 150 * size;
      // the year stays in sight where the picture is larger than the window, under the choices
      const roof = lens.top + (size === 1 ? (box.querySelector(':scope > .map-hud')?.offsetHeight || 0) + 16 : 0), y = near ? Math.max((p[1] + q[1]) / 2 + 22 * size, roof + 14 * size) : 0;
      if (near && !both) write(String(at.years[Math.round(bar.value)] ?? ''), Math.min(q[0], lens.left + lens.w) - 14 * size, y, 24, 'right');
      if (near && both) { write(String(at.years[0]), Math.max(p[0], lens.left) + 14 * size, y, 24, 'left'); write(String(at.years[Math.round(bar.value)]), Math.min(q[0], lens.left + lens.w) - 14 * size, y, 24, 'right'); }
      if (both) {
        const cutAt = [];
        for (let k = 0; k <= 10; k++) cutAt.push(across(at, edge), up(at, k / 10));
        ctx.beginPath(); lens.trace(ctx, cutAt); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5 * size; ctx.stroke();
        if (size === 1) { const c = corner(edge, 0.5); line.style.display = c && near ? '' : 'none'; if (c) { line.style.left = `${c[0]}px`; line.style.top = `${c[1]}px`; } }
      }
    }
    // the places, those with a name written once there is room for it
    const small = lens.w / size < 560, taken = PLACES.map((p) => (lens.spot(p.lon, p.lat) ? [lens.x - 8 * size, lens.y, lens.x + 8 * size] : [0, -1e4, 0]));
    for (const p of PLACES) {
      if ((p === at && near) || !lens.spot(p.lon, p.lat)) continue;
      const x = lens.x, y = lens.y;
      if (x < lens.left || y < lens.top || x > lens.left + lens.w || y > lens.top + lens.h) continue;
      ctx.beginPath(); ctx.arc(x, y, 6 * size, 0, 7); ctx.fillStyle = p.colour; ctx.fill(); ctx.lineWidth = 2 * size; ctx.strokeStyle = '#0a1019'; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 7.6 * size, 0, 7); ctx.lineWidth = 1.2 * size; ctx.strokeStyle = '#fff'; ctx.stroke();
      if (small) continue;
      ctx.font = `700 ${12 * size}px system-ui, sans-serif`;
      const w = ctx.measureText(p.name).width, right = x + 13 * size + w < lens.left + lens.w - 4 * size, a = right ? x + 13 * size : x - 13 * size - w;
      if (taken.some(([l, t, r]) => l < a + w && a < r && Math.abs(t - y) < 14 * size)) continue;
      taken.push([a, y, a + w]);
      write(p.name, a, y, 12, 'left');
    }
  }
  /** The place under a point of the map: its dot, or its picture. */
  function under(x, y, scale) {
    for (const p of PLACES) { const [px, py] = project(p.lon, p.lat, md.width, md.height); if (Math.hypot(px - x, py - y) < 12 * scale && !(p === at && inside(x, y))) return p; }
    return null;
  }
  const inside = (x, y) => { if (!at) return false; const b = frame(at); return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; };
  const years = (p) => `${p.years[0]}–${p.years[p.years.length - 1]}`;
  return {
    rows: [h('div.ml-controls', pick, compare), bar.el], story,
    // the dots have the colours of the classes of the map; only the land is not one of them
    keys: [h('span', h('i.ml-sw.st-dot'), tr('Places with pictures since 1985')), h('span', h('i.ml-sw.st-dot', { style: { background: KINDS[2][3] } }), KINDS[2][1])],
    start(theMap, theBox, instant) {
      map = theMap; box = theBox;
      map.el.append(line);
      layer = stage(map, { draw, free: true, step(dt) { // the time waits for the next picture
        if (!at) return false;
        const next = pics[Math.min(pics.length - 1, Math.floor(bar.value) + 1)];
        if (bar.on && !(loaded(pics[0]) && next.complete)) return false;
        return bar.tick(dt) || pics.some((p, i) => loaded(p) && !p.shown && (p.shown = true) && Math.abs(i - bar.value) < 2);
      } });
      if (at) { open(at, false); if (!instant) map.zoomTo(frame(at), true, 0.1); }
    },
    /** Flat map or globe: the place chosen stays in sight. */
    turn() { if (at) requestAnimationFrame(() => { if (at) map.zoomTo(frame(at), false, 0.1); }); },
    probe(x, y, scale) {
      const p = under(x, y, scale);
      if (p) return { title: p.name, lines: [p.text, `${tr('Satellite pictures')}: ${years(p)}`] };
      return inside(x, y) ? { title: at.name, lines: [String(at.years[both && x < frame(at)[0] + (frame(at)[2] - frame(at)[0]) * edge ? 0 : Math.round(bar.value)])] } : null;
    },
    press(x, y, scale) { const p = under(x, y, scale); if (p) open(p); return !!p || inside(x, y); },
    stop() { layer?.stop(); },
  };
}
