// /map/inside and /map/atmosphere: the Earth cut open, and the air above it, drawn from the
// reference models of ../engine/planet.js. A part of the picture chosen (or pointed at) is told
// about beside it.  In 3D unless a drawing is asked for:
// ?l=outer-core  ?part=all (the whole Earth) or top (the outer 800 km)  ?to=low (100 km) or space (up to 10,000 km)
import { h, segmented, clear } from '../ui.js';
import { setQuery } from '../router.js';
import { number } from '../format.js';
import { metaLine } from './layermap.js';
import { inside, air, AIR_TOP, RADIUS } from '../engine/planet.js';
import { addSvgExport, addSceneExport } from '../sceneexport.js';
import { scene3d, direction } from '../gl3d.js';
import { hex, labels } from './threekit.js';
import { tr } from '../i18n.js';

const km = (v) => `${number(v, v % 1 ? 1 : 0)} km`;
const span = (from, to) => tr('{from} to {to}', { from: number(from, from % 1 ? 1 : 0), to: km(to) });

// ── Inside the Earth: layers by depth (km), as PREM divides it ──
const SEA = { id: 'sea', name: tr('Sea'), from: 0, to: 3, color: '#2f6fc4', state: tr('Liquid'), of: tr('Water'), text: tr('The model is a global average, so it covers the whole Earth with 3 km of sea.') };
const CRUST = { id: 'crust', name: tr('Crust'), from: 3, to: 24.4, color: '#b3a077', state: tr('Solid'), of: tr('Rock rich in silica: granite-like under the continents, basalt under the oceans'), text: tr('The thin skin we live on. It is thinner under the oceans and thickest under high mountains; the model gives its average.') };
const LID = { id: 'lid', name: tr('Uppermost mantle'), from: 24.4, to: 80, color: '#7d5443', state: tr('Solid, rigid'), of: tr('Rock rich in magnesium and iron'), text: tr('Moves with the crust: together they make the plates.') };
const LVZ = { id: 'lvz', name: tr('Low-velocity zone'), from: 80, to: 220, color: '#9a4f3a', state: tr('Solid, close to melting'), of: tr('Rock rich in magnesium and iron'), text: tr('Earthquake waves slow down here: the rock is soft enough for the plates above to slide on it.') };
const UPPER = { id: 'upper', name: tr('Upper mantle'), from: 220, to: 400, color: '#8f3f31', state: tr('Solid, slowly creeping'), of: tr('Rock rich in magnesium and iron'), text: tr('Solid rock that flows over millions of years.') };
const TRANSITION = { id: 'transition', name: tr('Transition zone'), from: 400, to: 670, color: '#a8402c', state: tr('Solid'), of: tr('The same elements, in denser minerals'), text: tr('The growing pressure packs the minerals into tighter crystals, in sudden steps that earthquake waves reveal.') };
const LOWER = { id: 'lower', name: tr('Lower mantle'), from: 670, to: 2891, color: '#c8502e', state: tr('Solid, slowly creeping'), of: tr('Rock rich in magnesium, iron and silicon'), text: tr('The largest part of the Earth. Heat from below makes it turn over very slowly.') };
const OUTER = { id: 'outer-core', name: tr('Outer core'), from: 2891, to: 5149.5, color: '#f39a35', state: tr('Liquid'), of: tr('Mostly iron and nickel, with some lighter elements'), text: tr('Liquid metal in motion: it makes the Earth’s magnetic field.') };
const INNER = { id: 'inner-core', name: tr('Inner core'), from: 5149.5, to: RADIUS, color: '#ffe27a', state: tr('Solid'), of: tr('Mostly iron and nickel'), text: tr('Solid in spite of its heat, because of the pressure. It grows slowly as the Earth cools.') };
const PARTS = {
  all: [{ ...CRUST, from: 0 }, { ...UPPER, from: 24.4, to: 670, text: tr('The top of the mantle: rigid just under the crust, then soft, then packed into denser minerals. See “Outer 800 km”.') }, LOWER, OUTER, INNER],
  top: [SEA, CRUST, LID, LVZ, UPPER, TRANSITION, { ...LOWER, to: 800 }],
};

