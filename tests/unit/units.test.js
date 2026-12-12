import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convert, imperial, saveUnitPrefs } from '../../src/js/units.js';

const shown = (v, unit, delta) => { const c = convert(v, unit, delta); return `${Math.round(c.v * 100) / 100} ${c.unit}`; };

test('imperial converts every unit of the data', () => {
  saveUnitPrefs({ sys: 'imperial' });
  assert.equal(shown(100, '°C'), '212 °F');
  assert.equal(shown(-40, '°C'), '-40 °F');
  assert.equal(shown(1, '°C', true), '1.8 °F');
  assert.equal(shown(100, 'km'), '62.14 mi');
  assert.equal(shown(100, 'm'), '328.08 ft');
  assert.equal(shown(100, 'km/h'), '62.14 mph');
  assert.equal(shown(100, 'km²'), '38.61 mi²');
  assert.equal(shown(100, 'people/km²'), '259 people/mi²');
  assert.equal(shown(100, 'kg/year'), '220.46 lb/year');
  assert.equal(shown(100, 'mm'), '100 mm');
});

test('metric changes nothing', () => {
  saveUnitPrefs({ sys: 'metric' });
  for (const u of ['°C', 'km', 'm', 'km/h', 'km²', 'kg/year']) assert.equal(convert(7, u).changed, false);
});

test('a choice for one kind wins over the system', () => {
  saveUnitPrefs({ sys: 'metric', temp: 1 });
  assert.equal(shown(20, '°C'), '68 °F');
  assert.equal(shown(20, 'km'), '20 km');
  assert.equal(imperial('speed'), false);
  saveUnitPrefs({ sys: 'imperial', dist: 0 });
  assert.equal(shown(20, 'km'), '20 km');
  assert.equal(shown(20, '°C'), '68 °F');
});
