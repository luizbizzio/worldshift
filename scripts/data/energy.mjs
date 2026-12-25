// Power plants, coal mines and oil and gas pipelines (the rest is in industry.mjs) from the trackers of Global Energy Monitor
// (CC BY 4.0), as unpacked by `npm run fetch energymonitor` into data/raw/gem-energy/.
import path from 'node:path';
import { RAW, readJSON, num } from '../lib/util.mjs';
import { readXLSX } from '../lib/xlsx.mjs';

const file = (f) => path.join(RAW, 'gem-energy', f);
export const at2 = (v) => Math.round(Number(v) * 100) / 100;

/** The year a text starts with ("2004", "2004-05"), or null for blanks and "unknown". */
export const yearOf = (v) => { const m = /^\s*(1[6-9]\d\d|20\d\d)/.exec(String(v ?? '')); return m ? Number(m[1]) : null; };

/** Owners as the tracker writes them, cut to the first few where the list is long. */
export function ownerOf(v) {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (/^(unknown|n\/a|not found|-)?(\s*\[[\d.]*%?\])?$/i.test(s)) return '';
  if (s.length <= 110) return s;
  const cut = s.lastIndexOf(';', 100);
  return `${s.slice(0, cut > 30 ? cut : 100).trim()} and others`;
}

/** The rows of one sheet as objects keyed by the header. */
export function sheet(name, tab) {
  const book = readXLSX(file(name));
  if (!book[tab]) throw new Error(`${name}: no sheet ${tab}`);
  const [head, ...rows] = book[tab]();
  return rows.filter((r) => r.length).map((r) => Object.fromEntries(head.map((k, i) => [String(k).replace(/\s+/g, ' ').trim(), r[i] ?? ''])));
}

const MINE = { operating: 'Operating', proposed: 'Planned or being built', construction: 'Planned or being built', mothballed: 'Idle or shelved', shelved: 'Idle or shelved', idle: 'Idle or shelved' };
const PLANT = { operating: 'Operating', construction: 'Being built', announced: 'Planned', 'pre-construction': 'Planned', mothballed: 'Idle or shelved', shelved: 'Idle or shelved', 'shelved - inferred 2 y': 'Idle or shelved', retired: 'Retired' };
const FUEL = { 'utility-scale solar': 'Solar', wind: 'Wind', coal: 'Coal', hydropower: 'Hydro', bioenergy: 'Bioenergy', nuclear: 'Nuclear', geothermal: 'Geothermal' };
const fuelOf = (type, burnt) => FUEL[type] || (/^fossil gas/.test(burnt) ? 'Gas' : /^fossil liquids/.test(burnt) ? 'Oil' : 'Other');
const SMALLEST = 100; // megawatts: smaller sites are left out
const PIPE = { operating: 'operating', construction: 'planned or being built', proposed: 'planned or being built' };

/** Joins the pieces of a route that meet end to end (the files cut routes into thousands of short
 *  pieces), so that a pipeline is a few long lines. */
export function chain(parts) {
  const key = ([x, y]) => `${x.toFixed(4)},${y.toFixed(4)}`;
  const ends = new Map();
  const list = parts.filter((p) => p.length > 1).map((p) => ({ p, used: false }));
  for (const s of list) for (const k of new Set([key(s.p[0]), key(s.p[s.p.length - 1])])) (ends.get(k) || ends.set(k, []).get(k)).push(s);
  const next = (at) => (ends.get(key(at)) || []).find((s) => !s.used);
  const out = [];
  for (const first of list) {
    if (first.used) continue;
    first.used = true;
    let line = first.p.slice();
    // grown at its end, then turned round and grown at the other
    for (let side = 0; side < 2; side++) {
      for (let s = next(line[line.length - 1]); s; s = next(line[line.length - 1])) {
        s.used = true;
        const forward = key(s.p[0]) === key(line[line.length - 1]);
        const piece = forward ? s.p : s.p.slice().reverse();
        for (let i = 1; i < piece.length; i++) line.push(piece[i]);
      }
      line.reverse();
    }
    out.push(line);
  }
  return out;
}

