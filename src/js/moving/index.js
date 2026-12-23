// The moving ways to look at a map: ?era= of the map says which (m.eras in src/js/maplayers.js).
import { bottles } from './bottles.js';
import { seasons } from './seasons.js';
import { shadow } from './shadow.js';
import { wave } from './wave.js';
import { auroras } from './auroras.js';
import { towers } from './towers.js';
import { tides } from './tides.js';
import { migration } from './migration.js';
import { wheel } from './wheel.js';
import { growth } from './growth.js';
import { journeys } from './journeys.js';
import { giants } from './giants.js';
import { bourses } from './bourses.js';

const TALES = {
  'currents:bottle': bottles, 'cyclones:season': seasons, 'eclipses:shadow': shadow, 'tsunamis:wave': wave, 'aurora:past': auroras, 'skyscrapers:side': towers, 'tides:now': tides,
  // maps that only move
  'migration:': migration, 'migration:wheel': wheel, 'citygrowth:': growth, 'journeys:': journeys, 'multinationals:': giants, 'bourses:': bourses,
};
/** The view of a map for an ?era=, or undefined. */
export const taleOf = (id, era) => (Object.hasOwn(TALES, `${id}:${era}`) ? TALES[`${id}:${era}`] : undefined);
