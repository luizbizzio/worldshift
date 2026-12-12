import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imperialText } from '../../src/js/unitwords.js';

const all = () => true;
const en = (s) => imperialText(s, 'en-US', all);

test('measures inside sentences are rewritten in imperial', () => {
  assert.equal(en('within 300 km of the country'), 'within 190 mi of the country');
  assert.equal(en('1,000 km'), '620 mi');
  assert.equal(en('About 20 °C'), 'About 68 °F');
  assert.equal(en('10–20 °C'), '50–68 °F');
  assert.equal(en('90 km/h'), '56 mph');
  assert.equal(en('510 million km²'), '200 million mi²');
  assert.equal(imperialText('até 1.000 km', 'pt-BR', all), 'até 620 mi');
});

test('a change of temperature is not shifted by 32', () => {
  assert.equal(en('1.5 °C warmer'), '3 °F warmer');
});

test('other units and unchosen kinds are left alone', () => {
  for (const s of ['5 m/s', '12 µg/m³', '30 mm', '5 min', '3 m²', 'km/h', 'PM10']) assert.equal(en(s), s);
  assert.equal(imperialText('20 °C and 5 km', 'en-US', (k) => k === 'dist'), '20 °C and 3.1 mi');
});
