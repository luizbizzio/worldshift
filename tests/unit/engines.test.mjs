import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDB } from './helpers.mjs';
import { val, series, valueAt, stats, percentile, searchEntities } from '../../src/js/data.js';
import { zScores, distance, twins, TWIN_GROUPS } from '../../src/js/engine/similarity.js';
import { rank, positionOf } from '../../src/js/engine/ranking.js';
import { practical, summary, haversine, purchasingPower, addressOrder, mainEmergency } from '../../src/js/engine/shift.js';
import { DISCOVERIES, evaluate } from '../../src/js/engine/discover.js';
import fs from 'node:fs';
import { makeQuestion, rng, QUESTION_TYPES, setPlaces, photoCountries } from '../../src/js/engine/quiz.js';
import { hint, askable, countryOfDay, bonusRounds } from '../../src/js/engine/countrygame.js';

const { DB } = loadDB();

test('data layer: latest values, series and stats', () => {
  const p = val('pop', 'FR');
  assert.ok(p && p.v > 6e7 && p.v < 7.5e7, 'France population plausible');
  assert.equal(val('pop', 'ZZ'), null, 'unknown country → null, never 0');
  const s = series('life_exp', 'JP');
  assert.ok(s.length > 50);
  assert.ok(s.every(([y, v]) => Number.isInteger(y) && (v === null || (v > 60 && v < 90))));
  const last = s.filter((x) => x[1] !== null).pop();
  assert.equal(valueAt('life_exp', 'JP', last[0]).v, last[1]);
  assert.equal(valueAt('life_exp', 'JP', 1800), null, 'no extrapolation');
  const st = stats('life_exp');
  assert.ok(st.min <= st.q1 && st.q1 <= st.median && st.median <= st.q3 && st.q3 <= st.max);
  assert.equal(percentile('life_exp', st.min), 0);
  assert.equal(percentile('life_exp', st.max + 1), st.n / (st.n - 1));
});

test('search finds countries by name, alias and code', () => {
  assert.equal(searchEntities('germ')[0].id, 'DE');
  assert.equal(searchEntities('USA')[0].id, 'US');
  assert.equal(searchEntities('cote d')[0].id, 'CI');
  assert.equal(searchEntities('Turkey')[0].id, 'TR', 'CLDR variant names work as aliases');
  assert.equal(searchEntities('xxxxxx').length, 0);
});

test('similarity: z-scores are standardised and distances behave like a metric', () => {
  const z = [...zScores('life_exp').values()];
  const mean = z.reduce((a, b) => a + b, 0) / z.length;
  assert.ok(Math.abs(mean) < 0.1, 'mean z ≈ 0');
  assert.ok(z.every((x) => x >= -3 && x <= 3), 'clipped to ±3');
  const groups = TWIN_GROUPS.map((g) => g.id);
  const ab = distance('FR', 'DE', groups), ba = distance('DE', 'FR', groups);
  assert.ok(Math.abs(ab.distance - ba.distance) < 0.05, 'approximately symmetric');
  assert.equal(distance('FR', 'FR', groups).distance, 0, 'a country is identical to itself');
  const r = twins('FR', ['economy', 'health', 'education', 'society']);
  assert.equal(r.results.length, 10);
  assert.ok(!r.results.some((x) => x.id === 'FR'), 'excludes the country itself');
  for (let i = 1; i < r.results.length; i++) assert.ok(r.results[i - 1].distance <= r.results[i].distance, 'sorted ascending');
  assert.ok(r.results.slice(0, 5).some((x) => DB.byId[x.id].continent === 'Europe'), 'France has European twins');
  for (const t of r.results) assert.ok(t.shared >= 5 && t.shared >= 0.6 * t.total, 'minimum overlap respected');
  assert.ok(twins('FR', []).error, 'no categories → error');
});

