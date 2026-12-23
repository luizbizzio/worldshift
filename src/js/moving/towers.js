// Tall buildings side by side at one scale (/maps/skyscrapers?era=side): their outlines (src/js/engine/towers.js) on one ground,
// with a few well-known monuments to measure them by.
import { DB, continents, inRegion, normalize } from '../data.js';
import { h, clear, segmented, combobox, flag, showTip, hideTip } from '../ui.js';
import { setQuery } from '../router.js';
import { measure, convert } from '../units-text.js';
import { loadPoints, loadLayer } from '../maplayers.js';
import { metaLine, layerTip } from '../views/layermap.js';
import { lineUp, tower, MARKS } from '../engine/towers.js';
import { frameOf } from './tale.js';
import { addSvgExport } from '../sceneexport.js';
import { number } from '../format.js';
import { tr, td } from '../i18n.js';

const NS = 'http://www.w3.org/2000/svg', WHOLE = 60; // so many are drawn at once; of a longer list, those in sight
const FAR = 0.08, CLOSE = 8; // how far out and in the row can be zoomed
const COLOURS = [[600, '#f2603f'], [400, '#ff9d4a'], [300, '#ffdc4a'], [200, '#96d8f5'], [0, '#5f8fd0']];
const colour = (v) => COLOURS.find(([from]) => v >= from)[1];
const when = (y) => (y < 0 ? tr('{y} BC', { y: -y }) : String(y));

const s = (name, attrs, ...kids) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v);
  e.append(...kids.filter((k) => k != null));
  return e;
};
/** A name in lines no longer than `most` letters, two at most. */
function lines(text, most) {
  const out = [''];
  for (const w of text.split(' ')) if (out[out.length - 1] && (out[out.length - 1] + w).length >= most) out.push(w); else out[out.length - 1] += (out[out.length - 1] ? ' ' : '') + w;
  if (out.length > 2) { out[1] = `${out.slice(1).join(' ').slice(0, most - 1)}…`; out.length = 2; }
  return out.map((t) => (t.length > most + 3 ? `${t.slice(0, most)}…` : t));
}

