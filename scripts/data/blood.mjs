// Blood groups by country: figures of the national blood services and of published studies, each read in the
// source it links (data/curated/blood-types.json). Countries without such a source stay without data.
import path from 'node:path';
import { ROOT, readJSON, log } from '../lib/util.mjs';

const GROUPS = ['O', 'A', 'B', 'AB'];

export function loadBlood(store, standards) {
  const { countries } = readJSON(path.join(ROOT, 'data', 'curated', 'blood-types.json'));
  for (const { id, shares, negative, source, url, year, place } of countries) {
    const total = shares.reduce((s, v) => s + v, 0);
    if (!standards[id] || shares.length !== 4 || total < 98.9 || total > 101.1) throw new Error(`blood types: ${id} adds up to ${total}`);
    // Rh-negative blood is a minority everywhere, so the most common type is the positive one of the largest group
    standards[id].blood = `${GROUPS[shares.indexOf(Math.max(...shares))]}+`;
    standards[id].bloodSource = { name: source, url, year, ...(place ? { place } : {}) };
    GROUPS.forEach((g, i) => store.set(`blood_${g.toLowerCase()}`, id, year, shares[i]));
    if (negative != null) store.set('blood_neg', id, year, negative);
  }
  log(`blood types: ${countries.length} countries`);
}
