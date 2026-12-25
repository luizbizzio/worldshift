// The calculations behind the sky, space station and Earth-history maps, the site's own pages,
// and the facts that were moved to better sources.
import test from 'node:test';
import assert from 'node:assert/strict';
import { geodetic, place, elevation, sunlit, positionAt, passes, EARTH } from '../../src/js/engine/orbit.js';
import { seesAll, seesSome, neverSets, highest, under, eveningDay, circle, apart } from '../../src/js/engine/sky.js';
import { periodOf } from '../../src/js/engine/time.js';
import { subsolar, sunAltitude, darkRing } from '../../src/js/engine/sun.js';
import { turned } from '../../src/js/engine/globe.js';
import { inline, mailbox, PAGES, REPO } from '../../src/js/sitepages.js';
import { elevation as factbookPoint } from '../../scripts/data/standards.mjs';
import { powerOf } from '../../scripts/data/electricity.mjs';
import { loadDB } from './helpers.mjs';

const { DB } = loadDB();
const near = (a, b, d = 1e-6) => assert.ok(Math.abs(a - b) <= d, `${a} is not ${b}`);

test('orbit: a position straight above a place', () => {
  const spot = place(-47.9, -15.8);
  const over = spot.at.map((v, i) => v + spot.up[i] * 420);
  near(elevation(spot, over), 90, 1e-3);
  const g = geodetic(over);
  near(g.lon, -47.9, 1e-3); near(g.lat, -15.8, 1e-3); near(g.height, 420, 0.1);
  assert.equal(sunlit([EARTH + 420, 0, 0], { lon: 0, lat: 0 }), true);
  assert.equal(sunlit([-(EARTH + 420), 0, 0], { lon: 0, lat: 0 }), false);
});

test('orbit: positions between the minutes and a pass', () => {
  const spot = place(0, 0);
  // straight over the place at minute 10, moving east
  const rows = Array.from({ length: 21 }, (_, m) => {
    const a = ((m - 10) * 3.9 * Math.PI) / 180, r = EARTH + 420;
    return [m * 60000, r * Math.cos(a), r * Math.sin(a), 0];
  });
  near(positionAt(rows, 600000)[0], EARTH + 420);
  assert.equal(positionAt(rows, 30000), null);
  const [p, more] = passes(rows, spot, 60000);
  assert.equal(more, undefined);
  assert.ok(p.top > 80 && Math.abs(p.time - 600000) <= 20000);
});

test('sky: which latitudes see a figure', () => {
  const polaris = [89.3, 89.3];
  assert.deepEqual(seesAll(polaris).map(Math.round), [-1, 90]);
  assert.ok(neverSets(polaris, 51) && !neverSets(polaris, -20));
  assert.deepEqual(seesSome([-60, -10]), [-90, 80]);
  assert.equal(highest(-16.7, -16.7), 90);
  const u = under(83.8, -5.4, new Date(Date.UTC(2026, 0, 1)));
  assert.ok(u.lon >= -180 && u.lon <= 180 && u.lat === -5.4);
  const day = eveningDay(83.8); // Orion in the evening sky of January
  assert.ok(day < 45 || day > 345, String(day));
  const ring = circle({ lon: 10, lat: 20 }, 30);
  near(apart({ lon: 10, lat: 20 }, { lon: ring[0][0], lat: ring[0][1] }), 30, 1e-6);
});