test('rankings: order, ties and missing data', () => {
  const desc = rank('life_exp', { sovereignOnly: true });
  for (let i = 1; i < desc.rows.length; i++) assert.ok(desc.rows[i - 1].v >= desc.rows[i].v);
  const asc = rank('life_exp', { sovereignOnly: true, order: 'asc' });
  assert.equal(asc.rows[0].id, desc.rows[desc.rows.length - 1].id);
  // competition ranking: equal values share a rank
  const r = rank('compulsory_years', { sovereignOnly: true });
  for (let i = 1; i < r.rows.length; i++) {
    if (r.rows[i].v === r.rows[i - 1].v) assert.equal(r.rows[i].rank, r.rows[i - 1].rank);
    else assert.equal(r.rows[i].rank, i + 1);
  }
  const eu = rank('pop', { region: 'c:Europe' });
  assert.ok(eu.rows.every((x) => DB.byId[x.id].continent === 'Europe'));
  assert.equal(eu.rows.length + eu.missing.length, DB.entities.filter((e) => e.continent === 'Europe').length);
  assert.deepEqual(positionOf('pop', 'IN').rank <= 2, true);
  const y2000 = rank('pop', { year: 2000 });
  assert.ok(y2000.rows.every((x) => x.y === 2000), 'year filter returns that year only');
});

test('shift: practical differences between the US and Japan', () => {
  const items = Object.fromEntries(practical('US', 'JP').map((i) => [i.key, i]));
  assert.equal(items.driving.changed, true);
  assert.equal(items.driving.b, 'left');
  assert.equal(items.plugs.changed, false, 'both use A/B sockets');
  assert.equal(items.voltage.changed, true, '120 V vs 100 V is not within ±15 V');
  assert.equal(items.date.changed, true);
  assert.equal(items.timezone.jan, 14 * 60, 'Washington → Tokyo is +14 h in January');
  assert.equal(items.temperature.changed, true);
  const s = summary('US', 'JP');
  assert.equal(s.changes + s.same, s.total);
  assert.ok(s.distance > 10000 && s.distance < 11500, `capital distance ${s.distance}`);
  const same = practical('DE', 'AT').filter((i) => i.changed).map((i) => i.key);
  assert.ok(!same.includes('driving') && !same.includes('currency'), 'Germany → Austria keeps driving side and currency');
});

test('shift helpers', () => {
  const d = haversine({ lat: 48.8566, lon: 2.3522 }, { lat: 51.5074, lon: -0.1278 });
  assert.ok(Math.abs(d - 344) < 5, `Paris–London ≈ 344 km, got ${d}`);
  assert.equal(addressOrder('%N%n%O%n%A%n%C %S %Z'), 'NACSZ');
  assert.deepEqual(mainEmergency([{ n: '112', roles: [] }, { n: '17', roles: ['police'] }]), ['112']);
  const pp = purchasingPower('US', 'DE');
  if (pp) {
    assert.ok(Math.abs(pp.fx(pp.fx.length ? 100 : 100) / 100 - val('exchange_rate', 'DE').v / val('exchange_rate', 'US').v) < 1e-9);
    assert.ok(pp.ppp(100) > 0);
  }
});

test('discoveries are computed from data and internally consistent', () => {
  for (const d of DISCOVERIES) {
    const r = evaluate(d);
    assert.ok(r.count > 0, `${d.id} has at least one country`);
    if (r.ids) for (const id of r.ids) assert.ok(DB.byId[id], `${d.id}: valid id ${id}`);
    assert.equal(typeof d.text(r.count), 'string');
    assert.ok(DB.sources[d.src], `${d.id}: source ${d.src} exists`);
  }
  const left = evaluate(DISCOVERIES.find((d) => d.id === 'left')).ids;
  assert.ok(left.includes('GB') && left.includes('JP') && left.includes('IN'));
  assert.ok(!left.includes('US') && !left.includes('FR'));
  const mdy = evaluate(DISCOVERIES.find((d) => d.id === 'mdy')).ids;
  assert.ok(mdy.includes('US'));
});

const heritage = JSON.parse(fs.readFileSync(new URL('../../data/processed/layers/heritage.json', import.meta.url), 'utf8'));
const sites = heritage.rows.map((r) => Object.fromEntries(heritage.cols.map((c, i) => [c, r[i]])));

