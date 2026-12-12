// Armed forces and internet speed: nuclear warheads and aircraft carriers (Wikipedia)
// and the median speed of M-Lab's tests in each country.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, readJSON, log } from '../lib/util.mjs';
import { parseHistory, parseCurrent } from './nukes.mjs';
import { nameKey } from './extras.mjs';

const exists = (f) => fs.existsSync(path.join(RAW, f));

/** Warheads by country and year (the newest figures win); countries with none are not stored. */
function nuclear(store) {
  if (!exists('nukes/history.json') || !exists('nukes/list.json')) return;
  const text = (f) => readJSON(path.join(RAW, 'nukes', f)).parse.wikitext;
  const now = parseCurrent(text('list.json'));
  if (now.length < 9) throw new Error(`warheads: only ${now.length} states read`);
  for (const r of [...parseHistory(text('history.json')), ...now]) store.set('nuclear_warheads', r.id, r.year, r.value);
}

/** Carriers in service: the "Commissioned" column of the summary table, by the flag of each row. */
function carriers(store, entities, year) {
  const f = 'wikitables/List_of_aircraft_carriers_in_service.json';
  if (!exists(f)) return;
  const text = readJSON(path.join(RAW, f)).parse.wikitext;
  const summary = text.slice(text.indexOf('== Summary =='), text.indexOf('== Commissioned carriers =='));
  const nameToId = {};
  for (const e of entities) for (const n of [e.name, ...(e.aliases || [])]) nameToId[nameKey(n)] = e.id;
  Object.assign(nameToId, { [nameKey('South Korea')]: 'KR', [nameKey('Turkey')]: 'TR', [nameKey('Russia')]: 'RU', [nameKey('United States')]: 'US', [nameKey('United Kingdom')]: 'GB' });
  let n = 0;
  for (const row of summary.split(/\n\|-/)) {
    const flag = /\{\{Flag\|([^}|]+)/i.exec(row);
    if (!flag) continue;
    const id = nameToId[nameKey(flag[1])];
    if (!id) throw new Error(`carriers: unknown country ${flag[1]}`);
    // cells: country, navy, commissioned, …
    const cells = row.split(/\n\|(?![-}])/).map((c) => c.replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '').replace(/\{\{hsp\}\}/g, '').trim());
    const v = Number(cells[3]);
    if (!Number.isInteger(v)) throw new Error(`carriers: no count for ${flag[1]}`);
    if (v > 0) { store.set('carriers', id, year, v); n++; }
  }
  if (n < 10) throw new Error(`carriers: only ${n} countries read`);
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

export function loadMilitary(store, entities, iso3to2, retrieved) {
  nuclear(store);
  carriers(store, entities, retrieved);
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
