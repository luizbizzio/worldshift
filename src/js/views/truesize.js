// True size: drag countries across a Mercator map (the projection of most web maps) to see
// their real size. A moved outline is rotated on the sphere, so it keeps its true shape and
// area, and is then drawn in Mercator like everything else: it grows towards the poles and
// shrinks towards the equator exactly as the background map is stretched.
import { DB, mapData, val } from '../data.js';
import { h, clear, flag, icon, countryPicker, esc } from '../ui.js';
import { setQuery } from '../router.js';
import { fmt } from '../format.js';
import { decodePath, mercator, inverseMercator, outlineLonLat, outlineOf, moveOnSphere, ringsToPath } from '../geo.js';
import { unproject } from '../map.js';
import { addSvgExport } from '../sceneexport.js';
import { tr } from '../i18n.js';

const W = 2000;
const TOP = mercator([0, 80], W)[1], BOTTOM = mercator([0, -56], W)[1];
const COLORS = ['#4d9bff', '#f2a65a', '#4fc2a2', '#e46f86', '#b59cf2', '#e9c46a'];

let background = null;
/** World map in Mercator, from the map paths (computed once). */
function backgroundPath() {
  if (background) return background;
  const md = mapData();
  const R = md.res || 1;
  const toLL = ([x, y]) => unproject(x / R, y / R, md.width, md.height);
  let d = '';
  for (const s of Object.values(md.shapes)) d += ringsToPath(decodePath(s.d).map((r) => r.map(toLL)), (p) => mercator(p, W), W);
  for (const b of md.background) if (!/antarc/i.test(b.name)) d += ringsToPath(decodePath(b.d).map((r) => r.map(toLL)), (p) => mercator(p, W), W);
  return (background = d);
}

function graticule() {
  let d = '';
  for (let lon = -180; lon <= 180; lon += 30) d += `M${mercator([lon, 0], W)[0].toFixed(0)} ${TOP.toFixed(0)}V${BOTTOM.toFixed(0)}`;
  for (const lat of [-40, -20, 0, 20, 40, 60, 75]) { const y = mercator([0, lat], W)[1].toFixed(0); d += `M0 ${y}H${W}`; }
  return d;
}