test('night: the outline holds exactly the dark places, all year round', () => {
  const within = ([x, y], ring) => ring.reduce((odd, [a, b], i) => {
    const [c, d] = ring[(i + ring.length - 1) % ring.length];
    return (b > y) !== (d > y) && x < a + ((y - b) / (d - b)) * (c - a) ? !odd : odd;
  }, false);
  for (let month = 0; month < 12; month++) {
    for (const hour of [0, 7, 13, 20]) {
      const sun = subsolar(new Date(Date.UTC(2026, month, 21, hour)));
      for (const alt of [-0.833, -12]) {
        const ring = darkRing(sun, alt);
        for (let lon = -177; lon <= 177; lon += 23) {
          for (let lat = -75; lat <= 75; lat += 15) {
            const h = sunAltitude(sun, lon, lat);
            if (Math.abs(h - alt) < 2) continue; // too close to the edge to tell
            const inside = [-360, 0, 360].some((shift) => within([lon, lat], ring.map(([a, b]) => [a + shift, b])));
            assert.equal(inside, h < alt, `month ${month + 1}, ${hour} h, ${lon} ${lat}`);
          }
        }
      }
    }
  }
});

test('earth history: periods and turning on the sphere', () => {
  assert.equal(periodOf(1).name, 'Quaternary');
  assert.equal(periodOf(150).name, 'Jurassic');
  assert.equal(periodOf(900).name, 'Precambrian');
  const half = Math.SQRT1_2; // a quarter turn about the pole
  const [lon, lat] = turned([half, 0, 0, half], [10, 30]);
  near(lon, 100); near(lat, 30);
});

test('site pages: links in the text, and no em dashes', () => {
  assert.deepEqual(inline('See [the code](REPO/issues) now'), ['See ', { text: 'the code', href: `${REPO}/issues` }, ' now']);
  assert.deepEqual(inline('plain'), ['plain']);
  assert.deepEqual(inline('[email](MAIL)'), [{ mail: true }]);
  const [user, host] = mailbox().split(String.fromCharCode(64));
  assert.deepEqual([user, host.split('.')], ['contact', ['worldshift', 'org']]);
  assert.ok(['about', 'governance', 'changes', 'contact', 'privacy', 'terms', 'accessibility'].every((p) => PAGES[p]));
  assert.ok(!JSON.stringify(PAGES).includes('\u2014'));
});

test('reading the Factbook and the sockets table', () => {
  assert.deepEqual(factbookPoint('Cerro Aconcagua (in Mendoza; the highest) 6,962 m'), { name: 'Cerro Aconcagua', m: 6962 });
  assert.deepEqual(factbookPoint('250 m SW of Mount Flagstaff summit, 383 m'), { name: '250 m SW of Mount Flagstaff summit', m: 383 });
  assert.deepEqual(factbookPoint('Chimborazo 6,267'), { name: 'Chimborazo', m: 6267 });
  assert.deepEqual(factbookPoint('Dead Sea -431 m'), { name: 'Dead Sea', m: -431 });
  assert.equal(factbookPoint(''), null);
  const row = '|{{flag|Antigua and Barbuda}}{{sfn|IEC|2020|loc=Antigua and Barbuda (types A and B, 230 V, 60 Hz)}}\n|A, B\n|\n|230/400&nbsp;V\n|60&nbsp;Hz\n|';
  assert.deepEqual(powerOf(row), { plugs: ['A', 'B'], voltage: [230], frequency: [60] });
});

test('facts that moved to better sources', () => {
  const names = (id) => DB.standards[id].languages.official.map((l) => l.name);
  assert.ok(names('ZA').length >= 11 && names('ZA').includes('Zulu'));
  assert.ok(!names('TN').includes('French'));
  assert.ok(!names('NG').includes('Yoruba'));
  assert.ok(Object.values(DB.standards).every((s) => new Set(s.languages?.official.map((l) => l.name)).size === (s.languages?.official.length || 0)));
  assert.equal(DB.standards.GH.highestPoint.m, 885);
  assert.equal(DB.standards.GU.highestPoint.m, 406);
  assert.deepEqual(DB.standards.SZ.plugs, ['M']);
  assert.deepEqual(DB.standards.BD.weekend, [5, 6]);
  assert.equal(DB.standards.BS.speed, 'mile-per-hour');
  assert.equal(DB.standards.ZA.capitals[0].name, 'Pretoria');
});
