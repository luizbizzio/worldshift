// Colour scales of the maps of countries: the colours, and the limits between their classes.

// The colours of the classes of an indicator, lowest first. Each one is told apart from the others at a glance, also
// by people who see red and green alike (tests/unit/colors.test.mjs measures it), which a red to green ramp is not.
// worse → better: red, sand, blue
const WORSE_BETTER = ['#b2203a', '#e2583e', '#f5a055', '#f8e39a', '#a8d8c8', '#56a9cf', '#3b6fc0'];
// few → many, for neutral indicators: deep blue to pale yellow
const FEW_MANY = ['#3a3f86', '#2b68b8', '#2a9ad2', '#45c0b8', '#8fdc8f', '#d9ea74', '#fffbd2'];
// below zero red, above zero blue: for rates of change (people leaving or arriving, shrinking or growing)
const DIVERGE = ['#b2203a', '#dc5a45', '#f59566', '#ffcf9e', '#cfeaf6', '#84bfe0', '#4a8fd0', '#3560b0'];
export const SCALE_COLORS = { WORSE_BETTER, FEW_MANY, DIVERGE };
export const SIGNED = new Set(['pop_growth', 'net_migration']);
const quant = (s, q) => s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];

/** The round number nearest to `v`, no further from it than about `room`: 7,648 → 7,500. */
function round(v, room) {
  if (!v || !(room > 0)) return v;
  const p = 10 ** Math.floor(Math.log10(room)), step = [5, 2, 1].find((n) => n * p <= room) * p;
  return Number((Math.round(v / step) * step).toPrecision(12));
}

/**
 * The colour scale of an indicator: seven classes with round limits, written under the bar, so that the colour of a
 * country can be matched to its figures (a continuous ramp cannot be read back, least of all in a small picture).
 * The limits lie between equal steps of the figure (of its logarithm, when it spans several orders of magnitude) and
 * equal numbers of countries: equal steps alone would give most of the world one colour.
 */
export function classScale(values, { log = null, good = null, signed = false } = {}) {
  const s = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const pos = s.filter((v) => v > 0);
  const useLog = log ?? (pos.length === s.length && s.length > 4 && quant(s, 0.98) / Math.max(1e-12, quant(s, 0.02)) > 60);
  const tf = useLog ? (v) => Math.log10(Math.max(v, pos[0] || 1e-9)) : (v) => v, inv = useLog ? (x) => 10 ** x : (x) => x;
  /** `n - 1` limits between the classes of the sorted figures `list`. */
  const limits = (list, n) => {
    if (!list.length) return [];
    // a handful of figures (the ages school starts at): a class for each
    const each = [...new Set(list)];
    if (each.length <= n) return each.slice(1);
    const even = useLog ? 0.7 : 0.25;
    const lo = tf(quant(list, 0.02)), hi = tf(quant(list, 0.98));
    const raw = Array.from({ length: n - 1 }, (_, i) => { const q = (i + 1) / n; return inv(even * (lo + (hi - lo) * q) + (1 - even) * tf(quant(list, q))); });
    const out = raw.map((v, i) => round(v, Math.min(i ? v - raw[i - 1] : Infinity, i < raw.length - 1 ? raw[i + 1] - v : Infinity, Math.abs(v)) / 3));
    // a limit with no figure between it and the one before would make an empty class
    let under = 0;
    return out.filter((v) => { const n = list.filter((x) => x < v).length, keep = n > under && n < list.length; if (keep) under = n; return keep; });
  };
  let at, stops;
  if (signed) {
    // zero is always a limit, with the same limits on each side
    const side = limits(s.map(Math.abs).filter(Boolean).sort((a, b) => a - b), DIVERGE.length / 2);
    at = [...side.map((v) => -v).reverse(), 0, ...side];
    const drop = DIVERGE.length / 2 - 1 - side.length;
    stops = DIVERGE.slice(drop, DIVERGE.length - drop);
  } else {
    const all = good === 'high' ? WORSE_BETTER : good === 'low' ? [...WORSE_BETTER].reverse() : FEW_MANY;
    at = limits(s, all.length);
    // fewer classes (an indicator with a handful of different figures) are spread over the same colours
    stops = Array.from({ length: at.length + 1 }, (_, i) => all[at.length ? Math.round((i * (all.length - 1)) / at.length) : all.length - 1]);
  }
  const n = stops.length, pct = (i) => `${((i / n) * 100).toFixed(2)}%`;
  return {
    log: useLog,
    stops,
    color: (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : stops[at.filter((x) => v >= x).length]),
    ticks: at.map((v, i) => [(i + 1) / n, v]),
    gradient: `linear-gradient(90deg, ${stops.map((c, i) => `${c} ${pct(i)}, ${c} ${pct(i + 1)}`).join(', ')})`,
  };
}

export const CAT_COLORS = ['#4d9bff', '#f2a65a', '#84ec78', '#eea8fd', '#f3e8af', '#7decdb', '#ef8997', '#a2a4d8', '#c5c1b6', '#878787'];

const rgbOf = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const light = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
/** How far apart two colours are in light, from 1 (the same) to 21 (black and white). */
export function contrast(a, b) {
  const [x, y] = [a, b].map((c) => light(rgbOf(c)) + 0.05);
  return Math.max(x, y) / Math.min(x, y);
}
/** One class looked at alone: every other class is drawn in this colour, just above the land. */
export const REST = '#2c3643';
/** The colour of the class itself: its own, or, where that is too dark to show over the rest, a lighter one of the same hue.
    A grey or white class would pass for the borders of the countries: it takes a vivid yellow while it is alone. */
export function standOut(hex, ratio = 4.5) {
  if (Math.max(...rgbOf(hex)) - Math.min(...rgbOf(hex)) < 40) return '#ffd23f';
  for (let white = 0; white < 1; white += 0.05) {
    const c = `#${rgbOf(hex).map((v) => Math.round(v + (255 - v) * white).toString(16).padStart(2, '0')).join('')}`;
    if (contrast(c, REST) >= ratio) return c;
  }
  return '#ffffff';
}
