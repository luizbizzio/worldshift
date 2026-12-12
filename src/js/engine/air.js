import { tr } from '../i18n.js';
// The bands of the European air quality index (European Environment Agency): [up to, name, colour].
export const AIR_BANDS = [[20, tr('Good'), '#50d8c8'], [40, tr('Fair'), '#58b96b'], [60, tr('Moderate'), '#e8d84a'], [80, tr('Poor'), '#f2813f'], [100, tr('Very poor'), '#d8404f'], [Infinity, tr('Extremely poor'), '#a455c8']];

export const airBand = (index) => AIR_BANDS.find(([to]) => index <= to)[1];
