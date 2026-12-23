// The scale of a map, in the lower left corner: a bar with a round distance in kilometres over one in miles,
// worked out where the middle of the map is (a flat map of this projection grows towards the poles).
import { h, retext } from './ui.js';
import { number } from './format.js';
import { imperial } from './units.js';

const KM_PER_MILE = 1.609344;
// the lengths a bar may have: 1, 2 or 5 times a power of ten
export const nice = (max) => {
  const p = 10 ** Math.floor(Math.log10(max));
  return [5, 2, 1].map((m) => m * p).find((v) => v <= max) || p;
};
const fmt = (v, big, small, smallPer) => (v >= 1 ? `${number(v)} ${big}` : `${number(Math.round(v * smallPer))} ${small}`);

/**
 * The coordinates under the pointer, written over the scale (or alone, in the same corner): "-23.55°, -46.63°" (latitude, longitude).
 * Signs and not letters, so that the line reads the same in every language. `set(lat, lon)` on every move, `clear()` when the pointer leaves.
 */
export function coordsReadout() {
  const el = h('div.ms-coords', { hidden: true });
  return {
    el,
    set(lat, lon) {
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90) { el.hidden = true; return; }
      retext(el, `${number(lat, 2)}°, ${number(lon, 2)}°`);
      if (el.hidden) el.hidden = false;
    },
    clear() { if (!el.hidden) el.hidden = true; },
  };
}

/** A scale in units of its own (light-years among the stars): `pick(longest)` gives the { length, text }
 *  of the bar, `set(unitsPerPixel)` after every move. */
export function unitScale(box, pick) {
  const bar = h('div.ms-bar');
  box.appendChild(h('div.map-scale', { 'aria-hidden': 'true' }, bar));
  return {
    set(perPx) {
      if (!Number.isFinite(perPx) || perPx <= 0) return;
      const { length, text } = pick(perPx * 180);
      bar.style.width = `${Math.max(24, length / perPx).toFixed(0)}px`;
      retext(bar, text);
    },
  };
}

/** Adds the scale to a map's box. `set(kmPerPixel)` after every move; `show(false)` where it has no meaning. */
export function mapScale(box) {
  const km = h('div.ms-bar'), mi = h('div.ms-bar');
  // one bar, in the unit of distance chosen
  const coords = coordsReadout();
  const el = h('div.map-scale', { 'aria-hidden': 'true' }, coords.el, imperial('dist') ? mi : km);
  let last = 0;
  box.appendChild(el);
  const draw = (bar, perPx, big, small, smallPer) => {
    const length = nice(perPx * 130); // longest bar of about 130 pixels
    const v = length >= 0.001 ? length : perPx * 60;
    const w = Math.max(24, Math.min(140, v / perPx));
    bar.style.width = `${w.toFixed(0)}px`;
    retext(bar, fmt(v, big, small, smallPer));
  };
  return {
    set(kmPerPx) {
      if (!Number.isFinite(kmPerPx) || kmPerPx <= 0 || kmPerPx === last) return;
      last = kmPerPx;
      draw(km, kmPerPx, 'km', 'm', 1000);
      draw(mi, kmPerPx / KM_PER_MILE, 'mi', 'ft', 5280);
    },
    show(on) { el.hidden = !on; },
    coords,
  };
}
