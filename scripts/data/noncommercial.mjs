// Country figures of sources under non-commercial licences (sources.mjs, nc: true): shown on the
// website with a mark and left out of the API (build-api.mjs).
import path from 'node:path';
import { RAW, readJSON, log } from '../lib/util.mjs';
import { readXLSX } from '../lib/xlsx.mjs';

/** Speed and latency of fixed and mobile tests, as worked out by scripts/python/build_nc.py. */
export function loadOokla(store, ids) {
  const { year, countries } = readJSON(path.join(RAW, 'layers', 'out', 'ookla.json'));
  for (const kind of ['fixed', 'mobile']) {
    let n = 0;
    for (const [id, [down, , latency]] of Object.entries(countries[kind])) {
      if (!ids.includes(id)) continue;
      store.set(`ookla_${kind}_down`, id, year, down);
      store.set(`ookla_${kind}_latency`, id, year, latency);
      n++;
    }
    if (n < 100) throw new Error(`ookla ${kind}: only ${n} countries read`);
    log(`ookla ${kind}: ${n} countries`);
  }
}

/** Hours of apparent fishing by the vessels of each flag, as added up by scripts/python/build_nc.py. A
 *  flag with fewer than 100 hours in the year is left out: a mistyped vessel number can make one. */
export function loadGFW(store, iso3to2) {
  const { year, flags } = readJSON(path.join(RAW, 'layers', 'out', 'gfw.json'));
  let n = 0;
  for (const [iso3, hours] of Object.entries(flags)) {
    const id = iso3to2[iso3];
    if (!id || hours < 100) continue;
    store.set('fishing_hours', id, year, hours);
    n++;
  }
  if (n < 80) throw new Error(`gfw: only ${n} countries read`);
  log(`gfw: ${n} flag states`);
}

const EPI = { epi: 'EPI.new', epi_health: 'HLT.new', epi_ecosystem: 'ECO.new', epi_climate: 'PCC.new' };

/** The 2026 Environmental Performance Index: the score and its three objectives. */
export function loadEPI(store, iso3to2) {
  const rows = readXLSX(path.join(RAW, 'epi', 'epi2026results.xlsx')).data();
  const at = (name) => {
    const i = rows[0].indexOf(name);
    if (i < 0) throw new Error(`epi: column ${name} not found`);
    return i;
  };
  const iso = at('iso');
  let n = 0;
  for (const row of rows.slice(1)) {
    const id = iso3to2[row[iso]];
    if (!id) continue;
    for (const [ind, column] of Object.entries(EPI)) if (typeof row[at(column)] === 'number') store.set(ind, id, 2026, row[at(column)]);
    n++;
  }
  if (n < 150) throw new Error(`epi: only ${n} countries read`);
  log(`environmental performance index: ${n} countries`);
}
