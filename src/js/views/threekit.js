// What the 3D maps share: colour ramps, the legend and the sliders, the page around the globe, the
// height grids and the pictures of the world map read back onto the nodes of a grid.
import { imperial } from '../units.js';
import { mapData } from '../data.js';
import { h, clear, showTip, hideTip } from '../ui.js';
import { number } from '../format.js';
import { loadLayer, assetURL } from '../maplayers.js';
import { unproject, project } from '../map.js';
import { levelReader } from './countrystats.js';
import { metaLine, layerTip } from './layermap.js';
import { addSceneExport } from '../sceneexport.js';
import { tr } from '../i18n.js';

export const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
/** A colour ramp [[value, '#rrggbb']] → value → [r, g, b]. */
export function ramp(stops) {
  const s = stops.map(([v, c]) => [v, hex(c)]);
  return (v) => {
    if (v <= s[0][0]) return s[0][1];
    for (let i = 1; i < s.length; i++) {
      if (v > s[i][0]) continue;
      const [a, ca] = s[i - 1], [b, cb] = s[i], f = (v - a) / (b - a);
      return [0, 1, 2].map((k) => Math.round(ca[k] + (cb[k] - ca[k]) * f));
    }
    return s[s.length - 1][1];
  };
}
/** The bar of a continuous legend, with ticks at the values given. */
/** `other` is [label, factor] for a visitor who reads distances in imperial: the ticks stay where they are, renumbered. */
export function bar(stops, ticks, unit, other) {
  const changed = other && imperial('dist') ? other : null;
  // two figures are as exact as the tick they come from
  const read = (v) => (changed && v ? Number((v * changed[1]).toPrecision(2)) : v);
  if (changed) unit = changed[0];
  const lo = stops[0][0], span = stops[stops.length - 1][0] - lo;
  const gradient = `linear-gradient(90deg, ${stops.map(([v, c]) => `${c} ${(((v - lo) / span) * 100).toFixed(1)}%`).join(', ')})`;
  return h('div.map-legend', h('div.mv-legend', h('div.mv-bar-wrap', h('div.mv-bar', { style: { background: gradient } }),
    h('div.mv-ticks', ticks.map((v) => h('span', { style: { left: `${((v - lo) / span) * 100}%` } }, number(read(v)))))), h('span.mv-unit', unit)));
}
/** A labelled slider of the row of choices: on(value) while it moves, done(value) when let go. */
export function slider(label, { min, max, step, value }, format, on, done) {
  const out = h('output', format(value));
  const input = h('input.mv-range', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value), 'aria-label': label,
    oninput: () => { out.textContent = format(Number(input.value)); on(Number(input.value)); }, onchange: () => done?.(Number(input.value)) });
  return h('label.td-slider', h('span.ml-label', label), input, out);
}
export const within = (v, lo, hi, other) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : other);

/** Heights of a grid of scripts/python/build_grids.py or build_planets.py: { w, h, heights }. */
export function loadGrid(name, index = 'grids') {
  return loadLayer(index).then((all) => new Promise((ok, fail) => {
    const g = all[name], img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = g.w; c.height = g.h;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, g.w, g.h).data, heights = new Float32Array(g.w * g.h);
      for (let i = 0; i < heights.length; i++) heights[i] = (d[i * 4] * 256 + d[i * 4 + 1] - 32768) * g.scale;
      ok({ ...g, heights });
    };
    img.onerror = () => fail(new Error(name));
    img.src = assetURL(`grid-${name}.webp`);
  }));
}
/** The value of a node grid at a place (nearest node). */
export const nodeAt = (g, values, lat, lon) => values[Math.round(((90 - lat) / 180) * (g.h - 1)) * g.w + (((Math.round(((lon + 180) / 360) * g.w) % g.w) + g.w) % g.w)];
export const place = (lat, lon) => `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`;

/** The page of a 3D map: description, choices, the globe, its legend and source. */
export function frame(page, m, controls, legend) {
  const box = h('div.map-wrap.map-3d');
  const state = h('p.ml-state', { role: 'status' }, tr('Loading the data…'));
  const row = h('div.ml-controls', controls);
  page.append(h('p.ml-desc', m.desc), row, box, state, legend, metaLine(m));
  addSceneExport(box, page);
  return { box, state };
}
export const failed = (state) => () => { state.textContent = tr('The data could not be loaded. Check the connection and open the map again.'); };
/** Shows `describe(place)` beside the pointer. */
export function reader(sceneOf, describe) {
  return {
    onPoint: (e) => { const at = sceneOf()?.pick(e); const tip = at && describe(at); if (tip) showTip(layerTip(tip), e.clientX, e.clientY); else hideTip(); },
    onLeave: hideTip,
  };
}

