// Loads the compiled dataset into the app's data layer for Node-based unit tests.
import { buildPayloads } from '../../scripts/build.mjs';
import { init, setLazy, DB } from '../../src/js/data.js';

let loaded = null;
export function loadDB() {
  if (loaded) return loaded;
  const p = buildPayloads();
  init(p.core);
  setLazy('series', p.series);
  setLazy('map', p.map);
  setLazy('flags', p.flags);
  setLazy('guides', p.guides);
  setLazy('visas', p.visas);
  loaded = { DB, payloads: p };
  return loaded;
}
