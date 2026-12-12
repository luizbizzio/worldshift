// The reference models behind "Inside the Earth" and "Atmosphere", checked against their
// published values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inside, earthMass, air } from '../../src/js/engine/planet.js';

const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: ${got} is not within ${tol} of ${want}`);

test('PREM: densities, pressures and the mass of the Earth', () => {
  near(inside(6371).density, 13.09, 0.01, 'density at the centre');
  near(inside(6371).pressure, 363.9, 1.5, 'pressure at the centre');
  near(inside(5149.5).pressure, 328.9, 1.5, 'pressure at the inner core boundary');
  near(inside(2891).pressure, 135.8, 1, 'pressure at the core–mantle boundary');
  near(inside(2891).gravity, 10.68, 0.05, 'gravity at the core–mantle boundary');
  near(inside(0).gravity, 9.82, 0.03, 'gravity at the surface');
  near(earthMass() / 1e24, 5.974, 0.01, 'mass of the Earth');
});

test('U.S. Standard Atmosphere 1976: temperature and pressure by height', () => {
  near(air(0).temperature, 15, 0.01, 'sea level temperature');
  near(air(0).density, 1.225, 0.001, 'sea level density');
  near(air(11).temperature, -56.4, 0.2, '11 km temperature');
  near(air(11).pressure, 22700, 30, '11 km pressure');
  near(air(50).temperature, -2.5, 0.2, '50 km temperature');
  near(air(50).pressure, 79.8, 0.5, '50 km pressure');
  near(air(86).temperature, -86.3, 0.5, '86 km temperature');
  assert.equal(air(90), null);
});
