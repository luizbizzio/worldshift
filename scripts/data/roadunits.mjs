// Which places write speed limits in miles per hour: the ones CLDR lists, and the candidates of
// data/curated/road-units.json that their roads in OpenStreetMap or a reviewed entry confirm.
import path from 'node:path';
import { RAW, ROOT, readJSON, log } from '../lib/util.mjs';

const ENOUGH = 10; // tagged limits needed to conclude anything

/** { mph: id → the source that says so, unknown: ids whose unit is not shown }. */
export function buildRoadUnits(cldrUnit, entities) {
  const { candidates, entries } = readJSON(path.join(ROOT, 'data', 'curated', 'road-units.json'));
  const counts = readJSON(path.join(RAW, 'osm', 'speed-units.json'));
  const mph = new Map(), unknown = new Set();
  for (const { id } of entities) if (cldrUnit(id) === 'mile-per-hour') mph.set(id, 'cldr');
  for (const id of candidates) {
    if (mph.has(id)) continue;
    const c = counts[id];
    if (c && c.all >= ENOUGH && c.mph > c.all / 2) mph.set(id, 'osm');
    else if (entries[id]) mph.set(id, 'roadnotices');
    else unknown.add(id);
  }
  log(`miles per hour: ${mph.size} places; unit not shown for ${[...unknown].join(' ') || 'none'}`);
  return { mph, unknown };
}