export function towers(page, route, m) {
  let all = [], gone = false, scope = route.query.of || '', order = route.query.by === 'year' ? 'year' : '', zoom = 1, found = null, wait = 0;
  const pick = h('select.select', { 'aria-label': tr('Skyscrapers'), onchange: () => { scope = pick.value; setQuery({ of: scope }); draw(); } });
  const sort = segmented([['', tr('Height')], ['year', tr('Year')]], order, (v) => { order = v; setQuery({ by: v }); draw(); }, tr('Order'));
  const search = combobox({ placeholder: tr('Find a building'), ariaLabel: tr('Find a building'),
    source: (q) => { const k = normalize(q.trim()); return [{ label: '', items: all.filter((b) => !k || b.key.includes(k)).slice(0, 40).map((b) => ({ b, label: td(b.name), hint: [measure(b.height, 'm'), b.city ? td(b.city) : DB.byId[b.country]?.name].filter(Boolean).join(', '), node: DB.byId[b.country] ? flag(b.country) : null })) }]; },
    onSelect: ({ b }, input) => { input.value = td(b.name); input.blur(); goTo(b); } });
  search.classList.add('st-find');
  const inner = h('div.st-run'), strip = h('div.st-strip', { tabindex: '0', role: 'group', 'aria-label': tr('Side by side') }, inner), scale = s('svg', { class: 'st-svg st-scale', 'aria-hidden': 'true' }); // i18n-ignore
  /** The point the buttons zoom at: the building looked for, where it is in sight, or the one in the middle, at half its height. */
  const middle = () => {
    const x0 = strip.scrollLeft, w = strip.clientWidth, hh = strip.clientHeight, own = plan?.places.find((p) => p.b === found && p.mid > x0 && p.mid < x0 + w), p = own || plan?.places.findLast((q) => q.x <= x0 + w / 2);
    return p ? [own ? p.mid - x0 : w / 2, Math.max(0, Math.min(hh, plan.ground - strip.scrollTop - (p.b.height * plan.k) / 2))] : [w / 2, hh / 2];
  };
  const frame = frameOf('', [strip, scale], [() => zoomBy(1.6, ...middle()), () => zoomBy(1 / 1.6, ...middle()), () => { zoom = 1; draw(); strip.scrollTo({ left: 0, top: 1e6 }); }]);
  const marks = h('span.ml-key.ml-still', h('i.ml-sw', { style: { background: '#66758c', width: '12px', height: '12px' } }), h('span', tr('Monuments, to compare')));
  const state = h('p.ml-state', { role: 'status' });
  // of a long list, or from close up, what is in sight
  addSvgExport(frame.buttons, page, () => copy(plan && (plan.places.length > WHOLE || zoom !== 1)));
  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', pick, sort, search), frame.box, state,
    h('div.ml-legend', COLOURS.map(([from, c], i) => h('span.ml-key.ml-still', h('i.ml-sw', { style: { background: c, width: '12px', height: '12px' } }), h('span', i ? (from ? `${from} – ${COLOURS[i - 1][0] - 1} m` : '150 – 199 m') : `≥ ${from} m`))), marks),
    metaLine(m));

  /** The buildings of the choice; the monuments stand only among the best known. */
  function chosen() {
    const list = scope === 'all' ? all : scope.startsWith('c:') ? all.filter((b) => DB.byId[b.country] && inRegion(DB.byId[b.country], scope)) : scope ? all.filter((b) => b.country === scope) : [...all.filter((b) => b.drawn), ...MARKS.map((x) => ({ ...tower(x), mark: true }))];
    return [...list].sort((a, b) => (order === 'year' ? (a.year ?? 9999) - (b.year ?? 9999) || b.height - a.height : b.height - a.height));
  }
  /** Gives every building its place among the tallest of a list, the same for equal heights: 1, 2, 2, 4. */
  const rank = (list, key) => list.forEach((b, i) => { b[key] = i && list[i - 1].height === b.height ? list[i - 1][key] : i + 1; });
  let plan = null, from = 0, to = 0;
  /** Finds the place of every building of the choice, then draws those in sight. From far away they stand closer, down to their real width, before they shrink much. */
  function draw() {
    if (!all.length || gone) return;
    const list = chosen();
    if (scope) rank(list.filter((b) => !b.mark).sort((a, b) => b.height - a.height), 'place');
    const tall = Math.max(280, strip.offsetHeight - 14), foot = 62, head = (scope ? 42 : 26) + frame.top(), small = tall < 420, near = Math.min(1, zoom);
    const top = Math.max(150, ...list.slice(0, order ? undefined : 1).map((b) => b.height));
    const k = ((tall - foot - head) / top) * (zoom < 1 ? zoom ** 0.35 : zoom), H = Math.max(tall, foot + head + top * k);
    let x = 60;
    const places = list.map((b) => { const wide = Math.max(b.half * 2 * k, (small ? 66 : 84) * near), at = { b, x, wide, mid: x + wide / 2 }; x += wide + Math.max(1.5, 14 * near); return at; });
    plan = { places, top, H, k, ground: H - foot, small, full: Math.max(x + 10, strip.clientWidth) };
    marks.hidden = !!scope;
    inner.style.width = `${plan.full}px`;
    inner.style.height = `${H}px`;
    paint(true);
    state.textContent = list.length ? '' : tr('No data');
  }
  function paint(again) {
    if (!plan) return;
    ruler();
    const { places, full } = plan, wide = strip.clientWidth, whole = places.length <= WHOLE, at = strip.scrollLeft;
    if (!again && (whole || (at >= from && at + wide <= to))) return;
    from = whole ? 0 : Math.max(0, at - wide);
    to = whole ? full : Math.min(full, at + wide * 2);
    const root = picture(from, to);
    root.style.marginInlineStart = `${from}px`;
    clear(inner).append(root);
  }
  /** Nearer or further by `f`, with the building under a point of the frame staying there. */
  function zoomBy(f, px, py) {
    const next = Math.max(FAR, Math.min(CLOSE, zoom * f));
    if (!plan || next === zoom) return;
    const cx = strip.scrollLeft + px, i = Math.max(0, plan.places.findLastIndex((p) => p.x <= cx)), p = plan.places[i], part = (cx - p.x) / p.wide, up = (plan.ground - strip.scrollTop - py) / plan.k;
    zoom = next;
    draw();
    strip.scrollLeft = plan.places[i].x + part * plan.places[i].wide - px;
    strip.scrollTop = plan.ground - up * plan.k - py;
    paint(true);
  }
  /** Brings a building to the middle and marks it; of those that the choice leaves out, among all of them. */
  function goTo(b) {
    found = b;
    if (!chosen().includes(b)) { scope = 'all'; pick.value = scope; setQuery({ of: scope }); }
    draw();
    zoom = Math.max(1, Math.min(CLOSE, (0.8 * plan.top) / b.height)); // it fills most of the frame
    draw();
    const at = plan.places.find((p) => p.b === b);
    strip.scrollLeft = at.mid - strip.clientWidth / 2;
    strip.scrollTop = 1e6;
    paint(true);
  }
  /** The heights of the lines, in the unit of the visitor. */
  const levels = () => {
    const feet = convert(1, 'm').v, span = strip.clientHeight / plan.k, step = (feet > 1 ? (span > 420 ? 500 : span > 150 ? 200 : 50) : span > 420 ? 100 : span > 150 ? 50 : 10) / feet, out = [];
    for (let v = 0; v <= plan.top; v += step) out.push(v);
    return out;
  };
  /** The figures of the lines stay at the edge while the row moves. */
  function ruler() {
    const H = strip.clientHeight, low = strip.scrollTop;
    scale.setAttribute('width', 90); scale.setAttribute('height', H);
    scale.replaceChildren(s('rect', { width: 90, height: H, fill: 'url(#st-side)' }), s('defs', {}, s('linearGradient', { id: 'st-side' }, s('stop', { offset: 0.45, 'stop-color': '#101a2a', 'stop-opacity': 0.92 }), s('stop', { offset: 1, 'stop-color': '#101a2a', 'stop-opacity': 0 }))), ...levels().slice(1).map((v) => s('text', { x: 6, y: (plan.ground - v * plan.k - low - 4).toFixed(1) }, measure(v, 'm'))));
  }
  /** The part of the row from one place to another, as a drawing. */
  function picture(x0, x1, figures = false) {
    const { places, H, k, ground, small } = plan, letters = small ? 10 : 11.5;
    const root = s('svg', { width: x1 - x0, height: H, viewBox: `${x0} 0 ${x1 - x0} ${H}`, class: 'st-svg' }); // the frame lets the saved picture be larger
    const grid = s('g', { class: 'st-grid' }), body = s('g');
    for (const { b, x, wide, mid } of places) {
      if (x + wide < x0 || x > x1) continue;
      const c = b.mark ? '#66758c' : colour(b.height), title = td(b.name), y = ground - b.height * k;
      const g = s('g', { class: `st-tower${b === found ? ' st-found' : ''}`, tabindex: '0', role: 'img', 'aria-label': `${title}, ${measure(b.height, 'm')}` });
      const shape = s('g', { transform: `translate(${mid.toFixed(1)} ${ground}) scale(${k.toFixed(4)})` }, s('path', { d: b.body, fill: c, class: 'st-body' }), k > 0.15 ? s('path', { d: b.body, fill: 'url(#st-floors)', class: 'st-floors' }) : null);
      for (const e of k > 0.15 ? b.more : []) {
        // these are written with their heights going up
        shape.append(s('path', { d: e.d, transform: 'scale(1 -1)', 'vector-effect': 'non-scaling-stroke', class: `st-${e.kind}${e.soft ? ' soft' : ''}`, fill: e.kind === 'part' ? c : null, opacity: e.faint ? 0.45 : null }));
      }
      g.append(shape);
      // what is written of a building needs room: from far away only that of the one looked for
      const all = wide >= (small ? 58 : 66) || b === found;
      if (all || wide >= 44) g.append(s('text', { x: mid, y: y - 7, class: 'st-h' }, measure(b.height, 'm')));
      if (scope && (all || wide >= 44)) g.append(s('text', { x: mid, y: y - 22, class: 'st-place' }, `#${number(b.place)}`));
      if (all) {
        const name = lines(title, Math.max(11, Math.floor(wide / (letters * 0.52))));
        g.append(...name.map((t, i) => s('text', { x: mid, y: ground + 16 + i * 13, class: 'st-name', 'font-size': letters }, t)), s('text', { x: mid, y: ground + 16 + name.length * 13 + 1, class: 'st-when', 'font-size': letters }, b.year ? when(b.year) : ''));
      }
      const tip = (e) => { if (drag?.moved) return; const r = g.getBoundingClientRect(); showTip(layerTip({ title, lines: [`${tr('Height')}: ${measure(b.height, 'm')}`, [b.city && td(b.city), DB.byId[b.country]?.name].filter(Boolean).join(', '), b.year ? tr('Finished {year}', { year: when(b.year) }) : null,
        b.mark ? null : [`#${number(b.world)} ${tr('World')}`, DB.byId[b.country] ? `#${number(b.home)} ${DB.byId[b.country].name}` : ''].filter(Boolean).join(' · ')] }), e.clientX ?? r.left + r.width / 2, e.clientY ?? r.top + 40); };
      g.addEventListener('pointermove', tip);
      g.addEventListener('focus', tip);
      g.addEventListener('pointerleave', hideTip);
      g.addEventListener('blur', hideTip);
      body.append(g);
    }
    for (const v of levels()) {
      const y = ground - v * k;
      grid.append(s('line', { x1: x0, x2: x1, y1: y, y2: y, class: v ? '' : 'st-ground' }), v && figures ? s('text', { x: x0 + 6, y: y - 4 }, measure(v, 'm')) : '');
    }
    root.append(s('defs', {}, s('pattern', { id: 'st-floors', patternUnits: 'userSpaceOnUse', width: 8, height: 12 }, s('path', { d: 'M0 0H8M0 0V12', stroke: 'rgba(8,14,22,.34)', 'stroke-width': 1.6, fill: 'none' }))), grid, body);
    return root;
  }
  /** The picture to save: the whole row, or the part of it in sight. */
  function copy(sight) {
    const x0 = sight ? strip.scrollLeft : 0, root = picture(x0, sight ? x0 + strip.clientWidth : plan.full, true);
    if (sight) { root.setAttribute('height', strip.clientHeight); root.setAttribute('viewBox', `${x0} ${strip.scrollTop} ${strip.clientWidth} ${strip.clientHeight}`); }
    root.classList.add('st-copy');
    inner.querySelector('.st-copy')?.remove();
    inner.append(root);
    return root;
  }
  // the wheel and two fingers zoom, a pressed mouse moves the row, as on the maps; one finger slides it by itself
  let drag = null, pinch = null;
  const at = (x, y) => { const r = strip.getBoundingClientRect(); return [x - r.left, y - r.top]; };
  strip.addEventListener('scroll', () => paint(false), { passive: true });
  strip.addEventListener('wheel', (e) => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) return; e.preventDefault(); hideTip(); zoomBy(e.deltaY > 0 ? 1 / 1.18 : 1.18, ...at(e.clientX, e.clientY)); }, { passive: false });
  strip.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' || e.button || e.offsetY > strip.clientHeight) return; drag = { x: e.clientX, y: e.clientY, left: strip.scrollLeft, top: strip.scrollTop }; });
  strip.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    if (!drag.moved) { drag.moved = true; hideTip(); strip.setPointerCapture(e.pointerId); }
    strip.scrollLeft = drag.left - dx; strip.scrollTop = drag.top - dy;
  });
  for (const k of ['pointerup', 'pointercancel']) strip.addEventListener(k, () => { drag = null; });
  const fingers = (e) => { const [a, b] = e.touches; return { far: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), at: at((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2) }; };
  strip.addEventListener('touchstart', (e) => { pinch = e.touches.length === 2 ? fingers(e) : null; }, { passive: true });
  strip.addEventListener('touchmove', (e) => { if (!pinch || e.touches.length !== 2) return; e.preventDefault(); const now = fingers(e); zoomBy(now.far / pinch.far, ...now.at); pinch = now; }, { passive: false });
  strip.addEventListener('keydown', (e) => { const f = { '+': 1.4, '=': 1.4, '-': 1 / 1.4, _: 1 / 1.4 }[e.key]; if (f) { e.preventDefault(); zoomBy(f, ...middle()); } });
  // the choices take their place on the frame a moment after its size changes
  const seen = new ResizeObserver(() => { draw(); clearTimeout(wait); wait = setTimeout(draw, 80); });
  Promise.all([loadPoints(m.id), loadLayer('towershapes').catch(() => ({}))]).then(([rows, shapes]) => {
    if (gone) return;
    // those without a name are only on the map
    all = lineUp(rows.filter((r) => r.name), shapes);
    for (const b of all) b.key = normalize(`${b.name} ${td(b.name)} ${b.city || ''} ${b.city ? td(b.city) : ''} ${DB.byId[b.country]?.name || ''}`); // i18n-data
    rank(all, 'world');
    // the best known that the data gives under another name, or not at all, are not lost: only those found are shown
    const by = new Map();
    for (const b of all) if (b.country && DB.byId[b.country]) by.set(b.country, (by.get(b.country) || 0) + 1);
    for (const id of by.keys()) rank(all.filter((b) => b.country === id), 'home');
    const lands = [...by].map(([id]) => [id, DB.byId[id].name, by.get(id)]).sort((a, b) => a[1].localeCompare(b[1]));
    pick.append(h('option', { value: '' }, tr('The best known')), h('option', { value: 'all' }, `${tr('All')} (${number(all.length)})`), h('optgroup', { label: tr('Region') }, continents().map((c) => [`c:${c}`, td(c)]).filter(([c]) => all.some((b) => DB.byId[b.country] && inRegion(DB.byId[b.country], c))).map(([c, t]) => h('option', { value: c }, t))), h('optgroup', { label: tr('Countries') }, lands.map(([id, name, n]) => h('option', { value: id }, `${name} (${number(n)})`))));
    if (![...pick.options].some((o) => o.value === scope)) scope = '';
    pick.value = scope;
    seen.observe(strip);
    draw();
  }).catch((err) => { console.warn(err); if (!gone) state.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; clearTimeout(wait); seen.disconnect(); hideTip(); };
}
