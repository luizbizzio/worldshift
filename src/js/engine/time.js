import { tr } from '../i18n.js';
// Geological periods (International Commission on Stratigraphy): name and start, in million years ago.
export const PERIODS = [[tr('Quaternary'), 2.58], [tr('Neogene'), 23.04], [tr('Paleogene'), 66], [tr('Cretaceous'), 143.1], [tr('Jurassic'), 201.4], [tr('Triassic'), 251.902], [tr('Permian'), 298.9], [tr('Carboniferous'), 358.86], [tr('Devonian'), 419.62], [tr('Silurian'), 443.1], [tr('Ordovician'), 486.85], [tr('Cambrian'), 538.8], [tr('Precambrian'), 4600]]
  .map(([name, start]) => ({ name, start }));
export const periodOf = (age) => PERIODS.find((p) => age <= p.start) || PERIODS[PERIODS.length - 1];
