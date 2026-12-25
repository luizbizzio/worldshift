// The engines behind the maps that move: the tide, the shadow of an eclipse, the way of a tsunami, the
// skyscrapers side by side and the countries resized by data. Each is checked against a known event.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Tide } from '../../src/js/engine/tide.js';
import { Sea, onCoast, ceiling, atSea, harm } from '../../src/js/engine/tsunami.js';
import { elements, core, local } from '../../src/js/engine/eclipse.js';
import { lineUp, tower, isDrawn, MARKS } from '../../src/js/engine/towers.js';
import { trueShape, reach, settle, ringsOf } from '../../src/js/engine/cartogram.js';
import { stateOf, hoursOf } from '../../src/js/engine/exchanges.js';
import { standing, review } from '../../scripts/data/tall.mjs';

const layer = (name) => JSON.parse(fs.readFileSync(new URL(`../../data/processed/layers/${name}.json`, import.meta.url)));
const bytes = (text) => Uint8Array.from(Buffer.from(text, 'base64'));
const near = (v, want, by, what) => assert.ok(Math.abs(v - want) <= by, `${what}: ${v}, expected ${want} ± ${by}`);

test('the tide rises twice a day in the Bay of Biscay, and more at the new moon than at the quarter', () => {
  const tide = new Tide(layer('tides'), (t) => new Int8Array(bytes(t).buffer));
  const day = (from, hours = 25) => Array.from({ length: hours * 6 }, (_, i) => tide.at(-3, 46, from + i * 600000));
  const v = day(Date.UTC(2026, 7, 13), 50), highs = v.flatMap((x, i) => (i && x > v[i - 1] && x >= v[i + 1] ? [i / 6] : []));
  assert.equal(highs.length, 4, 'four high tides in fifty hours');
  near((highs[3] - highs[0]) / 3, 12.42, 0.25, 'hours between two high tides');
  const range = (from) => { const x = day(from); return Math.max(...x) - Math.min(...x); };
  // new moon on 12 August 2026, first quarter on 20 August
  assert.ok(range(Date.UTC(2026, 7, 14)) > 1.6 * range(Date.UTC(2026, 7, 21)), 'spring tides are higher than neap tides');
  assert.ok(Number.isNaN(tide.at(10, 23, Date.UTC(2026, 0, 1))), 'no tide in the Sahara');
});

test('the shadow of the eclipse of 2 August 2027 falls where NASA says', () => {
  const d = layer('shadows'), row = d.rows.find((r) => r[0] === '2027-08-02'), e = Object.fromEntries(d.cols.map((c, i) => [c, row[i]]));
  // greatest eclipse at 10:06:36 UT, 25.5° N 33.2° E
  const ring = core(elements(e, 10 + 6.6 / 60));
  const lon = ring.filter((_, i) => i % 2 === 0), lat = ring.filter((_, i) => i % 2);
  near((Math.min(...lon) + Math.max(...lon)) / 2, 33.18, 0.3, 'longitude');
  near((Math.min(...lat) + Math.max(...lat)) / 2, 25.5, 0.3, 'latitude');
  const luxor = local(e, 32.64, 25.69), madrid = local(e, -3.7, 40.42);
  assert.equal(luxor.kind, 'total');
  near(luxor.dark, 380, 30, 'seconds of darkness in Luxor');
  assert.equal(madrid.kind, 'part');
  near(madrid.part, 0.86, 0.02, 'share of the Sun covered in Madrid');
  assert.equal(local(e, -46.6, -23.5), null, 'not seen from São Paulo');
});

test('a tsunami crosses the Pacific in the time it took in 2011 and 1960', () => {
  const d = layer('seadepth'), sea = new Sea(d, bytes(d.grid));
  const japan = sea.spread(142.4, 38.3), chile = sea.spread(-74.5, -39.5);
  near(sea.at(japan, -158, 21.2), 7.6, 0.6, 'hours from Tohoku to Honolulu');
  near(sea.at(chile, -154.9, 19.9), 14.8, 0.8, 'hours from Chile to Hilo');
  // it goes round America, and does not slip through Panama, Suez or the isthmus of Kra
  assert.ok(sea.at(chile, -78, 14) > 20, 'hours from Chile to the Caribbean');
  assert.ok(sea.at(sea.spread(18, 35), 38, 20) > 24, 'hours from the Mediterranean to the Red Sea');
  for (const [lon, lat] of [[34, 43], [19, 57], [51, 27], [-85, 60], [135, 40], [-112, 27], [38, 20]]) assert.ok(sea.at(chile, lon, lat) < Infinity, `the sea at ${lat}, ${lon} is reached`);
  assert.equal(sea.spread(85, 45), null, 'no wave starts in the middle of Asia');
});

