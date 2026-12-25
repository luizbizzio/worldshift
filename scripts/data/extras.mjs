// Extra reference data: main cities (GeoNames), World Heritage sites (UNESCO),
// U.S. travel advisories (U.S. Department of State) and visa requirements (Wikipedia).
import fs from 'node:fs';
import path from 'node:path';
import { RAW, ROOT, readJSON, log, stripTags, stripRefs } from '../lib/util.mjs';
import zlib from 'node:zlib';
import { openZip } from '../lib/zip.mjs';

const exists = (...p) => fs.existsSync(path.join(RAW, ...p));

/** Largest places per country (GeoNames cities15000, CC BY 4.0). */
export function buildCities(ids) {
  if (!exists('geonames', 'cities15000.zip')) return {};
  const zip = openZip(path.join(RAW, 'geonames', 'cities15000.zip'));
  const text = zip.readText('cities15000.txt');
  const per = {};
  for (const line of text.split('\n')) {
    const c = line.split('\t');
    if (c.length < 15 || c[6] !== 'P') continue;
    const cc = c[8] === 'XK' ? 'XK' : c[8];
    const pop = Number(c[14]);
    if (!pop) continue;
    (per[cc] ||= []).push({ name: c[1], pop, lat: Math.round(Number(c[4]) * 1000) / 1000, lon: Math.round(Number(c[5]) * 1000) / 1000, capital: c[7] === 'PPLC' || undefined });
  }
  const out = {};
  for (const id of ids) {
    const list = (per[id] || []).sort((a, b) => b.pop - a.pop || a.name.localeCompare(b.name));
    const seen = new Set();
    const top = [];
    for (const x of list) { if (seen.has(x.name)) continue; seen.add(x.name); top.push(x); if (top.length === 6) break; }
    if (top.length) out[id] = top;
  }
  // Urban-area population (UN DESA WUP 2025, Degree of Urbanisation "cities": the whole
  // contiguous urban centre, which usually spreads beyond the city's own limits)
  const urban = loadUrbanCentres();
  let matched = 0;
  const km = (a, b) => { const r = Math.PI / 180; const s2 = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(s2)); };
  for (const [id, top] of Object.entries(out)) {
    for (const u of urban[id] || []) {
      const radius = Math.max(12, 1.4 * Math.sqrt(u.area / Math.PI));
      // the largest listed city inside the urban centre takes its population
      const hit = top.filter((c) => !c.urban && km(c, u) <= radius && u.pop >= c.pop * 0.9).sort((a, b) => b.pop - a.pop)[0];
      if (hit) { hit.urban = u.pop; matched++; }
    }
  }
  log(`cities: ${Object.keys(out).length} countries with main cities, ${matched} with urban-area population (WUP 2025)`);
  return out;
}

/** The six largest urban areas of each country: { id: [[name, people]] }. */
export function buildUrban(ids) {
  const urban = loadUrbanCentres();
  return Object.fromEntries(ids.filter((id) => urban[id]).map((id) => [id, urban[id].sort((a, b) => b.pop - a.pop).slice(0, 6).map((u) => [u.name, u.pop])]));
}

/** WUP 2025 urban centres in 2025: { ISO2: [{ lat, lon, pop, area, name }] } (CC BY 3.0 IGO). */
function loadUrbanCentres() {
  const f = path.join(RAW, 'wup', 'WUP2025-DB-DEGURBA-Cities-Population-Surface-Data.csv.gz');
  if (!fs.existsSync(f)) return {};
  const lines = zlib.gunzipSync(fs.readFileSync(f)).toString('utf8').split('\n');
  const head = lines[0].replace(/^\uFEFF/, '').split(',');
  const col = (n) => head.indexOf(n);
  const [iIso, iYear, iLat, iLon, iPop, iArea, iName] = ['ISO2_Code', 'Year', 'PWCent_Latitude', 'PWCent_Longitude', 'Pop', 'AREA_km2', 'City_Name'].map(col);
  const out = {};
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.includes(',2025,')) continue;
    // city names can contain quoted commas: split on commas outside quotes
    const c = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((x) => x.replace(/,$/, '').replace(/^"|"$/g, ''));
    if (c[iYear] !== '2025') continue;
    const pop = Number(c[iPop]) * 1000;
    if (!(pop > 0)) continue;
    (out[c[iIso]] ||= []).push({ lat: Number(c[iLat]), lon: Number(c[iLon]), pop: Math.round(pop / 1000) * 1000, area: Number(c[iArea]) || 0, name: (/\(([^)]+)\)/.exec(c[iName])?.[1] || c[iName]).trim() });
  }
  return out;
}

