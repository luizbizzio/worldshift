// Geometry of the country summaries on the maps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inside, distanceTo, within, pixelsInside, areaStats } from '../../src/js/engine/area.js';

const square = [[10, 10], [20, 10], [20, 20], [10, 20]];
const hole = [[13, 13], [17, 13], [17, 17], [13, 17]];

test('points inside, in holes and near the outline', () => {
  assert.ok(inside(11, 11, [square, hole]));
  assert.ok(!inside(15, 15, [square, hole]), 'a hole is outside');
  assert.ok(!inside(25, 15, [square]));
  assert.equal(distanceTo(25, 15, [square]), 5);
  assert.equal(distanceTo(23, 24, [square]), 5);
});

test('points within a distance, also across the edge of the world', () => {
  const pts = [{ x: 15, y: 15 }, { x: 22, y: 15 }, { x: 40, y: 15 }, { x: 115, y: 15 }];
  const km = () => 10; // one map unit is 10 km
  assert.deepEqual(within(pts, [square], 0, km, 100).map((p) => p.x), [15, 115]);
  assert.deepEqual(within(pts, [square], 30, km, 100).map((p) => p.x), [15, 22, 115]);
});

test('pixels inside an outline and area statistics', () => {
  const px = pixelsInside([square, hole], 100, 100, 100, 100);
  assert.equal(px.length, 100 - 16);
  const s = areaStats([{ v: 10, a: 1 }, { v: 20, a: 3 }, { v: null, a: 4 }]);
  assert.equal(s.mean, 17.5);
  assert.equal(s.covered, 0.5);
  assert.equal(s.min, 10);
  assert.equal(s.share((v) => v > 15), 0.375);
});
