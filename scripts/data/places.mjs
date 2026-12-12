// Places for the world map from Wikidata (CC0): World Heritage sites, large stadiums, high dams,
// observatories and lighthouses; and the launch sites of GCAT (CC BY 4.0) with their launches.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, readJSON } from '../lib/util.mjs';
import { buildMetros } from './metros.mjs';

const deg = (v) => Math.round(Number(v) * 100) / 100;
const has = (f) => fs.existsSync(path.join(RAW, f));
const point = (wkt) => { const m = /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(wkt || ''); return m ? [deg(m[1]), deg(m[2])] : null; };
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
const photoOf = (id) => { const c = credits[id]; return c && has(`place-photos/webp/${id}.webp`) ? [id, c.author, c.licence, c.licenceUrl, c.page] : null; };
const max = (rows, k) => rows.reduce((m, b) => (num(b[k]) != null && (m == null || num(b[k]) > m) ? num(b[k]) : m), null);
const minYear = (rows, k) => rows.reduce((m, b) => (yearOf(b[k]) != null && (m == null || yearOf(b[k]) < m) ? yearOf(b[k]) : m), null);

const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
/** World Heritage sites: one point per site (the parts of a site share its number). */
function heritage() {
  const sites = new Map();
  for (const it of items('heritage', 'site')) {
    for (const b of it.rows) {
      const n = b.whs.value;
      if (!sites.has(n)) sites.set(n, { n, items: new Map(), year: null, crit: new Set() });
      const s = sites.get(n);
      s.items.set(it.id, { at: it.at, name: nameOf(b.siteLabel), q: Number(it.id.slice(1)), id: it.id });
      const y = yearOf(b.start);
      if (y && (!s.year || y < s.year)) s.year = y;
      const c = /\(([ivx]+)\)/.exec(b.crit?.value || '');
      if (c) s.crit.add(ROMAN[c[1]]);
    }
  }
  const rows = [];
  for (const s of sites.values()) {
    // the item with the lowest number is usually the site as a whole, not one of its parts
    const main = [...s.items.values()].sort((a, b) => a.q - b.q)[0];
    const crit = [...s.crit];
    const kind = !crit.length ? 'Not stated' : crit.every((c) => c <= 6) ? 'Cultural' : crit.every((c) => c >= 7) ? 'Natural' : 'Mixed';
    // the photograph of the whole site, or else of one of its parts
    const photo = [...s.items.values()].sort((a, b) => a.q - b.q).map((i) => photoOf(i.id)).find(Boolean) || null;
    rows.push([main.at[0], main.at[1], kind, s.year, main.name, Number(s.n), photo]);
  }
  return { cols: ['lon', 'lat', 'kind', 'year', 'name', 'whs', 'photo'], rows: rows.sort((a, b) => (a[3] || 0) - (b[3] || 0)) };
}

function stadiums() {
  // capacities above 160,000 are stadiums of the past or never built as planned
  const rows = items('stadiums', 's').map((it) => [it.at[0], it.at[1], max(it.rows, 'cap'), minYear(it.rows, 'inc'), nameOf(it.b.sLabel), photoOf(it.id)]).filter((r) => r[4] && r[2] <= 160000);
  return { cols: ['lon', 'lat', 'seats', 'year', 'name', 'photo'], rows: rows.sort((a, b) => a[2] - b[2]) };
}
function dams() {
  // a dam with several heights recorded keeps the lowest of 100 m or more (the others are often feet)
  const low = (rows) => rows.map((b) => num(b.h)).filter((v) => v >= 100).reduce((a, b) => Math.min(a, b), Infinity);
  const rows = items('dams', 'd').map((it) => [it.at[0], it.at[1], Math.round(low(it.rows)), minYear(it.rows, 'inc'), nameOf(it.b.dLabel), nameOf(it.rows.find((b) => b.riverLabel)?.riverLabel), photoOf(it.id)]).filter((r) => r[4] && r[2] < 400);
  return { cols: ['lon', 'lat', 'height', 'year', 'name', 'river', 'photo'], rows: rows.sort((a, b) => a[2] - b[2]) };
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

/** Meteorites of Wikidata with the place they were found on Earth, their mass (kg) and the year
 *  they fell or were found. */
function meteorites() {
  const rows = items('meteorites', 'm').map((it) => {
    const mass = max(it.rows, 'mass'), fell = minYear(it.rows, 'fell'), found = minYear(it.rows, 'found');
    return [it.at[0], it.at[1], mass > 0 && mass < 1e5 ? Math.round(mass * 1000) / 1000 : null, fell ?? found, nameOf(it.b.mLabel)];
  }).filter((r) => r[4]);
  if (rows.length < 300) throw new Error(`meteorites: only ${rows.length} read`);
  return { cols: ['lon', 'lat', 'mass', 'year', 'name'], rows: rows.sort((a, b) => (a[2] || 0) - (b[2] || 0) || a[4].localeCompare(b[4])) };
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
