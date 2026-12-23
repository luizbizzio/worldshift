// Deaths in organised violence since 1989: the events of the Uppsala Conflict Data Program (UCDP GED, CC BY 4.0),
// gathered by quarter of a degree and by kind of violence, with the deaths of each year, and the totals of each country.
import path from 'node:path';
import { RAW, log } from '../lib/util.mjs';
import { openZip } from '../lib/zip.mjs';

const KIND = { 1: 'State conflict', 2: 'Conflict between groups', 3: 'Attack on civilians' };
// UCDP's country is kept, under the name it has today (the country most of its places lie in, except for these)
const NAMED = { Israel: 'IL', 'Serbia (Yugoslavia)': 'RS', Botswana: 'BW' };
// what UCDP counts under one name and is more than one country or territory today: there each place decides
const DIVIDED = new Set(['Israel', 'Serbia (Yugoslavia)', 'Russia (Soviet Union)', 'Sudan', 'Ethiopia', 'Indonesia', 'Morocco']);
const CELL = 0.25;
const deg = (v) => Math.round(Number(v) * 100) / 100;

/** The records of a large CSV one after another, with the wanted columns only (the file is close to 300 MB). */
function* records(buffer, wanted) {
  const text = buffer.toString('utf8');
  let at = text.charCodeAt(0) === 0xfeff ? 1 : 0, cols = null;
  while (at < text.length) {
    const row = [];
    for (;;) {
      if (text[at] === '"') {
        let end = at + 1, quoted = false;
        for (;;) { end = text.indexOf('"', end); if (end < 0) throw new Error('conflicts: a quote is left open'); if (text[end + 1] !== '"') break; quoted = true; end += 2; }
        row.push(quoted ? text.slice(at + 1, end).replaceAll('""', '"') : text.slice(at + 1, end));
        at = end + 1;
      } else {
        let end = at;
        while (end < text.length && text[end] !== ',' && text[end] !== '\n' && text[end] !== '\r') end++;
        row.push(text.slice(at, end));
        at = end;
      }
      if (text[at] === ',') { at++; continue; }
      if (text[at] === '\r') at++;
      at++;
      break;
    }
    if (!cols) {
      cols = wanted.map((w) => { const i = row.indexOf(w); if (i < 0) throw new Error(`conflicts: no column ${w}`); return i; });
      continue;
    }
    if (row.length > 1) yield cols.map((i) => row[i]);
  }
}

/** `where(lon, lat)` tells the country of a point. */
export function buildConflicts(where, ids) {
  const zip = openZip(path.join(RAW, 'ucdp', 'ged261-csv.zip'));
  const cells = new Map(), votes = {}, loose = new Map(), countries = {}, found = new Map();
  const at = (x, z) => {
    const key = `${deg(x)}|${deg(z)}`;
    if (!found.has(key)) { const id = where(x, z); found.set(key, ids.includes(id) ? id : ''); }
    return found.get(key);
  };
  const count = (id, y, k, deaths) => { if (id) ((countries[id] ||= {})[y] ||= [0, 0, 0])[k - 1] += deaths; };
  let events = 0, total = 0;
  for (const [year, type, precision, place, lat, lon, country, best] of records(zip.read(zip.entries.find((e) => e.name.endsWith('.csv')).name), ['year', 'type_of_violence', 'where_prec', 'adm_1', 'latitude', 'longitude', 'country', 'best'])) {
    const y = Number(year), k = Number(type), deaths = Number(best), x = Number(lon), z = Number(lat);
    if (!KIND[k] || !(y >= 1989) || !(deaths >= 0) || Math.abs(z) > 90 || Math.abs(x) > 180) throw new Error(`conflicts: unexpected record ${[year, type, lat, lon, best]}`);
    events++; total += deaths;
    // 6 and 7: known only by country, or somewhere at sea. They count for the country and get no dot
    const vague = Number(precision) >= 6, id = vague ? '' : at(x, z);
    if (id) { const v = (votes[country] ||= {}); v[id] = (v[id] || 0) + 1; }
    if (id && DIVIDED.has(country)) count(id, y, k, deaths);
    else {
      const key = `${country}|${y}|${k}`;
      loose.set(key, (loose.get(key) || 0) + deaths);
    }
    if (vague) continue;
    const key = `${k}|${Math.floor(x / CELL)}|${Math.floor(z / CELL)}`;
    if (!cells.has(key)) cells.set(key, { k, country, spots: new Map(), n: 0, deaths: 0, years: {} });
    const c = cells.get(key);
    c.n++; c.deaths += deaths;
    c.years[y] = (c.years[y] || 0) + deaths;
    const spot = `${deg(x)}|${deg(z)}|${place}`;
    c.spots.set(spot, (c.spots.get(spot) || 0) + deaths);
  }
  const idOf = { ...Object.fromEntries(Object.entries(votes).map(([name, v]) => [name, Object.entries(v).sort((a, b) => b[1] - a[1])[0][0]])), ...NAMED };
  for (const [key, deaths] of loose) { const [name, y, k] = key.split('|'); count(idOf[name], y, Number(k), deaths); }
  // a square stands where most of its deaths were; squares without a recorded death are left out
  const rows = [...cells.values()].filter((c) => c.deaths > 0).map((c) => {
    const [x, z, place] = [...c.spots].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0].split('|');
    const years = Object.fromEntries(Object.entries(c.years).filter(([, v]) => v > 0));
    return [Number(x), Number(z), KIND[c.k], c.deaths, place, (DIVIDED.has(c.country) && at(Number(x), Number(z))) || idOf[c.country] || '', years];
  }).sort((a, b) => a[3] - b[3] || a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]));
  if (events < 400000 || rows.length < 10000 || Object.keys(countries).length < 80) throw new Error(`conflicts: only ${events} events, ${rows.length} squares`);
  log(`conflicts: ${events} events, ${total} deaths, ${rows.length} squares, ${Object.keys(countries).length} countries`);
  return { cols: ['lon', 'lat', 'kind', 'deaths', 'place', 'country', 'years'], rows, countries };
}
