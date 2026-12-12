// COVID-19 from January 2020 to March 2023, week by week: confirmed cases and deaths of the Johns
// Hopkins University repository and the people vaccinated that Our World in Data collated.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, ROOT, parseCSV, parseCSVObjects, log } from '../lib/util.mjs';

const read = (f) => fs.readFileSync(path.join(RAW, 'covid', f), 'utf8');

/** 3/9/23 → 2023-03-09. */
const iso = (d) => { const [m, day, y] = d.split('/').map(Number); return `20${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`; };

/** The days a week ends on: every Sunday, and the last day there is. Returns their columns. */
function weekColumns(days) {
  const out = days.map((d, i) => [d, i]).filter(([d, i]) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0 || i === days.length - 1);
  return { weeks: out.map(([d]) => d), at: out.map(([, i]) => i) };
}

export function buildCovid(iso3to2, ids) {
  const lookup = new Map();
  for (const r of parseCSVObjects(read('lookup.csv'))) {
    if (!r.Admin2) lookup.set(`${r.Province_State}|${r.Country_Region}`, { id: r.iso2, population: Number(r.Population) || null });
  }
  const known = new Set(ids);
  const countries = {};
  let weeks = null, at = null;
  const world = {};
  for (const [key, file] of [['c', 'confirmed_global.csv'], ['d', 'deaths_global.csv']]) {
    const [head, ...rows] = parseCSV(read(file)).filter((r) => r.length > 4);
    const days = head.slice(4).map(iso);
    ({ weeks, at } = weekColumns(days));
    world[key] = at.map(() => 0);
    for (const row of rows) {
      const [province, country] = row;
      const values = at.map((i) => Number(row[4 + i]) || 0);
      values.forEach((v, i) => { world[key][i] += v; });
      const own = lookup.get(`${province}|${country}`), whole = lookup.get(`|${country}`);
      // a province with a code of its own (Greenland, Hong Kong) stands apart; the others add up
      const apart = province && own?.id && own.id !== whole?.id;
      const id = apart ? own.id : whole?.id;
      if (!id || !known.has(id)) continue;
      const to = (countries[id] ||= { pop: (apart ? own : whole).population });
      to[key] = to[key] ? to[key].map((v, i) => v + values[i]) : values;
    }
  }
  // people with at least one dose, as a share of the population: the latest figure by each week's end
  const doses = new Map();
  for (const r of parseCSVObjects(read('vaccinations.csv'))) {
    const id = r.iso_code === 'OWID_WRL' ? 'world' : r.iso_code === 'OWID_KOS' ? 'XK' : iso3to2[r.iso_code];
    const v = Number(r.people_vaccinated_per_hundred);
    if (id && r.people_vaccinated_per_hundred !== '' && Number.isFinite(v)) (doses.get(id) || doses.set(id, []).get(id)).push([r.date, v]);
  }
  const byWeek = (list) => {
    if (!list) return null;
    list.sort((a, b) => a[0].localeCompare(b[0]));
    let i = 0, last = null;
    return weeks.map((w) => { while (i < list.length && list[i][0] <= w) last = list[i++][1]; return last === null ? null : Math.round(last * 10) / 10; });
  };
  world.v = byWeek(doses.get('world'));
  for (const [id, c] of Object.entries(countries)) { const v = byWeek(doses.get(id)); if (v?.some((x) => x !== null)) c.v = v; }
  const n = Object.keys(countries).length;
  const total = world.c.at(-1), dead = world.d.at(-1);
  if (n < 180 || total < 6e8 || dead < 6e6) throw new Error(`covid: ${n} countries, ${total} cases, ${dead} deaths`);
  log(`covid: ${weeks.length} weeks to ${weeks.at(-1)}, ${n} countries, ${total.toLocaleString('en')} cases, ${dead.toLocaleString('en')} deaths`);
  return { weeks, world, countries: Object.fromEntries(Object.entries(countries).sort(([a], [b]) => a.localeCompare(b))) };
}

// ── By state and province ────────────────────────────────────────────────────
// The daily report of each week's last day, which gives many countries by state or province; the
// counties the repository lists for the United States are added up to their states, so that every
// country is drawn at the same level.