test('the country of the day: hints, order of the days and questions', () => {
  setPlaces(sites);
  const x = hint('PT', 'ES');
  assert.ok(x.km > 200 && x.km < 700 && x.turn > 45 && x.turn < 100 && x.near > 90, 'Spain is just east of Portugal');
  assert.deepEqual(hint('BR', 'BR'), { km: 0, turn: 0, near: 100 });
  const ids = askable(), first = Math.ceil(20800 / ids.length) * ids.length;
  const day = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
  const cycle = ids.map((_, i) => countryOfDay(day(first + i)));
  assert.equal(new Set(cycle).size, ids.length, 'every country once before any comes again');
  for (const id of ids) {
    const rounds = bonusRounds(id, 7);
    assert.ok(rounds.length >= 3, id);
    assert.deepEqual(rounds, bonusRounds(id, 7), 'the same for everyone');
    for (const q of rounds.filter((o) => o.options)) {
      assert.ok(q.options.some((o) => o.id === q.answer), `${id} ${q.kind}`);
      assert.equal(new Set(q.options.map((o) => o.label ?? o.id)).size, q.options.length, `${id} ${q.kind}: no option twice`);
    }
    for (const e of DB.entities) if (!hint(e.id, id)) assert.fail(e.id);
  }
});

test('quiz: questions are valid and reproducible', () => {
  setPlaces(sites);
  assert.ok(photoCountries().length > 140, 'photographs of most countries');
  const types = Object.keys(QUESTION_TYPES);
  const a = [], b = [];
  const r1 = rng(123), r2 = rng(123);
  for (let i = 0; i < 60; i++) { a.push(makeQuestion(r1, types)); b.push(makeQuestion(r2, types)); }
  assert.deepEqual(a.map((q) => q.prompt), b.map((q) => q.prompt), 'same seed → same questions');
  for (const q of a) {
    assert.ok(q, 'question generated');
    assert.ok(q.options.some((o) => o.id === q.answer), 'answer is among options');
    assert.equal(new Set(q.options.map((o) => o.id)).size, q.options.length, 'no duplicate options');
    assert.ok(q.explain && q.src, 'explanation and source');
    if (q.type === 'higher') {
      const [x, y] = q.options.map((o) => val(q.ind, o.id).v);
      assert.equal(q.answer, x > y ? q.options[0].id : q.options[1].id);
    }
  }
});

test('the time zones map and the pages of the countries give the same standard time', () => {
  const { rows, cols } = JSON.parse(fs.readFileSync(new URL('../../data/processed/layers/timezones.json', import.meta.url), 'utf8'));
  const zone = cols.indexOf('zone'), countries = cols.indexOf('countries'), onMap = {};
  for (const r of rows) for (const [id] of r[countries]) (onMap[id] ||= new Set()).add(r[zone] * 60);
  let compared = 0;
  for (const [id, s] of Object.entries(JSON.parse(fs.readFileSync(new URL('../../data/processed/standards.json', import.meta.url), 'utf8')))) {
    if (!s.timezones || !onMap[id] || id === 'CN') continue; // zone.tab counts the time many people keep in Xinjiang
    compared++;
    for (const v of onMap[id]) assert.ok(s.timezones.offsets.includes(v), `${id}: ${v} minutes on the map, ${s.timezones.offsets} on its page`);
  }
  assert.ok(compared > 180, `${compared} countries`);
});

test('quiz: a question about borders has exactly one right answer', () => {
  for (let seed = 1; seed <= 1500; seed++) {
    const q = makeQuestion(rng(seed), ['border']);
    const right = q.options.filter((o) => DB.byId[q.country].neighbors.includes(o.id));
    assert.deepEqual(right.map((o) => o.id), [q.answer], q.prompt);
  }
  assert.deepEqual(DB.byId.CO.neighbors, ['BR', 'EC', 'PA', 'PE', 'VE']);
});
