// Armed forces and internet speed: nuclear warheads (Federation of American Scientists), aircraft carriers
// (read by hand in the pages of each navy) and the median speed of M-Lab's tests in each country.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, RAW, readJSON, parseCSVObjects, log } from '../lib/util.mjs';

const exists = (f) => fs.existsSync(path.join(RAW, f));

/** Warheads in the stockpile of each state, every year since 1945; years with none are not stored. */
function nuclear(store, iso3to2) {
  const rows = parseCSVObjects(fs.readFileSync(path.join(RAW, 'owid', 'nuclear-warhead-stockpiles.csv'), 'utf8')).filter((r) => iso3to2[r.code] && Number(r.number_of_warheads) > 0);
  if (new Set(rows.map((r) => r.code)).size < 9) throw new Error('warheads: fewer than nine states read');
  for (const r of rows) store.set('nuclear_warheads', iso3to2[r.code], r.year, r.number_of_warheads);
}

/** Aircraft carriers in commission (data/curated/carriers.json), counted from the names of the ships. */
function carriers(store) {
  const { checked, countries } = readJSON(path.join(ROOT, 'data', 'curated', 'carriers.json'));
  for (const c of countries) store.set('carriers', c.id, Number(checked.slice(0, 4)), c.ships.length);
}

/** Median of the days' median download speeds, over a year of tests; at least 3,000 tests. */
function speeds(store, year) {
  const f = `mlab/speeds-${year}.json`;
  if (!exists(f)) return;
  let n = 0;
  for (const [id, days] of Object.entries(readJSON(path.join(RAW, f)))) {
    if (!days?.length) continue;
    const tests = days.reduce((s, d) => s + (d[2] || 0), 0);
    if (tests < 3000) continue;
    const med = days.map((d) => d[1]).filter(Number.isFinite).sort((a, b) => a - b);
    store.set('net_speed', id, year, (med[(med.length - 1) >> 1] + med[med.length >> 1]) / 2);
    n++;
  }
  log(`internet speed: ${n} countries`);
}

export function loadMilitary(store, iso3to2) {
  nuclear(store, iso3to2);
  carriers(store);
  speeds(store, 2024);
}

// countries with no coast whose neighbours have none either
const DOUBLY = ['LI', 'UZ'];
/** "Landlocked", "Doubly landlocked" or "Coast", from the Factbook's length of coastline. */
export function landlockedOf(coastline, id) {
  if (!coastline) return null;
  if (!/^0 km\b/.test(coastline)) return 'Coast';
  return DOUBLY.includes(id) ? 'Doubly landlocked' : 'Landlocked';
}