// the names countries had in the first weeks of the reports
const COUNTRY = { 'Mainland China': 'China', UK: 'United Kingdom', 'South Korea': 'Korea, South', 'Republic of Korea': 'Korea, South', 'Iran (Islamic Republic of)': 'Iran',
  'Russian Federation': 'Russia', 'Viet Nam': 'Vietnam', 'Taipei and environs': 'Taiwan*', Taiwan: 'Taiwan*', 'Czech Republic': 'Czechia', 'Republic of Moldova': 'Moldova',
  'occupied Palestinian territory': 'West Bank and Gaza', Palestine: 'West Bank and Gaza', 'Ivory Coast': "Cote d'Ivoire", 'Republic of Ireland': 'Ireland', 'Holy See': 'Holy See',
  'Vatican City': 'Holy See', 'Gambia, The': 'Gambia', 'The Gambia': 'Gambia', 'Bahamas, The': 'Bahamas', 'The Bahamas': 'Bahamas', 'East Timor': 'Timor-Leste', 'Cape Verde': 'Cabo Verde',
  'Republic of the Congo': 'Congo (Brazzaville)' };
// places once listed as countries that are parts of China in the repository's table
const PART = { 'Hong Kong': 'Hong Kong', 'Hong Kong SAR': 'Hong Kong', Macau: 'Macau', 'Macao SAR': 'Macau' };
const NOT_A_PLACE = /princess|cruise|repatriated|^others$|^recovered$/i;
const US_STATE = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', 'D.C.': 'District of Columbia',
  FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts',
  MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas',
  UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
const CA_PROVINCE = { ON: 'Ontario', QC: 'Quebec', BC: 'British Columbia', AB: 'Alberta' };

export function buildCovidPlaces(ids, weeks) {
  const table = new Map(), byName = new Map();
  for (const r of parseCSVObjects(read('lookup.csv'))) {
    if (r.Admin2) continue;
    const row = { key: `${r.Province_State}|${r.Country_Region}`, province: r.Province_State, country: r.Country_Region, id: r.iso2, lat: Number(r.Lat), lon: Number(r.Long_), placed: r.Lat !== '' && r.Long_ !== '' };
    table.set(row.key, row);
    if (row.province) byName.set(row.province, row);
  }
  /** The place of the table a row of a report belongs to, or null for ships and the like. */
  function placeOf(province, country) {
    if (NOT_A_PLACE.test(province) || NOT_A_PLACE.test(country)) return null;
    if (PART[country] || PART[province]) return table.get(`${PART[country] || PART[province]}|China`);
    const c = COUNTRY[country] || country;
    let p = province === c || province === country || /^unknown$|unassigned/i.test(province) ? '' : province;
    const short = /, ?([A-Z.]{2,4})\b/.exec(p);
    if (short) p = (c === 'US' ? US_STATE[short[1]] : c === 'Canada' ? CA_PROVINCE[short[1]] : null) || p;
    if (c === 'US' && p === 'Chicago') p = 'Illinois';
    if (c === 'US' && p === 'Virgin Islands, U.S.') p = 'Virgin Islands';
    return table.get(`${p}|${c}`) || (!p && byName.get(c)) || table.get(`|${c}`) || null;
  }
  const places = new Map(); // key → { row, c: [], d: [] }
  const seen = []; // for each week, the countries with any row
  weeks.forEach((week, i) => {
    const rows = parseCSVObjects(read(`daily/${week}.csv`).replace(/^\uFEFF/, ''));
    seen[i] = new Set();
    for (const r of rows) {
      const row = placeOf((r.Province_State ?? r['Province/State'] ?? '').trim(), (r.Country_Region ?? r['Country/Region'] ?? '').trim());
      if (!row?.placed || (row.lat === 0 && row.lon === 0)) continue;
      const cases = Number(r.Confirmed) || 0, deaths = Number(r.Deaths) || 0;
      if (!places.has(row.key)) places.set(row.key, { row, c: new Array(weeks.length).fill(0), d: new Array(weeks.length).fill(0) });
      const at = places.get(row.key);
      at.c[i] += cases;
      at.d[i] += deaths;
      seen[i].add(row.key);
    }
  });
  const out = [];
  for (const { row, c, d } of places.values()) {
    // a place left out of a report or two and back again keeps its figures meanwhile
    for (let i = 1; i < weeks.length - 1; i++) {
      if (seen[i].has(row.key) || !c[i - 1]) continue;
      if (seen[i + 1].has(row.key) || (i + 2 < weeks.length && seen[i + 2].has(row.key))) { c[i] = c[i - 1]; d[i] = d[i - 1]; seen[i].add(row.key); }
    }
    const start = c.findIndex((v) => v > 0);
    if (start < 0) continue;
    // a state or province that appears the week its country stops being given as a whole takes
    // over figures that already were: they are not new that week
    const whole = places.get(`|${row.country}`);
    const split = row.province && whole && start > 0 && whole.c[start - 1] > 0 && whole.c[start] === 0 ? 1 : 0;
    const known = ids.includes(row.id) ? row.id : '';
    out.push([Math.round(row.lon * 100) / 100, Math.round(row.lat * 100) / 100, row.province, known || row.id, start, c.slice(start), d.slice(start), split]);
  }
  const total = out.reduce((s, p) => s + (p[5].at(-1) || 0), 0);
  if (out.length < 500 || total < 6e8) throw new Error(`covid places: ${out.length} places, ${total} cases at the end`);
  log(`covid places: ${out.length} states, provinces and countries, ${total.toLocaleString('en')} cases at the end`);
  return { cols: ['lon', 'lat', 'name', 'country', 'start', 'cases', 'deaths', 'split'], weeks, rows: out.sort((a, b) => a[4] - b[4] || a[3].localeCompare(b[3])) };
}

