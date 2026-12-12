// Gas terminals, oil and gas fields and heavy industry from the trackers of Global Energy Monitor
// (CC BY 4.0). Cancelled projects are left out everywhere; a figure the tracker does not give stays
// empty.
import { num } from '../lib/util.mjs';
import { sheet, at2, yearOf, ownerOf } from './energy.mjs';

const STATE = {
  operating: 'Operating', 'operating pre-retirement': 'Operating', construction: 'Being built', announced: 'Planned', proposed: 'Planned',
  mothballed: 'Idle or shelved', 'mothballed pre-retirement': 'Idle or shelved', idled: 'Idle or shelved', shelved: 'Idle or shelved', retired: 'Retired',
};
const stateOf = (v) => STATE[String(v).trim().toLowerCase()] || '';
const figure = (v) => num(v);
const sum = (held, v) => (v === null ? held : (held || 0) + v);
const round = (v, k = 100) => (v === null ? null : Math.round(v * k) / k);

/** "34.42, 61.10" (latitude, longitude) → [lon, lat], or null. */
function spot(text) {
  const m = /(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/.exec(String(text));
  if (!m) return null;
  const lat = Number(m[1]), lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [at2(lon), at2(lat)] : null;
}
const pair = (lon, lat) => (num(lon) === null || num(lat) === null ? null : [at2(lon), at2(lat)]);
const byName = (name) => (a, b) => String(a[name]).localeCompare(String(b[name])) || a[0] - b[0] || a[1] - b[1];
const earlier = (held, y) => (y && (!held || y < held) ? y : held);
const layer = (cols, rows) => ({ cols, rows: rows.sort(byName(cols.indexOf('name'))) });

/** LNG terminals: the units of a terminal that share a direction and a state become one point. */
function lng(idOf) {
  const held = new Map();
  for (const r of sheet('lng.xlsx', 'LNG Terminals')) {
    const at = pair(r.Longitude, r.Latitude), state = stateOf(r.Status);
    const kind = { import: 'Import', export: 'Export' }[String(r.FacilityType).trim().toLowerCase()];
    if (!at || !state || !kind) continue;
    const key = `${r.ProjectID}|${kind}|${state}`;
    const t = held.get(key) || { at, mtpa: null, kind, state, units: 0, name: String(r.TerminalName), id: idOf(r['Country/Area']) };
    t.mtpa = sum(t.mtpa, figure(r.CapacityinMtpa));
    t.year = earlier(t.year, yearOf(r.ActualStartYear));
    t.owner ||= ownerOf(r.Owner);
    t.units++;
    held.set(key, t);
  }
  return layer(['lon', 'lat', 'mtpa', 'kind', 'state', 'units', 'name', 'country', 'year', 'owner'], [...held.values()].map((t) => [...t.at, round(t.mtpa), t.kind, t.state, t.units, t.name, t.id, t.year ?? null, t.owner || '']));
}

// a field's production is reported under several descriptions, which overlap: the first of these
// that is given is taken, never a sum of them
const LIQUID = ['oil', 'crude oil', 'oil and condensate'];
const GASES = ['gas', 'sales gas', 'dry gas', 'associated gas', 'non-associated gas', 'coal seam gas'];
const FIELD = { operating: 'Producing', 'in-development': 'Being developed', discovered: 'Discovered', mothballed: 'Idle or shelved' };
const FUELS = { oil: 'Oil', gas: 'Gas', 'gas and condensate': 'Gas', 'oil and gas': 'Oil and gas' };

function oilgas(idOf) {
  const made = new Map(); // unit → description → [quantity, year]
  for (const r of sheet('extraction.xlsx', 'Field-level production data')) {
    const q = figure(r['Quantity (converted)']), year = figure(r['Data Year']), what = String(r['Fuel description']).trim().toLowerCase();
    if (q === null) continue;
    const of = made.get(r['Unit ID']) || made.set(r['Unit ID'], {}).get(r['Unit ID']);
    if (!of[what] || (year || 0) > (of[what][1] || 0)) of[what] = [q, year && Math.round(year)];
  }
  const rows = [];
  for (const r of sheet('extraction.xlsx', 'Field-level main data')) {
    const at = pair(r.Longitude, r.Latitude), state = FIELD[String(r.Status).trim().toLowerCase()], fuel = FUELS[String(r['Fuel type']).trim().toLowerCase()];
    if (!at || !state || !fuel) continue;
    const of = made.get(r['Unit ID']) || {};
    const oil = LIQUID.map((k) => of[k]).find(Boolean), gas = GASES.map((k) => of[k]).find(Boolean);
    const start = figure(r['Production start year']);
    rows.push([...at, fuel, state, oil ? round(oil[0]) : null, oil ? oil[1] : null, gas ? round(gas[0], 10) : null, gas ? gas[1] : null, start && Math.round(start),
      String(r['Onshore/Offshore']).trim().toLowerCase(), String(r['Unit Name']).replace(/\s*\([^()]*\)\s*$/, ''), idOf(r['Country/Area']), yearOf(r['Discovery year']), ownerOf(r['Owner(s)'])]);
  }
  return layer(['lon', 'lat', 'fuel', 'state', 'oil', 'oilYear', 'gas', 'gasYear', 'start', 'shore', 'name', 'country', 'year', 'owner'], rows);
}

/** Iron and steel plants: capacities of a plant by state, with how it makes the metal. */
function steel(idOf) {
  const plants = new Map(sheet('steel.xlsx', 'Plant data').map((p) => [p['GEM plant ID'], p]));
  const held = new Map();
  for (const r of sheet('steel.xlsx', 'Plant capacities and status')) {
    const p = plants.get(r['GEM plant ID']), state = stateOf(r.Status);
    const at = p && spot(p.Coordinates);
    if (!at || !state) continue;
    const key = `${r['GEM plant ID']}|${state}`;
    const t = held.get(key) || { at, steel: null, iron: null, equipment: '', state, name: String(p['Plant name (English)']), id: idOf(p['Country/area']) };
    t.steel = sum(t.steel, figure(r['Nominal crude steel capacity (ttpa)']));
    t.iron = sum(t.iron, figure(r['Nominal iron capacity (ttpa)']));
    t.equipment += `; ${r['Main production equipment']}`;
    t.year = yearOf(p['Start date']);
    t.owner = ownerOf(p.Owner);
    held.set(key, t);
  }
  const method = (e) => (/\bBF\b/.test(e) ? 'Blast furnace' : /\bDRI\b/.test(e) ? 'Direct reduced iron' : /\b(EAF|IF)\b/.test(e) ? 'Electric furnace' : 'Other or not recorded');
  return layer(['lon', 'lat', 'steel', 'iron', 'method', 'state', 'name', 'country', 'year', 'owner'], [...held.values()].map((t) => [...t.at, round(t.steel), round(t.iron), method(t.equipment), t.state, t.name, t.id, t.year, t.owner]));
}

const CEMENT = { integrated: 'Integrated', grinding: 'Grinding only', 'clinker only': 'Clinker only' };

function cement(idOf) {
  const rows = [];
  for (const r of sheet('cement.xlsx', 'Final data')) {
    const at = spot(r.Coordinates), state = stateOf(r['Operating status']);
    if (!at || !state) continue;
    rows.push([...at, round(figure(r['Cement capacity (million metric tonnes per annum)'])), CEMENT[String(r['Plant type']).trim().toLowerCase()] || 'Not recorded', state, String(r['Plant name (English)']), idOf(r['Country/area']), yearOf(r['Start date']), ownerOf(r['Owner (English)'])]);
  }
  return layer(['lon', 'lat', 'mtpa', 'type', 'state', 'name', 'country', 'year', 'owner'], rows);
}

function ironore(idOf) {
  const rows = [];
  for (const r of sheet('ironore.xlsx', 'Main Data')) {
    const at = spot(r.Coordinates), state = stateOf(r['Operating status']);
    if (!at || !state) continue;
    const year = [2025, 2024, 2023, 2022].find((y) => figure(r[`Production ${y} (ttpa)`]) !== null);
    rows.push([...at, year ? round(figure(r[`Production ${year} (ttpa)`]), 1) : null, year || null, round(figure(r['Design capacity (ttpa)']), 1), state, String(r['Asset name (English)']), idOf(r['Country/area']), yearOf(r['Start date']), ownerOf(r['Owner (English)'])]);
  }
  return layer(['lon', 'lat', 'made', 'madeYear', 'capacity', 'state', 'name', 'country', 'year', 'owner'], rows);
}

const PRODUCT = { ammonia: 'Ammonia', methanol: 'Methanol', olefins: 'Olefins', aromatics: 'Aromatics' };

/** Chemical plants: ammonia, methanol, olefins and aromatics; a plant takes the group it has most
 *  capacity for in its state. */
function chemicals(idOf) {
  const capacity = new Map();
  for (const r of sheet('chemicals.xlsx', 'Chemical Capacities')) {
    const q = figure(r['Capacity (ttpa)']), state = stateOf(r['Capacity Status']), group = PRODUCT[String(r['Product Group']).trim().toLowerCase()];
    if (q === null || !state || !group) continue;
    const key = `${r['GEM Plant ID']}|${state}`;
    const of = capacity.get(key) || capacity.set(key, {}).get(key);
    of[group] = (of[group] || 0) + q;
  }
  const rows = [];
  for (const p of sheet('chemicals.xlsx', 'Plant Data')) {
    const at = spot(p.Coordinates), state = stateOf(p['Operating Status']);
    if (!at || !state) continue;
    const of = Object.entries(capacity.get(`${p['GEM Plant ID']}|${state}`) || {}).sort((a, b) => b[1] - a[1]);
    const first = String(p['Primary Products']).split(';')[0].trim().toLowerCase();
    const group = of[0]?.[0] || PRODUCT[first] || (/ethylene|propylene|butadiene/.test(first) ? 'Olefins' : /benzene|toluene|xylene/.test(first) ? 'Aromatics' : 'Not recorded');
    rows.push([...at, of.length ? round(of.reduce((s, [, q]) => s + q, 0), 1) : null, group, String(p['Primary Products']).replace(/;/g, ','), state, String(p['Plant Name (English)']), idOf(p['Country/Area']), yearOf(p['Start Date | Year']), ownerOf(p['Owner (English)'])]);
  }
  return layer(['lon', 'lat', 'ktpa', 'product', 'makes', 'state', 'name', 'country', 'year', 'owner'], rows);
}

export function compileIndustry(idOf) {
  const layers = { lng: lng(idOf), oilgas: oilgas(idOf), steel: steel(idOf), cement: cement(idOf), ironore: ironore(idOf), chemicals: chemicals(idOf) };
  const least = { lng: 500, oilgas: 5000, steel: 1000, cement: 3000, ironore: 800, chemicals: 1000 };
  for (const [id, n] of Object.entries(least)) if (layers[id].rows.length < n) throw new Error(`industry: only ${layers[id].rows.length} of ${id}`);
  return layers;
}