/** World Heritage sites per country, from UNESCO's own list; a site shared by several countries counts in each. */
export function buildUnesco(ids) {
  const out = {};
  for (const s of readJSON(path.join(RAW, 'whc', 'whc001.json'))) for (const id of s.iso_codes || []) if (ids.includes(id)) (out[id] ||= []).push(s.name_en.trim());
  for (const list of Object.values(out)) list.sort();
  log(`unesco: ${Object.values(out).reduce((a, l) => a + l.length, 0)} sites in ${Object.keys(out).length} countries`);
  return out;
}

/** U.S. State Department travel advisory level per country (public domain). */
export function buildAdvisories(ids) {
  if (!exists('advisories', 'us-state-dept.json')) return {};
  const fips = {};
  for (const b of readJSON(path.join(RAW, 'wikidata', 'fips.json')).results.bindings) fips[b.fips.value.toUpperCase()] ||= b.code.value;
  Object.assign(fips, { DA: 'DK', NL: 'NL' });
  const out = {};
  for (const a of readJSON(path.join(RAW, 'advisories', 'us-state-dept.json'))) {
    const m = /Level (\d):\s*([^<]+)/.exec(a.Title || '');
    if (!m) continue;
    for (const f of a.Category || []) {
      const id = fips[f];
      if (!id || !ids.includes(id)) continue;
      out[id] = { level: Number(m[1]), label: m[2].trim(), updated: (a.Updated || a.Published || '').slice(0, 10), url: a.Link };
    }
  }
  log(`advisories: ${Object.keys(out).length} countries`);
  return out;
}

// ── Visa requirements (Wikipedia, CC BY-SA 4.0) ─────────────────────────
// Codes: F free movement · N visa not required · A visa on arrival · E eVisa / electronic
// authorisation · R visa required · X admission refused · S admission restricted or under
// special rules (the article gives no ordinary entry rule)
export function classifyVisa(text) {
  const t = text.toLowerCase();
  if (/freedom of movement|free movement/.test(t)) return 'F';
  if (/refused|banned|not allowed|(admission|travel) prohibited|travel ban|passport not recogni[sz]ed/.test(t)) return 'X';
  // US Visa Waiver Program: no visa, but an online ESTA authorisation is needed before travel
  if (/visa waiver/.test(t)) return 'E';
  // online registrations the articles name by their initials or short names
  if (/easy visitor permit|e-tourist card|^ease$|^ave$|pre-?enrol|special entry permit/.test(t.trim())) return 'E';
  if (/id card valid|^indefinite/.test(t.trim())) return 'N';
  if (/not required|visa[- ]free|visa exempt|no visa/.test(t)) return 'N';
  if (/on arrival|e-?voa\b/.test(t)) return 'A';
  if (/e-?visa|e-?visitor|electronic|\beta\b|nzeta|online|esta\b|etias|k-eta|e-?arrival|e-?ticket/.test(t)) return 'E';
  if (/(admission|travel) restrict|restricted by|particular visit regime|travel permit/.test(t)) return 'S';
  if (/required|visa/.test(t)) return 'R';
  return null;
}

