// Blood types by country: the table of the English Wikipedia article (CC BY-SA 4.0), which gathers
// the shares of the eight ABO and Rh types from studies of different years.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, readJSON, log } from '../lib/util.mjs';
import { nameKey } from './extras.mjs';

const FILE = 'wikitables/Blood_type_distribution_by_country.json';
// the order of the table's columns
export const BLOOD = ['O+', 'A+', 'B+', 'AB+', 'O−', 'A−', 'B−', 'AB−'];
const OTHER_NAMES = { 'Bosnia and Herzegovina': 'BA', 'Czech Republic': 'CZ', 'Democratic Republic of the Congo': 'CD', 'Republic of the Congo': 'CG', 'Ivory Coast': 'CI', Turkey: 'TR', Russia: 'RU',
  Vietnam: 'VN', Iran: 'IR', 'South Korea': 'KR', 'North Korea': 'KP', Syria: 'SY', Laos: 'LA', Bolivia: 'BO', Venezuela: 'VE', Tanzania: 'TZ', Moldova: 'MD', 'North Macedonia': 'MK', DRC: 'CD',
  Taiwan: 'TW', 'Hong Kong': 'HK', Macau: 'MO', 'Cape Verde': 'CV', Eswatini: 'SZ', Gambia: 'GM', 'The Gambia': 'GM', Bahamas: 'BS', 'State of Palestine': 'PS', Palestine: 'PS', Brunei: 'BN' };

/** The cells of a row of the table, without references, templates and styles. */
function cells(row) {
  const clean = row.replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!--|-->/g, '').replace(/<\/?ref\b[^>]*>/g, '');
  return clean.split(/\n\s*[|!](?![-}+])|\|\|/).map((c) => {
    // a cell may start with its style: style="…" | value
    const t = c.replace(/\{\{(?!flag)[^{}]*\}\}/gi, '').trim();
    return /^(style|align|class|data-)[^|{[]*\|/i.test(t) ? t.slice(t.indexOf('|') + 1).trim() : t;
  });
}

export function parseBlood(text, nameToId) {
  const start = text.indexOf('{| class="wikitable');
  const table = text.slice(start, text.indexOf('\n|}', start));
  const out = {}, unknown = [];
  for (const row of table.split(/\n\|-[^\n]*/)) {
    const flag = /\{\{\s*(?:flag|flagcountry|flaglist)\s*\|\s*([^}|]+)/i.exec(row);
    if (!flag) continue;
    const name = flag[1].trim();
    const id = nameToId[nameKey(name)];
    const shares = cells(row).filter((c) => /^[<~]?\s*\d+(\.\d+)?\s*%/.test(c)).map((c) => Number(/\d+(\.\d+)?/.exec(c)[0]));
    if (!id) { if (shares.length === 8) unknown.push(name); continue; }
    const total = shares.reduce((s, v) => s + v, 0);
    // eight shares that add up to the whole, within what rounding allows
    if (shares.length === 8 && total > 96 && total < 104) out[id] = shares;
  }
  return { shares: out, unknown };
}

export function loadBlood(store, entities, standards, year) {
  if (!fs.existsSync(path.join(RAW, FILE))) return;
  const nameToId = {};
  for (const e of entities) for (const n of [e.name, ...(e.aliases || [])]) nameToId[nameKey(n)] = e.id;
  for (const [n, id] of Object.entries(OTHER_NAMES)) nameToId[nameKey(n)] = id;
  const { shares, unknown } = parseBlood(readJSON(path.join(RAW, FILE)).parse.wikitext, nameToId);
  const n = Object.keys(shares).length;
  if (n < 90) throw new Error(`blood types: only ${n} countries read`);
  for (const [id, s] of Object.entries(shares)) {
    if (!standards[id]) continue;
    standards[id].blood = BLOOD[s.indexOf(Math.max(...s))];
    standards[id].bloodShares = s;
    for (const [key, v] of [['blood_o', s[0] + s[4]], ['blood_a', s[1] + s[5]], ['blood_b', s[2] + s[6]], ['blood_ab', s[3] + s[7]], ['blood_neg', s[4] + s[5] + s[6] + s[7]]]) {
      store.set(key, id, year, Math.round(v * 100) / 100);
    }
  }
  log(`blood types: ${n} countries${unknown.length ? `; names not matched: ${unknown.join('; ')}` : ''}`);
}
