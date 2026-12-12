import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDB } from './helpers.mjs';
import { fmt, diff, compact, minutesToOffset, displayUnit } from '../../src/js/format.js';
import { parsePath, serializePath, quantizePath } from '../../scripts/data/flags.mjs';
import { compactNumber } from '../../scripts/build.mjs';
import { formatPhone } from '../../scripts/data/standards.mjs';

const { DB } = loadDB();
const I = DB.ind;

test('value formatting', () => {
  assert.equal(fmt(I.pop, 68720300), '68.7 million');
  assert.equal(fmt(I.pop, 1463870000), '1.46 billion');
  assert.equal(fmt(I.gdp_pc, 48985.7), '$48,986');
  assert.equal(fmt(I.gdp_pc_ppp, 63975.4), '$63,975 PPP');
  assert.equal(fmt(I.min_wage_ppp, 2460.07), '$2,460/month PPP');
  assert.equal(fmt(I.urban, 80.234), '80.2%');
  assert.equal(fmt(I.trade, 61.2), '61% of GDP');
  assert.equal(fmt(I.life_exp, 82.98), '83.0 years');
  assert.equal(fmt(I.uhc, 88), '88 / 100');
  assert.equal(fmt(I.hdi, 0.938), '0.938');
  assert.equal(fmt(I.pop, null), 'n/a', 'missing is n/a, never 0');
  assert.equal(compact(1234), '1,234');
  assert.equal(displayUnit('US = 100'), '(US = 100)');
});

test('differences', () => {
  assert.equal(diff(I.urban, 80, 92.3).text, '+12.3 pp');
  assert.equal(diff(I.pop, 100, 300).text, '3.0× higher');
  assert.equal(diff(I.pop, 300, 100).text, '3.0× lower');
  assert.equal(diff(I.gdp_pc, 100, 150).text, '+50%');
  assert.equal(diff(I.life_exp, 78.9, 84.0).text, '+5.1 years');
  assert.equal(diff(I.primary_age, 6, 6).text, 'Same');
  assert.equal(diff(I.pop, null, 3), null);
});

test('UTC offsets', () => {
  assert.equal(minutesToOffset(330), 'UTC+5:30');
  assert.equal(minutesToOffset(-210), 'UTC−3:30');
  assert.equal(minutesToOffset(0), 'UTC+0');
  assert.equal(minutesToOffset(345), 'UTC+5:45');
});

test('currency formatting examples come from CLDR and are correct', () => {
  const S = DB.standards;
  assert.equal(S.US.currencies[0].example, '$1,234.56');
  assert.equal(S.JP.currencies[0].example, '￥1,235', 'JPY has no minor unit');
  assert.equal(S.DE.currencies[0].example.replace(/\s/g, ' '), '1.234,56 €');
  assert.equal(S.CH.currencies[0].code, 'CHF');
  assert.equal(S.IN.number.example, '12,34,567.891', 'Indian digit grouping');
  assert.equal(S.FR.number.decimal, ',');
  assert.equal(S.US.number.decimal, '.');
  for (const [id, s] of Object.entries(S)) {
    for (const c of s.currencies) assert.match(c.code, /^[A-Z]{3}$/, `${id} currency code`);
  }
});

test('phone number formatting with libphonenumber rules', () => {
  const meta = { cc: '33', np: '0', npRule: null, formats: [{ pattern: '(\\d)(\\d{2})(\\d{2})(\\d{2})(\\d{2})', npRule: '$NP$FG', leading: '[1-79]', format: '$1 $2 $3 $4 $5', intl: null }] };
  assert.deepEqual(formatPhone(meta, '612345678'), { national: '06 12 34 56 78', international: '+33 6 12 34 56 78' });
  assert.equal(DB.standards.US.phone.mobile.international, '+1 201-555-0123');
});

test('SVG path quantisation keeps numbers separate and does not drift', () => {
  const d = 'M1.5.5.5.5l.4.4-.6-.6a1 1 0 01-1-1h2.25v-.75z';
  const p = parsePath(d);
  assert.deepEqual(p[0], ['M', [1.5, 0.5, 0.5, 0.5]]);
  assert.deepEqual(p[2], ['a', [1, 1, 0, 0, 1, -1, -1]], 'compact arc flags are parsed');
  assert.deepEqual(parsePath(serializePath(p, 3)), p, 'round-trip at sufficient precision');
  const long = 'm0 0' + 'l.4 .4'.repeat(500);
  let x = 0, y = 0;
  for (const [c, ps] of quantizePath(parsePath(long), 0)) if (c === 'l') for (let i = 0; i < ps.length; i += 2) { x += ps[i]; y += ps[i + 1]; }
  assert.equal(x, 200); assert.equal(y, 200);
});

test('compact number encoding', () => {
  for (const v of [0, 1, -2.5, 0.0123, 123456789, 6.87e7, 99.95, 1e-7]) {
    assert.ok(Math.abs(Number(compactNumber(v, 4)) - Number(v.toPrecision(4))) <= Math.abs(v) * 1e-9, `${v} → ${compactNumber(v, 4)}`);
  }
});
