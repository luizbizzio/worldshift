// The journeys of animals through the year (/maps/journeys?animal=…): of each species the one that went farthest, or, for a species chosen,
// up to five of its animals, each on its own year, all shown on the same calendar. The way it has gone so far is bright, the rest of it faint.
import { mapData } from '../data.js';
import { h, clear } from '../ui.js';
import { setQuery } from '../router.js';
import { measure } from '../units-text.js';
import { loadLayer } from '../maplayers.js';
import { project } from '../map.js';
import { stage, playbar } from './stage.js';
import { tale } from './tale.js';
import { tr, td } from '../i18n.js';
import { amount, dateLang } from '../format.js';

// the species of a kind have colours of one family: warm for the birds of the land, blue for those of the sea
const KINDS = { bird: [tr('Land and shore birds'), ['#ffd24a', '#ff8a3d', '#ff5f6d', '#ff9ecb', '#c9e265', '#e8c39a', '#f4f1e4', '#d9973a', '#ff7fd0', '#ffb199', '#e6e04a']],
  seabird: [tr('Sea birds'), ['#5cc8ff', '#4a90ff', '#a5ecff', '#35d6d0', '#9db8ff']], whale: [tr('Whales'), ['#a98bff', '#dc7bff']], turtle: [tr('Sea turtles'), ['#4fe08a', '#a5f07a']] };
const EACH = ['#ffd24a', '#5cc8ff', '#ff7a90', '#7be38b', '#c49bff']; // the animals of one species
const DAY = 86400000, ROUND = 2; // how many degrees before and after a corner of a way it is rounded
/** The silhouette of a species (data/curated/animal-shapes.json: about 30 pixels wide around its middle, looking right) as a picture. */
const picture = (shape, colour) => { const el = h('i.ml-art', { style: { color: colour } }); el.innerHTML = `<svg viewBox="-16 -16 32 32" aria-hidden="true"><path d="${shape}"/></svg>`; return el; };

/** A way ([day, lon, lat, …]) with its corners rounded; `blank` says which pieces nobody knows, and those stay as they are. */
function soften(p, blank) {
  const out = [], unknown = [], n = p.length / 3, turn = (a, b) => ((b - a + 540) % 360) - 180;
  const add = (t, lon, lat, b) => { out.push(t, ((lon + 540) % 360) - 180, lat); unknown.push(b); };
  for (let i = 0; i < n; i++) {
    const [t, x, y] = p.slice(i * 3, i * 3 + 3);
    if (!i || i === n - 1 || blank[i - 1] || blank[i]) { add(t, x, y, blank[i] || 0); continue; }
    const side = (j) => { const dx = turn(x, p[j * 3 + 1]), dy = p[j * 3 + 2] - y, f = Math.min(0.45, ROUND / Math.max(0.01, Math.hypot(dx, dy))); return [(p[j * 3] - t) * f, dx * f, dy * f]; };
    const a = side(i - 1), b = side(i + 1);
    for (const s of [0, 0.25, 0.5, 0.75, 1]) { const u = (1 - s) ** 2, v = s * s; add(t + a[0] * u + b[0] * v, x + a[1] * u + b[1] * v, y + a[2] * u + b[2] * v, 0); }
  }
  return [out, Uint8Array.from(unknown)];
}

