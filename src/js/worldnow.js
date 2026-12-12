// "The world now": population, births and deaths counted up from the latest yearly figures.
// An estimate: every country's population (mid-2025) moves at its own growth rate, and births and deaths follow
// each country's rate per 1,000 people. Nothing is fetched; the numbers are the site's own data.
import { DB, val } from './data.js';
import { h } from './ui.js';
import { tr } from './i18n.js';
import { number } from './format.js';

const YEAR_S = 365.2425 * 86400;

function base() {
  let pop = 0, growth = 0, births = 0, deaths = 0;
  for (const e of DB.entities) {
    const p = val('pop', e.id);
    if (!p) continue;
    pop += p.v;
    const g = val('pop_growth', e.id), b = val('birth_rate', e.id), d = val('death_rate', e.id);
    if (g) growth += p.v * g.v / 100;
    if (b) births += p.v * b.v / 1000;
    if (d) deaths += p.v * d.v / 1000;
  }
  return { pop, growth, births, deaths };
}

/** The strip of counters; it stops by itself once it leaves the page. */
export function worldNow() {
  const t = base();
  if (!t.pop) return null;
  const t0 = Date.UTC(2025, 6, 1); // the population figures are for mid-2025
  const yearStart = Date.UTC(new Date().getUTCFullYear(), 0, 1);
  const cells = [
    [tr('People alive'), (now) => t.pop + t.growth * (now - t0) / 1000 / YEAR_S, '', 'pop', 'good'],
    [tr('Births this year'), (now) => t.births * (now - yearStart) / 1000 / YEAR_S, '+', 'birth_rate', 'good'],
    [tr('Deaths this year'), (now) => t.deaths * (now - yearStart) / 1000 / YEAR_S, '', 'death_rate', 'bad'],
    [tr('Growth this year'), (now) => (t.births - t.deaths) * (now - yearStart) / 1000 / YEAR_S, '+', 'pop_growth', 'good'],
  ];
  const nums = cells.map(() => h('b.wn-n'));
  const box = h('section.world-now', { 'aria-label': tr('The world now') },
    h('h2.sub-h', tr('The world now')),
    h('div.wn-grid', cells.map(([label, , , map, tone], i) => h('a.wn-cell', { href: `#/maps/${map}` }, h('div.wn-top', h('i.wn-tri', { 'data-tone': tone, 'aria-hidden': 'true' }), nums[i]), h('span', label)))),  // each one leads to the map of that figure, country by country
    h('p.wn-note', tr('An estimate counted from the latest yearly figures of the United Nations and the World Bank, not a measurement.')));
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let seen = false; // the strip is not on the page yet when it is made
  const tick = () => {
    if (box.isConnected) seen = true;
    else if (seen) { clearInterval(timer); return; }
    const now = Date.now();
    cells.forEach(([, f, sign], i) => { nums[i].textContent = (sign || '') + number(Math.floor(f(now))); });
  };
  const timer = setInterval(tick, reduced ? 1000 : 150);
  tick();
  return box;
}
