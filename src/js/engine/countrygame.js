// The country of the day: find a country from its outline in six guesses, told how far and in which direction it is,
// then answer what is asked about it. No page here (src/js/views/quizcountry.js draws it), so the tests can run it.
import { DB, val, isSovereign } from '../data.js';
import { outlineOf } from '../geo.js';
import { fmt } from '../format.js';
import { rng, shuffle, distractors, capitalChoices, nearestCapital, photoOf, photoCountries } from './quiz.js';

export const GUESSES = 6;
const RAD = Math.PI / 180;
/** No two places are farther apart than half the way round the Earth. */
const FARTHEST = 20015;

/** The middle of a country: that of its outline, or its capital where it is too small to have one. */
export function middle(id) {
  const o = outlineOf(id)?.o, c = DB.standards[id]?.capitals?.[0];
  return o ? [o[0], o[1]] : c?.lat != null ? [c.lon, c.lat] : null;
}

/** From a guess to the answer: the kilometres, the direction (degrees from north, clockwise) and how near it is (0 to 100). */
export function hint(guess, answer) {
  if (guess === answer) return { km: 0, turn: 0, near: 100 };
  const [lon1, lat1] = middle(guess).map((v) => v * RAD), [lon2, lat2] = middle(answer).map((v) => v * RAD);
  const d = lon2 - lon1;
  const km = 6371 * Math.acos(Math.min(1, Math.max(-1, Math.sin(lat1) * Math.sin(lat2) + Math.cos(lat1) * Math.cos(lat2) * Math.cos(d))));
  const turn = Math.atan2(Math.sin(d) * Math.cos(lat2), Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(d)) / RAD;
  return { km, turn: (turn + 360) % 360, near: Math.min(99, Math.floor(100 * (1 - km / FARTHEST))) };
}

/** The countries that can be asked: those with an outline large enough to recognise. */
export const askable = () => DB.entities.filter((e) => isSovereign(e.id) && (outlineOf(e.id)?.d.length || 0) > 120).map((e) => e.id).sort();

/** The country of a day ('2026-12-23'), the same for everyone: every country comes once before any comes again. */
export function countryOfDay(date) {
  const ids = askable();
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
  return shuffle(rng(7919 + Math.floor(day / ids.length)), ids)[day % ids.length];
}

/** What is asked after the country is found, always the same for the same country and seed. */
export function bonusRounds(id, seed) {
  const r = rng(seed);
  const rounds = [];
  const neighbours = DB.byId[id].neighbors.filter(isSovereign);
  if (neighbours.length) rounds.push({ kind: 'neighbours', answers: neighbours });
  else { const q = nearestCapital(r, id); if (q) rounds.push({ kind: 'nearest', ...q }); }
  rounds.push({ kind: 'flag', options: shuffle(r, [id, ...distractors(r, id, 5)]).map((x) => ({ id: x })), answer: id });
  const capital = capitalChoices(r, id);
  if (capital) rounds.push({ kind: 'capital', ...capital });
  const pop = val('pop', id);
  if (pop) {
    const at = Math.floor(r() * 4);
    rounds.push({ kind: 'population', answer: String(at), options: [0, 1, 2, 3].map((i) => ({ id: String(i), label: fmt(DB.ind.pop, i === at ? pop.v : Number((pop.v * 2.6 ** (i - at)).toPrecision(3))) })) });
  }
  if (photoOf(r, id)) {
    const others = shuffle(r, photoCountries().filter((x) => x !== id && isSovereign(x))).slice(0, 3);
    rounds.push({ kind: 'photo', answer: id, options: shuffle(r, [id, ...others]).map((x) => ({ id: x, photo: photoOf(r, x) })) });
  }
  return rounds;
}