// ── The atmosphere: layers by height (km), boundaries after NOAA ──
const AIR_LAYERS = [
  { id: 'troposphere', name: tr('Troposphere'), from: 0, to: 11, color: '#4d86c9', rows: [[tr('Top'), tr('6 km at the poles to 18–20 km at the equator')]], text: tr('Where we live and where almost all weather happens. It gets colder with height.') },
  { id: 'stratosphere', name: tr('Stratosphere'), from: 11, to: 50, color: '#35649f', rows: [[tr('Gases'), tr('19% of the atmosphere’s, with very little water vapour')]], text: tr('Warmer higher up, because forming ozone gives off heat. The anvil tops of storm clouds spread out at its bottom.') },
  { id: 'mesosphere', name: tr('Mesosphere'), from: 50, to: 85, color: '#284a7a', rows: [], text: tr('Colder again with height. The gas is thick enough to slow meteors, which burn up and leave bright trails.') },
  { id: 'thermosphere', name: tr('Thermosphere'), from: 85, to: 600, color: '#1d3156', rows: [[tr('Temperature'), tr('From as low as −120 °C at the bottom to as high as 2,000 °C near the top')]], text: tr('Takes in the strongest ultraviolet and X-rays of the Sun. Its gas is so thin that, hot as it is, it would feel very cold.') },
  { id: 'exosphere', name: tr('Exosphere'), from: 600, to: 10000, color: '#121e36', rows: [], text: tr('Atoms and molecules escape into space from here; satellites orbit in it.') },
];
const MARKS = [[8.85, tr('Mount Everest, 8.85 km')], [100, tr('Kármán line, 100 km: where space is often said to begin')], [420, tr('International Space Station, about 420 km')]];

// In 3D: the Earth to scale with a quarter taken out; the air in layers of the thickness given here
// (in radii of the picture) around a smaller Earth, since to scale the lower ones could not be seen
const GROUND = 0.56, AIR_TOPS = [0.64, 0.72, 0.8, 0.9, 1];

const W = 800, HEIGHT = 692;
const text = (x, y, s, cls = '', anchor = 'start') => `<text class="pl-t ${cls}" x="${x}" y="${y}" text-anchor="${anchor}">${s}</text>`;

