// The history map: which years the slider stops at, how a year is written, which flag was in
// use, and whether a place lies inside an outline.

import { tr } from '../i18n.js';
import { dateLang } from '../format.js';

/** Stops of the slider before the first states, for the maps of people and fields: every 500 years since 10,000 BCE. */
export const deepYears = () => Array.from({ length: 14 }, (_, i) => -10000 + 500 * i);

/** The place in a list of years of the one closest to `y`. */
export const closest = (years, y) => years.reduce((best, v, i) => (Math.abs(v - y) < Math.abs(years[best] - y) ? i : best), 0);

/** Stops of the slider: wide apart in antiquity, every year since 1800. */
export function stepYears(last) {
  const out = [];
  const run = (from, to, step) => { for (let y = from; y < to; y += step) out.push(y); };
  run(-3400, -1000, 50);
  run(-1000, 0, 20);
  out.push(1);
  run(10, 1500, 10);
  run(1500, 1800, 5);
  run(1800, last, 1);
  out.push(last);
  return out;
}

export const yearText = (y) => (y <= 0 ? tr('{n} BCE', { n: Math.max(1, -y).toLocaleString(dateLang()) }) : y < 1000 ? tr('{y} CE', { y }) : String(y));

/** Since when a flag without any date, the only one a state is known by, is taken to be its flag. */
const UNDATED_FROM = 1500;

/** The file of the flag in use in a year, from [[file, first year, last year]]; null if none is known. */
export function flagFor(flags, year) {
  let best = null, before = null, after = null;
  for (const [file, start, end] of flags) {
    if (start === null && end === null) { if (year >= UNDATED_FROM) best ||= [file, -1e9]; continue; }
    if ((start === null || start <= year) && (end === null || year <= end) && (!best || (start ?? -1e8) >= best[1])) best = [file, start ?? -1e8];
    if (end !== null && end < year && (!before || end > before[1])) before = [file, end];
    if (start !== null && start > year && (!after || start < after[1])) after = [file, start];
  }
  // a hole between two periods of the same flag is a hole in the record, not a change
  if (!best && before && after && before[0] === after[0]) return before[0];
  return best && best[0];
}

/** "1701 to today", from the first and last year something is drawn. */
export function spanText(from, to, first, last) {
  const start = from <= first ? tr('before {year}', { year: yearText(first) }) : yearText(from);
  return tr('{start} to {end}', { start, end: to >= last ? tr('today') : yearText(to) });
}

/** Is a point inside the rings (even-odd, so that holes count)? */
export function holds(rings, x, y) {
  let odd = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = ring[i], [c, d] = ring[j];
      if ((b > y) !== (d > y) && x < a + ((y - b) / (d - b)) * (c - a)) odd = !odd;
    }
  }
  return odd;
}