// ── Vaccines ─────────────────────────────────────────────────────────────────
// Which vaccines each country used (Our World in Data, WHO), the day each began there where it was
// reported, the share of each in the doses of the countries that break them down, and where and
// when each vaccine was first authorised (data/curated/covid-vaccines.json).

// WHO names products, Our World in Data vaccines
const PRODUCT = [[/comirnaty|bnt162/i, 'Pfizer/BioNTech'], [/vaxzevria|azd1222|covishield/i, 'Oxford/AstraZeneca'], [/ad26\.cov|jcovden/i, 'Johnson&Johnson'], [/spikevax|mrna-1273/i, 'Moderna'],
  [/bbibp/i, 'Sinopharm/Beijing'], [/sputnik.?light/i, 'Sputnik Light'], [/gam-covid-vac|sputnik v/i, 'Sputnik V'], [/coronavac/i, 'Sinovac'], [/covaxin/i, 'Covaxin'],
  [/nuvaxovid|covovax/i, 'Novavax'], [/convidecia/i, 'CanSino'], [/cigb-66|abdala/i, 'Abdala'], [/soberana.?plus/i, 'Soberana Plus'], [/soberana/i, 'Soberana02'], [/qazvac|qazcovid/i, 'QazVac'],
  [/zifivax|zf2001/i, 'ZF2001'], [/wibp/i, 'Sinopharm/Wuhan'], [/epivac/i, 'EpiVacCorona'], [/covivac|kovivac/i, 'KoviVac/Chumakov'], [/corbevax/i, 'Corbevax'], [/barekat/i, 'COVIran Barekat'],
  [/mvc-cov|medigen/i, 'Medigen'], [/turkovac/i, 'Turkovac'], [/vidprevtyn/i, 'Sanofi/GSK'], [/covifenz/i, 'Medicago'], [/vla2001|valneva/i, 'Valneva'], [/kconvac/i, 'KCONVAC']];
const productOf = (r) => PRODUCT.find(([re]) => re.test(`${r.PRODUCT_NAME} ${r.VACCINE_NAME}`))?.[1] || null;

