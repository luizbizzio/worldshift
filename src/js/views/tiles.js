// Square picture tiles (Web Mercator, 256 pixels, as NASA GIBS serves them) drawn inside the SVG
// world map: the whole world at a low level, and sharper tiles of the part on screen as it is enlarged.
import { mapData } from '../data.js';

const NS = 'http://www.w3.org/2000/svg';
const BASE = 3; // the level of the whole-world picture: 8 × 8 tiles of which about 48 are on the map

/** The part of the map on screen as [rectangle in map units, pixels across it]: of the flat map,
 *  or of the side of the globe faced (set on the map by globeview.js). */
export function onScreen(svg) {
  if (svg.dataset.focus) { const f = svg.dataset.focus.split(' ').map(Number); return [f.slice(0, 4), f[4]]; }
  return [svg.getAttribute('viewBox').split(' ').map(Number), (svg.getBoundingClientRect().width || 800) * Math.min(2, devicePixelRatio || 1)];
}

/**
 * Fills the SVG group `g` of the map whose <svg> is `svg`.
 * Returns { show(url, top, first) → Promise, preload(url, top), refresh(), clear() }, where `url(z, row, col)`
 * gives the address of a tile and `top` is the sharpest level there is.
 * With `from`, the layer only sharpens a picture the map already shows: no tiles below that level,
 * and `onSharp(true | false)` says when the picture may be hidden. `size` is the side of a tile in
 * pixels, and `over` the width of the whole world in screen pixels from which tiles are worth it.
 * The squares of level `wide` are twice as large: four in one, numbered as those of the level above.
 */
export function tileLayer(svg, g, { from = 0, size = 256, over = 0, wide = 0, onSharp } = {}) {
  const md = mapData(), W = md.width, H = md.height;
  const R = W / (2 * Math.PI);
  // how far the top of the square Web Mercator world lies above the top of the map
  const off = W / 2 - R * Math.log(Math.tan(Math.PI / 4 + (md.latN * Math.PI) / 360));
  let url = null, top = BASE, base = null, timer = 0, drawn = null; // drawn: the source of `base`
  const near = document.createElementNS(NS, 'g');
  g.appendChild(near);
  const shown = new Map(); // key → image of the sharper tiles

  /** The tiles of level z that cover a rectangle of map units: [z, row, column, x, y, size]. */
  function cells(z, [vx, vy, vw, vh]) {
    const n = 2 ** (z === wide ? z - 1 : z), s = W / n, out = [];
    const r0 = Math.max(0, Math.floor((Math.max(0, vy) + off) / s));
    const r1 = Math.min(n - 1, Math.floor((Math.min(H, vy + vh) + off - 1e-6) / s));
    const c0 = Math.floor(vx / s), c1 = Math.floor((vx + vw - 1e-6) / s);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push([z, r, ((c % n) + n) % n, c * s, r * s - off, s]);
    return out;
  }
  function image(parent, [z, r, c, x, y, s], u) {
    const im = document.createElementNS(NS, 'image');
    // a hair larger than the tile, so no seam shows between neighbours
    for (const [k, v] of [['x', x], ['y', y], ['width', s * 1.003], ['height', s * 1.003]]) im.setAttribute(k, v.toFixed(3));
    im.setAttribute('preserveAspectRatio', 'none');
    im.setAttribute('class', 'tile');
    const done = new Promise((ok) => {
      im.addEventListener('load', () => { im.classList.add('on'); ok(true); }, { once: true });
      im.addEventListener('error', () => { im.remove(); ok(false); }, { once: true });
    });
    // a source that checks its squares first (u.load) gives a local address, or '' for an empty one
    if (u.load) u.load(u(z, r, c)).then((src) => (src ? im.setAttribute('href', src) : im.dispatchEvent(new Event('error'))), () => im.dispatchEvent(new Event('error')));
    else im.setAttribute('href', u(z, r, c));
    parent.appendChild(im);
    return done;
  }
  const level0 = () => Math.min(BASE, top);

  /** Shows a layer: its whole world first, then the sharper tiles. Resolves to whether the world loaded; `first` is called when one of its squares is in. */
  function show(u, t, first) {
    url = u; top = t;
    if (from) { clear(); url = u; drawn = u; refresh(); return Promise.resolve(true); }
    // a layer still arriving is given up: only the one asked last is waited for
    for (const el of [...g.children]) if (el !== near && el !== base) el.remove();
    const next = document.createElementNS(NS, 'g');
    // over a picture already there, the new one stays unseen until it is whole, then takes its
    // place at once: the two are never mixed square by square
    if (base) next.setAttribute('opacity', '0');
    g.insertBefore(next, near);
    return Promise.all(cells(level0(), [0, 0, W, H]).map((cell) => image(next, cell, u).then((ok) => { if (ok && first && url === u) { first(); first = null; } return ok; }))).then((ok) => {
      if (url !== u) { next.remove(); return false; }
      base?.remove();
      for (const im of shown.values()) im.remove();
      shown.clear();
      next.removeAttribute('opacity');
      base = next;
      drawn = u;
      refresh();
      return ok.some(Boolean);
    });
  }
  /** Asks for the whole world of a layer ahead of time, so it shows at once later. */
  function preload(u, t) {
    for (const [z, r, c] of cells(Math.min(BASE, t), [0, 0, W, H])) { const i = new Image(); i.src = u(z, r, c); }
  }
  /** Sharper tiles for the part on screen, a moment after the map stops moving. */
  function refresh() {
    clearTimeout(timer);
    timer = setTimeout(sharpen, 150);
  }
  function sharpen() {
    if (!url || drawn !== url) return;
    const [view, px] = onScreen(svg);
    const world = (W / view[2]) * px;
    const z = from ? (world > over ? Math.max(from, Math.min(top, Math.ceil(Math.log2(world / size)))) : 0) : Math.min(top, Math.ceil(Math.log2(world / size)));
    if (z < (from || level0() + 1)) { for (const im of shown.values()) im.remove(); shown.clear(); onSharp?.(false); return; }
    const want = new Map(cells(z, view).map((cell) => [`${cell[0]}/${cell[1]}/${cell[3]}`, cell]));
    const u = url, fresh = [];
    for (const [k, cell] of want) if (!shown.has(k)) { const p = image(near, cell, u); shown.set(k, near.lastChild); fresh.push(p); }
    // tiles of another level go once the new ones are in, so the picture never goes blank
    const old = [...shown].filter(([k]) => !want.has(k));
    Promise.all(fresh).then(() => { for (const [k, im] of old) if (shown.get(k) === im) { im.remove(); shown.delete(k); } if (url === u) onSharp?.(true); });
  }
  /** Takes every square away, those still arriving too. */
  function clear() { url = null; for (const el of [...g.children]) if (el !== near) el.remove(); base = null; for (const im of shown.values()) im.remove(); shown.clear(); onSharp?.(false); }
  return { show, preload, refresh, clear };
}
