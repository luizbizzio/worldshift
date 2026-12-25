// The satellite orbits, the history map and the most widely spoken language.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { orbitOf, positionOf, minutes } from '../../src/js/engine/satellite.js';
import { ringsToPath } from '../../src/js/geo.js';
import { stepYears, yearText, spanText, flagFor, holds } from '../../src/js/engine/history.js';
import { opening } from '../../scripts/fetch-history-flags.mjs';
import { loadDB } from './helpers.mjs';

const { DB } = loadDB();

test('satellites: a low orbit and a geostationary one', () => {
  const low = orbitOf({ OBJECT_NAME: 'LOW', EPOCH: '2026-12-03T00:00:00', MEAN_MOTION: 15.5, ECCENTRICITY: 0.0005, INCLINATION: 51.6, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 20, MEAN_ANOMALY: 30 });
  const r = Math.hypot(...positionOf(low, Date.UTC(2026, 11, 3, 6)));
  assert.ok(r > 6750 && r < 6830, String(r));
  assert.ok(Math.abs(minutes(low) - 92.9) < 0.1);
  const geo = orbitOf({ EPOCH: '2026-12-03T00:00:00', MEAN_MOTION: 1.0027379, ECCENTRICITY: 0, INCLINATION: 0, RA_OF_ASC_NODE: 0, ARG_OF_PERICENTER: 0, MEAN_ANOMALY: 40 });
  const a = positionOf(geo, Date.UTC(2026, 11, 3)), b = positionOf(geo, Date.UTC(2026, 11, 3, 12));
  assert.ok(Math.hypot(...a.map((v, i) => v - b[i])) < 60, 'it stays over one place');
  assert.equal(orbitOf({ MEAN_MOTION: 0 }), null);
});

test('history: years, flags and outlines', () => {
  const years = stepYears(2024);
  assert.ok(years[0] === -3400 && years.at(-1) === 2024 && years.every((y, i) => !i || y > years[i - 1]) && !years.includes(0));
  assert.equal(yearText(-500), '500 BCE');
  assert.equal(yearText(117), '117 CE');
  assert.equal(yearText(1914), '1914');
  const flags = [['old.png', 1700, 1799], ['new.png', 1800, null]];
  assert.equal(flagFor(flags, 1750), 'old.png');
  assert.equal(flagFor(flags, 1900), 'new.png');
  assert.equal(flagFor(flags, 1500), null);
  assert.equal(flagFor([['only.png', null, null]], 1000), null, 'an undated flag says nothing about old times');
  assert.equal(flagFor([['only.png', null, null]], 1700), 'only.png');
  assert.equal(flagFor([['a.png', 1600, 1650], ['a.png', 1700, 1750]], 1680), 'a.png', 'a hole in the record');
  assert.equal(flagFor([['a.png', 1600, 1650], ['b.png', 1700, 1750]], 1680), null);
  assert.equal(spanText(-3400, -3000, -3400, 2024), 'before 3,400 BCE to 3,000 BCE');
  assert.equal(spanText(1707, 2024, -3400, 2024), '1707 to today');
  assert.equal(opening('Rome (Latin: Roma) was a state. It grew. ' + 'Long. '.repeat(200)).startsWith('Rome was a state. It grew.'), true);
  assert.ok(holds([[[0, 0], [10, 0], [10, 10], [0, 10]], [[4, 4], [6, 4], [6, 6], [4, 6]]], 2, 2));
  assert.ok(!holds([[[0, 0], [10, 0], [10, 10], [0, 10]], [[4, 4], [6, 4], [6, 6], [4, 6]]], 5, 5));
});

test('outlines across the edge of the map are cut by the edge, never by a slant', () => {
  const W = 360, project = ([lon, lat]) => [lon + 180, 90 - lat];
  const square = [[170, 10], [-170, 10], [-170, -10], [170, -10]];
  const parts = ringsToPath([square], project, W).split('M').filter(Boolean);
  assert.equal(parts.length, 2, 'once at each edge');
  for (const part of parts) {
    const pts = part.replace('Z', '').split('L').map((s) => s.split(' ').map(Number));
    assert.ok(pts.every(([x, y], i) => { const [a, b] = pts[(i + 1) % pts.length]; return x === a || y === b; }), part);
  }
  assert.equal(ringsToPath([[[0, 0], [10, 0], [10, 10]]], project, W).split('M').filter(Boolean).length, 1);
});

test('every country has a most widely spoken language, and says when it is an estimate', () => {
  const { by } = JSON.parse(fs.readFileSync(new URL('../../data/processed/layers/speakers.json', import.meta.url), 'utf8'));
  for (const e of DB.entities) {
    const x = by[e.id];
    assert.ok(x?.top, e.id);
    assert.ok(x.l.some(([name]) => name === x.top), `${e.id}: ${x.top} is among its languages`);
    if (x.b) assert.ok(x.why, e.id);
  }
  assert.equal(by.AR.top, 'Spanish');
});

test('map pages: no map slug hides an indicator page of the same id', () => {
  const src = fs.readFileSync(new URL('../../src/js/maplayers.js', import.meta.url), 'utf8');
  const keys = [...src.matchAll(/^ {2}([a-z_]+): \{/gm)].map((m) => m[1]);
  assert.ok(keys.length > 30);
  assert.deepEqual(keys.filter((k) => DB.ind[k]), []);
});

test('every record of the known world names a source with a link', () => {
  const { sources, views } = JSON.parse(fs.readFileSync('data/curated/known-world.json', 'utf8'));
  const used = new Set();
  for (const [view, rows] of Object.entries(views)) {
    rows.forEach((r, i) => {
      assert.ok(sources[r.src], `${view}: ${r.year} ${r.who} has no source`);
      if (i) assert.ok(r.year >= rows[i - 1].year, `${view}: ${r.year} ${r.who} is out of order`);
      if (sources[r.src][2].includes('archive.org/details/') && r.src !== 'internetarchiv') assert.ok(r.find, `${view}: ${r.year} ${r.who} does not say where in the book`);
      used.add(r.src);
    });
  }
  for (const [key, [name, title, url]] of Object.entries(sources)) {
    assert.ok(name && title && /^https?:\/\/[^/]*\.[^/]+\//.test(url), `${key}: name, title and link`);
    assert.ok(!/wikipedia|wikiwand/.test(url), `${key} is Wikipedia`);
    assert.ok(used.has(key), `${key} is used by no record`);
  }
});