test('the height guessed for a tsunami is of the size of those measured', () => {
  assert.ok(onCoast(9, 100, 0.4) > 6 && onCoast(9, 100, 0.4) < 15, 'metres of water near a magnitude 9');
  assert.ok(onCoast(9, 6200, 8) > 0.3 && onCoast(9, 6200, 8) < 1.2, 'Hawaii in 2011: most places about a metre or less');
  assert.ok(onCoast(8, 100, 0.4) < onCoast(9, 100, 0.4) / 3, 'a unit of magnitude is more than three times the height');
  near(ceiling(9), 31.7, 0.1, 'the most a magnitude 9 runs up by Abe');
  near(atSea(5, 4000), 0.63, 0.01, 'five metres on the coast are 60 cm over the deep sea');
  assert.deepEqual([0.1, 0.5, 1, 3, 5, 10, 30].map(harm), [0, 1, 2, 3, 4, 5, 6]);
});

test('skyscrapers: only what stands, each once, the tallest first', () => {
  const p = layer('skyscrapers'), rows = p.rows.map((r) => Object.fromEntries(p.cols.map((c, i) => [c, r[i]])));
  const shapes = layer('towershapes'), line = lineUp(rows, shapes);
  assert.equal(line[0].name, 'Burj Khalifa');
  assert.equal(line[0].height, 828);
  assert.ok(line.every((b, i) => !i || b.height <= line[i - 1].height));
  assert.equal(new Set(line.map((b) => `${b.lon} ${b.lat} ${b.name}`)).size, line.length);
  assert.ok(line.filter((b) => !b.name).length < line.length / 8, 'few have no name');
  assert.ok(!line.some((b) => /[\u0400-\u04ff\u0590-\u06ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]/.test(b.name)), 'names are in Latin letters');
  assert.ok(!line.some((b) => b.height > 250 && b.lon > 139.74 && b.lon < 139.75 && b.lat > 35.658 && b.lat < 35.659), 'Tokyo Tower is no building');
  assert.ok(line.length > 4000 && line.every((b) => b.half > 3 && b.half < 200 && !/NaN|undefined/.test(b.body)), 'every one has a shape');
  assert.ok(line.some((b) => b.name === 'One Tower' && b.height === 290 && b.country === 'BR') && !line.some((b) => b.name === 'Russia Tower'), 'those filed under another kind are there, those never built are not');
  assert.ok(line.filter((b) => b.drawn).length >= 25, 'the best known have an outline of their own');
  assert.ok(isDrawn('Empire State Building') && !isDrawn('toString'));
  assert.ok(MARKS.map(tower).every((b) => b.height > 0));
  const row = (name, h) => [0, 0, h, null, null, name];
  assert.deepEqual(standing([row('15 Penn Plaza', 371), row('Burj Khalifa', 829.8), row('Shanghai Tower', 632)]).map((r) => [r[5], r[2]]), [['Burj Khalifa', 828], ['Shanghai Tower', 632]]);
  assert.deepEqual(review([row('1栋', 200), row('Bridge', 210), row('Fine', 220)], { '0 0 200': ['Some Place, Tower 1', 2019, null], '0 0 210': null }).map((r) => [r[5], r[4], r[2]]), [['Some Place, Tower 1', 2019, 200], ['Fine', null, 220]]);
});

test('countries resized by data keep their shape, take the area of their figure and never lie on one another', () => {
  const md = JSON.parse(fs.readFileSync(new URL('../../data/processed/map.json', import.meta.url)));
  const R = md.width / (2 * Math.PI), top = R * Math.log(Math.tan(Math.PI / 4 + (md.latN * Math.PI) / 360)), k = md.res;
  const shape = (id) => trueShape(ringsOf(md.shapes[id].d).map((r) => r.map((v, i) => (i % 2 ? ((2 * Math.atan(Math.exp((top - v / k) / R)) - Math.PI / 2) * 180) / Math.PI : (v / k / md.width) * 360 - 180))));
  near(shape('BR').area / 8.51e6, 1, 0.02, 'the true area of Brazil');
  near(shape('RU').area / 17.1e6, 1, 0.03, 'the true area of Russia, which the flat map stretches');
  const list = ['BR', 'AR', 'CL', 'PE', 'BO', 'CO', 'VE', 'EC', 'UY', 'PY'].map((id, i) => { const s = shape(id); return { id, x: (s.lon + 180) * 10, y: (90 - s.lat) * 10, s: Math.sqrt((20000 * (i + 1)) / s.area), ...reach(s.rings) }; });
  assert.ok(settle(list, { gap: 2 }) < 1, 'none lies on another');
  const at = Object.fromEntries(list.map((x) => [x.id, x]));
  assert.ok(at.VE.py < at.BR.py && at.BR.py < at.AR.py && at.CL.px < at.AR.px, 'they stay in their order');
});

