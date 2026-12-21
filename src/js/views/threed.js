// The 3D maps, drawn on the 3D globe of ../gl3d.js: the geoid, and the third view (?view=3d) of
// elevation and population density here; those of earthquakes, hazard and satellites, and the Moon,
// Mars and the stars, in space3d.js.  ?x= exaggeration  ?mode=dry (relief without water)  ?y=2010
import { DB } from '../data.js';
import { h, clear, segmented, hideTip } from '../ui.js';
import { setQuery } from '../router.js';
import { number, compact } from '../format.js';
import { pictureURL } from '../maplayers.js';
import { scene3d } from '../gl3d.js';
import { quakes, shaking, satellites, planet, stars } from './space3d.js';
import { saturn } from './saturn.js';
import { hex, ramp, bar, slider, within, loadGrid, nodeAt, place, frame, failed, reader, nodesOfPicture, NODES, drape, small } from './threekit.js';
import { tr } from '../i18n.js';

// ── The geoid ──
const GEOID = [[-107, '#1a1f6e'], [-70, '#2653b8'], [-40, '#2f8fd6'], [-15, '#58c7c0'], [0, '#9bd88b'], [20, '#e6e66a'], [45, '#f6a93b'], [65, '#e4602f'], [85, '#a8182b']];
function geoid(page, route, m) {
  let times = within(route.query.x, 0, 16000, 10000), scene = null, grid = null, gone = false;
  const { box, state } = frame(page, m, [slider(tr('Heights exaggerated'), { min: 0, max: 16000, step: 500, value: times }, (v) => (v ? tr('{a} times', { a: number(v) }) : tr('Not at all: a ball')),
    (v) => { times = v; scene?.scale(times / 6371000); }, (v) => setQuery({ x: v === 10000 ? '' : v }))], bar(GEOID, [-100, -50, 0, 50, 85], tr('metres from the ellipsoid'), [tr('feet from the ellipsoid'), 3.28084]));
  scene = scene3d(box, { start: [75, 15], ...reader(() => scene, (at) => {
    if (!grid) return null;
    const v = nodeAt(grid, grid.heights, at.lat, at.lon);
    return { title: v < 0 ? tr('{m} m below the ellipsoid', { m: number(Math.abs(v), 1) }) : tr('{m} m above the ellipsoid', { m: number(Math.abs(v), 1) }), lines: [place(at.lat, at.lon)] };
  }) });
  if (!scene) { state.textContent = ''; return () => {}; }
  loadGrid('geoid').then((g) => {
    if (gone) return;
    grid = g;
    const colour = ramp(GEOID), colours = new Uint8Array(g.w * g.h * 3);
    g.heights.forEach((v, i) => colours.set(colour(v), i * 3));
    scene.surface(g, g.heights, colours);
    scene.scale(times / 6371000);
    state.textContent = '';
  }).catch(failed(state));
  return () => { gone = true; hideTip(); scene.destroy(); };
}

/** A picture of the whole ball with the colour of every node of a grid of heights. */
function skinOf(g, colour) {
  const c = document.createElement('canvas');
  c.width = g.w; c.height = g.h - 1;
  const x = c.getContext('2d'), out = x.createImageData(c.width, c.height), colourAt = new Map();
  for (let i = 0; i < c.width * c.height; i++) {
    const v = Math.round(g.heights[i] / 20) * 20; // a colour for every 20 m
    let rgb = colourAt.get(v);
    if (!rgb) colourAt.set(v, (rgb = colour(v)));
    out.data.set(rgb, i * 4);
    out.data[i * 4 + 3] = 255;
  }
  x.putImageData(out, 0, 0);
  return c;
}

