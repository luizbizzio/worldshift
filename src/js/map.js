// Interactive SVG world map (Natural Earth 1:50m, cropped Web Mercator).
// Zoom with wheel, pinch or buttons; pan by dragging or with arrow keys; click a country
// to select it. Countries without data are hatched, never coloured as zero.
import { DB, mapData, shapeName } from './data.js';
import { inverseEqualEarth } from './geo.js';
import { h, icon, showTip, hideTip, flagHTML, esc, segmented, copyLink, zoomPad } from './ui.js';
import { embedButton } from './embed.js';
import { globeView } from './globeview.js';
import { setQuery, EMBED } from './router.js';
import { addExportButton } from './mapexport.js';
import { mapDetail } from './mapdetail.js';
import { mapScale } from './mapscale.js';
import { whatsHere } from './herecard.js';
import { tr } from './i18n.js';

const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, M = Math.sqrt(3) / 2;
/** The projection of the map data (scripts/data/geo.mjs): cropped Web Mercator, or Equal Earth. */
export function project(lon, lat, width, height) {
  const md = mapData();
  if (md.proj === 'mercator') {
    const R = width / (2 * Math.PI);
    const y = (p) => R * Math.log(Math.tan(Math.PI / 4 + (p * Math.PI) / 360));
    const p = Math.max(md.latS - 4, Math.min(md.latN + 4, lat));
    return [((lon + 180) / 360) * width, y(md.latN) - y(p)];
  }
  const XMAX = 2.7066297319215575;
  const scale = width / 2 / XMAX;
  const l = (lon * Math.PI) / 180, p = (lat * Math.PI) / 180;
  const t = Math.asin(M * Math.sin(p));
  const t2 = t * t, t6 = t2 * t2 * t2;
  const x = (l * Math.cos(t)) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)));
  const y = t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2));
  return [width / 2 + x * scale, height / 2 - y * scale];
}

/** Inverse of project(): map coordinates → [lon, lat]. */
export function unproject(x, y, width, height) {
  const md = mapData();
  if (md.proj === 'mercator') {
    const R = width / (2 * Math.PI);
    const yN = R * Math.log(Math.tan(Math.PI / 4 + (md.latN * Math.PI) / 360));
    return [(x / width) * 360 - 180, (2 * Math.atan(Math.exp((yN - y) / R)) - Math.PI / 2) * 180 / Math.PI];
  }
  return inverseEqualEarth(x, y, width, height);
}

/**
 * createMap(container, { fill(id) → css colour | null, tip(id) → Node|string, onSelect(id), selected, dim(id),
 *   wrap: degrees of longitude repeated past the right edge (keeps the Pacific in one piece), marker: dot size, maxZoom (100), deepGlobe (60), facing: [longitude, latitude] the globe opens on,
 *   height: map units shown from the top, where a map reaches further south than the others,
 *   under / overlay: (W, H) → SVG below / above the countries, probe(x, y, id, unitsPerPixel) → tooltip for a
 *   point of the map (instead of tip), onPoint(x, y, id, unitsPerPixel, pointerType): a click or tap anywhere, onLeave(), onView(zoom) })
 * Returns { update(opts), zoomTo(bbox), reset(), el, countryAt(x, y) }.
 */
