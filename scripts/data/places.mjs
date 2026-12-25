// Places for the world map: the World Heritage List (UNESCO), high dams (Global Dam Tracker), meteorites (the
// Meteoritical Society, from NASA), launch sites (GCAT) with their launches, and from Wikidata (CC0) the large
// stadiums, observatories, lighthouses and caves, and the photographs of the heritage sites and the dams.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, readJSON, parseCSVObjects, log } from '../lib/util.mjs';
import { openZip } from '../lib/zip.mjs';
import { readDBF } from '../lib/dbf.mjs';
import { buildMetros } from './metros.mjs';

const deg = (v) => Math.round(Number(v) * 100) / 100;
const has = (f) => fs.existsSync(path.join(RAW, f));
// a place on another world begins with the link of that world: Mars and Venus have canyons too
const point = (wkt) => { const m = /^Point\(([-\d.eE]+) ([-\d.eE]+)\)/i.exec(wkt || ''); return m ? [deg(m[1]), deg(m[2])] : null; };
const yearOf = (b) => (b?.value ? Number(b.value.slice(0, b.value.startsWith('-') ? 5 : 4)) : null);
const num = (b) => (b?.value != null ? Number(b.value) : null);
// labels Wikidata falls back to when an item has no English name are its Q-number: left out
const nameOf = (b) => (b?.value && !/^Q\d+$/.test(b.value) ? b.value : '');

/** Bindings of a query, one entry per item (the first coordinates and the largest numbers win). */
function items(file, key) {
  if (!has(`places/${file}.json`)) return [];
  const out = new Map();
  for (const b of readJSON(path.join(RAW, 'places', `${file}.json`)).results.bindings) {
    const id = b[key].value.split('/').pop();
    const at = point(b.coord?.value);
    if (!at) continue;
    if (!out.has(id)) out.set(id, { id, at, b, rows: [] });
    out.get(id).rows.push(b);
  }
  return [...out.values()];
}
// the photograph of an item (scripts/fetch-place-photos.mjs): [id, author, licence, licence link, page on Commons], or null
const credits = has('place-photos/meta.json') ? readJSON(path.join(RAW, 'place-photos', 'meta.json')) : {};
export const photoOf = (id) => { const c = credits[id]; return c && has(`place-photos/webp/${id}.webp`) ? [id, c.author, c.licence, c.licenceUrl, c.page] : null; };
const max = (rows, k) => rows.reduce((m, b) => (num(b[k]) != null && (m == null || num(b[k]) > m) ? num(b[k]) : m), null);
const minYear = (rows, k) => rows.reduce((m, b) => (yearOf(b[k]) != null && (m == null || yearOf(b[k]) < m) ? yearOf(b[k]) : m), null);

/** The items of Wikidata of each World Heritage site, by its number on the list, the site as a whole first
 *  (its number is usually lower than those of its parts). */
function heritageItems() {
  const by = new Map();
  for (const it of items('heritage', 'site')) for (const b of it.rows) {
    const n = Number(b.whs.value.split('-')[0]);
    if (n) (by.get(n) || by.set(n, new Map()).get(n)).set(it.id, it);
  }
  return new Map([...by].map(([n, m]) => [n, [...m.values()].sort((a, b) => a.id.slice(1) - b.id.slice(1))]));
}
/** World Heritage sites: one point each, with the year it was listed and, if it is in danger, since when. */
export function heritage() {
  const known = heritageItems();
  const rows = [];
  for (const s of readJSON(path.join(RAW, 'whc', 'whc001.json'))) {
    const n = Number(s.id_no), mine = known.get(n) || [];
    // two sites made of many places have no point of their own in the list
    const at = s.geo_point_2d ? [deg(s.geo_point_2d.lon), deg(s.geo_point_2d.lat)] : mine[0]?.at || (n === 1567 ? [2.89, 50.85] : null); // the memorials of the Western Front: the Menin Gate, one of them
    if (!at) { log(`heritage: no place for ${s.name_en}`); continue; }
    const danger = s.danger === 'true' ? Number(/Y (\d{4})/.exec(s.danger_list || '')?.[1]) || 1 : null;
    rows.push([at[0], at[1], s.category, Number(s.date_inscribed), s.name_en.trim(), n, danger, mine.map((i) => photoOf(i.id)).find(Boolean) || null]);
  }
  if (rows.length < 1200) throw new Error(`heritage: only ${rows.length} sites`);
  return { cols: ['lon', 'lat', 'kind', 'year', 'name', 'whs', 'danger', 'photo'], rows: rows.sort((a, b) => a[3] - b[3] || a[5] - b[5]) };
}

