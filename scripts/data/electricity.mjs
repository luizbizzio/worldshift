// Sockets, voltage and frequency from Wikipedia's table "Mains electricity by country", which
// quotes the list of the International Electrotechnical Commission (World Plugs) row by row
// (CC BY-SA 4.0).
import { nameIndex, readWiki, stripWiki } from './laws.mjs';

const letters = (s) => [...new Set(s.match(/\b[A-O]\b/g) || [])].sort();
const distinct = (a) => [...new Set(a)].sort((x, y) => x - y);

/** { plugs, voltage, frequency } of one table row: what the IEC list says, else the cells. */
export function powerOf(row) {
  const iec = /loc=[^}]*\(([^()]*Hz)\)/.exec(row)?.[1] || '';
  const cells = row.split('\n').filter((l) => /^\|(?![}-])/.test(l)).slice(1).map((l) => stripWiki(l.slice(1).replace(/<br\s*\/?>/gi, ' ; ')));
  const listed = /types? ([^V]*?)(?:, \d|$)/.exec(iec)?.[1];
  const volts = [...(/([\d, ]+) V/.exec(iec)?.[1] || '').matchAll(/\d{3}/g)].map((m) => Number(m[0]));
  const cellVolt = Number(/\d{3}/.exec(cells[2] || '')?.[0]);
  const hz = (s) => [...s.matchAll(/(?<!\d)(50|60)(?!\d)/g)].map((m) => Number(m[1]));
  const iecHz = hz(/([\d, ]+) Hz/.exec(iec)?.[1] || '');
  return {
    plugs: letters(listed || cells[0] || ''),
    voltage: volts.length ? distinct(volts) : cellVolt ? [cellVolt] : [],
    frequency: distinct(iecHz.length ? iecHz : hz(cells[3] || '')),
  };
}

export function buildElectricity(entities) {
  const page = readWiki('Mains_electricity_by_country.json');
  const idx = nameIndex(entities), out = {};
  for (const row of page.text.split(/\n\|-[^\n]*/)) {
    const fm = /\{\{\s*flag(?:country)?\s*\|\s*([^}|]+)/i.exec(row);
    const id = fm && idx[fm[1].trim().toLowerCase()];
    // French Polynesia: the row lists two systems and the IEC list gives no voltage for it
    if (!id || out[id] || id === 'PF') continue;
    const p = powerOf(row.slice(row.indexOf(fm[0]) - 2));
    if (p.plugs.length && p.voltage.length && p.frequency.length) out[id] = { ...p, powerSrc: 'wikitables' };
  }
  if (Object.keys(out).length < 190) throw new Error(`electricity: only ${Object.keys(out).length} rows could be read`);
  return out;
}
