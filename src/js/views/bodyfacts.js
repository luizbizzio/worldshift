// The same four figures under the map of the Moon and of each planet, so that they can be compared.
// From NASA's Planetary Fact Sheet.
import { h } from '../ui.js';
import { number } from '../format.js';
import { imperial } from '../units.js';
import { tr, trn } from '../i18n.js';

const EARTH = 12756; // km across
// km across, million km from the Sun, hours from noon to noon, days of one orbit
const BODIES = {
  mercury: [4879, 57.9, 4222.6, 88],
  venus: [12104, 108.2, 2802, 224.7],
  moon: [3475, 149.6, 708.7, 27.3],
  mars: [6792, 228, 24.7, 687],
  saturn: [120536, 1432, 10.7, 10747],
};

const days = (n) => trn(Math.round(n * 10) / 10, '{n} day', '{n} days');

export function bodyFacts(id) {
  const [across, sun, day, year] = BODIES[id], mi = imperial('dist'), per = mi ? 1.609344 : 1;
  const tile = (label, value, more) => h('div.body-fact', h('span.body-fact-label', label), h('b', value), more ? h('span.body-fact-more', more) : null);
  return h('div.body-facts',
    tile(tr('Diameter'), `${number(Math.round(across / per))} ${mi ? 'mi' : 'km'}`, tr('{n} times the Earth’s', { n: number(across / EARTH, 2) })),
    tile(tr('From the Sun'), mi ? tr('{n} million miles', { n: number(sun / per, 1) }) : tr('{n} million km', { n: number(sun, 1) }), tr('{n} times the Earth’s', { n: number(sun / 149.6, 2) })),
    tile(tr('A day, noon to noon'), day < 48 ? `${number(day, 1)} h` : days(Math.round(day / 24))),
    id === 'moon'
      ? tile(tr('Once round the Earth'), days(year))
      : tile(tr('A year'), year > 1000 ? tr('{n} Earth years', { n: number(year / 365.25, 1) }) : days(year)),
  );
}
