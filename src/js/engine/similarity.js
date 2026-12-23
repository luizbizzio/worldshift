// Country Twin: transparent statistical similarity.
//
// 1. Each indicator is standardised across all countries with data (z-score). Skewed
//    indicators (flag `log`) are log10-transformed first. z is clipped to [-3, 3] so a
//    single extreme value cannot dominate.
// 2. For a pair of countries, only indicators available for both are used.
// 3. Within each selected group (economy, health…) the mean squared z-difference is taken;
//    the distance is the square root of the average over groups, so every group weighs the
//    same regardless of how many indicators it has.
// 4. A candidate needs at least MIN_SHARED indicators and ≥ 60% of the target's indicators.
// The distance is in standard deviations: 0 = identical on all compared indicators.
import { DB } from '../data.js';
import { tr } from '../i18n.js';

export const TWIN_GROUPS = [
  { id: 'economy', label: tr('Economy') },
  { id: 'society', label: tr('Society') },
  { id: 'geography', label: tr('Geography') },
  { id: 'infrastructure', label: tr('Infrastructure & technology') },
  { id: 'education', label: tr('Education') },
  { id: 'health', label: tr('Health') },
  { id: 'environment', label: tr('Environment') },
];
export const MIN_SHARED = 5;
export const MIN_OVERLAP = 0.6;
const CLIP = 3;

const zCache = new Map();
export function zScores(indId) {
  if (zCache.has(indId)) return zCache.get(indId);
  const ind = DB.ind[indId];
  const entries = Object.entries(DB.values[indId] || {}).map(([id, p]) => [id, p[0]]);
  let tf = (v) => v;
  if (ind.log) {
    const minPos = Math.min(...entries.map(([, v]) => v).filter((v) => v > 0));
    const eps = Number.isFinite(minPos) ? minPos / 2 : 1e-6;
    tf = (v) => Math.log10(Math.max(v, 0) + eps);
  }
  const xs = entries.map(([, v]) => tf(v));
  const mean = xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, xs.length - 1)) || 1;
  const z = new Map(entries.map(([id], i) => [id, Math.max(-CLIP, Math.min(CLIP, (xs[i] - mean) / sd))]));
  zCache.set(indId, z);
  return z;
}

export function twinIndicators(groups) {
  return DB.indicators.filter((i) => i.twin && groups.includes(i.twin));
}

/** Distance between two countries; null when there is not enough shared data. */
export function distance(a, b, groups, inds = twinIndicators(groups)) {
  const targetInds = inds.filter((i) => zScores(i.id).has(a));
  const per = {};
  const contrib = [];
  for (const i of targetInds) {
    const za = zScores(i.id).get(a), zb = zScores(i.id).get(b);
    if (zb === undefined) continue;
    const d = za - zb;
    (per[i.twin] ||= []).push(d * d);
    contrib.push({ id: i.id, za, zb, diff: Math.abs(d) });
  }
  const shared = contrib.length;
  if (shared < MIN_SHARED || shared < MIN_OVERLAP * targetInds.length) return null;
  const groupMSD = Object.fromEntries(Object.entries(per).map(([g, arr]) => [g, arr.reduce((x, y) => x + y, 0) / arr.length]));
  const gs = Object.values(groupMSD);
  const dist = Math.sqrt(gs.reduce((x, y) => x + y, 0) / gs.length);
  return { distance: dist, shared, total: targetInds.length, groups: Object.fromEntries(Object.entries(groupMSD).map(([g, v]) => [g, Math.sqrt(v)])), contrib };
}

export function twins(id, groups, { limit = 10, sovereignOnly = false, opposite = false } = {}) {
  if (!groups.length) return { error: tr('Choose at least one category.') };
  const inds = twinIndicators(groups);
  const available = inds.filter((i) => zScores(i.id).has(id)).length;
  if (available < MIN_SHARED) return { error: tr('Not enough data: {available} of {inds} indicators available for this country in the chosen categories.', { available, inds: inds.length }) };
  const out = [];
  for (const e of DB.entities) {
    if (e.id === id) continue;
    if (sovereignOnly && !['un_member', 'un_observer'].includes(e.status)) continue;
    const d = distance(id, e.id, groups, inds);
    if (!d) continue;
    const sorted = [...d.contrib].sort((x, y) => x.diff - y.diff);
    out.push({ id: e.id, ...d, closest: sorted.slice(0, 4), furthest: sorted.slice(-3).reverse() });
  }
  out.sort((x, y) => (opposite ? y.distance - x.distance : x.distance - y.distance) || x.id.localeCompare(y.id));
  return { results: out.slice(0, limit), considered: out.length, indicators: inds.length, available };
}
