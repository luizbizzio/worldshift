// /map/paleo: the Earth over the last 540 million years, flat or as a globe, with today's outlines
// turned back to where they were.   ?t=250 (million years ago)  &view=mercator or globe  &fossils=1  &country=BR
import { DB } from '../data.js';
import { h, icon, segmented, zoomPad, yearOut } from '../ui.js';
import { setQuery } from '../router.js';
import { loadLayer, pictureURL } from '../maplayers.js';
import { periodOf } from '../engine/time.js';
import { flatMap, mercatorMap, globeMap, turned } from '../engine/globe.js';
import { metaLine } from './layermap.js';
import { jumpSelect } from './livekit.js';
import { gpuSphere } from '../globeview.js';
import { spinner } from '../spin.js';
import { placeViews } from '../map.js';
import { whenIdle } from '../preload.js';
import { number } from '../format.js';
import { addCanvasExport } from '../sceneexport.js';
import { tr, td } from '../i18n.js';

const STEP = 5, OLDEST = 540;
const JUMPS = [[500, '500'], [300, '300'], [250, tr('Pangaea, 250')], [150, '150'], [65, tr('End of the dinosaurs, 65')], [0, tr('Today')]];
const FOSSIL = { Dinosaurs: '#8fd18b', Pterosaurs: '#4fc2e0', 'Marine reptiles': '#4d9bff', Trilobites: '#b59cf2', Ammonites: '#f2a65a', 'Mammoths and elephants': '#e9d36a', 'Sabre-toothed cats': '#e46f86', 'Early humans': '#ffffff' };
const SHAPE = 692 / 1200; // the canvas has the shape of the other maps
const TW = 1800, TH = 900; // the pictures
const KEPT = 14; // pictures held at their full size: each takes 6 MB
const SMALL = [450, 225]; // every picture is also held at this size (0.4 MB), to move through time without waiting
const coord = ([lon, lat]) => `${Math.abs(lat).toFixed(0)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(0)}°${lon >= 0 ? 'E' : 'W'}`;
const when = (t) => (t ? tr('{a} million years ago', { a: number(t) }) : tr('Today'));