function stadiums() {
  // capacities above 160,000 are stadiums of the past or never built as planned
  const rows = items('stadiums', 's').map((it) => [it.at[0], it.at[1], max(it.rows, 'cap'), minYear(it.rows, 'inc'), nameOf(it.b.sLabel), photoOf(it.id)]).filter((r) => r[4] && r[2] <= 160000);
  return { cols: ['lon', 'lat', 'seats', 'year', 'name', 'photo'], rows: rows.sort((a, b) => a[2] - b[2]) };
}
// The Global Dam Tracker also lists dams that are only planned: those without a year, or of 2016 or later, are
// kept when GRanD (existing dams) is among their sources or when they are among these, which are finished.
const FINISHED = ['Miaowei', 'Dahuaqiao', 'Huangdeng', 'Wunonglong', 'Guan Yin Yan', 'Bai He Tan', 'Wu Dong De', 'Chang He Ba', 'Zang Mu', 'Nam Ngiep 1', 'Nam Theun 1', 'Nam Ou 7', 'Lai Chau', 'Buyuk Karacay', 'Ban Ve', 'Sardar Sarover Gujarat Dam', 'Kol Dam', 'Rudbar Lorestan', 'Shahriyar (Ostur)', 'Pedra do Cavalo (UHE)', 'Grand Ethiopian Renaissance Dam (GERD)'];
// not finished, or with a height that is not of the dam (in feet, or of the fall of water to the power station)
const LEFT_OUT = ['Rogun', 'Mphanda Nkuwa', 'Jamrani Dam', 'Jin Ping II', 'Pulangi IV', 'Nagi Dam', 'SHALOM DAM', 'Sre Pok 4', 'El Nispero', 'Wallings', 'Wanpon'];
// existing dams of 100 m or more that the tracker lacks and Wikidata has, checked one by one: its dates are often of the start of the works
const ABSENT = ['Seimare Dam', 'Urayama Dam', 'Nukui Dam', 'Gordon Dam', 'Koishiwaragawa Dam', 'Minamiaiki Dam', 'Ilısu Dam', 'Takizawa Dam', 'El Caracol dam', 'Nagai Dam', 'Gassan Dam', 'Baixo Sabor Dam', 'Presa de la Llosa del Cavall', 'Koudiat Acerdoune Dam', 'Ueno Dam', 'Beni Haroun Dam', 'Sakaigawa Dam', 'Tabellout Dam', 'Origawa Dam', 'Satsunaigawa Dam', 'Yubarisyuparo Dam', 'Seto Dam', 'Taleghan Dam', 'Latyan Dam', 'Sefid-Rud Dam', 'Tomisato Dam', 'Keddara Dam', 'Kazunogawa Dam', 'Koshibu Dam', 'Surikamigawa Dam', 'Enciso Dam', 'Gokayama Dam', 'Hase Dam', 'Presa de Rialb', 'Irganai Dam', 'Otaki Dam'];
const km = (a, b) => { const r = Math.PI / 180; return 12742 * Math.asin(Math.sqrt(Math.sin(((b[1] - a[1]) * r) / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((b[0] - a[0]) * r) / 2) ** 2)); };
const plain = (name) => name.normalize('NFD').toLowerCase().replace(/\(.*?\)|\b(dam|dams|hydroelectric|hydropower|hydro|power|plant|station|project|barrage|barragem|presa|embalse|de|do|la|el|the)\b/g, ' ').replace(/[^a-z0-9]/g, '');
const alike = (a, b) => a.length > 2 && b.length > 2 && (a.includes(b) || b.includes(a));

