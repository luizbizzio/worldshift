// The units the visitor reads measures in. The data stays metric; values are converted only when shown.
// The choice is kept in this browser; without one, a browser set to US English (or Liberia, Myanmar) gets imperial.
import { store } from './store.js';

/** Each choice: [metric symbol, imperial symbol]. */
export const KINDS = { temp: ['°C', '°F'], dist: ['km, m', 'mi, ft'], speed: ['km/h', 'mph'], area: ['km²', 'mi²'], weight: ['kg', 'lb'] };

const IMPERIAL_REGIONS = /-(US|LR|MM)\b/i;
const autoImperial = () => IMPERIAL_REGIONS.test((typeof navigator !== 'undefined' && navigator.language) || '');

/** { sys: 'auto' | 'metric' | 'imperial', temp?: 0 | 1, … }: a kind that is set wins over the system. */
export const unitPrefs = () => store.pref('units') || { sys: 'auto' };
export const saveUnitPrefs = (p) => store.pref('units', p);

export function imperial(kind, prefs = unitPrefs()) {
  if (prefs[kind] !== undefined) return prefs[kind] === 1;
  return prefs.sys === 'imperial' || (prefs.sys !== 'metric' && autoImperial());
}

// metric unit of the data → [kind, imperial unit, conversion, conversion of a difference between two values]
const times = (k) => [(v) => v * k, (v) => v * k];
const CONVERT = {
  '°C': ['temp', '°F', (v) => v * 1.8 + 32, (v) => v * 1.8],
  km: ['dist', 'mi', ...times(0.621371)],
  'route-km': ['dist', 'route-mi', ...times(0.621371)],
  m: ['dist', 'ft', ...times(3.28084)],
  'km/h': ['speed', 'mph', ...times(0.621371)],
  'km²': ['area', 'mi²', ...times(0.386102)],
  'people/km²': ['area', 'people/mi²', ...times(2.589988)],
  'kg/year': ['weight', 'lb/year', ...times(2.204623)],
};

/** The value and unit to show for a metric value: unchanged when the unit has no imperial form or metric is chosen.
 * `delta` for a difference between two values (a difference of 1 °C is 1.8 °F, not 33.8 °F). */
export function convert(v, unit, delta = false) {
  const c = CONVERT[unit];
  if (!c || !imperial(c[0])) return { v, unit, changed: false };
  return { v: (delta ? c[3] : c[2])(v), unit: c[1], changed: true };
}