export function paleoMap(page, route, m) {
  let t = Math.round(Math.min(OLDEST, Math.max(0, Number(route.query.t ?? 250) || 0)) / STEP) * STEP;
  let mercator = route.query.view === 'mercator', globe = route.query.view === 'globe' || route.query.v === 'globe', borders = true, fossils = route.query.fossils === '1';
  let id = DB.byId[route.query.country] ? route.query.country : '';
  let model = null, finds = null, gone = false, timer = 0, turn = [0, 10], shown = null, dragging = null, waiting = 0;

  // as many pixels as the screen can show, within what stays quick to draw
  const CW = Math.round(Math.min(1800, Math.max(900, (page.clientWidth || 1100) * (window.devicePixelRatio || 1)))), CH = Math.round(CW * SHAPE);
  const line1 = CW / 1200; // widths drawn for a canvas of 1200
  const canvas = h('canvas.pal-canvas', { width: CW, height: CH, role: 'img', tabindex: '0' });
  const box = h('div.map-wrap.map-layer.map-paleo', h('div.map', canvas));
  box.classList.toggle('pal-globe', globe); // a ball keeps its round shape in a full window
  const label = yearOut('.pal-when');
  const range = h('input.mv-range', { type: 'range', min: '0', max: String(OLDEST), step: String(STEP), 'aria-label': tr('Million years ago'), oninput: () => slide(OLDEST - Number(range.value)), onchange: () => save() });
  const playBtn = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', 'aria-label': tr('Play to the present'), 'aria-pressed': 'false', html: icon('play'), onclick: () => { if (timer) { stop(); save(); } else play(); } });
  const status = h('p.ml-state', { role: 'status' });
  const where = h('p.pal-where', { 'aria-live': 'polite' });
  const country = h('select.select', { 'aria-label': tr('Follow a country'), onchange: () => { id = country.value; setQuery({ country: id }); follow(); draw(); } },
    h('option', { value: '' }, tr('Follow a country')),
    [...DB.entities].filter((e) => DB.standards[e.id]?.capitals?.[0]?.lat != null).sort((a, b) => a.name.localeCompare(b.name)).map((e) => h('option', { value: e.id, selected: e.id === id || undefined }, e.name)));
  const check = (text, on, fn) => h('label.check', h('input', { type: 'checkbox', checked: on || undefined, onchange: (e) => fn(e.target.checked) }), h('span', text));
  const keys = h('span.pal-keys');
  const views = Object.assign(segmented([['flat', tr('Map')], ['mercator', tr('Mercator')], ['globe', tr('Globe')]], globe ? 'globe' : mercator ? 'mercator' : 'flat', (v) => { globe = v === 'globe'; mercator = v === 'mercator'; box.classList.toggle('pal-globe', globe); spin.button.hidden = !globe; setQuery({ view: v === 'flat' ? '' : v, v: '' }); if (!globe && zoom < 1) { zoom = 1; view(); } follow(); draw(); }, tr('Show as')), { className: 'seg map-views' }); // i18n-ignore
  page.append(h('p.ml-desc', m.desc),
    h('div.ml-controls', country,
      jumpSelect(tr('Jump to…'), JUMPS.map(([v, text]) => [v, v ? tr('{text} million years ago', { text }) : text]), (v) => { stop(); show(v); save(); })),
    h('div.ml-timeline', h('div.mv-years.ml-months', playBtn, range, label)),
    box, status, where,
    h('div.ml-legend.pal-legend',
      check(tr('Today’s coasts and borders'), true, (on) => { borders = on; draw(); }),
      check(tr('Fossils from this time'), fossils, (on) => { fossils = on; setQuery({ fossils: on ? 1 : '' }); loadFinds(); draw(); }), keys),
    metaLine(m));
  placeViews(views, box);

  const ctx = canvas.getContext('2d');
  // the relief at full detail, and at half while it moves
  const buffer = (k) => {
    const c = document.createElement('canvas');
    c.width = Math.round(CW * k); c.height = Math.round(CH * k);
    const x = c.getContext('2d');
    return { c, x, out: x.createImageData(c.width, c.height), flat: flatMap(c.width, c.height), mercator: mercatorMap(c.width, c.height) };
  };
  const sharp = buffer(1), rough = buffer(0.5);

  // pictures: { img: what the graphics card draws, px(): its pixels, for the processor }
  const pictureOf = (img) => {
    let px = null;
    return { img, px() {
      if (!px) {
        const c = document.createElement('canvas');
        c.width = TW; c.height = TH;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(img, 0, 0, TW, TH);
        px = new Uint32Array(x.getImageData(0, 0, TW, TH).data.buffer);
      }
      return px;
    } };
  };
  const address = (time) => pictureURL('paleo', String(time).padStart(3, '0'));
  /** A picture, unpacked away from the page's own thread, so that nothing on it stops meanwhile. */
  const fetched = (time, options) => fetch(address(time)).then((r) => { if (!r.ok) throw new Error('picture'); return r.blob(); }).then((b) => createImageBitmap(b, options));
  const ready = new Map(), small = new Map(); // time → picture, at full size and small
  const cache = new Map();
  function picture(time) {
    const held = cache.get(time);
    if (held) { cache.delete(time); cache.set(time, held); } // the latest used last
    if (!held) {
      while (cache.size >= KEPT) cache.delete(cache.keys().next().value);
      for (const old of ready.keys()) if (!cache.has(old)) ready.delete(old);
      cache.set(time, fetched(time).then((img) => { const p = pictureOf(img); if (cache.has(time)) ready.set(time, p); return p; }, (e) => { cache.delete(time); throw e; }));
    }
    return cache.get(time);
  }
  const save = () => setQuery({ t: String(t) });
  // moving the slider: the time shown runs after the hand, one picture turning into the next, with
  // the small pictures until the full one is there; nothing waits for a picture to be unpacked
  let sliding = 0, pos = null, target = 0, before = 0;
  const best = (time) => ready.get(time) || small.get(time);
  function nearest(time) {
    for (let d = 0; d <= OLDEST; d += STEP) for (const x of [time - d, time + d]) { const p = best(x); if (p) return [x, p]; }
    return null;
  }
  function slide(time) {
    if (timer) stop();
    target = t = time;
    mark(t);
    if (sliding) return;
    if (!shown || matchMedia('(prefers-reduced-motion: reduce)').matches) { show(time); return; }
    pos = shown.t;
    before = performance.now();
    sliding = requestAnimationFrame(glide);
  }
  function glide(now) {
    sliding = 0;
    if (gone || timer) return;
    pos += (target - pos) * (1 - Math.exp(-Math.min(100, now - before) / 70));
    before = now;
    if (Math.abs(target - pos) < 0.2) { const end = target; pos = null; show(end); return; } // the full picture, and what is written beside
    const a = Math.ceil(pos / STEP) * STEP, b = a - STEP, f = (a - pos) / STEP;
    const pa = best(a), pb = best(Math.max(0, b));
    if (pa && pb) shown = f > 0 ? { px: pa, t: a, next: pb, nt: Math.max(0, b), f } : { px: pa, t: a };
    else { const near = nearest(Math.round(pos / STEP) * STEP); if (near) shown = { px: near[1], t: near[0] }; }
    follow();
    paint();
    sliding = requestAnimationFrame(glide);
  }
  /** Fills the small pictures quietly, the nearest first. */
  async function fillSmall(times) {
    for (const time of times) {
      if (gone) return;
      if (small.has(time)) continue;
      await fetched(time, { resizeWidth: SMALL[0], resizeHeight: SMALL[1], resizeQuality: 'medium' }).then((img) => small.set(time, pictureOf(img)), () => {});
    }
  }
  function show(time) {
    cancelAnimationFrame(sliding); sliding = 0;
    t = time;
    mark(t);
    return picture(t).then((px) => { if (gone || t !== time || sliding) return; status.textContent = ''; shown = { px, t }; follow(); draw(); })
      .catch(() => { if (!gone && t === time) status.textContent = tr('This picture could not be loaded. Check the connection and try again.'); });
  }
  function mark(time) {
    range.value = String(OLDEST - time);
    label.textContent = time ? `${time} Ma` : tr('Today');
    range.setAttribute('aria-valuetext', when(time));
  }
  function stop() {
    const ran = timer;
    timer = 0;
    cancelAnimationFrame(blend);
    // stopped between two pictures: keep the nearer one
    if (shown?.next) { if (shown.f >= 0.5) shown = { px: shown.next, t: shown.nt }; else shown = { px: shown.px, t: shown.t }; t = shown.t; mark(t); follow(); }
    playBtn.setAttribute('aria-pressed', 'false');
    playBtn.innerHTML = icon('play');
    if (ran) draw();
  }
  // play: each picture turns into the next while the plates move, so time runs smoothly
  const GLIDE = 480; // ms for 5 million years
  let blend = 0;
  function play() {
    cancelAnimationFrame(sliding); sliding = 0;
    playBtn.setAttribute('aria-pressed', 'true');
    playBtn.innerHTML = icon('pause');
    timer = 1;
    let from = t === 0 ? OLDEST : t;
    const step = () => picture(from).then((a) => {
      if (!timer || gone) return null;
      if (from <= 0) { stop(); save(); return null; }
      const next = from - STEP;
      for (const n of [1, 2, 3]) if (next - n * STEP >= 0) picture(next - n * STEP).catch(() => {});
      return picture(next).then((b) => {
        if (!timer || gone) return;
        const t0 = performance.now();
        const frame = (now) => {
          if (!timer || gone) return;
          const f = Math.min(1, (now - t0) / GLIDE);
          shown = { px: a, t: from, next: b, nt: next, f };
          t = f < 0.5 ? from : next;
          mark(t);
          follow();
          paint();
          if (f < 1) { blend = requestAnimationFrame(frame); return; }
          shown = { px: b, t: next };
          from = next;
          step();
        };
        blend = requestAnimationFrame(frame);
      });
    }).catch(() => { if (!gone) { stop(); status.textContent = tr('This picture could not be loaded. Check the connection and try again.'); } });
    step();
  }

  // ── where things were ──
  /** Turn of a plate at the time shown, or null before it existed. */
  function plateTurn(k) {
    const p = model.plates[k];
    const at = (time) => { const i = (time / STEP) * 4; return p && i + 3 < p.length ? [p[i] / 1e4, p[i + 1] / 1e4, p[i + 2] / 1e4, p[i + 3] / 1e4] : null; };
    const a = at(shown.t);
    if (!shown.next) return a;
    const b = at(shown.nt);
    if (!a || !b) return shown.f < 0.5 ? a : b;
    // between two steps: the turn in between (the two turns are close, so a normalised mix will do)
    const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
    const q = a.map((v, j) => v * (1 - shown.f) + s * b[j] * shown.f);
    const n = Math.hypot(...q);
    return q.map((v) => v / n);
  }
  const capital = () => { const c = DB.standards[id]?.capitals?.[0]; return c && { name: c.name, at: [c.lon, c.lat] }; };
  function capitalThen() {
    if (!id || !model || !shown || model.at[id] === undefined) return null;
    const q = plateTurn(model.at[id]);
    return q && turned(q, capital().at);
  }
  /** Text about the time and the chosen country; the globe turns to it. */
  function follow() {
    if (!shown) return;
    const period = shown.t <= 538 ? tr('{name} period', { name: periodOf(shown.t).name }) : tr('start of the Cambrian period');
    let text = `${when(shown.t)}${shown.t ? `, ${period}` : ''}.`;
    const then = capitalThen();
    if (id && model) {
      const c = capital();
      text += then ? (shown.t ? tr(' The ground under {name} was near {then}; today it is at {now}.', { name: c.name, then: coord(then), now: coord(c.at) }) : tr(' The ground under {name} was near {then}.', { name: c.name, then: coord(then) })) : tr(' The ground under {name} had not formed yet, or its place is not known.', { name: c.name });
    }
    where.textContent = text;
    canvas.setAttribute('aria-label', tr('Map of the Earth. {text}', { text }));
    if (globe && then && !dragging) turn = [then[0], Math.max(-60, Math.min(60, then[1]))];
  }
  function loadFinds() {
    if (!fossils || finds) return;
    loadLayer('fossils').then(({ cols, rows }) => {
      const at = Object.fromEntries(cols.map((c, i) => [c, i]));
      // only finds dated to within 25 million years
      finds = rows.filter((r) => r[at.plate] >= 0 && r[at.old] - r[at.young] <= 25).map((r) => ({ p: [r[0], r[1]], group: r[at.group], old: r[at.old], young: r[at.young], plate: r[at.plate] }));
      if (!gone) draw();
    }).catch(() => { if (!gone) status.textContent = tr('The fossils could not be loaded.'); });
  }

  // ── drawing ──
  const flatBig = flatMap(CW, CH), mercatorBig = mercatorMap(CW, CH);
  function draw() { waiting ||= requestAnimationFrame(() => { waiting = 0; if (!gone) paint(); }); }
  function dot(p, r, color, edge, width) {
    ctx.beginPath();
    ctx.arc(p[0], p[1], r * line1, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = width * line1;
    ctx.strokeStyle = edge;
    ctx.stroke();
  }
  // the ball is drawn by the graphics card where it can, otherwise by the processor, as the flat map is
  let sphere;
  function paint() {
    if (!shown) return;
    const big = globe ? globeMap(CW, CH, turn) : mercator ? mercatorBig : flatBig;
    if (sphere === undefined) sphere = gpuSphere(CW, CH, TW, TH);
    if (sphere) {
      ctx.drawImage(sphere.draw(shown.px.img, (shown.next || shown.px).img, shown.next ? shown.f : 0, turn, globe ? 0 : big.scale, mercator), 0, 0);
    } else {
      const b = sliding || pos !== null || (globe && (dragging || timer || spin.spinning())) ? rough : sharp;
      const g = globe ? globeMap(b.c.width, b.c.height, turn) : mercator ? b.mercator : b.flat;
      g.fill(new Uint32Array(b.out.data.buffer), shown.px.px(), TW, TH, 0xff130d09, shown.next?.px(), shown.f);
      b.x.putImageData(b.out, 0, 0);
      ctx.drawImage(b.c, 0, 0, CW, CH);
    }
    big.frame(ctx);
    keys.textContent = '';
    if (!model) return;
    const turns = model.plates.map((_, k) => plateTurn(k));
    const line = (l) => {
      const q = turns[l[0]];
      if (!q) return;
      let last = null;
      for (let i = 0; i < l[1].length; i += 2) {
        const p = big.project(turned(q, [l[1][i], l[1][i + 1]]));
        if (p && last && Math.hypot(p[0] - last[0], p[1] - last[1]) < CW / 5) ctx.lineTo(p[0], p[1]);
        else if (p) ctx.moveTo(p[0], p[1]);
        last = p;
      }
    };
    const strokes = (list, color, width) => { ctx.beginPath(); for (const l of list) line(l); ctx.strokeStyle = color; ctx.lineWidth = width * line1; ctx.stroke(); };
    if (borders) strokes(model.lines, 'rgba(8, 12, 18, .55)', 1.1);
    if (id) strokes(model.lines.filter((l) => l[2] === id), '#fff', 2.2);
    if (fossils && finds) {
      const seen = new Set();
      for (const f of finds) {
        if (f.old < shown.t - STEP / 2 || f.young > shown.t + STEP / 2) continue;
        const q = turns[f.plate];
        const p = q && big.project(turned(q, f.p));
        if (!p) continue;
        seen.add(f.group);
        dot(p, 3.4, FOSSIL[f.group], 'rgba(6, 9, 14, .8)', 0.8);
      }
      keys.append(...(seen.size ? [...seen].map((name) => h('span.ml-keytext', h('i.ml-sw', { style: { background: FOSSIL[name] } }), td(name))) : [h('span.ml-hint', tr('No finds of these groups from this time'))]));
    }
    const then = capitalThen();
    const p = then && big.project(then);
    if (p) dot(p, 7, '#ffd65a', '#10151d', 2);
  }

  // zoom, with the same three buttons as every other map: the picture is enlarged in place, and
  // a flat map enlarged is moved by dragging
  let zoom = 1, pan = [0, 0], moving = null;
  const view = () => {
    const r = canvas.getBoundingClientRect(), w = r.width / zoom, hgt = r.height / zoom;
    pan = zoom < 1 ? [(w * (1 - zoom)) / 2, (hgt * (1 - zoom)) / 2] : [Math.min(0, Math.max(w * (1 - zoom), pan[0])), Math.min(0, Math.max(hgt * (1 - zoom), pan[1]))]; // a globe made small stays in the middle
    canvas.style.transform = zoom === 1 ? '' : `translate(${pan[0]}px, ${pan[1]}px) scale(${zoom})`;
  };
  const zoomBy = (f) => {
    const r = canvas.getBoundingClientRect(), w = r.width / zoom, hgt = r.height / zoom;
    const z = Math.max(globe ? 0.5 : 1, Math.min(4, zoom * f));
    // keep the middle of the box where it is
    pan = [w / 2 - ((w / 2 - pan[0]) / zoom) * z, hgt / 2 - ((hgt / 2 - pan[1]) / zoom) * z];
    zoom = z;
    view();
  };
  const spin = spinner((d) => { if (globe) { turn = [turn[0] + d, turn[1]]; paint(); } });
  spin.button.hidden = !globe;
  box.querySelector('.map').append(h('div.map-controls',
    h('button.btn.btn-icon.btn-sm', { type: 'button', 'aria-label': tr('Reset view'), html: icon('reset'), onclick: () => { zoom = 1; pan = [0, 0]; view(); if (globe) { spin.hold(); turn = [0, 10]; follow(); draw(); } } }),
    spin.button), zoomPad(() => zoomBy(1.6), () => zoomBy(1 / 1.6)));
  addCanvasExport(box.querySelector('.map-controls'), page, () => [[canvas, '']]);

  // the globe is turned by dragging, or with the arrow keys; an enlarged flat map is moved
  canvas.addEventListener('pointerdown', (e) => {
    if (!globe) { if (zoom > 1) { moving = [e.clientX, e.clientY, ...pan]; canvas.setPointerCapture(e.pointerId); canvas.classList.add('dragging'); } return; }
    spin.grab();
    canvas.classList.add('dragging');
    dragging = [e.clientX, e.clientY, ...turn]; canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (moving) { pan = [moving[2] + e.clientX - moving[0], moving[3] + e.clientY - moving[1]]; view(); return; }
    if (!dragging) return;
    const k = 60 / (canvas.getBoundingClientRect().height * 0.48);
    turn = [dragging[2] - (e.clientX - dragging[0]) * k, Math.max(-85, Math.min(85, dragging[3] + (e.clientY - dragging[1]) * k))];
    draw();
  });
  for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, () => { moving = null; canvas.classList.remove('dragging'); if (dragging) { dragging = null; spin.release(); draw(); } });
  canvas.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
    if (!globe || !d) return;
    e.preventDefault();
    spin.hold();
    turn = [turn[0] + d[0], Math.max(-85, Math.min(85, turn[1] + d[1]))];
    draw();
  });

  show(t);
  loadFinds();
  // the pictures of the other times, nearest first
  const times = Array.from({ length: OLDEST / STEP + 1 }, (_, i) => i * STEP).sort((a, b) => Math.abs(a - t) - Math.abs(b - t));
  const ahead = whenIdle(1200, () => { fillSmall(times.filter((_, i) => i % 2 === 0)); fillSmall(times.filter((_, i) => i % 2)); });
  loadLayer('paleo').then((d) => { if (gone) return; model = d; follow(); draw(); }).catch(() => { if (!gone) status.textContent = tr('The outlines could not be loaded.'); });
  return () => { gone = true; ahead(); cancelAnimationFrame(sliding); stop(); spin.stop(); sphere?.destroy(); cancelAnimationFrame(waiting); cancelAnimationFrame(blend); };
}