// ── Relief ──
const LAND = [[0, '#4d6b4f'], [200, '#66804f'], [700, '#8f8f5a'], [1500, '#a88a5c'], [3000, '#b9a78c'], [5000, '#efeae2']];
const WATER = [[-8000, '#081427'], [-6000, '#0d1d36'], [-3500, '#14304f'], [-1500, '#1d426c'], [-200, '#2d5d8e'], [0, '#3f7db0']];
const DRY = [[-9000, '#24132f'], [-6000, '#3b2b45'], [-4500, '#5a4550'], [-3000, '#7a6152'], [-1500, '#9a8260'], [-200, '#c2ad80'], [0, '#cdbd8c']];
function relief(page, route, m) {
  let times = within(route.query.x, 1, 60, 25), dry = route.query.mode === 'dry', scene = null, grid = null, gone = false;
  const legend = h('div.map-legend');
  const drawLegend = () => {
    const stops = [...(dry ? DRY : WATER).slice(0, -1), [-1, (dry ? DRY : WATER).at(-1)[1]], ...LAND];
    clear(legend);
    legend.append(...bar(stops, [-8000, -4000, 0, 2000, 5000], dry ? tr('metres from sea level') : tr('metres: depth of the sea, height of the land'), [dry ? tr('feet from sea level') : tr('feet: depth of the sea, height of the land'), 3.28084]).childNodes);
  };
  const choose = segmented([['sea', tr('With oceans')], ['dry', tr('Water removed')]], dry ? 'dry' : 'sea', (v) => { dry = v === 'dry'; setQuery({ mode: dry ? 'dry' : '' }); drawLegend(); build(); }, tr('The sea'));
  const { box, state } = frame(page, m, [choose, slider(tr('Heights exaggerated'), { min: 1, max: 60, step: 1, value: times }, (v) => (v === 1 ? tr('True to scale') : tr('{a} times', { a: v })),
    (v) => { times = v; scene?.scale(times / 6371000); }, (v) => setQuery({ x: v === 25 ? '' : v }))], legend);
  drawLegend();
  scene = scene3d(box, { start: [-30, 5], ...reader(() => scene, (at) => {
    if (!grid) return null;
    const v = nodeAt(grid, grid.heights, at.lat, at.lon);
    return { title: v < 0 ? tr('About {a} m below sea level', { a: number(Math.round(-v / 10) * 10) }) : tr('About {a} m above sea level', { a: number(Math.round(v / 10) * 10) }), lines: [place(at.lat, at.lon)] };
  }) });
  if (!scene) { state.textContent = ''; return () => {}; }
  // the surface takes every `step`-th node of the grid (a tenth of a degree); the colours are laid
  // over it as a picture with every node
  let fine = null;
  function build() {
    if (!grid) return;
    const land = ramp(LAND), sea = ramp(dry ? DRY : WATER), colours = new Uint8Array(grid.w * grid.h * 3);
    const heights = new Float32Array(grid.heights.length);
    grid.heights.forEach((v, i) => { heights[i] = dry ? v : Math.max(0, v); colours.set(v < 0 ? sea(v) : land(v), i * 3); });
    scene.surface(grid, heights, colours);
    scene.picture(skinOf(fine, (v) => (v < 0 ? sea(v) : land(v))));
    scene.scale(times / 6371000);
  }
  loadGrid('relief').then((g) => {
    if (gone) return;
    fine = g;
    // a surface of every second node on a large screen, every fifth on a small one
    const step = small() ? 5 : 2, w = g.w / step, hh = (g.h - 1) / step + 1, taken = new Float32Array(w * hh);
    for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) taken[j * w + i] = g.heights[j * step * g.w + i * step];
    grid = { w, h: hh, heights: taken };
    build();
    state.textContent = '';
  }).catch(failed(state));
  return () => { gone = true; hideTip(); scene.destroy(); };
}

// ── Population in 3D ──
const CROWD = 2000; // people per km² and up: the tallest
function people(page, route, m) {
  const R = DB.extras.layers.rasters.popdensity;
  const years = R.frames.length ? R.frames : [''];
  let year = years.includes(route.query.y) ? route.query.y : years[years.length - 1];
  let times = within(route.query.x, 0, 30, 14), scene = null, values = null, gone = false, asked = 0;
  const select = h('select.select', { 'aria-label': tr('Year'), onchange: () => { year = select.value; setQuery({ y: year === years.at(-1) ? '' : year }); read(); } },
    years.map((y, i) => h('option', { value: y, selected: y === year }, R.labels?.[i] || y)));
  const key = bar(R.values.filter((_, i) => i % 2 === 0).map((v, i) => [i, R.colors[i * 2]]), [], tr('fewer to more people per km²'));
  const { box, state } = frame(page, m, [select, slider(tr('Height'), { min: 0, max: 30, step: 1, value: times }, (v) => (v ? `${v}` : tr('Flat')),
    (v) => { times = v; scene?.scale(times / 100); }, (v) => setQuery({ x: v === 14 ? '' : v }))], key);
  scene = scene3d(box, { start: [85, 20], ...reader(() => scene, (at) => {
    if (!values) return null;
    const v = nodeAt(NODES, values, at.lat, at.lon);
    return { title: Number.isNaN(v) ? tr('No data here') : v < 1 ? tr('Under 1 person per km²') : tr('About {a} people per km²', { a: compact(v, 2) }), lines: [place(at.lat, at.lon)] };
  }) });
  if (!scene) { state.textContent = ''; return () => {}; }
  /** The picture of the year, averaged over the nodes. */
  function read() {
    const n = ++asked;
    state.textContent = tr('Loading the data…');
    Promise.all([nodesOfPicture(R, pictureURL('popdensity', year)), drape(R, pictureURL('popdensity', year))]).then(([averaged, skin]) => {
      if (gone || n !== asked) return;
      values = averaged;
      const heights = new Float32Array(values.length), colours = new Uint8Array(values.length * 3), rgb = R.colors.map(hex);
      values.forEach((v, i) => {
        if (Number.isNaN(v)) { colours.set([20, 30, 48], i * 3); return; }
        heights[i] = Math.sqrt(Math.min(v, CROWD) / CROWD);
        let l = 0;
        while (l < R.values.length - 1 && R.values[l] < v) l++;
        colours.set(rgb[l], i * 3);
      });
      scene.surface(NODES, heights, colours);
      scene.picture(skin); // the colours at the picture's own detail
      scene.scale(times / 100);
      state.textContent = '';
    }).catch(() => { if (!gone && n === asked) failed(state)(); });
  }
  read();
  return () => { gone = true; hideTip(); scene.destroy(); };
}

export function threeMap(page, route, m) {
  return ({ geoid, relief, people, quakes, hazard: shaking, satellites, moon: planet, mars: planet, mercury: planet, venus: planet, saturn, stars3d: stars })[m.scene || m.id](page, route, m);
}
