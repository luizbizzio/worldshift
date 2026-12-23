// The works that the Wikipedia tables used here cite most. The data is read from Wikipedia, which keeps its
// credit (CC BY-SA 4.0); this only says where its editors took it from.
import { tr } from './i18n.js';

const CITES = { visas: 'Timatic', wikitables: 'IEC World Plugs', wikiports: 'Lloyd’s List, World Shipping Council' }; // i18n-ignore: proper names

/** "Wikipedia, mostly citing Timatic" for a source of scripts/sources.mjs; null for the others. */
export const citing = (key) => (CITES[key] ? tr('Wikipedia, mostly citing {source}', { source: CITES[key] }) : null);