const stripWiki = (s) => stripTags(stripRefs(s)
  .replace(/\{\{[^{}]*\}\}/g, '').replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/'''?/g, '')).trim();

/** Normalised country-name key: "St. Vincent & the Grenadines" and "Saint Vincent and the Grenadines" match. */
export const nameKey = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\bst\.?\s/g, 'saint ').replace(/&/g, 'and').replace(/\bthe\b/g, '').replace(/[^a-z]+/g, ' ').trim();

export function parseVisaPage(wikitext, nameToId) {
  // nationality = the most frequent Timatic nationality code on the page (some pages quote others)
  const natCount = {};
  for (const m of wikitext.matchAll(/\{\{Timatic\|nationality=([A-Z]{2})/g)) natCount[m[1]] = (natCount[m[1]] || 0) + 1;
  const nat = Object.entries(natCount).sort((x, y) => y[1] - x[1])[0]?.[0] || null;
  const dest = {};
  for (const row of wikitext.split(/\n\|-/)) {
    const flagM = /\{\{flag(?:u|icon)?\|([^}|]+)/i.exec(row);
    if (!flagM) continue;
    // the flag name first: a territory row may cite its parent's Timatic entry (Faroe Islands → DK)
    let id = nameToId[nameKey(flagM[1])] || /destination=([A-Z]{2})/.exec(row)?.[1];
    if (!id) continue;
    // cell after the flag cell: first status template, or plain text
    const after = row.slice(flagM.index + flagM[0].length);
    const cells = after.split(/\n\|(?!\})/).slice(1);
    if (!cells.length) continue;
    // status cell: the first status template ({{yes|…}}, {{no|…}}, {{Optional|…}}, {{sort|key|…}} …),
    // whose last parameter is the text; otherwise plain text
    const cell = cells[0].replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '');
    const tm = /\{\{\s*([^|{}]+?)\s*\|([^{}]*)\}\}/.exec(cell);
    const stat = (tm && !/^(flag|flagicon|cite|efn|refn|nowrap)/i.test(tm[1]) ? stripWiki(tm[2].split('|').filter((x) => !/^\s*[a-z-]+\s*=/i.test(x)).pop() || '') : '') || stripWiki(cell);
    const code = classifyVisa(stat);
    if (!code) continue;
    const stayRaw = cells[1] ? stripWiki(cells[1].split('\n')[0].replace(/\{\{sort\|[^|{}]*\|([^{}]*)\}\}/gi, '$1')) : '';
    const stay = /^(\d+\s*(days?|weeks?|months?|years?)|unlimited)$/i.test(stayRaw.trim()) ? stayRaw.trim().toLowerCase() : '';
    if (!dest[id]) dest[id] = stay ? [code, stay] : [code];
  }
  // Territories are often listed as bullets: "*{{flag|Taiwan}} — Visa not required for 90 days."
  for (const m of wikitext.matchAll(/^\*\s*\{\{flag\|([^}|]+)\}\}\s*[—–-]\s*(.+)$/gm)) {
    const id = nameToId[nameKey(m[1])];
    if (!id || dest[id]) continue;
    const text = stripWiki(m[2].replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, ''));
    const code = classifyVisa(text.split(/[.;]/)[0]);
    if (!code) continue;
    const stay = /\b(\d+)\s*(days?|weeks?|months?)\b/i.exec(text);
    dest[id] = stay && code !== 'R' ? [code, `${stay[1]} ${stay[2].toLowerCase()}`] : [code];
  }
  return { nat, dest };
}

/** The page each of those rules was read in: { destination: url }. */
export function visaRulePages() {
  const { policies, checked } = readJSON(path.join(ROOT, 'data', 'curated', 'visa-policies.json'));
  return { checked, pages: Object.fromEntries(policies.flatMap((p) => p.to.map((to) => [to, p.url]))) };
}

/**
 * Puts what the governments of the most visited destinations say (data/curated/visa-policies.json)
 * over what Wikipedia says. Free movement, refused and restricted admission are left as they are.
 * Returns the differences found: [passport, destination, Wikipedia's code, the official code].
 */
export function applyPolicies(visas) {
  const { policies } = readJSON(path.join(ROOT, 'data', 'curated', 'visa-policies.json'));
  const changed = [];
  for (const p of policies) {
    const say = {};
    for (const id of p.visa || []) say[id] = ['R'];
    for (const id of p.visaOnline || []) say[id] = ['R?'];
    for (const [code, lists] of [['N', p.free], ['E', p.online], ['N?', p.novisa]]) for (const [stay, ids] of Object.entries(lists || {})) for (const id of ids) say[id] = stay ? [code, stay] : [code];
    for (const [nat, v] of Object.entries(visas)) {
      if (p.skip?.includes(nat)) continue;
      for (const to of p.to) {
        const was = v.d[to];
        if (nat === to || (was && ['F', 'X', 'S'].includes(was[0]))) continue;
        let now = say[nat] || (p.rest ? (p.rest !== 'R' && p.stay ? [p.rest, p.stay] : [p.rest]) : null);
        if (!now) continue;
        // no visa, but the page does not say who also needs an authorisation: Wikipedia's word stands if it agrees
        if (now[0] === 'N?') now = [was?.[0] === 'E' ? 'E' : 'N', ...now.slice(1)];
        if (now[0] === 'R?') now = [was?.[0] === 'E' ? 'E' : 'R'];
        if (now.length === 1 && was?.[1] && was[0] === now[0]) now = was;
        if (was?.[0] !== now[0]) changed.push([nat, to, was?.[0] || '', now[0]]);
        v.d[to] = [now[0], now[1] || '', 1]; // 1: the official rule
      }
    }
  }
  return changed;
}

export function buildVisas(entities) {
  const dir = path.join(RAW, 'visas');
  if (!fs.existsSync(dir)) return {};
  const nameToId = {};
  for (const e of entities) for (const n of [e.name, ...(e.aliases || [])]) nameToId[nameKey(n)] = e.id;
  for (const [n, id] of Object.entries({ 'ivory coast': 'CI', 'east timor': 'TL', 'the gambia': 'GM', 'gambia': 'GM', 'the bahamas': 'BS', 'vatican city': 'VA', 'czech republic': 'CZ', 'north korea': 'KP', 'south korea': 'KR', 'republic of the congo': 'CG', 'democratic republic of the congo': 'CD', 'cape verde': 'CV', 'eswatini': 'SZ', 'macau': 'MO', 'palestine': 'PS', 'palestinian territory': 'PS', 'palestinian territories': 'PS', 'taiwan': 'TW', 'kosovo': 'XK', 'federated states of micronesia': 'FM', 'micronesia': 'FM', 'são tomé and príncipe': 'ST', 'sao tome and principe': 'ST', 'turkey': 'TR', 'collectivity of saint martin': 'MF', 'saint martin': 'MF', 'united states virgin islands': 'VI', 'us virgin islands': 'VI', 'macao': 'MO', 'curacao': 'CW', 'netherlands antilles': 'CW' })) nameToId[nameKey(n)] = id;
  const ids = new Set(entities.map((e) => e.id));
  // The page's own country, when the Timatic codes on it point elsewhere: some pages quote
  // other countries' entries more often than their own (Norway → JP, China → SG), and Kosovo
  // uses the Timatic code RK. Pages for other British nationality classes are not the UK passport.
  const TITLE_NAT = { 'Visa requirements for Norwegian citizens': 'NO', 'Visa requirements for Chinese citizens': 'CN', 'Visa requirements for Kosovar citizens': 'XK', 'Visa requirements for British citizens': 'GB' };
  const NOT_A_PASSPORT = /^Visa requirements for (British Nationals \(Overseas\)|British Overseas|EFTA|European Union|crew)/;
  const out = {};
  for (const f of fs.readdirSync(dir)) {
    if (f.startsWith('_')) continue;
    const j = readJSON(path.join(dir, f));
    if (!j.parse?.wikitext || NOT_A_PASSPORT.test(j.parse.title)) continue;
    const parsed = parseVisaPage(j.parse.wikitext, nameToId);
    const { dest } = parsed;
    const nat = TITLE_NAT[j.parse.title] || (parsed.nat === 'RK' ? 'XK' : parsed.nat);
    if (!nat || !ids.has(nat)) continue;
    // a page titled for one country always wins over a page that only quotes it
    if (out[nat] && TITLE_NAT[out[nat].title] === nat) continue;
    for (const k of Object.keys(dest)) if (!ids.has(k) || k === nat) delete dest[k];
    if (Object.keys(dest).length < 50) continue;
    if (out[nat] && !TITLE_NAT[j.parse.title] && Object.keys(out[nat].d).length >= Object.keys(dest).length) continue;
    out[nat] = { title: j.parse.title, rev: j.parse.revid, d: dest };
  }
  applyPolicies(out);
  log(`visas: ${Object.keys(out).length} passports, ${Object.values(out).reduce((a, v) => a + Object.keys(v.d).length, 0)} passport-destination pairs`);
  return out;
}
