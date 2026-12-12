// Metro systems of the world: the table of the English Wikipedia article "List of metro systems" (CC BY-SA 4.0)
// with the coordinates of each city (or of the system) from Wikidata (CC0).
import fs from 'node:fs';
import path from 'node:path';
import { RAW, readJSON, log } from '../lib/util.mjs';

const clean = (s) => {
  let t = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/g, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '').replace(/<br\s*\/?>/gi, ' ').replace(/<!--|-->/g, '').replace(/<\/?ref\b[^>]*>/g, '');
  // {{cvt|18.5|km|mi}} is its first number, {{flag|Algeria}} the name of the country; any other template goes, the innermost first
  t = t.replace(/\{\{\s*(?:cvt|convert)\s*\|\s*([\d.,]+)[^{}]*\}\}/gi, '$1').replace(/\{\{\s*flag(?:icon)?\s*\|\s*([^{}|]+)[^{}]*\}\}/gi, '$1')
  t = t.replace(/\{\{\s*sort\s*\|[^{}|]*\|([^{}]*)\}\}/gi, '$1'); // {{sort|Korea, South| South Korea}}
  for (let i = 0; i < 8 && /\{\{[^{}]*\}\}/.test(t); i++) t = t.replace(/\{\{[^{}]*\}\}/g, '');
  return t;
};
const link = (s) => { const m = /\[\[([^\]|#]+)(?:\|([^\]]+))?\]\]/.exec(s || ''); return m ? { title: m[1].trim().replace(/^./, (x) => x.toUpperCase()), text: (m[2] || m[1]).trim() } : null; };
const plain = (s) => String(s || '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/'''?/g, '').replace(/&nbsp;/g, ' ').replace(/<[^>]+>/g, '').replace(/[<>]/g, '').trim();
const firstNumber = (s) => { const m = /\d[\d,]*(?:\.\d+)?/.exec(plain(s)); return m ? Number(m[0].replace(/,/g, '')) : null; };

/** The cells of a row, as { text, rows }: lines that start with "|", the attributes before a "|" dropped (rowspan kept). */
function cells(row) {
  return row.split(/\n\|(?![-}+])/).slice(1).map((c) => {
    const attrs = /^\s*((?:[a-z-]+\s*=\s*(?:"[^"]*"|[^\s"|]+)(?:\s+|(?=\|)))+)\|(?!\|)/i.exec(c);
    return { text: (attrs ? c.slice(attrs[0].length) : c).trim(), rows: Number((/rowspan\s*=\s*"?(\d+)/i.exec(attrs?.[1] || '') || [])[1]) || 1 };
  });
}

/** [{ system (article), name, city (article), cityName, country, opened, expanded, stations, km, riders }] */
export function parseMetros(wikitext) {
  const table = clean(wikitext).split('{|')[1]?.split('\n|}')[0];
  if (!table) throw new Error('metros: no table in the article');
  const out = [];
  const carried = []; // cells that reach down into the next rows (a country with several cities), by column
  for (const row of table.split(/\n\|-[^\n]*/).slice(1)) {
    const own = cells(`\n${row.trim()}`);
    const c = [];
    for (let col = 0, next = 0; col < 8; col++) {
      if (carried[col]?.left > 0) { c.push(carried[col].text); carried[col].left--; continue; }
      const cell = own[next++];
      if (!cell) break;
      c.push(cell.text);
      if (cell.rows > 1) carried[col] = { text: cell.text, left: cell.rows - 1 };
    }
    if (c.length < 7) continue;
    const system = link(c[0]), city = link(c[1]);
    if (!system) continue;
    out.push({
      system: system.title, name: system.text, city: city?.title || null, cityName: city?.text || plain(c[1]), country: plain(c[2]).replace(/\s+/g, ' '),
      opened: Number((/(1[89]\d\d|20\d\d)/.exec(plain(c[3])) || [])[1]) || null, expanded: Number((/(1[89]\d\d|20\d\d)/.exec(plain(c[4])) || [])[1]) || null,
      stations: firstNumber(c[5]), km: firstNumber(c[6]), riders: c[7] ? firstNumber(c[7]) : null,
    });
  }
  return out;
}

/** A country's code from the name the article gives it (the names of Natural Earth and a few the article spells otherwise). */
function countryIds() {
  const world = readJSON(path.join(RAW, 'naturalearth', 'ne_50m_admin_0_countries.geojson')).features;
  const known = new Map(world.filter((f) => /^[A-Z]{2}$/.test(f.properties.ISO_A2_EH)).flatMap((f) => [f.properties.NAME, f.properties.ADMIN, f.properties.NAME_LONG].map((n) => [n, f.properties.ISO_A2_EH])));
  for (const [n, id] of [['Turkey', 'TR'], ['Russia', 'RU'], ['Vietnam', 'VN'], ['South Korea', 'KR'], ['North Korea', 'KP'], ['Czech Republic', 'CZ'], ['Czechia', 'CZ'], ['United States', 'US'], ['United Kingdom', 'GB'], ['Hong Kong', 'HK'], ['Macau', 'MO'], ['Taiwan', 'TW'], ['Iran', 'IR'], ['Syria', 'SY'],
    ['Laos', 'LA'], ['Moldova', 'MD'], ['Ivory Coast', 'CI'], ['Netherlands', 'NL'], ['The Netherlands', 'NL'], ['Bosnia and Herzegovina', 'BA'], ['North Macedonia', 'MK'], ['Myanmar', 'MM'], ['Brunei', 'BN'], ['Eswatini', 'SZ'], ['Republic of Ireland', 'IE'], ['Ireland', 'IE'], ['Serbia', 'RS'], ['Palestine', 'PS']]) known.set(n, id);
  const missing = new Set();
  return { missing, idOf: (name) => { const n = String(name).trim(); if (n && !known.has(n)) missing.add(n); return known.get(n) || ''; } };
}

/** Layer rows: [lon, lat, name, city, country, opened, expanded, stations, km, riders]. */
export function buildMetros() {
  const { idOf, missing } = countryIds();
  const dir = path.join(RAW, 'metros');
  if (!fs.existsSync(path.join(dir, 'list.json')) || !fs.existsSync(path.join(dir, 'coords.json'))) throw new Error('metros: run `npm run fetch metros`');
  const systems = parseMetros(readJSON(path.join(dir, 'list.json')).parse.wikitext);
  const to = Object.fromEntries(fs.readdirSync(dir).filter((f) => /^redirects-\d+\.json$/.test(f)).flatMap((f) => readJSON(path.join(dir, f)).query.redirects || []).map((r) => [r.from, r.to]));
  const at = {};
  for (const b of readJSON(path.join(dir, 'coords.json')).results.bindings) {
    const m = /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(b.coord.value);
    if (m) at[b.title.value] ||= [Number(m[1]), Number(m[2])];
  }
  const find = (title) => (title ? at[to[title] || title] || at[title] : null);
  const rows = [], lost = [], seen = new Set();
  for (const s of systems) {
    const where = find(s.city) || find(s.system);
    const key = `${s.system}`;
    if (!where || seen.has(key) || !(s.km > 0)) { if (!where) lost.push(s.name); continue; }
    seen.add(key);
    rows.push([Math.round(where[0] * 100) / 100, Math.round(where[1] * 100) / 100, s.name, s.cityName, idOf(s.country), s.opened, s.expanded, s.stations, Math.round(s.km * 10) / 10, s.riders]);
  }
  if (rows.length < 120) throw new Error(`metros: only ${rows.length} systems placed (${lost.length} without coordinates: ${lost.slice(0, 10).join(', ')})`);
  log(`metros: ${rows.length} systems; no coordinates for ${lost.join(', ') || 'none'}; countries not matched: ${[...missing].join('; ') || 'none'}`);
  return { cols: ['lon', 'lat', 'name', 'city', 'country', 'year', 'expanded', 'stations', 'km', 'riders'], rows: rows.sort((a, b) => a[8] - b[8] || a[2].localeCompare(b[2])) };
}
