// Countries in shades of one colour by how much of something each has, for the moving maps that look at one country or one company: unlike
// arrows, shades can be read on a picture that nobody can point at.
import { number, compact } from '../format.js';

export const AMBER = ['#4d3b22', '#79562a', '#a8752d', '#d6952f', '#ffb93f', '#ffe7a0'], CYAN = ['#1d5a7a', '#2374a0', '#2a8db5', '#40b6dd', '#86d8f3', '#d6f4ff'];
export const NONE = '#243040', HOME = '#4fc3f7';

/** The five limits between six classes, 1, 3, 10, 30…, under the largest value there is. */
export function limits(top) {
  const all = [];
  let v = 10 ** Math.floor(Math.log10(Math.max(1, top))), three = top >= 3 * v;
  if (three) v *= 3;
  else if (top < v * 1.15) { v = (v / 10) * 3; three = true; } // so that the last class is not empty
  while (all.length < 5 && v >= 2) { all.unshift(v); v = three ? Math.round(v / 3) : (v / 10) * 3; three = !three; }
  return all;
}
/** The shade of a value: the lightest for the most. */
export const shadeOf = (v, marks, ramp) => (v > 0 ? ramp[ramp.length - 1 - marks.length + marks.filter((m) => v >= m).length] : NONE);
/** The classes for the legend: [[colour, text]…], the most first. */
export function shadeKeys(marks, ramp) {
  const say = (v) => (v < 10000 ? number(v) : compact(v)), of = ramp.slice(-1 - marks.length);
  return of.map((c, i) => [c, !marks.length ? '≥ 1' : i === 0 ? `< ${say(marks[0])}` : i === marks.length ? `≥ ${say(marks[i - 1])}` : `${say(marks[i - 1])} – ${say(marks[i])}`]).reverse();
}