export function buildCovidVaccines(iso3to2, ids, weeks) {
  const curated = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'curated', 'covid-vaccines.json'), 'utf8')).vaccines;
  const known = new Map(curated.map((v) => [v.key, v]));
  const idOf = (code) => (code === 'OWID_KOS' ? 'XK' : iso3to2[code]);
  const countries = {};
  const of = (id) => (id && ids.includes(id) ? (countries[id] ||= { first: null, used: new Set(), since: {}, shares: {} }) : null);
  // the first day doses were counted in each country
  for (const r of parseCSVObjects(read('vaccinations.csv'))) {
    const c = Number(r.total_vaccinations) > 0 || Number(r.people_vaccinated) > 0 ? of(idOf(r.iso_code)) : null;
    if (c && (!c.first || r.date < c.first)) c.first = r.date;
  }
  const places = new Map();
  for (const r of parseCSVObjects(read('vaccine-locations.csv'))) {
    places.set(r.location, idOf(r.iso_code));
    const c = of(idOf(r.iso_code));
    if (c) for (const v of r.vaccines.split(',')) c.used.add(v.trim());
  }
  // the doses of each vaccine over time, where a country breaks them down
  const doses = new Map();
  for (const r of parseCSVObjects(read('vaccine-makers.csv'))) {
    const id = places.get(r.location), n = Number(r.total_vaccinations);
    if (!of(id) || !(n > 0)) continue;
    const list = doses.get(id) || doses.set(id, new Map()).get(id);
    (list.get(r.vaccine) || list.set(r.vaccine, []).get(r.vaccine)).push([r.date, n]);
  }
  for (const [id, list] of doses) {
    const c = countries[id];
    const series = [...list].map(([v, rows]) => {
      rows.sort((a, b) => a[0].localeCompare(b[0]));
      c.used.add(v);
      c.since[v] = rows[0][0];
      let i = 0, last = 0;
      return [v, weeks.map((w) => { while (i < rows.length && rows[i][0] <= w) last = rows[i++][1]; return last; })];
    });
    const total = weeks.map((_, i) => series.reduce((s, [, x]) => s + x[i], 0));
    for (const [v, x] of series) c.shares[v] = x.map((n, i) => (total[i] ? Math.round((1000 * n) / total[i]) / 10 : null));
  }
  // WHO's start days, left out where they cannot be right: before the vaccine was authorised anywhere
  // or before the country gave its first dose
  let dropped = 0;
  for (const r of parseCSVObjects(read('who-vaccines.csv').replace(/^\uFEFF/, ''))) {
    const c = of(idOf(r.ISO3)), v = productOf(r);
    if (!c || !v) continue;
    c.used.add(v);
    const day = r.START_DATE;
    if (!/^20\d\d-\d\d-\d\d$/.test(day) || c.shares[v]) continue;
    if ((known.get(v) && day < known.get(v).authorised) || (c.first && day < c.first) || day > weeks.at(-1)) { dropped++; continue; }
    if (!c.since[v] || day < c.since[v]) c.since[v] = day;
  }
  const names = new Set(Object.values(countries).flatMap((c) => [...c.used]));
  const unknown = [...names].filter((v) => v && !known.has(v));
  const out = Object.fromEntries(Object.entries(countries).filter(([, c]) => c.first || c.used.size).sort(([a], [b]) => a.localeCompare(b))
    .map(([id, c]) => [id, { first: c.first, used: [...c.used].filter(Boolean).sort(), since: c.since, ...(Object.keys(c.shares).length ? { shares: c.shares } : {}) }]));
  const dated = Object.values(out).reduce((s, c) => s + Object.keys(c.since).length, 0);
  if (Object.keys(out).length < 180 || dated < 200) throw new Error(`covid vaccines: ${Object.keys(out).length} countries, ${dated} start days`);
  log(`covid vaccines: ${curated.length} vaccines, ${Object.keys(out).length} countries, ${dated} start days (${dropped} impossible WHO days left out), ${doses.size} with doses by vaccine; not described: ${unknown.join('; ') || 'none'}`);
  return { vaccines: curated.filter((v) => names.has(v.key)).sort((a, b) => a.authorised.localeCompare(b.authorised)), countries: out };
}