/** Country names as the trackers write them → ISO 3166 alpha-2: "idOf" answers '' for a name it
 *  does not know and keeps it in "missing". */
export function countryLookup(countryNames) {
  const known = new Map([...countryNames, ...Object.entries(readJSON(file('power.json')).countries)]);
  const missing = new Set();
  return { missing, idOf: (name) => { const n = String(name).trim(); if (!known.has(n) && n) missing.add(n); return known.get(n) || ''; } };
}

export function compileEnergy(idOf) {
  const power = readJSON(file('power.json'));

  // mines, cancelled ones left out
  const mines = [];
  for (const [tab, closed] of [['Non-closed mines', false], ['Closed mines', true]]) {
    for (const m of sheet('mines.xlsx', tab)) {
      const status = closed ? 'Closed' : MINE[String(m.Status).trim().toLowerCase()];
      let lat = num(m.Latitude), lon = num(m.Longitude);
      if (Math.abs(lat) > 90) [lat, lon] = [lon, lat]; // a mine of Australia has them the wrong way round
      if (!status || lat === null || lon === null) continue;
      const mtpa = num(m['Capacity (Mtpa)']), made = num(m['Production (Mtpa)']), depth = num(m['Mine Depth (m)']), workers = num(m['Workforce Size']);
      mines.push([at2(lon), at2(lat), status, mtpa === null ? null : at2(mtpa), made === null ? null : at2(made), made === null ? null : num(m['Year of Production']), String(m['Coal Type'] || ''), String(m['Mine Name']), idOf(m['Country / Area']),
        yearOf(m['Opening Year']), closed ? yearOf(m['Closing Year']) : null, depth > 0 ? Math.round(depth) : null, workers > 0 ? Math.round(workers) : null, ownerOf(m.Owners)]);
    }
  }

  // power: the units of one place, of one fuel and in one state, become one point
  const places = new Map();
  for (const [type, state, mw, lon, lat, place, name, country, burnt, start, owner] of power.units) {
    const status = PLANT[state];
    if (!status) continue; // cancelled
    const fuel = fuelOf(type, burnt);
    const key = `${place}|${fuel}|${status}`;
    const held = places.get(key) || { at: [lon, lat], fuel, status, mw: 0, units: 0, name, id: idOf(country) };
    held.mw += mw;
    held.units++;
    if (start && (!held.year || start < held.year)) held.year = start; // the oldest unit
    held.owner ||= ownerOf(owner);
    places.set(key, held);
  }
  const plants = [...places.values()].filter((p) => p.mw >= SMALLEST).map((p) => [...p.at, Math.round(p.mw), p.fuel, p.status, p.units, p.name, p.id, p.year ?? null, p.owner || '']);

  // pipelines with a route on the map: operating, planned or being built
  const lines = [];
  const unrouted = { gas: 0, oil: 0 };
  for (const kind of ['gas', 'oil']) {
    for (const f of readJSON(file(`${kind}.geojson`)).features) {
      const p = f.properties, status = PIPE[String(p.Status).trim().toLowerCase()];
      if (!status) continue;
      const g = f.geometry;
      const parts = !g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
      if (!parts.length) { unrouted[kind]++; continue; }
      const countries = String(p.CountriesOrAreas || '').split(/[,;]/).map((n) => idOf(n)).filter(Boolean);
      const km = num(p.LengthMergedKm);
      const name = [p.PipelineName, p.SegmentName && !/^main( line)?$/i.test(p.SegmentName) ? p.SegmentName : null].filter(Boolean).join(', ');
      for (const part of chain(parts)) {
        lines.push({ kind: kind === 'gas' ? 'Gas' : 'Oil and NGL', status, name, countries: [...new Set(countries)].join(' '), km: km === null ? null : Math.round(km), id: String(p.ProjectID || name), year: yearOf(p.StartYear1), owner: ownerOf(p.Owner), part });
      }
    }
  }
  return { mines, plants, lines, unrouted };
}