export function planetMap(page, route, m) {
  const isAir = m.id === 'atmosphere';
  let part = (isAir ? ['low', 'space'] : ['all', 'top']).find((v) => v === (isAir ? route.query.to : route.query.part)) || '3d';
  let scene = null, names = null;
  let picked = route.query.l || null;
  const layers = () => (isAir ? (part === 'low' ? AIR_LAYERS.slice(0, 4) : AIR_LAYERS) : PARTS[part] || PARTS.all);
  const chosen = () => layers().find((l) => l.id === picked) || layers()[isAir ? 0 : layers().length - 1];

  const svgBox = h('div.pl-svg');
  const info = h('div.pl-info', { 'aria-live': 'polite' });
  const read = h('p.pl-read', { 'aria-live': 'off' });
  const box = h('div.map-wrap.pl-box', svgBox, h('div.pl-side', info, read));
  const legend = h('div.ml-legend');
  const choose = isAir
    ? segmented([['3d', '3D'], ['low', tr('Up to 100 km')], ['space', tr('Up to 10,000 km')]], part, (v) => { part = v; setQuery({ to: v === '3d' ? '' : v }); draw(); }, tr('How high'))
    : segmented([['3d', '3D'], ['all', tr('Whole Earth')], ['top', tr('Outer 800 km')]], part, (v) => { part = v; picked = null; setQuery({ part: v === '3d' ? '' : v, l: '' }); draw(); }, tr('How deep'));
  const row = h('div.ml-controls', choose);
  page.append(h('p.ml-desc', m.desc), row, box, legend, metaLine(m));

  // ── the pictures ──
  let at = () => null; // a point of the picture → its depth or height in km, or null
  let mark = () => ''; // the line drawn at that depth or height

  function drawInside() {
    const list = layers();
    const on = chosen().id;
    let s = '';
    if (part === 'all') {
      const cx = 318, cy = HEIGHT / 2, R = 308;
      const r = (d) => ((RADIUS - d) / RADIUS) * R;
      for (const l of list) s += `<circle class="pl-layer${l.id === on ? ' on' : ''}" data-id="${l.id}" cx="${cx}" cy="${cy}" r="${r(l.from).toFixed(1)}" fill="${l.color}"/>`;
      s += `<circle class="pl-crust" cx="${cx}" cy="${cy}" r="${R}"/>`;
      list.forEach((l, i) => {
        const mid = l.id === 'crust' ? R - 1 : (r(l.from) + r(l.to)) / 2;
        const a = [-0.92, -0.5, -0.12, 0.3, 0.75][i], y = 70 + i * 134 + (i === 4 ? 20 : 0);
        const px = cx + mid * Math.cos(a), py = cy + mid * Math.sin(a);
        s += `<path class="pl-lead" d="M${px.toFixed(1)} ${py.toFixed(1)}L636 ${y}H644"/>`;
        s += text(650, y + 2, l.name, 'pl-name') + text(650, y + 24, span(l.from, l.to), 'pl-sub');
      });
      at = (x, y) => { const dist = Math.hypot(x - cx, y - cy); return dist <= R + 3 ? Math.max(0, (1 - dist / R) * RADIUS) : null; };
      mark = (d) => `<circle class="pl-mark" cx="${cx}" cy="${cy}" r="${r(d).toFixed(1)}"/>`;
    } else {
      const top = 22, bottom = HEIGHT - 22, left = 64, right = 520;
      const y = (d) => top + (d / 800) * (bottom - top);
      for (const l of list) s += `<rect class="pl-layer${l.id === on ? ' on' : ''}" data-id="${l.id}" x="${left}" y="${y(l.from).toFixed(1)}" width="${right - left}" height="${(y(l.to) - y(l.from)).toFixed(1)}" fill="${l.color}"/>`;
      for (let d = 0; d <= 800; d += 100) s += `<path class="pl-lead" d="M${left - 8} ${y(d)}H${left}"/>${text(left - 12, y(d) + 5, d, 'pl-sub', 'end')}`;
      s += text(8, 14, 'km', 'pl-sub');
      let last = -40;
      for (const l of list) {
        const mid = (y(l.from) + y(l.to)) / 2, ly = Math.max(mid, last + 48);
        last = ly;
        s += `<path class="pl-lead" d="M${right - 6} ${mid.toFixed(1)}L${right + 16} ${ly.toFixed(1)}H${right + 24}"/>`;
        s += text(right + 30, ly + 2, l.name, 'pl-name') + text(right + 30, ly + 22, span(l.from, l.to), 'pl-sub');
      }
      at = (x, py) => (x >= left && x <= right && py >= top && py <= bottom ? ((py - top) / (bottom - top)) * 800 : null);
      mark = (d) => `<path class="pl-mark" d="M${left} ${y(d).toFixed(1)}H${right}"/>`;
    }
    return s;
  }

  function drawAir() {
    const list = layers();
    const on = chosen().id;
    const top = 34, bottom = HEIGHT - 44, left = 70, right = 780;
    const max = part === 'low' ? 100 : 10000;
    const f = (z) => (part === 'low' ? z / max : Math.log10(1 + z / 4) / Math.log10(1 + max / 4));
    const y = (z) => bottom - f(z) * (bottom - top);
    let s = '';
    for (const l of list) {
      const hi = Math.min(max, l.to);
      s += `<rect class="pl-layer${l.id === on ? ' on' : ''}" data-id="${l.id}" x="${left}" y="${y(hi).toFixed(1)}" width="${right - left}" height="${(y(l.from) - y(hi)).toFixed(1)}" fill="${l.color}"/>`;
      s += text(right - 12, (y(l.from) + y(hi)) / 2 + 7, l.name, 'pl-name', 'end');
    }
    for (const z of part === 'low' ? [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100] : [0, 10, 50, 100, 500, 1000, 5000, 10000]) {
      s += `<path class="pl-lead" d="M${left - 8} ${y(z).toFixed(1)}H${left}"/>${text(left - 12, y(z) + 5, number(z), 'pl-sub', 'end')}`;
    }
    s += text(8, 14, 'km', 'pl-sub');
    // the temperature of the standard atmosphere, -100 to +30 °C across
    const x = (t) => left + 20 + ((t + 100) / 130) * 330;
    let d = '';
    for (let z = 0; z <= AIR_TOP; z += 0.5) d += `${d ? 'L' : 'M'}${x(air(z).temperature).toFixed(1)} ${y(z).toFixed(1)}`;
    s += `<path class="pl-temp" d="${d}"/>`;
    for (const t of [-100, -50, 0]) s += text(x(t), bottom + 20, `${t} °C`, 'pl-sub', 'middle');
    s += text(left + 20, bottom + 40, tr('Temperature, standard atmosphere'), 'pl-sub pl-warm'); // i18n-ignore
    for (const [z, label] of MARKS) {
      if (z > max) continue;
      // the lowest label goes under its line, clear of the top of the troposphere
      s += `<path class="pl-marker" d="M${left} ${y(z).toFixed(1)}H${right}"/>${text(left + 10, y(z) + (z < 10 ? 18 : -6), label, 'pl-sub')}`;
    }
    at = (px, py) => {
      if (px < left || px > right || py < top || py > bottom) return null;
      const k = (bottom - py) / (bottom - top);
      return part === 'low' ? k * max : 4 * ((1 + max / 4) ** k - 1);
    };
    mark = (z) => `<path class="pl-mark" d="M${left} ${y(z).toFixed(1)}H${right}"/>`;
    return s;
  }

  // ── what is told beside ──
  function tell() {
    const l = chosen();
    const rows = isAir
      ? [[tr('Height'), span(l.from, l.to)], ...l.rows]
      : [[tr('Depth'), span(l.from, l.to)], [tr('Thickness'), km(Math.round((l.to - l.from) * 10) / 10)], [tr('State'), l.state], [tr('Made of'), l.of],
        [tr('Density'), tr('{a} to {b} g/cm³', { a: number(inside(l.from + 0.01).density, 1), b: number(inside(l.to - 0.01).density, 1) })],
        [tr('Pressure'), tr('{from} to {to} GPa', { from: number(inside(l.from).pressure, inside(l.to).pressure < 10 ? 1 : 0), to: number(inside(l.to).pressure, inside(l.to).pressure < 10 ? 1 : 0) })]];
    clear(info);
    info.append(h('h2', h('i.ml-sw', { style: { background: l.color } }), l.name), h('dl', rows.flatMap(([k, v]) => [h('dt', k), h('dd', v)])), h('p', l.text));
  }
  const pressure = (pa) => (pa >= 100 ? `${number(pa / 100, pa < 10000 ? 1 : 0)} hPa` : `${number(pa, pa < 1 ? 3 : 1)} Pa`);
  function reading(v) {
    if (v == null) { read.textContent = scene && isAir ? tr('Not to scale: the layers are drawn much thicker than they are.') : isAir ? tr('Point at a height to read it.') : tr('Point at a depth to read it.'); return; }
    if (!isAir) {
      const p = inside(v);
      read.textContent = tr('At {depth} km deep: density {density} g/cm³, pressure {pressure} GPa ({times} times the air pressure at sea level).', { depth: number(v, v < 100 ? 1 : 0), density: number(p.density, 2), pressure: number(p.pressure, p.pressure < 10 ? 2 : 0), times: number(p.pressure * 9869, 0) });
      return;
    }
    const a = air(v);
    read.textContent = a ? tr('At {height} km: {temperature} °C, pressure {pressure}, air {share}% as dense as at sea level.', { height: number(v, 1), temperature: number(a.temperature, 0), pressure: pressure(a.pressure), share: number((a.density / 1.225) * 100, a.density < 0.012 ? 3 : 1) })
      : tr('At {a} km: the standard formulas end at {AIR_TOP} km; up here the air depends on what the Sun is doing.', { a: number(v, 0), AIR_TOP });
  }
  function choosePart(id) { picked = id; setQuery({ l: id }); draw(); }

  // ── in 3D ──
  /** The radius of a depth or a height in the picture, and back. */
  const radiusOf = (v) => {
    if (!isAir) return 1 - v / RADIUS;
    const k = Math.max(0, AIR_LAYERS.findIndex((l) => v <= l.to)), l = AIR_LAYERS[k], from = k ? AIR_TOPS[k - 1] : GROUND;
    return from + ((v - l.from) / (l.to - l.from)) * (AIR_TOPS[k] - from);
  };
  const valueOf = (r) => {
    if (!isAir) return Math.max(0, (1 - r) * RADIUS);
    const k = Math.max(0, AIR_TOPS.findIndex((top) => r <= top)), l = AIR_LAYERS[k], from = k ? AIR_TOPS[k - 1] : GROUND;
    return l.from + ((r - from) / (AIR_TOPS[k] - from)) * (l.to - l.from);
  };
  const layerAt = (v) => layers().findLast((l) => v >= l.from) || layers()[0];
  // from the outside in, as the picture asks for them
  const shown = () => (isAir ? AIR_LAYERS.map((l, i) => ({ r: AIR_TOPS[i], colour: hex(l.color).map((c) => Math.min(255, c * 1.35 + 14)), l })).reverse() : PARTS.all.map((l) => ({ r: radiusOf(l.from), colour: hex(l.color), l })));
  function draw3d() {
    if (!scene) {
      clear(svgBox);
      svgBox.classList.add('pl-3d');
      const under = (e) => { const t = scene.touch(e); return !t || (t.on === 'whole' && isAir) || (t.on === 'outside' && !isAir) ? null : t; };
      scene = scene3d(svgBox, { still: true, start: [45, 24], radius: 0, land: 'rgba(104, 138, 112, .95)', label: m.label,
        onRender: () => names?.place(),
        onPoint: (e) => {
          const t = under(e);
          const v = !t ? null : t.on === 'whole' ? RADIUS : t.on === 'outside' ? AIR_LAYERS[4].to : valueOf(t.r);
          scene.cut(null, { mark: t?.on === 'side' ? t.r : null });
          reading(t?.on === 'side' ? v : null);
          if (v != null && e.type === 'pointerup') { choosePart(layerAt(v).id); reading(t.on === 'side' ? v : null); }
        },
        onLeave: () => { scene?.cut(null, { mark: null }); reading(null); } });
      if (!scene) { svgBox.classList.remove('pl-3d'); part = isAir ? 'low' : 'all'; clear(svgBox); return false; } // no 3D graphics here: the drawing
      scene.frame(1.1);
      names = labels(() => scene, (front) => front > -0.2);
      svgBox.append(names.el);
      addSceneExport(svgBox, page);
      // the names stand on the two sides of the cut, each at its own height
      const list = shown();
      names.set(list.map(({ r, l }, i) => {
        const mid = l.id === 'crust' ? 0.997 : (r + (list[i + 1]?.r ?? (isAir ? GROUND : 0))) / 2;
        return { at: direction((isAir ? [50, 35, 21, 6, -11] : [45, 27, 10, -27, 0])[i], 90).map((v) => v * mid), text: l.name };
      }));
    }
    const list = shown();
    scene.cut(list, isAir ? { whole: GROUND, skin: 0.16, mapped: 2, chosen: list.findIndex((x) => x.l.id === chosen().id) }
      : { whole: list[4].r, skin: 1, mapped: 1, chosen: list.findIndex((x) => x.l.id === chosen().id) });
    return true;
  }

  function draw() {
    if (part !== '3d' && scene) { scene.destroy(); scene = null; names = null; svgBox.classList.remove('pl-3d'); }
    if (part !== '3d' || !draw3d()) drawFlat();
    clear(legend);
    legend.append(...layers().map((l) => h('button.btn.btn-sm.pl-key', { type: 'button', 'aria-pressed': String(l.id === chosen().id), onclick: () => choosePart(l.id) }, h('i.ml-sw', { style: { background: l.color } }), l.name)));
    tell();
    reading(null);
  }
  function drawFlat() {
    svgBox.innerHTML = `<svg viewBox="0 0 ${W} ${HEIGHT}" role="img" aria-label="${m.label}">${isAir ? drawAir() : drawInside()}<g class="pl-hover"></g></svg>`;
    const svg = svgBox.querySelector('svg'), hover = svg.querySelector('.pl-hover');
    const value = (e) => {
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
      return at(p.x, p.y);
    };
    svg.addEventListener('pointermove', (e) => { const v = value(e); hover.innerHTML = v == null ? '' : mark(v); reading(v); });
    svg.addEventListener('pointerleave', () => { hover.innerHTML = ''; reading(null); });
    svg.addEventListener('click', (e) => {
      const v = value(e);
      if (v == null) return;
      const l = [...layers()].reverse().find((x) => v >= x.from) || layers()[0];
      choosePart(l.id);
      reading(v);
    });
    const controls = h('div.map-controls');
    svgBox.append(controls);
    addSvgExport(controls, page, () => svgBox.querySelector('svg'), { drop: 'title, .pl-hit' });
  }
  draw();
  return () => { scene?.destroy(); };
}
