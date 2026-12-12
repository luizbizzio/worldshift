// Positions of the sun against published values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { subsolar, sunAltitude, dayLength, darkRing } from '../../src/js/engine/sun.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} is not within ${tol} of ${b}`);

test('the sun is overhead at the right place', () => {
  // solstices and equinox of 2026 (USNO): June 21 08:24 UTC, March 20 14:46 UTC
  near(subsolar(new Date('2026-06-21T08:24:00Z')).lat, 23.436, 0.02, 'June solstice');
  near(subsolar(new Date('2026-12-21T20:50:00Z')).lat, -23.436, 0.02, 'December solstice');
  near(subsolar(new Date('2026-03-20T14:46:00Z')).lat, 0, 0.02, 'March equinox');
  // the equation of time is about +16.5 minutes on 3 November: solar noon at Greenwich near 11:43:30
  near(subsolar(new Date('2026-11-03T11:43:34Z')).lon, 0, 0.1, 'equation of time');
});

test('day length', () => {
  near(dayLength(0, 0), 12.11, 0.02, 'equator at the equinox');
  near(dayLength(51.5, 23.436), 16.64, 0.05, 'London in June');
  assert.equal(dayLength(70, 23.4), 24);
  assert.equal(dayLength(70, -23.4), 0);
});

test('the dark area has the sun at its altitude all along its edge', () => {
  for (const t of ['2026-06-21T12:00:00Z', '2026-03-20T06:00:00Z', '2026-12-21T00:00:00Z']) {
    const sun = subsolar(new Date(t));
    for (const alt of [-0.833, -6, -12, -18]) {
      for (const [lon, lat] of darkRing(sun, alt).filter((p) => Math.abs(p[1]) < 90)) near(sunAltitude(sun, lon, lat), alt, 0.01, `${t} ${lon},${lat}`);
    }
  }
});