/** The name of a dam without the marks of its register; some were saved in the encoding of old Macs. */
const nameOfDam = (raw) => {
  const name = raw.replace(/[ŠŸš\u008d]/g, (c) => ({ Š: 'ä', Ÿ: 'ü', š: 'ö' }[c] || 'ç')).replace(/^.*\(Eb\)\//, '').replace(/\s*\((Eb|Nhpc|N\.S\.R\.S\.P|main|UHE|GERD)\)/g, '').replace(/ Dam And Reservoir$/i, '');
  return name === name.toUpperCase() ? name.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : name;
};

/** Dams of 100 m or more of the Global Dam Tracker, each once, with the photograph of the same dam in Wikidata. */
export function dams() {
  const zip = openZip(path.join(RAW, 'gdat', 'GDAT_v1.zip'));
  const file = zip.entries.find((e) => e.name.endsWith('dams.dbf')).name;
  const n = (v) => (Number(v) > 0 ? Number(v) : null);
  const known = items('dams', 'd').map((it) => ({ ...it, name: plain(nameOf(it.b.dLabel)) }));
  const list = [];
  for (const d of readDBF(zip.read(file), ['Dam_Name', 'Alt_Name', 'River', 'Year_Fin', 'Alt_Yr_Fin', 'Height', 'Lat', 'Long', 'Source', 'Timeline'])) {
    const height = n(d.Height);
    if (!(height >= 100) || LEFT_OUT.includes(d.Dam_Name)) continue;
    const year = n(d.Year_Fin) || n(d.Alt_Yr_Fin);
    if ((!year || year > 2015) && !FINISHED.includes(d.Dam_Name) && !/grand/i.test(d.Source)) continue;
    let name = nameOfDam(d.Dam_Name);
    const keys = [plain(name), plain(d.Alt_Name)];
    const has = d.Lat && d.Long && !/\*/.test(d.Lat + d.Long) && Number(d.Lat) > -90;
    const same = (k) => keys.some((x) => alike(x, k.name));
    // a dam without coordinates takes those of the dam of the same name in Wikidata
    const at = has ? [deg(d.Long), deg(d.Lat)] : known.find(same)?.at;
    if (!at) continue;
    const twin = known.filter((k) => km(at, k.at) < (same(k) ? 30 : 1.5) && Math.abs(Math.min(...k.rows.map((b) => num(b.h)).filter((v) => v >= 100)) - height) < (same(k) ? 80 : 25)).sort((a, b) => same(b) - same(a) || km(at, a.at) - km(at, b.at))[0];
    // a few of Japan are entered as "Unknown 1": Wikidata names them
    if (/^Unknown/.test(name)) { if (!twin) continue; name = nameOf(twin.b.dLabel); }
    list.push({ at, height: Math.round(height), year, name, keys, river: /^-?9999/.test(d.River) ? '' : d.River, photo: twin ? photoOf(twin.id) : null });
  }
  // the same dam entered twice: the taller entry is kept, with the earlier year
  list.sort((a, b) => b.height - a.height || (b.name.normalize('NFD').length > b.name.length) - (a.name.normalize('NFD').length > a.name.length) || a.name.localeCompare(b.name));
  const kept = [];
  for (const d of list) {
    const twin = kept.find((k) => km(k.at, d.at) < 5 && (d.keys.some((x) => k.keys.some((y) => alike(x, y))) || (km(k.at, d.at) < 3 && k.height - d.height <= 6)));
    if (!twin) { kept.push(d); continue; }
    if (d.year && (!twin.year || d.year < twin.year)) twin.year = d.year;
    twin.photo ||= d.photo;
    twin.river ||= d.river;
  }
  for (const k of known) {
    const name = nameOf(k.b.dLabel);
    if (ABSENT.includes(name) && !kept.some((d) => km(d.at, k.at) < 5)) kept.push({ at: k.at, height: Math.round(max(k.rows, 'h')), year: null, name: name.replace(/ dam$/i, '').replace(/^Presa de (la )?/, ''), river: '', photo: photoOf(k.id) });
  }
  kept.sort((a, b) => b.height - a.height);
  if (kept.length < 500) throw new Error(`dams: only ${kept.length}`);
  return { cols: ['lon', 'lat', 'height', 'year', 'name', 'river', 'photo'], rows: kept.reverse().map((d) => [d.at[0], d.at[1], d.height, d.year, d.name, d.river, d.photo]) };
}
/** Skyscrapers 150 m or taller that Wikidata dates and measures: one point each, at its first coordinates. */
function skyscrapers() {
  const now = new Date().getUTCFullYear();
  const rows = [];
  for (const it of items('skyscrapers', 's')) {
    // heights above 900 m are slips of units (the tallest building is 828 m); the year is of its inception or opening
    const h = max(it.rows, 'h');
    const years = it.rows.flatMap((b) => [yearOf(b.inc), yearOf(b.open)]).filter((y) => y != null && y >= 1850 && y <= now);
    const floors = max(it.rows, 'fl');
    const iso = it.rows.find((b) => /^[A-Z]{2}$/.test(b.iso?.value || ''))?.iso.value || null;
    if (!nameOf(it.b.sLabel) || h == null || h < 150 || h > 900) continue;
    rows.push([it.at[0], it.at[1], Math.round(h), floors != null && floors >= 20 && floors <= 200 ? Math.round(floors) : null, years.length ? Math.min(...years) : null, nameOf(it.b.sLabel), iso, photoOf(it.id)]);
  }
  if (rows.length < 400) throw new Error(`skyscrapers: only ${rows.length}`);
  return { cols: ['lon', 'lat', 'height', 'floors', 'year', 'name', 'country', 'photo'], rows: rows.sort((a, b) => a[2] - b[2] || a[5].localeCompare(b[5])) };
}
function observatories() {
  const rows = items('observatories', 'o').map((it) => { const a = max(it.rows, 'alt'); return [it.at[0], it.at[1], a == null ? null : Math.round(a), minYear(it.rows, 'inc'), nameOf(it.b.oLabel)]; }).filter((r) => r[4]);
  return { cols: ['lon', 'lat', 'alt', 'year', 'name'], rows: rows.sort((a, b) => (a[2] ?? -1) - (b[2] ?? -1)) };
}
function lighthouses() {
  const rows = items('lighthouses', 'l').map((it) => { const h = max(it.rows, 'h'); return [it.at[0], it.at[1], minYear(it.rows, 'inc'), h == null || h <= 0 || h > 200 ? null : Math.round(h), nameOf(it.b.lLabel)]; }).filter((r) => r[4]);
  return { cols: ['lon', 'lat', 'year', 'height', 'name'], rows: rows.sort((a, b) => (a[2] ?? 9999) - (b[2] ?? 9999)) };
}

/** GCAT launch sites with the orbital launches made from each (failures included, from the launch log). */
function launchSites() {
  if (!has('gcat/sites.tsv') || !has('gcat/launchlog.tsv')) return { cols: [], rows: [] };
  const table = (f) => {
    const lines = fs.readFileSync(path.join(RAW, 'gcat', f), 'utf8').split('\n').filter((l) => l && !l.startsWith('# '));
    const head = lines[0].slice(1).split('\t').map((x) => x.trim());
    return lines.slice(1).map((l) => Object.fromEntries(l.split('\t').map((x, i) => [head[i], x.trim()])));
  };
  // the log has a row for every object put in orbit: launches are counted once each
  const seen = new Set(), n = new Map(), first = new Map(), last = new Map(), logged = new Map();
  for (const l of table('launchlog.tsv')) {
    if (seen.has(l.Launch_Tag)) continue;
    seen.add(l.Launch_Tag);
    const site = l.Launch_Site, y = Number((l.Launch_Date || '').slice(0, 4));
    n.set(site, (n.get(site) || 0) + 1);
    // each launch of the site: its year, whether it failed and its rocket
    (logged.get(site) || logged.set(site, []).get(site)).push([y, /^.F/.test(l.Launch_Code) ? 1 : 0, l.LV_Type]);
    if (y) { first.set(site, Math.min(first.get(site) || y, y)); last.set(site, Math.max(last.get(site) || y, y)); }
  }
  // one point per spaceport: GCAT lists each era and owner of a site apart (NIIP-5 and GIK-5 are
  // both Baikonur) and joins them in its Group column; sea platforms and places on the Moon are left out
  const ports = new Map();
  for (const s of table('sites.tsv')) {
    const count = n.get(s.Site);
    const lon = Number(s.Longitude), lat = Number(s.Latitude);
    if (!count || !Number.isFinite(lon) || !Number.isFinite(lat) || s.Longitude === '-' || ['LUNA', 'MARS', 'VENUS'].includes(s.StateCode) || s.Group === 'OCEAN') continue;
    const key = s.Group && s.Group !== '-' ? s.Group : s.Site;
    if (!ports.has(key)) ports.set(key, { n: 0, first: null, last: null, best: null, short: null, log: [] });
    const p = ports.get(key);
    p.n += count;
    p.log.push(...logged.get(s.Site));
    const f = first.get(s.Site), l = last.get(s.Site);
    if (f && (!p.first || f < p.first)) p.first = f;
    if (l && (!p.last || l > p.last)) p.last = l;
    if (!p.best || count > p.best.count) p.best = { count, lon, lat, name: s.Name.replace(/[,\s]+$/, ''), state: s.StateCode };
    if (s.ShortEName && s.ShortEName !== '-') p.short ||= s.ShortEName;
  }
  // the three rockets launched most, with how often
  const rockets = (list) => {
    const by = new Map();
    for (const [, , type] of list) if (type && type !== '-') by.set(type, (by.get(type) || 0) + 1);
    return [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3);
  };
  // for each year: [launches, failures, rockets]
  const years = (log) => Object.fromEntries([...new Set(log.map((l) => l[0]).filter(Boolean))].sort((a, b) => a - b).map((y) => {
    const mine = log.filter((l) => l[0] === y);
    return [y, [mine.length, mine.reduce((s, l) => s + l[1], 0), rockets(mine)]];
  }));
  const rows = [...ports.values()].map((p) => [deg(p.best.lon), deg(p.best.lat), p.n, p.first, p.last, p.short && !p.best.name.includes(p.short) ? `${p.short} (${p.best.name})` : p.best.name, p.best.state,
    p.log.reduce((s, l) => s + l[1], 0), rockets(p.log), years(p.log)]);
  return { cols: ['lon', 'lat', 'launches', 'first', 'last', 'name', 'state', 'failed', 'rockets', 'years'], rows: rows.sort((a, b) => a[2] - b[2]) };
}

/** Caves, sinkholes and canyons of Wikidata, with the length (km) and depth (m) it records. */
function caves() {
  const seen = new Set(), rows = [];
  for (const [file, kind] of [['canyons', 'Canyon or gorge'], ['sinkholes', 'Sinkhole'], ['caves', 'Cave']]) {
    for (const it of items(file, 'c')) {
      if (seen.has(it.id)) continue;
      seen.add(it.id);
      const len = max(it.rows, 'len'), depth = max(it.rows, 'depth');
      // lengths and depths no cave or canyon on Earth reaches are slips of unit: left out
      rows.push([it.at[0], it.at[1], kind, len > 0 && len < 1e6 ? Math.round(len / 100) / 10 || 0.1 : null, depth > 0 && depth < 9000 ? Math.round(depth) : null, nameOf(it.b.cLabel)]);
    }
  }
  return { cols: ['lon', 'lat', 'kind', 'length', 'depth', 'name'], rows: rows.sort((a, b) => (a[3] || 0) - (b[3] || 0) || a[0] - b[0] || a[1] - b[1]) };
}

/** Meteorites of the Meteoritical Society's list, as NASA publishes it: every one seen to fall, and those found
 *  later that weigh 1 kg or more, with their mass (kg). Most of the smaller finds are from Antarctica. */
export function meteorites() {
  const rows = [];
  for (const m of parseCSVObjects(fs.readFileSync(path.join(RAW, 'meteorites', 'landings.csv'), 'utf8'))) {
    const lat = Number(m.reclat), lon = Number(m.reclong), mass = Number(m['mass (g)']) / 1000, fell = m.fall === 'Fell';
    // 0, 0 stands for a place not recorded; "relict" ones have turned into other minerals
    if (!m.reclat || !m.reclong || (!lat && !lon) || Math.abs(lon) > 180 || m.nametype !== 'Valid' || !(fell || mass >= 1)) continue;
    const year = Number(m.year);
    rows.push([deg(lon), deg(lat), mass > 0 ? Math.round(mass * 1000) / 1000 : null, year >= 800 && year <= new Date().getUTCFullYear() ? year : null, m.name, fell ? 1 : 0]);
  }
  if (rows.length < 4000) throw new Error(`meteorites: only ${rows.length} read`);
  return { cols: ['lon', 'lat', 'mass', 'year', 'name', 'fell'], rows: rows.sort((a, b) => (a[2] || 0) - (b[2] || 0) || a[4].localeCompare(b[4])) };
}

/** Hospitals Wikidata gives a founding year, each once, at its first coordinates. */
function hospitalhistory() {
  // a "clinic" or "health centre" dated before 1100 is a slip of typing (995 for 1995): left out, not guessed
  const slip = (year, name) => year < 1100 && /clinic|health|maternity/i.test(name);
  const rows = items('hospitals', 'h').map((it) => [it.at[0], it.at[1], minYear(it.rows, 'inc'), nameOf(it.b.hLabel)]).filter((r) => r[3] && r[2] != null && r[2] <= new Date().getUTCFullYear() && !slip(r[2], r[3]));
  if (rows.length < 10000) throw new Error(`hospitals: only ${rows.length} dated`);
  return { cols: ['lon', 'lat', 'year', 'name'], rows: rows.sort((a, b) => a[2] - b[2] || a[3].localeCompare(b[3])) };
}

export function buildPlaces() {
  return { hospitalhistory: hospitalhistory(), meteorites: meteorites(), caves: caves(), heritage: heritage(), stadiums: stadiums(), dams: dams(), skyscrapers: skyscrapers(), metros: buildMetros(), observatories: observatories(), lighthouses: lighthouses(), launchsites: launchSites() };
}