export function createMap(container, opts) {
  const md = mapData();
  const W = md.width, H = md.height;
  const wrap = (W * (opts.wrap || 0)) / 360;
  const VIEW0 = md.proj === 'mercator' ? [0, 0, W + wrap, opts.height || H] : [0, 30, W + wrap, H - 30];
  const dot = opts.marker || 9;
  const deepest = opts.maxZoom || 100; // how many times the map can be enlarged
  let view = [...VIEW0];
  let o = { ...opts };

  const svgNS = 'http://www.w3.org/2000/svg';
  const el = h('div.map', { tabindex: '0', role: 'application', 'aria-label': tr('World map. Use arrow keys to pan, plus and minus to zoom.') });
  const svgEl = document.createElementNS(svgNS, 'svg');
  svgEl.setAttribute('class', 'map-svg');
  svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svgEl.style.aspectRatio = `${VIEW0[2]} / ${VIEW0[3]}`;
  el.style.setProperty("--map-ar", (VIEW0[2] / VIEW0[3]).toFixed(4)); // lets CSS fit the map to short screens
  const R = md.res || 1;
  const sc = R === 1 ? '' : ` transform="scale(${1 / R})"`;
  let inner = `<defs><pattern id="hatch" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="14" height="14" fill="#161b23"/><line x1="0" y1="0" x2="0" y2="14" stroke="#232a35" stroke-width="5"/></pattern>`
    + '<radialGradient id="ocean" cx="50%" cy="45%" r="60%"><stop offset="0" stop-color="#0f1824"/><stop offset="1" stop-color="#0a1019"/></radialGradient></defs>';
  const defs = inner.length;
  inner += `<path class="sphere" d="${spherePath(W, H)}"/><path class="graticule" d="${graticulePath(W, H)}"/>`;
  inner += `<g class="bg"${sc}>${md.background.map((b) => `<path d="${b.d}"><title>${esc(shapeName(b.name))}</title></path>`).join('')}</g>`;
  if (opts.under) inner += `<g class="under">${opts.under(W, H)}</g>`;
  inner += `<g class="countries"${sc}>`;
  const small = [];
  for (const e of DB.entities) {
    const s = md.shapes[e.id];
    if (s) {
      inner += `<path d="${s.d}" data-id="${e.id}"/>`;
      if (s.small) small.push([e.id, s.c[0], s.c[1]]);
    } else {
      const cap = DB.standards[e.id]?.capitals?.[0];
      if (cap?.lat != null) { const [x, y] = project(cap.lon, cap.lat, W, H); small.push([e.id, x, y]); }
    }
  }
  inner += `</g><g class="markers">${small.map(([id, x, y]) => `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="9" data-id="${id}" class="mk"/>`).join('')}</g>`;
  // the repeated strip is a second copy of the map, shifted by one world width
  if (wrap) inner += `<g transform="translate(${W} 0)">${inner.slice(defs)}</g>`;
  if (opts.overlay) inner += `<g class="overlay">${opts.overlay(W, H)}</g>`;
  svgEl.innerHTML = inner;
  if (opts.static) el.classList.add('map-static');
  el.appendChild(svgEl);
  // flat map or globe (opts.globe): a switch in the corner of the map; the choice stays in
  // the page address (?view=globe), so each map opens flat unless the link says otherwise
  let globe = null;
  const viewSwitch = opts.globe ? segmented([['map', tr('Map')], ['globe', tr('Globe')]], 'map', (v) => asGlobe(v === 'globe'), tr('Show as')) : null;
  viewSwitch?.classList.add('map-views');
  const controls = h('div.map-controls',
    h('button.btn.btn-icon.btn-sm', { type: 'button', title: tr('Reset view'), 'aria-label': tr('Reset view'), html: icon('reset'), onclick: () => reset() }),
    // a map that keeps its view in the address (opts.urlView) can hand that address over
    opts.urlView && !wrap ? h('button.btn.btn-icon.btn-sm.map-share', { type: 'button', title: tr('Copy link to this view'), 'aria-label': tr('Copy link to this view'), html: icon('link'), onclick: () => { writeUrl(); copyLink(); } }) : null,
    opts.urlView && !wrap ? embedButton(writeUrl) : null);
  el.appendChild(controls);
  el.appendChild(zoomPad(() => (globe ? globe.zoomBy(1.6) : zoomBy(1 / 1.6, undefined, undefined, true)), () => (globe ? globe.zoomBy(1 / 1.6) : zoomBy(1.6, undefined, undefined, true))));
  container.appendChild(el);
  if (viewSwitch) placeViews(viewSwitch, container);

  const paths = new Map();
  for (const p of svgEl.querySelectorAll('[data-id]')) {
    if (!paths.has(p.dataset.id)) paths.set(p.dataset.id, []);
    paths.get(p.dataset.id).push(p);
  }

  // opts.details (on for the maps with a globe unless false): what shows as the map is enlarged (src/js/mapdetail.js)
  const detail = (opts.globe || opts.details === true) && opts.details !== false && !opts.static
    ? mapDetail({ svg: svgEl, el, controls, W, H, project, adopt: (els) => { for (const p of els) { if (!paths.has(p.dataset.id)) paths.set(p.dataset.id, []); paths.get(p.dataset.id).push(p); } paint(); } })
    : null;

  // what the site knows about a place chosen on the map (not where the land drawn is of another time, or the click has another use)
  const here = opts.globe && opts.details !== false && opts.scale !== false && !opts.static && !wrap
    ? whatsHere({ host: container, el, svg: svgEl, controls, W, H, project, unproject, countryAt: (x, y) => countryAt(x, y) }) : null;

  // the scale in the lower left corner (opts.scale: false where the map is not of places on Earth)
  const scale = opts.globe && opts.scale !== false && !opts.static ? mapScale(el) : null;
  let scaleSoon = 0;
  /** The coordinates of a point of the map (map units) in the corner, over the scale; nothing where the map has no place. */
  const showCoords = (x, y) => {
    if (!scale) return;
    const [lon, lat] = unproject(((x % W) + W) % W, y, W, H);
    scale.coords.set(lat, lon);
  };
  /** The scale of the flat map, after the view stops changing for a frame. */
  function placeScale() {
    if (!scale || globe || scaleSoon) return;
    scaleSoon = requestAnimationFrame(() => {
      scaleSoon = 0;
      const r = svgEl.getBoundingClientRect();
      if (!r.width || !r.height || globe) return;
      const unit = Math.max(view[2] / r.width, view[3] / r.height); // map units to a pixel of the screen
      const [, lat] = unproject(view[0] + view[2] / 2, view[1] + view[3] / 2, W, H);
      scale.set(unit * (40075.017 / W) * Math.cos((lat * Math.PI) / 180));
    });
  }

  function paint() {
    for (const [id, els] of paths) {
      const f = o.fill ? o.fill(id) : null;
      const dim = o.dim ? o.dim(id) : false;
      for (const p of els) {
        p.style.fill = f || 'url(#hatch)';
        p.classList.toggle('nodata', !f);
        p.classList.toggle('dim', !!dim);
        p.classList.toggle('sel', o.selected === id || (Array.isArray(o.selected) && o.selected.includes(id)));
      }
    }
  }

  // a ring around one country, shown only while the country is too small to spot
  const ring = document.createElementNS(svgNS, 'circle');
  ring.setAttribute('class', 'locator');
  let located = null;
  const centerOf = (id) => { const c = md.shapes[id]?.c; return !c ? null : c[0] < wrap ? [c[0] + W, c[1]] : c; };
  function placeRing() {
    const s = located && md.shapes[located];
    const show = !!s && Math.max(s.b[2] - s.b[0], s.b[3] - s.b[1]) < view[2] * 0.04;
    if (!show) { ring.remove(); return; }
    const [cx, cy] = centerOf(located);
    ring.setAttribute('cx', String(cx));
    ring.setAttribute('cy', String(cy));
    ring.setAttribute('r', (view[2] * 0.022).toFixed(1));
    if (!ring.isConnected) svgEl.appendChild(ring);
  }

  // In full screen the page sends ws:fill: the first view is then cut to the shape of the window (the poles
  // give way), so that the map fills it instead of leaving bands at its sides.
  const BASE = [...VIEW0];
  let fillOn = false, fitting = 0, outMax = 1; // outMax: how far the view may go out, past the cut one, to show the whole world
  function refit() {
    fitting = 0;
    if (globe || !el.isConnected) return;
    const near = VIEW0[2] / view[2] > 1.05 ? [...view] : null; // a place being looked at (a shared link, a region) stays in the middle
    const r = el.getBoundingClientRect();
    const ratio = fillOn && r.width && r.height ? r.width / r.height : 0;
    if (ratio > BASE[2] / BASE[3]) {
      VIEW0[3] = BASE[2] / ratio;
      // the empty north (over 71°) goes first: cutting both ends alike took Patagonia and New Zealand off the map
      const cut = BASE[3] - VIEW0[3], north = opts.poles ? 0 : Math.min(cut, BASE[3] * 0.173); // (opts.poles: both ends matter as much)
      VIEW0[1] = BASE[1] + north + (cut - north) / 2;
    } else { VIEW0[1] = BASE[1]; VIEW0[3] = BASE[3]; }
    outMax = VIEW0[3] < BASE[3] ? BASE[3] / VIEW0[3] : 1;
    view = [...VIEW0];
    if (near) {
      const tall = near[2] * (VIEW0[3] / VIEW0[2]);
      view = [near[0], near[1] + (near[3] - tall) / 2, near[2], tall];
      clamp();
    }
    apply();
  }
  const refitSoon = () => { if (!fitting) fitting = requestAnimationFrame(refit); };
  const fitWatch = new ResizeObserver(() => { if (fillOn) refitSoon(); });
  el.addEventListener('ws:fill', (e) => {
    fillOn = !!e.detail;
    if (fillOn) fitWatch.observe(el); else fitWatch.disconnect();
    refitSoon();
  });

  let sized = 0; // the enlargement the dots and lines were last sized for
  function apply() {
    svgEl.setAttribute('viewBox', view.map((v) => v.toFixed(view[2] < 100 ? 4 : 1)).join(' '));
    const k = VIEW0[2] / view[2];
    if (sized !== k) {
      sized = k;
      svgEl.style.setProperty('--k', k.toFixed(3));
      svgEl.querySelectorAll('.mk').forEach((c) => c.setAttribute('r', String(Math.max(2.2, dot / Math.sqrt(k)))));
    }
    placeRing();
    placeScale();
    detail?.view(k, view);
    o.onView?.(k);
    syncUrl();
  }
  // The view in the address of the page (opts.urlView): ?v=latitude,longitude,zoom, there only while the map
  // is not at its first view, so that a link can show a place. It is written a moment after the movement stops.
  let urlTimer = 0;
  function writeUrl() {
    clearTimeout(urlTimer);
    if (!opts.urlView || wrap || globe || !el.isConnected) return;
    const k = VIEW0[2] / view[2];
    if (k < 1.05) { setQuery({ v: '' }); return; }
    const [lon, lat] = unproject(((view[0] + view[2] / 2) % W + W) % W, view[1] + view[3] / 2, W, H);
    const fine = k > 100 ? 4 : 2;
    setQuery({ v: `${lat.toFixed(fine)},${lon.toFixed(fine)},${k.toFixed(1)}` });
  }
  function syncUrl() {
    if (!opts.urlView || wrap) return;
    clearTimeout(urlTimer);
    urlTimer = setTimeout(writeUrl, 400);
  }
  /** The view the address asks for, or null. */
  function viewOfUrl() {
    const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/.exec(new URLSearchParams(location.search).get('v') || '');
    if (!m) return null;
    const lat = Number(m[1]), lon = Number(m[2]), k = Number(m[3]);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || k < 1.05 || k > deepest) return null;
    const [cx, cy] = project(lon, lat, W, H);
    const w = VIEW0[2] / k, hh = VIEW0[3] / k;
    return [cx - w / 2, cy - hh / 2, w, hh];
  }
  /** Is this map point on screen (including the margins around the view box)? */
  function sees([x, y]) {
    const r = svgEl.getBoundingClientRect();
    const scale = r.width && r.height ? Math.max(view[2] / r.width, view[3] / r.height) : 0;
    const ox = scale ? (r.width * scale - view[2]) / 2 : 0, oy = scale ? (r.height * scale - view[3]) / 2 : 0;
    const mx = view[2] * 0.02;
    return x >= view[0] - ox + mx && x <= view[0] + view[2] + ox - mx && y >= view[1] - oy + mx && y <= view[1] + view[3] + oy - mx;
  }
  // the view never leaves the map: no empty space beyond its edges at any zoom
  // In full screen the first view is cut (the poles give way) but the whole world can still be reached by zooming out:
  // the limits are those of the whole map, and a view wider or taller than it stays in the middle.
  function clamp() {
    view[2] = Math.min(VIEW0[2] * outMax, Math.max(VIEW0[2] / deepest, view[2]));
    view[3] = view[2] * (VIEW0[3] / VIEW0[2]);
    view[0] = view[2] >= BASE[2] ? BASE[0] + (BASE[2] - view[2]) / 2 : Math.min(BASE[0] + BASE[2] - view[2], Math.max(BASE[0], view[0]));
    view[1] = view[3] >= BASE[3] ? BASE[1] + (BASE[3] - view[3]) / 2 : Math.min(BASE[1] + BASE[3] - view[3], Math.max(BASE[1], view[1]));
  }
  // smooth transitions for buttons, keys and zoomTo (wheel and drag stay immediate)
  let anim = 0;
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function animateTo(target, ms = 320) {
    cancelAnimationFrame(anim);
    if (reduced) { view = target; apply(); return; }
    const from = [...view], t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms), e = 1 - (1 - t) ** 3;
      view = from.map((v, i) => v + (target[i] - v) * e);
      apply();
      if (t < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  function zoomBy(f, cx, cy, smooth = false) {
    const px = cx ?? view[0] + view[2] / 2, py = cy ?? view[1] + view[3] / 2;
    // the zoom stops at its limits, so the point under the pointer stays where it is
    const nw = Math.min(VIEW0[2] * outMax, Math.max(VIEW0[2] / deepest, view[2] * f));
    const nh = nw * (VIEW0[3] / VIEW0[2]);
    const prev = view;
    view = [px - (px - view[0]) * (nw / view[2]), py - (py - view[1]) * (nh / view[3]), nw, nh];
    clamp();
    if (smooth) { const target = view; view = prev; animateTo(target); } else apply();
  }
  function toSvg(clientX, clientY) {
    const r = svgEl.getBoundingClientRect();
    const scale = Math.max(view[2] / r.width, view[3] / r.height);
    const ox = (r.width * scale - view[2]) / 2, oy = (r.height * scale - view[3]) / 2;
    return [view[0] + (clientX - r.left) * scale - ox, view[1] + (clientY - r.top) * scale - oy, scale];
  }
  function reset() { if (globe) globe.reset(); else animateTo([...VIEW0]); }
  function zoomTo(b, instant = false, pad = 0.15) {
    if (globe) { globe.zoomTo(b); return; }
    let w = (b[2] - b[0]) * (1 + pad * 2), hh = (b[3] - b[1]) * (1 + pad * 2);
    const ratio = VIEW0[2] / VIEW0[3];
    if (w / hh < ratio) w = hh * ratio; else hh = w / ratio;
    const prev = view;
    // a frame wider than the world shows the whole world
    view = w >= VIEW0[2] ? [...VIEW0] : [(b[0] + b[2]) / 2 - w / 2, (b[1] + b[3]) / 2 - hh / 2, w, hh];
    clamp();
    const target = view;
    if (instant) apply(); else { view = prev; animateTo(target, 450); }
  }

  // Pointer interactions: drag to pan, pinch to zoom, click/tap to select
  const pointers = new Map();
  let dragged = false, start = null, pinch0 = null, downId = null;
  svgEl.addEventListener('pointerdown', (e) => {
    downId = e.target?.dataset?.id || null; // read before the capture retargets later events
    svgEl.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    dragged = false;
    start = { x: e.clientX, y: e.clientY, view: [...view] };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch0 = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), view: [...view], c: toSvg((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) };
    }
  });
  svgEl.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) {
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 2 && pinch0) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        view = [...pinch0.view];
        zoomBy(pinch0.d / Math.max(1, d), pinch0.c[0], pinch0.c[1]);
        dragged = true;
        return;
      }
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      // a press that hardly moves is a click: what is said of the place stays as it is
      if (!dragged && Math.abs(dx) + Math.abs(dy) <= 4) return;
      if (!dragged) { dragged = true; clearHover(); }
      {
        const [, , scale] = toSvg(e.clientX, e.clientY);
        view = [start.view[0] - dx * scale, start.view[1] - dy * scale, start.view[2], start.view[3]];
        clamp(); apply();
        return;
      }
    }
    if (scale && e.pointerType !== 'touch') { const [x, y] = toSvg(e.clientX, e.clientY); showCoords(x, y); }
    const id = e.target?.dataset?.id;
    if (o.probe || (id && o.tip)) {
      const content = o.probe ? probeAt(e, id) : o.tip(id);
      if (content) showTip(content, e.clientX, e.clientY); else hideTip();
      for (const p of (id && paths.get(id)) || []) p.classList.add('hover');
      if (hoverId && hoverId !== id) for (const p of paths.get(hoverId) || []) p.classList.remove('hover');
      hoverId = id;
    } else clearHover();
  });
  let hoverId = null;
  function probeAt(e, id) { const [x, y, scale] = toSvg(e.clientX, e.clientY); return o.probe(x, y, id || null, scale); }
  function clearHover() { hideTip(); o.onLeave?.(); if (hoverId) for (const p of paths.get(hoverId) || []) p.classList.remove('hover'); hoverId = null; }
  svgEl.addEventListener('pointerleave', () => { clearHover(); scale?.coords.clear(); });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch0 = null;
    if (dragged || e.type !== 'pointerup') return;
    if (here?.on) { hideTip(); const [x, y] = toSvg(e.clientX, e.clientY); here.at(x, y); return; }
    if (o.onPoint) { const [x, y, scale] = toSvg(e.clientX, e.clientY); o.onPoint(x, y, downId, scale, e.pointerType); }
    if (downId && o.onSelect) o.onSelect(downId);
    // a tap has no hover: show the tooltip after the browser reports the finger leaving
    if (o.probe && e.pointerType === 'touch') { const at = { clientX: e.clientX, clientY: e.clientY }, id = downId; setTimeout(() => { const c = probeAt(at, id); if (c) showTip(c, at.clientX, at.clientY); }, 30); }
  };
  svgEl.addEventListener('pointerup', end);
  svgEl.addEventListener('pointercancel', end);
  svgEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [x, y] = toSvg(e.clientX, e.clientY);
    zoomBy(e.deltaY > 0 ? 1.18 : 1 / 1.18, x, y);
  }, { passive: false });
  el.addEventListener('keydown', (e) => {
    const step = view[2] * 0.12;
    if (globe) {
      const turn = { ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
      if (turn) globe.turnBy(...turn);
      else if (e.key === '+' || e.key === '=') globe.zoomBy(1.4);
      else if (e.key === '-' || e.key === '_') globe.zoomBy(1 / 1.4);
      else if (e.key === '0') reset();
      else return;
      e.preventDefault();
      return;
    }
    if (e.key === '+' || e.key === '=') zoomBy(1 / 1.4, undefined, undefined, true);
    else if (e.key === '-' || e.key === '_') zoomBy(1.4, undefined, undefined, true);
    else if (e.key === 'ArrowLeft') { view[0] -= step; clamp(); apply(); }
    else if (e.key === 'ArrowRight') { view[0] += step; clamp(); apply(); }
    else if (e.key === 'ArrowUp') { view[1] -= step; clamp(); apply(); }
    else if (e.key === 'ArrowDown') { view[1] += step; clamp(); apply(); }
    else if (e.key === '0') reset();
    else return;
    e.preventDefault();
  });

  /** The country under a map point (also off screen), or null. */
  function countryAt(x, y) {
    const pt = svgEl.createSVGPoint();
    pt.x = x * R; pt.y = y * R;
    const bent = el.classList.contains('map-bent'); // countries resized by a figure: not where their boxes are
    for (const [id, els] of paths) {
      const s = md.shapes[id];
      if (bent) { if (els[els.length - 1].isPointInFill?.(pt)) return id; continue; }
      if (!s || x < s.b[0] || x > s.b[2] || y < s.b[1] || y > s.b[3]) continue;
      const p = els.find((n) => n.tagName === 'path');
      if (p?.isPointInFill?.(pt)) return id;
    }
    return null;
  }

  // the globe answers the pointer with points of this map
  const hit = {
    probe(x, y, scale, cx, cy) {
      showCoords(x, y);
      const id = countryAt(x, y);
      const content = o.probe ? o.probe(x, y, id, scale) : id && o.tip ? o.tip(id) : null;
      if (content) showTip(content, cx, cy); else hideTip();
    },
    point(x, y, scale, pointerType, cx, cy) {
      if (here?.on) { hideTip(); const r = el.getBoundingClientRect(); here.at(x, y, { side: (cx - r.left) / r.width }); return; }
      const id = countryAt(x, y);
      o.onPoint?.(x, y, id, scale, pointerType);
      if (id && o.onSelect) o.onSelect(id);
      if (o.probe && pointerType === 'touch') { const c = o.probe(x, y, id, scale); if (c) showTip(c, cx, cy); }
    },
    leave() { hideTip(); o.onLeave?.(); scale?.coords.clear(); },
  };
  function asGlobe(on) {
    if (!opts.globe || !!globe === on) return;
    setQuery(on ? { view: 'globe', v: '' } : { view: '' }); // the globe keeps no place in the address
    for (const b of viewSwitch.children) b.setAttribute('aria-pressed', String((b.dataset.v === 'globe') === on));
    if (on) {
      clearHover();
      // the globe faces the part of the world the flat map showed
      const zoomed = view[2] < VIEW0[2] * 0.95;
      const [lon, lat] = unproject((view[0] + view[2] / 2) % W, view[1] + view[3] / 2, W, H);
      globe = globeView(el, svgEl, { hit, deepest: opts.deepGlobe, start: here?.place ? [here.place[0], Math.max(-60, Math.min(60, here.place[1]))] : [zoomed ? lon : opts.facing?.[0] ?? 10, zoomed ? Math.max(-60, Math.min(60, lat)) : opts.facing?.[1] ?? 15], onFocus: (f) => { o.onView?.(VIEW0[2] / view[2]); detail?.focus(f); }, onScale: (km) => scale?.set(km) });
      if (zoomed) globe.zoomBy(Math.min(6, VIEW0[2] / view[2] / 2));
    } else {
      globe.destroy();
      globe = null;
      hideTip();
      syncUrl();
      o.onView?.(VIEW0[2] / view[2]); // back to the part the flat map shows
      if (fillOn) refitSoon();
    }
    detail?.globe(on, VIEW0[2] / view[2], view);
    if (!on) placeScale();
    o.onGlobe?.(on);
  }
  // an older version kept the choice for every map; it is now in the address of the page only
  try { localStorage.removeItem('ws-globe'); } catch { /* private mode */ }
  if (opts.globe && new URLSearchParams(location.search).get('view') === 'globe') requestAnimationFrame(() => { if (el.isConnected) asGlobe(true); });

  if (opts.urlView && !wrap) { const asked = viewOfUrl(); if (asked) { view = asked; clamp(); } }
  apply();
  // a new map shows its colours at once: the fade between colours is for changes only
  el.classList.add('map-fresh');
  paint();
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('map-fresh')));
  const api = {
    el,
    update(next) { o = { ...o, ...next }; paint(); },
    zoomTo,
    reset,
    /** Other shapes of the countries (path[data-id]), coloured and answering like the first; and their end. */
    adopt(els) { for (const p of els) { if (!paths.has(p.dataset.id)) paths.set(p.dataset.id, []); paths.get(p.dataset.id).push(p); } paint(); },
    drop(els) { const gone = new Set(els); for (const [id, list] of paths) paths.set(id, list.filter((p) => !gone.has(p))); },
    centerOf,
    sees,
    countryAt,
    /** Is the map shown as a globe; turns the globe to a place. */
    isGlobe: () => !!globe,
    globeLayers: () => globe?.snapshot() || [],
    showGlobe: (on) => asGlobe(!!on),
    turnTo: (lon, lat) => globe?.turnTo(lon, lat),
    /** The point the globe faces, or null on the flat map. */
    facing: () => globe?.center() || null,
    sphere: () => globe?.sphere() || null,
    /** The canvases of what moves over this map (src/js/moving/stage.js), drawn into its saved picture too. */
    stages: [],
    locate(id) { located = id; placeRing(); },
    /** The part of the flat map in view ([x, y, width, height]), and the same part shown on this map: two maps side by side move together. */
    getView: () => [...view],
    setView(v) { if (globe) return; view = [...v]; clamp(); apply(); },
    bboxOf(ids) {
      const bs = ids.map((id) => md.shapes[id]).filter(Boolean).map((shape) => (shape.b[2] - shape.b[0] > md.width / 4 ? mainland(shape) : shape.b));
      if (!bs.length) return null;
      return [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))];
    },
  };
  // a map can hand its picture over as a PNG (opts.exportable)
  if (opts.exportable) addExportButton(api, null, opts.exportPath);
  return api;
}