/** Whether the screen is small: such a device gets a coarser surface. */
export const small = () => matchMedia('(max-width: 900px)').matches;
/** The nodes of the grids made here from a picture: every quarter of a degree, half on a small screen. */
export const NODES = small() ? { w: 720, h: 361 } : { w: 1440, h: 721 };

/** A picture of the world map (a raster R at `url`) as one of the whole ball in plain longitude
 *  and latitude, to lay over a 3D surface at the picture's own detail; `empty` where it says nothing. */
export function drape(R, url, empty = 'rgb(20, 30, 48)') {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => {
      const md = mapData(), c = document.createElement('canvas');
      c.width = 4096; c.height = 2048;
      const x = c.getContext('2d');
      x.fillStyle = empty;
      x.fillRect(0, 0, c.width, c.height);
      x.imageSmoothingEnabled = false;
      // a row of the ball at a time, taken from the row of the Mercator picture at its latitude
      for (let j = 0; j < c.height; j++) {
        const lat = 90 - ((j + 0.5) / c.height) * 180;
        if (Math.abs(lat) > 85) continue;
        const row = (project(0, lat, md.width, md.height)[1] / md.height) * R.h;
        if (row < 0 || row >= R.h) continue;
        x.drawImage(img, 0, Math.floor(row), R.w, 1, 0, j, c.width, 1);
      }
      ok(c);
    };
    img.onerror = () => fail(new Error(url));
    img.src = url;
  });
}

/** The values of a picture of the world map (a raster R at `url`), averaged over the nodes of a
 *  half-degree grid; NaN where the picture is empty. */
export function nodesOfPicture(R, url) {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => {
      const md = mapData(), c = document.createElement('canvas');
      c.width = R.w; c.height = R.h;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0);
      const data = x.getImageData(0, 0, R.w, R.h).data, level = levelReader(R);
      const sum = new Float64Array(NODES.w * NODES.h), seen = new Uint32Array(NODES.w * NODES.h);
      for (let row = 0; row < R.h; row++) {
        const lat = unproject(0, ((row + 0.5) / R.h) * md.height, md.width, md.height)[1];
        const j = Math.round(((90 - lat) / 180) * (NODES.h - 1)) * NODES.w;
        for (let col = 0; col < R.w; col++) {
          const l = level.at(data, (row * R.w + col) * 4);
          if (l == null) continue;
          const i = j + (Math.round(((col + 0.5) / R.w) * NODES.w) % NODES.w);
          sum[i] += R.values[l]; seen[i]++;
        }
      }
      ok(new Float32Array(sum.length).map((_, i) => (seen[i] ? sum[i] / seen[i] : NaN)));
    };
    img.onerror = () => fail(new Error(url));
    img.src = url;
  });
}

/** A ball of one colour, for maps whose subject lies inside or above it. */
export function plain(scene, colour) {
  const w = 180, hh = 91, colours = new Uint8Array(w * hh * 3);
  for (let i = 0; i < w * hh; i++) colours.set(colour, i * 3);
  scene.surface({ w, h: hh }, new Float32Array(w * hh), colours);
}

/** Names floating over the globe: list of { at, text }, the most important first (one that would
 *  cover an earlier one is left out); `seen(depth)` says whether a place shows at all.
 *  Returns { el, set(list), place() }. */
export function labels(sceneOf, seen = () => true) {
  const el = h('div.td-labels', { 'aria-hidden': 'true' });
  let list = [];
  function place() {
    const scene = sceneOf();
    if (!scene) return;
    const taken = [], wide = el.clientWidth;
    for (const l of list) {
      const [at, y, front] = scene.screen(l.at);
      // a name near the right edge moves in rather than being cut by it
      const x = wide ? Math.min(at, Math.max(0, wide - 26 - l.text.length * 6.6)) : at;
      const box = [x + 6, y - 9, x + 22 + l.text.length * 6.2, y + 9];
      const show = seen(front) && !taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]);
      l.node.hidden = !show;
      if (!show) continue;
      taken.push(box);
      l.node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }
  return {
    el,
    place,
    set(next) { clear(el); list = next.map((l) => ({ ...l, node: h('span.td-label', l.text) })); el.append(...list.map((l) => l.node)); place(); },
  };
}
