// Single-indicator rankings. Ties share a rank (standard competition ranking: 1, 2, 2, 4).
// Countries without a value are listed separately and never ranked.
import { DB, valueAt, inRegion, isSovereign } from '../data.js';

export function rank(indId, { region = '', sovereignOnly = false, order = 'desc', year = null } = {}) {
  const pool = DB.entities.filter((e) => inRegion(e, region) && (!sovereignOnly || isSovereign(e.id)));
  const rows = [];
  const missing = [];
  for (const e of pool) {
    const p = year ? valueAt(indId, e.id, Number(year)) : DB.values[indId]?.[e.id] ? { v: DB.values[indId][e.id][0], y: DB.values[indId][e.id][1] } : null;
    if (p && p.v !== null) rows.push({ id: e.id, v: p.v, y: p.y });
    else missing.push(e.id);
  }
  const dir = order === 'asc' ? 1 : -1;
  rows.sort((a, b) => dir * (a.v - b.v) || DB.byId[a.id].name.localeCompare(DB.byId[b.id].name));
  let lastV = null, lastRank = 0;
  rows.forEach((r, i) => {
    if (lastV === null || r.v !== lastV) { lastRank = i + 1; lastV = r.v; }
    r.rank = lastRank;
  });
  return { rows, missing: missing.sort((a, b) => DB.byId[a].name.localeCompare(DB.byId[b].name)) };
}

/** Years available in the history of an indicator (for the year selector). */
export function yearsOf(indId, seriesFn) {
  const years = new Set();
  for (const e of DB.entities) for (const [y, v] of seriesFn(indId, e.id) || []) if (v !== null) years.add(y);
  return [...years].sort((a, b) => b - a);
}

/** Position of one country among sovereign states (1 = highest). */
export function positionOf(indId, id) {
  const { rows } = rank(indId, { sovereignOnly: true, order: 'desc' });
  const r = rows.find((x) => x.id === id);
  return r ? { rank: r.rank, of: rows.length } : null;
}
