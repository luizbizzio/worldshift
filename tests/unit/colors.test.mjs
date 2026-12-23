// The colours of the maps: no two classes of a legend look alike, whether or not the reader tells red from green.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadDB } from './helpers.mjs';

const { DB } = loadDB();
const { MAPS } = await import('../../src/js/maplayers.js');
const { SCALE_COLORS, CAT_COLORS, classScale, contrast, standOut, REST } = await import('../../src/js/engine/scale.js');

const linear = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
// how the colours look without the cones for red, and without those for green (Machado, Oliveira and Fernandes, 2009)
const SIGHT = {
  full: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};
/** A colour in OKLab, times 100: a distance of 2 is just noticeable side by side. */
function lab(hex, sight) {
  const c = linear(hex), [r, g, b] = SIGHT[sight].map((row) => Math.max(0, row.reduce((sum, m, i) => sum + m * c[i], 0)));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s].map((v) => v * 100);
}
function nearest(colors, sight) {
  let least = Infinity;
  for (let i = 0; i < colors.length; i++) for (let j = i + 1; j < colors.length; j++) {
    const a = lab(colors[i], sight), b = lab(colors[j], sight);
    least = Math.min(least, Math.hypot(...a.map((v, k) => v - b[k])));
  }
  return least;
}
/** `full`: the least distance for most readers; `reduced`: for those who see red and green alike. */
function apart(name, colors, full, reduced) {
  assert.ok(nearest(colors, 'full') >= full, `${name}: two colours are ${nearest(colors, 'full').toFixed(1)} apart`);
  for (const sight of ['protan', 'deutan']) assert.ok(nearest(colors, sight) >= reduced, `${name}, ${sight}: two colours are ${nearest(colors, sight).toFixed(1)} apart`);
}

test('the classes of the indicators and of the chosen countries can be told apart', () => {
  for (const [name, colors] of Object.entries(SCALE_COLORS)) apart(name, colors, 9, 6.5);
  apart('CAT_COLORS', CAT_COLORS, 11, 6);
});

test('the classes of the pictures of crops, land cover and water can be told apart', () => {
  const { rasters } = DB.extras.layers;
  apart('crops', rasters.crops.colors, 9, 5);
  // the crops that cover most of the land, and so lie side by side: wheat, maize, rice, soybeans and the rest
  apart('great crops', [0, 1, 2, 3, 19].map((i) => rasters.crops.colors[i]), 19, 9);
  apart('land cover', rasters.landcover.colors, 9, 5);
  apart('water stress', rasters.waterstress.colors, 14, 9);
  apart('permafrost', rasters.permafrost.colors, 14, 9);
});

test('the classes of the maps of places can be told apart', () => {
  // the colours of the geological periods are those of the International Commission on Stratigraphy, and the hours of
  // the time zones follow one another around the circle of hues
  const official = ['fossils.views.period', 'timezones'];
  let lists = 0;
  const walk = (o, name) => {
    if (!o || typeof o !== 'object') return;
    const colors = Array.isArray(o.list) ? o.list.map((c) => (Array.isArray(c) ? c : [c?.color]).find((x) => /^#[0-9a-f]{6}$/.test(x))) : [];
    if (colors.length > 1 && colors.every(Boolean) && !official.some((f) => name.startsWith(f))) { lists++; apart(name, colors, 9.5, 4.8); }
    for (const [k, v] of Object.entries(o)) walk(v, name ? `${name}.${k}` : k);
  };
  walk(MAPS, '');
  assert.ok(lists > 40, `${lists} lists of classes`);
});

test('a scale has round limits, a colour for every figure and none for a missing one', () => {
  const values = Array.from({ length: 200 }, (_, i) => 312 * 1.03 ** i);
  const s = classScale(values, { good: 'high' });
  assert.equal(s.log, true);
  assert.equal(s.stops.length, 7);
  assert.equal(s.ticks.length, 6);
  assert.ok(s.ticks.every(([x, v], i) => String(v).replace(/0+$/, '').length <= 3 && (!i || (v > s.ticks[i - 1][1] && x > s.ticks[i - 1][0]))), JSON.stringify(s.ticks));
  assert.equal(s.color(1), s.stops[0]);
  assert.equal(s.color(s.ticks[2][1]), s.stops[3], 'a limit belongs to the class above it');
  assert.equal(s.color(1e9), s.stops[6]);
  assert.equal(s.color(null), null);
  // what is good is blue, whichever way it runs
  assert.equal(classScale(values, { good: 'low' }).color(1), s.color(1e9));
});

test('a scale of gains and losses changes colour at zero, and one of few figures has no empty class', () => {
  const s = classScale([-9, -4, -2, -1, -0.5, 0, 0.4, 1, 2, 3, 5, 12], { signed: true });
  assert.ok(s.ticks.some(([, v]) => v === 0));
  assert.notEqual(s.color(-0.01), s.color(0));
  assert.deepEqual(s.ticks.map(([, v]) => -v || 0).reverse(), s.ticks.map(([, v]) => v));
  for (const few of [[1, 1, 1], [1, 2, 3], [0, 0, 0, 5], []]) {
    const t = classScale(few);
    assert.equal(t.stops.length, t.ticks.length + 1);
    assert.equal(new Set(few.map(t.color)).size, new Set(few).size);
  }
});

test('a class looked at alone shows clearly over the others, also when it is dark or grey', () => {
  const rasters = JSON.parse(fs.readFileSync(new URL('../../data/processed/extras.json', import.meta.url), 'utf8')).layers.rasters;
  for (const id of ['crops', 'landcover', 'koppen', 'waterstress']) for (const c of rasters[id].colors) assert.ok(contrast(standOut(c), REST) >= 4.5, `${id} ${c}`);
  assert.equal(standOut('#ffc93c'), '#ffc93c', 'a colour that shows is left as it is');
  for (const grey of ['#5b6676', '#ffffff', '#5a5b5d']) assert.equal(standOut(grey), '#ffd23f', 'a grey class is not taken for a border');
});
