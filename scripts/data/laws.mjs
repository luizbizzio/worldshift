// Practical rules per country: minimum paid leave (World Bank, Employing Workers), paid
// public holidays (Wikipedia tables, CC BY-SA 4.0), road-traffic convention membership (UN Treaty
// Collection) and main international airports (OurAirports, public domain).
import fs from 'node:fs';
import path from 'node:path';
import { RAW, readJSON, parseCSVObjects, log, stripTags, stripComments, stripRefs } from '../lib/util.mjs';
import { readXLSX } from '../lib/xlsx.mjs';

const ALIASES = {
  'ivory coast': 'CI', "côte d'ivoire": 'CI', 'east timor': 'TL', 'timor-leste': 'TL', 'the gambia': 'GM', 'gambia': 'GM', 'the bahamas': 'BS', 'bahamas': 'BS',
  'vatican city': 'VA', 'holy see': 'VA', 'czech republic': 'CZ', 'czechia': 'CZ', 'north korea': 'KP', 'south korea': 'KR', 'republic of korea': 'KR',
  "democratic people's republic of korea": 'KP', 'republic of the congo': 'CG', 'congo': 'CG', 'democratic republic of the congo': 'CD', 'cape verde': 'CV', 'cabo verde': 'CV',
  'eswatini': 'SZ', 'swaziland': 'SZ', 'macau': 'MO', 'palestine': 'PS', 'state of palestine': 'PS', 'taiwan': 'TW', 'kosovo': 'XK', 'micronesia': 'FM',
  'federated states of micronesia': 'FM', 'micronesia (federated states of)': 'FM', 'são tomé and príncipe': 'ST', 'sao tome and principe': 'ST', 'turkey': 'TR', 'türkiye': 'TR',
  'russia': 'RU', 'russian federation': 'RU', 'iran': 'IR', 'iran (islamic republic of)': 'IR', 'syria': 'SY', 'syrian arab republic': 'SY', 'vietnam': 'VN', 'viet nam': 'VN',
  'laos': 'LA', "lao people's democratic republic": 'LA', 'moldova': 'MD', 'republic of moldova': 'MD', 'tanzania': 'TZ', 'united republic of tanzania': 'TZ',
  'bolivia': 'BO', 'bolivia (plurinational state of)': 'BO', 'venezuela': 'VE', 'venezuela (bolivarian republic of)': 'VE', 'brunei': 'BN', 'brunei darussalam': 'BN',
  'united kingdom of great britain and northern ireland': 'GB', 'united kingdom': 'GB', 'united states of america': 'US', 'united states': 'US',
  'congo, republic of the': 'CG', 'congo, democratic republic of the': 'CD', 'saint kitts and nevis': 'KN', 'saint lucia': 'LC', 'saint martin': 'MF',
  'saint vincent and the grenadines': 'VC', 'us virgin islands': 'VI', 'united states virgin islands': 'VI',
  'north macedonia': 'MK', 'netherlands (kingdom of the)': 'NL', 'netherlands': 'NL', 'myanmar': 'MM', 'burma': 'MM', 'hong kong': 'HK', 'kyrgyzstan': 'KG',
};

export function nameIndex(entities) {
  const idx = { ...ALIASES };
  for (const e of entities) for (const n of [e.name, ...(e.aliases || [])]) idx[n.toLowerCase()] ??= e.id;
  return idx;
}