/** The box of a country's largest land and what lies near it: without French Guiana, or the islands across the date line. */
function mainland({ d }) {
  const md = mapData();
  const lands = d.split('M').filter(Boolean).map((ring) => {
    const n = ring.match(/-?\d+(?:\.\d+)?/g).map(Number);
    let [x, y] = n;
    const b = [x, y, x, y];
    for (let i = 2; i + 1 < n.length; i += 2) { x += n[i]; y += n[i + 1]; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
    return b.map((v) => v / md.res);
  }).sort((p, q) => (q[2] - q[0]) * (q[3] - q[1]) - (p[2] - p[0]) * (p[3] - p[1]));
  const [main] = lands, near = md.width / 20;
  return lands.filter((b) => b[0] < main[2] + near && b[2] > main[0] - near && b[1] < main[3] + near && b[3] > main[1] - near)
    .reduce((all, b) => [Math.min(all[0], b[0]), Math.min(all[1], b[1]), Math.max(all[2], b[2]), Math.max(all[3], b[3])]);
}

/**
 * Puts the switch between flat map, globe and 3D where it belongs: in the corner of the map, across from the other
 * buttons; on a phone, where it would cover too much of the map, beside the title of the page.
 */
export function placeViews(viewSwitch, box) {
  const phone = matchMedia('(max-width: 640px)');
  const place = () => {
    if (!box.isConnected && viewSwitch.isConnected) { phone.removeEventListener('change', place); return; }
    const bar = phone.matches && !EMBED ? box.closest('.mx')?.querySelector('.mx-bar') : null;
    (bar || box).append(viewSwitch);
  };
  phone.addEventListener('change', place);
  queueMicrotask(place); // once the page has built its title and its map
}

function graticulePath(W, H) {
  let d = '';
  const line = (pts) => { d += 'M' + pts.map((p) => p.map((v) => v.toFixed(0)).join(' ')).join('L'); };
  for (let lon = -150; lon <= 150; lon += 30) { const pts = []; for (let lat = -85; lat <= 85; lat += 5) pts.push(project(lon, lat, W, H)); line(pts); }
  for (let lat = -60; lat <= 60; lat += 30) { const pts = []; for (let lon = -180; lon <= 180; lon += 10) pts.push(project(lon, lat, W, H)); line(pts); }
  return d;
}

function spherePath(W, H) {
  const pts = [];
  for (let lat = -90; lat <= 90; lat += 5) pts.push(project(180, lat, W, H));
  for (let lat = 90; lat >= -90; lat -= 5) pts.push(project(-180, lat, W, H));
  return 'M' + pts.map((p) => p.map((v) => v.toFixed(0)).join(' ')).join('L') + 'Z';
}

/** Default tooltip: flag, name and a value line. */
export function mapTip(id, line) {
  const e = DB.byId[id];
  return h('div', h('div.tt-title', { html: `${flagHTML(id)}<span>${esc(e?.name || id)}</span>` }), line ? h('div.tt-row', line) : null);
}

// ── Colour scales ─────────────────────────────────────────────────────────

/** Indicators with a broadly agreed better direction ('high' or 'low'); everything else is neutral. */
export const GOOD = Object.fromEntries([
  ...['gdp_pc', 'gdp_pc_ppp', 'gni_pc_ppp', 'hh_cons_pc', 'bottom20_share', 'min_wage_ppp', 'min_wage_usd', 'median_earn_ppp', 'median_earn_usd', 'mean_earn_ppp', 'emp_ratio', 'maternity_days', 'paternity_days',
    'literacy', 'youth_literacy', 'primary_completion', 'enrol_secondary', 'enrol_tertiary', 'life_exp', 'life_exp_f', 'life_exp_m', 'physicians', 'nurses', 'hospital_beds', 'uhc', 'births_attended', 'hiv_treatment', 'tb_success', 'measles_vax', 'hdi',
    'wgi_va', 'wgi_ge', 'wgi_rl', 'wgi_cc', 'electricity_access', 'clean_cooking', 'water_basic', 'water_safe', 'sanitation_basic', 'sanitation_safe', 'lpi', 'internet', 'broadband', 'digital_payments', 'account',
    'renewable_share', 'renewables_elec', 'low_carbon_elec', 'forest', 'protected_areas', 'women_parliament', 'ookla_fixed_down', 'ookla_mobile_down', 'epi', 'epi_health', 'epi_ecosystem', 'epi_climate'].map((k) => [k, 'high']),
  ...['poverty', 'gini', 'top10_share', 'unemployment', 'youth_unemp', 'vuln_emp', 'infant_mort', 'under5_mort', 'maternal_mort', 'neonatal_mort', 'teen_births', 'stunting', 'wasting', 'child_overweight', 'undernourishment', 'alcohol', 'air_deaths', 'wash_deaths', 'anaemia', 'health_oop_share', 'smoking', 'ncd_mort', 'suicide', 'homicide', 'road_deaths',
    'co2_pc', 'ghg_pc', 'pm25', 'water_stress', 'pupil_teacher', 'ookla_fixed_latency', 'ookla_mobile_latency'].map((k) => [k, 'low']),
]);