export function journeys(page, route, m) {
  let data = null, tracks = [], gone = false, layer = null, one = -1, hot = null, pinned = null; // the animal pointed at, and the one clicked
  const year = new Date().getUTCFullYear(), dayText = (t, o) => new Date(t).toLocaleDateString(dateLang(), { ...o, timeZone: 'UTC' });
  const name = (s) => td(data.species[s].name), colour = (k) => (one < 0 ? data.species[k.s].colour : k.colour);
  /** What an animal is called: its own name, or the code of its tracker. */
  const called = (k) => k.name || k.code;
  const slug = (s) => data.species[s].latin.toLowerCase().replace(/ /g, '-');
  const pick = h('select.select', { 'aria-label': tr('Animal'), onchange: () => choose(Number(pick.value), true) });
  const bar = playbar({ max: 365, step: 1, pace: 15, label: tr('Day of the year'), text: (v) => dayText(Date.UTC(year, 0, 1) + Math.min(364, Math.floor(v)) * DAY, { day: 'numeric', month: 'short' }) });
  const shown = () => tracks.filter((t) => (one < 0 ? t.first : t.s === one));
  /** Where an animal is on the day shown: leaves lon, lat and the length of its way so far, or says no. */
  const spot = { lon: 0, lat: 0, i: 0, t: 0, west: false, still: false };
  function at(k) {
    const t = (((bar.value - k.day) % 365) + 365) % 365, p = k.p;
    // the tracker fell silent before the year was out: the animal waits, faded, where it was last heard of
    if (t > p[p.length - 3]) { const e = p.length - 3; spot.lon = p[e + 1]; spot.lat = p[e + 2]; spot.i = e - 3; spot.t = p[e]; spot.west = !!k.west; spot.still = true; return true; }
    spot.still = false;
    let i = 0;
    while (i + 3 < p.length - 3 && p[i + 3] <= t) i += 3;
    const f = (t - p[i]) / Math.max(1e-6, p[i + 3] - p[i]);
    const d = ((p[i + 4] - p[i + 1] + 540) % 360) - 180;
    spot.lon = p[i + 1] + d * f; spot.lat = p[i + 2] + (p[i + 5] - p[i + 2]) * f; spot.i = i; spot.t = t;
    if (Math.abs(d) > 0.05) k.west = d < 0;
    spot.west = !!k.west;
    return true;
  }
  /** What stands for the days whose places nobody knows. */
  const unknown = ['#98a3b6', tr('Not recorded: the likely way'), 'dots'];
  const T = tale(page, route, m, {
    controls: [pick], bar: bar.el, cls: '.map-journeys', map: { onLeave: () => light(null) },
    at: (lon, lat) => { const [k, i] = nearest(lon, lat); light(k); return k ? said(k, i) : null; },
    press: (lon, lat) => { const [k] = nearest(lon, lat); if (one < 0) { if (k) choose(k.s); return !!k; } pin(k === pinned ? null : k); return true; },
  });
  function light(k) { if (hot !== k) { hot = k; layer?.redraw(); } }
  function pin(k) { pinned = k; hot = null; keys(); layer?.redraw(); }
  /** What is known of an animal, on the day shown or, on its line, on the day it was at that place (`i` in its way). */
  const said = (k, i) => {
    at(k);
    const t = i < 0 ? spot.t : k.p[i * 3], gone = i < 0 && spot.still;
    return [k.name ? `${k.name}, ${name(k.s)}` : name(k.s), dayText(Date.UTC(k.year, 0, 1 + k.day) + t * DAY, { day: 'numeric', month: 'long', year: 'numeric' }), gone ? tr('Last signal of its tracker') : k.blank[i < 0 ? spot.i / 3 : i] ? unknown[1] : null,
      `${tr('Along the way')}: ${measure(k.far, 'km')}, ${amount(Math.round(k.p[k.p.length - 3]), 'day')}`, data.species[k.s].latin, `${tr('Code of its tracker')}: ${k.code}`].filter(Boolean);
  };
  /** The animal at a place of the map: [animal, −1], or, on the line of one, [animal, which place of its way]. */
  function nearest(lon, lat) {
    const l = layer?.lens;
    if (!l || !l.spot(lon, lat)) return [null, -1];
    const x = l.x, y = l.y;
    let best = [null, -1], near = 18;
    for (const k of shown()) { if (!at(k) || !l.spot(spot.lon, spot.lat)) continue; const d = Math.hypot(l.x - x, l.y - y); if (d < near) { near = d; best = [k, -1]; } }
    if (best[0]) return best;
    near = 9;
    for (const k of shown()) {
      let px = 0, py = 0, was = false;
      for (let i = 0; i < k.line.length; i += 2) {
        const on = l.spot(k.line[i], k.line[i + 1]), qx = l.x, qy = l.y, dx = qx - px, dy = qy - py;
        if (on && was && Math.abs(dx) < l.w / 2) {
          const f = Math.max(0, Math.min(1, ((x - px) * dx + (y - py) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(px + dx * f - x, py + dy * f - y);
          if (d < near) { near = d; best = [k, i / 2 - (f < 0.5 ? 1 : 0)]; }
        }
        px = qx; py = qy; was = on;
      }
    }
    return best;
  }
  function draw(ctx, lens, size) {
    if (!data) return;
    const boxes = [], big = lens.w / size > 560, list = shown(), star = hot || pinned, few = one >= 0;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (star) list.sort((a, b) => (a === star) - (b === star)); // on top of the others
    const dim = (k) => (!star || k === star ? 1 : 0.16), dots = [0.01, 5 * size];
    /** A piece of a way, dotted where it is not known. */
    const stroke = (blank, width, alpha) => { ctx.setLineDash(blank ? dots : []); ctx.lineWidth = width * size; ctx.globalAlpha = alpha; ctx.stroke(); };
    const here = [];
    for (const k of list) {
      const c = colour(k), on = dim(k);
      at(k);
      const now = spot.still ? k.blank.length - 1 : spot.i / 3;
      ctx.strokeStyle = c;
      // the whole way, faint
      for (const [from, to, blank] of k.runs) { ctx.beginPath(); lens.trace(ctx, k.line, from * 2, to * 2 + 2); stroke(blank, blank ? 1.8 : 1.3, (k === star ? 0.7 : 0.4) * on); }
      // what it has gone so far, with a dark edge that parts it from the lines it crosses
      const done = k.runs.filter(([from]) => from < now).map(([from, to, blank]) => [k.line, from * 2, Math.min(to, now) * 2 + 2, blank]);
      if (!spot.still) done.push([[k.line[now * 2], k.line[now * 2 + 1], spot.lon, spot.lat], 0, 4, k.blank[now]]);
      const wide = k === star ? 3.4 : few ? 2.8 : 2.2;
      for (const [line, from, to, blank] of done) {
        ctx.beginPath(); lens.trace(ctx, line, from, to);
        if (!blank) { ctx.strokeStyle = 'rgb(8, 14, 22)'; stroke(false, wide + 2, 0.55 * on); }
        ctx.strokeStyle = c; stroke(blank, blank ? wide + 0.4 : wide, 0.95 * on);
      }
      if (lens.spot(spot.lon, spot.lat)) here.push([lens.x, lens.y, k, spot.west, spot.still]);
    }
    ctx.setLineDash([]);
    here.sort((a, b) => !!b[4] - !!a[4] || (a[2] === star) - (b[2] === star)); // those on their way over those that wait
    for (const [x, y, k, west, still] of here) {
      ctx.save();
      ctx.globalAlpha = (still ? 0.6 : 1) * (dim(k) < 1 ? 0.3 : 1);
      ctx.translate(x, y);
      const s = (big ? 0.95 : 0.7) * (k === star ? 1.25 : 1) * size;
      ctx.scale(west ? -s : s, s);
      const { path } = data.species[k.s];
      ctx.strokeStyle = 'rgba(8, 14, 22, .95)'; ctx.lineWidth = 3; ctx.stroke(path);
      ctx.fillStyle = colour(k); ctx.fill(path);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (!big && !few) return;
    ctx.font = `700 ${12.5 * size}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = 3.5 * size; ctx.strokeStyle = 'rgba(8, 14, 22, .92)';
    for (const [x, y, k] of here.reverse()) {
      if (dim(k) < 1) continue;
      // under the animal, over it or beside it, wherever there is room
      const text = few ? called(k) : name(k.s), half = ctx.measureText(text).width / 2 + 4 * size;
      const mid = Math.max(half + 6, Math.min(lens.w - half - 6, x)); // no name is cut by the edge
      const free = [[mid, y + 23 * size], [mid, y - 15 * size], [x + half + 13 * size, y + 4 * size], [x - half - 13 * size, y + 4 * size]].find(([X, Y]) => !boxes.some(([p, q, r]) => Math.abs(p - X) < r + half && Math.abs(q - Y) < 14 * size));
      if (!free) continue;
      boxes.push([...free, half]);
      ctx.fillStyle = colour(k);
      ctx.strokeText(text, ...free); ctx.fillText(text, ...free);
    }
  }
  /** Brings the ways of a species into view. */
  function frame() {
    const md = mapData(), list = shown(), lats = list.flatMap((k) => k.line.filter((_, i) => i % 2)).sort((a, b) => a - b);
    // the flat map ends before the Antarctic
    if (lats[lats.length >> 1] < md.latS && !T.map.isGlobe()) T.map.showGlobe(true);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, base = null;
    for (const k of list) for (let i = 0; i < k.line.length; i += 2) {
      base ??= k.line[i];
      const [x, y] = project(k.line[i], k.line[i + 1], md.width, md.height), u = x + Math.round((base - k.line[i]) / 360) * md.width;
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    // a way across the date line is in two halves on the flat map: all of it is shown
    if (!T.map.isGlobe() && (x0 < 0 || x1 > md.width)) { T.map.reset(); return; }
    const wide = Math.max(x1 - x0, (y1 - y0) * 2, 500) * 0.62, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    T.map.zoomTo([cx - wide, cy - wide * 0.5, cx + wide, cy + wide * 0.5]);
  }
  /** The legend: the species, kind by kind, or the animals of the one chosen. Pressed, a species is chosen and an animal stands out. */
  function keys() {
    const key = (s, c, text, press, on = true) => h('button.ml-key', { type: 'button', 'aria-pressed': String(on), onclick: press }, picture(data.species[s].shape, c), h('span', text));
    const kinds = () => Object.entries(KINDS).map(([kind, [title]]) => h('div.ml-group', h('span.ml-kind', title), h('div', data.species.map((s, i) => (s.kind === kind ? key(i, s.colour, name(i), () => choose(i)) : null)))));
    const own = one < 0 ? kinds() : shown().map((k) => key(one, k.colour, called(k), () => pin(k === pinned ? null : k), !pinned || k === pinned));
    T.legend.dataset.about = one < 0 ? '' : pinned ? `${name(one)}, ${called(pinned)}` : name(one);
    T.setKeys([...own, ['#98a3b6', tr('The way so far: bright; the rest: faint'), 'line'], unknown]);
  }
  function choose(s, move = true) {
    one = s; hot = null; pinned = null;
    pick.value = String(s);
    setQuery({ animal: s < 0 ? '' : slug(s) });
    keys();
    if (move) { if (s < 0) T.map.reset(); else frame(); }
    table();
    layer?.redraw();
  }
  function table() {
    clear(T.after);
    const when = (k) => { const a = Date.UTC(k.year, 0, 1 + k.day), o = { day: 'numeric', month: 'short', year: 'numeric' }; return `${dayText(a, o)} – ${dayText(a + k.p[k.p.length - 3] * DAY, o)}`; };
    const animal = (s) => h('button.btn.btn-sm', { type: 'button', onclick: () => { choose(s); T.box.scrollIntoView({ block: 'nearest' }); } }, picture(data.species[s].shape, data.species[s].colour), name(s));
    const list = one < 0 ? shown().sort((a, b) => b.reach - a.reach) : shown();
    const who = (k) => (k.name ? h('b', k.name) : h('span.muted', k.code));
    T.after.append(T.table(one < 0 ? tr('How far they go') : `${name(one)}: ${tr('How far they go')}`,
      [...(one < 0 ? [tr('Animal')] : []), tr('Name or code'), tr('Farthest from the start'), tr('Along the way'), tr('Time')].map((t) => t),
      list.map((k) => [...(one < 0 ? [animal(k.s)] : []), who(k), measure(k.reach, 'km'), measure(k.far, 'km'), when(k)]),
      tr('The way is measured between daily places, so the real one is longer.')));
    const credits = (one < 0 ? data.species : [data.species[one]]).map((s) => { const c = data.studies[s.study]; return h('li', `${td(s.name)} (`, h('i', s.latin), '): ', h('a', { href: c.url, target: '_blank', rel: 'noopener' }, c.title), ` (${c.licence}). `, tr('Drawing:'), ' ', h('a', { href: s.art[4], target: '_blank', rel: 'noopener' }, s.art[0] === s.latin ? s.art[1] : [h('i', s.art[0]), `, ${s.art[1]}`]), ` (${td(s.art[2])})`); }); // i18n-ignore
    T.after.append(h('section.ml-top', h('h2', tr('Sources')), h('ul.small.muted.ml-credits', credits)));
  }
  loadLayer('journeys').then((d) => {
    if (gone) return;
    data = d;
    const count = {};
    for (const s of d.species) { count[s.kind] ??= 0; s.colour = KINDS[s.kind][1][count[s.kind]++ % KINDS[s.kind][1].length]; s.path = new Path2D(s.shape); }
    const met = {};
    tracks = d.tracks.map(([s, y, day, far, reach, way, gaps, own, code]) => {
      const told = new Uint8Array(way.length / 3);
      for (const [from, to] of gaps) told.fill(1, from, to);
      const [p, blank] = soften(way, told), runs = [];
      // from which place to which each piece goes, and whether the tracker told it
      for (let i = 0; i < blank.length - 1; i++) { const last = runs.at(-1); if (last && last[2] === !!blank[i]) last[1] = i + 1; else runs.push([i, i + 1, !!blank[i]]); }
      met[s] = (met[s] ?? -1) + 1;
      return { s, year: y, day, far, reach, p, line: p.filter((_, i) => i % 3), runs, blank, name: own, code, colour: EACH[met[s] % EACH.length], first: !met[s] };
    });
    pick.append(h('option', { value: '-1' }, tr('All the animals')), ...Object.entries(KINDS).map(([k, [t]]) => h('optgroup', { label: t }, d.species.map((s, i) => [s, i]).filter(([s]) => s.kind === k).map(([, i]) => { const o = h('option', { value: String(i) }, name(i)); o.art = () => picture(d.species[i].shape, d.species[i].colour); return o; }))));
    bar.set(200);
    layer = stage(T.map, { draw, step: (dt) => bar.tick(dt) });
    const wanted = d.species.findIndex((_, i) => slug(i) === route.query.animal);
    choose(wanted, wanted >= 0 && !route.query.v);
  }).catch((err) => { console.warn(err); if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; layer?.stop(); };
}