export const stripWiki = (s) => stripTags(stripComments(stripRefs(s))
  .replace(/\{\{(?:refn|efn|sfn|citation needed|cn|notetag)[\s\S]*?\}\}/gi, '')
  .replace(/\{\{(?:nowrap|nobr)\|([^{}]*)\}\}/gi, '$1')
  .replace(/\{\{[^{}]*\}\}/g, '').replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
  .replace(/'''?/g, '').replace(/<br\s*\/?>/gi, ' ')).replace(/&nbsp;|&thinsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** Removes a leading cell-attribute block such as `style="…" |` */
const cellValue = (c) => {
  const m = /^\s*((?:[a-z-]+\s*=\s*("[^"]*"|[^\s"|]+)(?:\s+|(?=\|)))+)\|(?!\|)/i.exec(c);
  return m ? c.slice(m[0].length) : c;
};

/** Rows of a wikitable that start with a {{flag|Country}} cell → [{ id, cells: [text…] }] */
export function flagRows(wikitext, idx) {
  const out = [];
  for (const row of wikitext.split(/\n\|-[^\n]*/)) {
    const fm = /\{\{\s*flag(?:country|u|deco)?\s*\|\s*([^}|]+)/i.exec(row);
    if (!fm) continue;
    const id = idx[fm[1].trim().toLowerCase()];
    if (!id) continue;
    // cells: lines beginning with | (not |} ), inline || separators, continuation lines appended
    const lines = row.slice(row.indexOf(fm[0])).split('\n');
    const cells = [];
    lines.forEach((l, i) => {
      if (i === 0) { const rest = l.split('||').slice(1); cells.push(...rest); return; }
      if (/^\|\}/.test(l)) return;
      if (/^[|!]/.test(l)) cells.push(...l.slice(1).split('||'));
      else if (cells.length) cells[cells.length - 1] += '\n' + l;
    });
    out.push({ id, cells: cells.map((c) => stripWiki(cellValue(c))) });
  }
  return out;
}

const nums = (s) => (s.match(/\d+(?:\.\d+)?/g) || []).map(Number);

export function readWiki(file) {
  const f = path.join(RAW, 'wikitables', file);
  if (!fs.existsSync(f)) return null;
  const j = readJSON(f);
  return j.parse ? { text: j.parse.wikitext, rev: j.parse.revid, title: j.parse.title } : null;
}

function parseTreaty(file, idx) {
  const f = path.join(RAW, 'treaties', file);
  if (!fs.existsSync(f)) return new Set();
  const html = fs.readFileSync(f, 'utf8');
  const set = new Set();
  for (const m of html.matchAll(/<tr class="trB(?:White|GGrey)">\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>/g)) {
    const name = stripTags(m[1].replace(/<sup[\s\S]*?<\/sup>/gi, '')).replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    const ratified = /\d{4}/.test(m[3]);
    const id = idx[name];
    if (id && ratified) set.add(id);
  }
  return set;
}

// Raised since that edition. Mexico, from 1 January 2023: https://www.dof.gob.mx/nota_detalle.php?codigo=5675889&fecha=27/12/2022
const LEAVE_SINCE = { MX: [12, 22] };

/** Paid leave the law gives at the least, in working days: { ISO2: [after 1 year in the job, after 10 years] }.
 *  The rules are those of 1 May 2019, the last edition; the economies it measures in two cities count once. */
export function paidLeave(iso3to2) {
  const OLD = { ZAR: 'CD', KSV: 'XK', ROM: 'RO', TMP: 'TL', WBG: 'PS' };
  const rows = readXLSX(path.join(RAW, 'employing-workers', 'panel.xlsx'))['EW04-EW20']();
  const at = rows.findIndex((r) => r.includes('Economy Code'));
  const col = (start) => rows[at].findIndex((h) => String(h || '').startsWith(start));
  const [code, year, one, ten] = ['Economy Code', 'EW Year', 'Paid annual leave for a worker with 1 year', 'Paid annual leave for a worker with 10 years'].map(col);
  const out = {};
  for (const r of rows.slice(at + 1)) {
    const id = OLD[r[code]] || iso3to2[r[code]];
    const a = Number(r[one]), b = Number(r[ten]);
    if (!id || Number(r[year]) !== 2020 || r[one] == null || r[one] === '' || !Number.isFinite(a)) continue;
    // a figure above 60 days (Somalia, 150 after ten years) is a slip of the table
    out[id] = [Math.round(a), b >= a && b <= 60 ? Math.round(b) : Math.round(a)];
  }
  if (Object.keys(out).length < 180) throw new Error(`paid leave: only ${Object.keys(out).length} countries`);
  return { ...out, ...LEAVE_SINCE };
}

export function buildLaws(entities, cities = {}, iso3to2 = {}) {
  const idx = nameIndex(entities);
  const ids = new Set(entities.map((e) => e.id));
  const laws = {};
  const L = (id) => (laws[id] ||= {});
  const meta = {};

  // the paid public holidays of the Wikipedia table stand in where the calendar of a country is missing
  const holidays = {};
  const lv = readWiki('List_of_minimum_annual_leave_by_country.json');
  if (lv) {
    meta.holidays = { title: lv.title, rev: lv.rev };
    for (const r of flagRows(lv.text, idx)) { const n = nums(r.cells[1] || '')[0]; if (n > 0 && n <= 40) holidays[r.id] = n; }
  }
  for (const [id, [days, later]] of Object.entries(paidLeave(iso3to2))) L(id).leave = { days, later: later > days ? later : undefined, holidays: holidays[id] ?? null };
  const c1949 = parseTreaty('road-traffic-1949.html', idx), c1968 = parseTreaty('road-traffic-1968.html', idx);
  for (const id of ids) {
    const conv = [c1949.has(id) && 1949, c1968.has(id) && 1968].filter(Boolean);
    if (conv.length) L(id).roadConventions = conv;
  }
  for (const k of Object.keys(laws)) if (!ids.has(k)) delete laws[k];

  // Airports
  const airports = {};
  const af = path.join(RAW, 'ourairports', 'airports.csv');
  if (fs.existsSync(af)) {
    const rows = parseCSVObjects(fs.readFileSync(af, 'utf8'));
    const per = {};
    for (const r of rows) {
      if (r.scheduled_service !== 'yes' || !r.iata_code || !/^[A-Z]{3}$/.test(r.iata_code)) continue;
      const rank = r.type === 'large_airport' ? 0 : r.type === 'medium_airport' ? 1 : 9;
      if (rank > 1) continue;
      const cc = r.iso_country === 'XK' ? 'XK' : r.iso_country;
      (per[cc] ||= []).push({ rank, name: r.name, iata: r.iata_code, city: r.municipality || '' });
    }
    for (const id of ids) {
      // Order: airports serving the largest cities first (GeoNames order), then the rest
      const norm = (t) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+city$/, '');
      const cityRank = (c) => { const n = norm(c); if (!n) return 99; const i = (cities[id] || []).findIndex((x) => { const m = norm(x.name); return m === n || n.startsWith(m) || m.startsWith(n); }); return i < 0 ? 99 : i; };
      const list = (per[id] || []).sort((a, b) => a.rank - b.rank || cityRank(a.city) - cityRank(b.city) || a.name.localeCompare(b.name));
      const large = list.filter((x) => x.rank === 0);
      const pick = (large.length ? large : list).slice(0, 4).map(({ rank, ...x }) => x);
      if (pick.length) airports[id] = pick;
    }
  }
  const count = (k) => Object.values(laws).filter((x) => x[k]).length;
  log(`laws: leave ${count('leave')}, road conventions ${count('roadConventions')}; airports ${Object.keys(airports).length}`);
  return { laws, airports, meta };
}