test('stock exchanges open, pause and close by their own clock, holidays and changes of the clock', () => {
  const d = layer('bourses'), all = d.rows.map((r) => Object.fromEntries(d.cols.map((c, i) => [c, r[i]])));
  const x = (name) => { const v = all.find((b) => b.name.startsWith(name)); assert.ok(v, name); return v; };
  const at = (name, iso) => { const { state, next } = stateOf(x(name), Date.parse(iso)); return [state, next && new Date(next).toISOString().slice(0, 16)]; };
  const plain = (b, more) => ({ ...b, shut: [], short: {}, ...more });
  assert.deepEqual(at('NYSE', '2027-01-06T14:29Z'), ['closed', '2027-01-06T14:30']);
  assert.deepEqual(at('NYSE', '2027-01-06T14:30Z'), ['open', '2027-01-06T21:00']);
  assert.deepEqual(at('NYSE', '2026-12-24T17:59Z'), ['open', '2026-12-24T18:00'], 'the short day before Christmas');
  assert.deepEqual(at('NYSE', '2026-12-25T15:00Z'), ['closed', '2026-12-28T14:30'], 'Christmas and the weekend after it');
  // clocks go forward in New York on 14 March 2027
  assert.deepEqual(at('NYSE', '2027-03-12T22:00Z'), ['closed', '2027-03-15T13:30']);
  assert.deepEqual(at('Tokyo', '2027-01-06T03:00Z'), ['pause', '2027-01-06T03:30']);
  assert.deepEqual(at('Hong Kong', '2027-01-06T04:30Z'), ['pause', '2027-01-06T05:00']);
  assert.equal(at('Saudi', '2027-01-10T09:00Z')[0], 'open', 'a Sunday in Riyadh');
  assert.equal(at('Saudi', '2027-01-08T09:00Z')[0], 'closed', 'a Friday in Riyadh');
  assert.equal(at('Shanghai', '2027-01-01T02:00Z')[0], 'closed', 'New Year');
  assert.deepEqual(hoursOf(plain(x('Hong Kong'), { short: { '2027-02-05': ['09:30', '12:00'] } }), '2027-02-05'), [['09:30', '12:00']], 'a morning only');
  assert.equal(stateOf(plain(x('NYSE'), { days: '0000000' }), Date.UTC(2027, 0, 6)).next, null, 'one that never opens');
  for (const b of all) {
    assert.match(b.days, /^[01]{7}$/, b.name);
    assert.ok(b.open < b.close && (!b.pause || (b.open < b.pause[0] && b.pause[0] < b.pause[1] && b.pause[1] < b.close)), `${b.name}: hours in order`);
  }
});

test('companies: the multinationals are in countries of the site, and their subsidiaries add up', () => {
  const ids = new Set(JSON.parse(fs.readFileSync(new URL('../../data/processed/entities.json', import.meta.url))).map((e) => e.id));
  const d = layer('multinationals'), firms = d.rows.map((r) => Object.fromEntries(d.cols.map((c, i) => [c, r[i]])));
  assert.equal(firms.length, 500);
  assert.equal(new Set(firms.map((f) => f.name)).size, 500, 'each once');
  assert.equal(new Set(firms.map((f) => f.known)).size, 500, 'and each with an everyday name of its own');
  assert.ok(firms.filter((f) => f.research > 0).length > 200, 'what they spend on research');
  for (const f of firms) {
    assert.ok(ids.has(f.country) && Math.abs(f.lon) <= 180 && Math.abs(f.lat) <= 90 && f.city && d.sectors[f.sector], f.name);
    assert.ok(f.lands.every(([c, n]) => /^[A-Z]{2}$/.test(c) && n > 0) && f.lands.reduce((a, [, n]) => a + n, 0) <= f.subsidiaries, `${f.name}: subsidiaries`);
  }
});