export function render(page, route) {
  // state: list of { id, at: [lon, lat] }; "c=GL:20:5,BR" in the URL
  const parse = (s) => (s || '').split(',').map((t) => { const [id, lon, lat] = t.split(':'); return DB.byId[id] && outlineOf(id) ? { id, at: lon != null ? [Number(lon), Number(lat)] : null } : null; }).filter(Boolean);
  let items = parse(route.query.c);
  // start: Russia over Africa, Brazil over Europe, Greenland and Portugal over Brazil
  if (!items.length) items = [{ id: 'RU', at: [22, 4] }, { id: 'BR', at: [14, 50] }, { id: 'GL', at: [-53, -9] }, { id: 'PT', at: [-44, -17] }];
  const base = {};
  const home = (id) => outlineOf(id).o.slice(0, 2);
  const save = () => setQuery({ c: items.map((it) => (it.at ? `${it.id}:${it.at[0].toFixed(1)}:${it.at[1].toFixed(1)}` : it.id)).join(',') });

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'ts-svg');
  svg.setAttribute('viewBox', `0 ${TOP.toFixed(0)} ${W} ${(BOTTOM - TOP).toFixed(0)}`);
  svg.innerHTML = `<rect class="ts-sea" x="0" y="${TOP}" width="${W}" height="${BOTTOM - TOP}"/><path class="ts-grat" d="${graticule()}"/><path class="ts-land" d="${backgroundPath()}"/><g class="ts-shapes"></g>`;
  const layer = svg.querySelector('.ts-shapes');
  const chips = h('div.ts-chips');
  const adder = h('div.ts-add');
  // zoom and pan, never past the edges of the map
  const VB0 = [0, TOP, W, BOTTOM - TOP];
  let vb = [...VB0];
  const applyVB = () => svg.setAttribute('viewBox', vb.map((v) => v.toFixed(1)).join(' '));
  const clampVB = () => {
    vb[2] = Math.min(VB0[2], Math.max(VB0[2] / 12, vb[2]));
    vb[3] = vb[2] * (VB0[3] / VB0[2]);
    vb[0] = Math.min(VB0[0] + VB0[2] - vb[2], Math.max(VB0[0], vb[0]));
    vb[1] = Math.min(VB0[1] + VB0[3] - vb[3], Math.max(VB0[1], vb[1]));
  };
  const zoomAt = (f, cx = vb[0] + vb[2] / 2, cy = vb[1] + vb[3] / 2) => {
    // the zoom stops at its limits, so the point under the pointer stays where it is
    const nw = Math.min(VB0[2], Math.max(VB0[2] / 12, vb[2] * f)), nh = nw * (VB0[3] / VB0[2]);
    vb = [cx - (cx - vb[0]) * (nw / vb[2]), cy - (cy - vb[1]) * (nh / vb[3]), nw, nh];
    clampVB(); applyVB();
  };
  svg.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = toMap(e); zoomAt(e.deltaY > 0 ? 1.18 : 1 / 1.18, x, y); }, { passive: false });
  const box = h('div.ts-map', svg, h('div.map-controls',
    h('button.btn.btn-icon.btn-sm', { type: 'button', 'aria-label': tr('Zoom in'), html: icon('plus'), onclick: () => zoomAt(1 / 1.5) }),
    h('button.btn.btn-icon.btn-sm', { type: 'button', 'aria-label': tr('Zoom out'), html: icon('minus'), onclick: () => zoomAt(1.5) }),
    h('button.btn.btn-icon.btn-sm', { type: 'button', 'aria-label': tr('Reset view'), html: icon('reset'), onclick: () => { vb = [...VB0]; applyVB(); } })));

  addSvgExport(box.querySelector('.map-controls'), page, () => svg, { credit: tr('Source: ') + 'Natural Earth (public domain).' }); // i18n-ignore

  const pathOf = (it) => {
    base[it.id] ||= outlineLonLat(it.id);
    const rings = it.at ? moveOnSphere(base[it.id], home(it.id), it.at) : base[it.id];
    return ringsToPath(rings, (p) => mercator(p, W), W);
  };
  const labelPos = (it) => mercator(it.at || home(it.id), W);

  function draw() {
    layer.innerHTML = items.map((it, i) => {
      const [lx, ly] = labelPos(it);
      return `<g class="ts-item" data-i="${i}" style="--c:${COLORS[i % COLORS.length]}"><path d="${pathOf(it)}" fill-rule="evenodd"/><text x="${lx.toFixed(0)}" y="${ly.toFixed(0)}">${esc(DB.byId[it.id].name)}</text></g>`;
    }).join('');
    clear(chips);
    items.forEach((it, i) => {
      const surface = DB.standards[it.id]?.surface; // from the Factbook, where the usual figure is wrong
      const area = val('area', it.id) || (surface ? { v: surface } : null);
      chips.appendChild(h('span.ts-chip', { style: { '--c': COLORS[i % COLORS.length] } }, h('i'), flag(it.id), h('b', DB.byId[it.id].name),
        area ? h('span.muted', fmt(DB.ind.area, area.v, { short: true })) : null,
        it.at ? h('button.icon-btn', { type: 'button', title: tr('Back to its real place'), 'aria-label': tr('Move {name} back', { name: DB.byId[it.id].name }), html: icon('reset'), onclick: () => { it.at = null; save(); draw(); } }) : null,
        h('button.icon-btn', { type: 'button', title: tr('Remove'), 'aria-label': tr('Remove {name}', { name: DB.byId[it.id].name }), html: icon('close'), onclick: () => { items.splice(i, 1); save(); draw(); } })));
    });
    clear(adder);
    if (items.length < 6) adder.appendChild(countryPicker({ value: '', placeholder: tr('Add a country'), label: tr('Add a country'), exclude: items.map((x) => x.id), only: new Set(Object.keys(mapData().outlines || {})), onChange: (id) => { items.push({ id, at: null }); save(); draw(); } }));
  }

  // dragging
  let drag = null;
  const toMap = (e) => { const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const p = pt.matrixTransform(svg.getScreenCTM().inverse()); return [p.x, p.y]; };
  let pan = null;
  svg.addEventListener('pointerdown', (e) => {
    const g = e.target.closest?.('.ts-item');
    if (!g) { pan = { x: e.clientX, y: e.clientY, vb: [...vb], k: vb[2] / svg.getBoundingClientRect().width }; svg.setPointerCapture(e.pointerId); svg.classList.add('panning'); return; }
    const it = items[Number(g.dataset.i)];
    const [mx, my] = toMap(e);
    const [cx, cy] = labelPos(it);
    drag = { it, g, dx: cx - mx, dy: cy - my };
    svg.setPointerCapture(e.pointerId);
    g.classList.add('drag');
    layer.appendChild(g); // on top
    e.preventDefault();
  });
  let raf = 0;
  svg.addEventListener('pointermove', (e) => {
    if (pan) { vb = [pan.vb[0] - (e.clientX - pan.x) * pan.k, pan.vb[1] - (e.clientY - pan.y) * pan.k, pan.vb[2], pan.vb[3]]; clampVB(); applyVB(); return; }
    if (!drag) return;
    const [mx, my] = toMap(e);
    const x = Math.max(0, Math.min(W, mx + drag.dx)), y = Math.max(TOP + 20, Math.min(BOTTOM - 20, my + drag.dy));
    drag.it.at = inverseMercator([x, y], W);
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      drag.g.querySelector('path').setAttribute('d', pathOf(drag.it));
      const t = drag.g.querySelector('text');
      t.setAttribute('x', x.toFixed(0)); t.setAttribute('y', y.toFixed(0));
    });
  });
  const end = () => { if (pan) { pan = null; svg.classList.remove('panning'); } if (!drag) return; drag.g.classList.remove('drag'); drag = null; save(); draw(); };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);

  page.append(
    h('div.ml-controls', adder),
    box,
    chips,
    h('p.ml-desc', h('b', tr('Most web maps use the Mercator projection, which stretches land near the poles. ')), tr('Drag a country to another latitude to see how big it really is: a dragged country keeps its real size.')));
  draw();
}
