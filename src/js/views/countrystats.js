// What each map says about one country. Counts and area shares are calculated here from the
// data of the map, on the simplified outlines, and every card says how.
import { hidingNC } from '../nc.js';
import { dayText, ageSpan as span } from '../maplayers.js';
import { convert, measure } from '../units-text.js';
import { DB, mapData, val } from '../data.js';
import { number, compact, lasting } from '../format.js';
import { unproject, project } from '../map.js';
import { within, pixelsInside, areaStats } from '../engine/area.js';
import { ringsOf, kmPerUnit } from './countrycard.js';
import { tr, trn, td } from '../i18n.js';
import { citing } from '../cited.js';

export const percent = (x) => (x > 0 && x < 0.01 ? tr('under 1%') : `${number(x * 100)}%`);
const yearText = (y) => (y < 0 ? `${-y} BC` : String(y));
const top = (list, by, n) => [...list].sort((a, b) => by(b) - by(a)).slice(0, n);
const sum = (list, of) => list.reduce((s, x) => s + of(x), 0);
/** A measure to three figures, for what is only an estimate. */
const rough = (v, unit) => { const c = convert(v, unit); return `${number(Number(c.v.toPrecision(3)))} ${c.unit}`; };
const tally = (list, of) => {
  const n = new Map();
  for (const x of list) n.set(of(x), (n.get(of(x)) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]);
};

/** The outline of a country, or its capital for places the map has no shape for. */
export function outline(id) {
  const rings = ringsOf(id);
  if (rings.length) return rings;
  const md = mapData(), cap = DB.standards[id]?.capitals?.[0];
  return cap?.lat == null ? [] : [[project(cap.lon, cap.lat, md.width, md.height)]];
}
export const nearby = (rows, id, km) => {
  const rings = outline(id);
  return rings.length ? within(rows, rings, km, kmPerUnit, mapData().width) : [];
};
const nearNote = (km) => tr('Counted by WorldShift: inside the country or within {km} km of its outline on this map.', { km });

// ── Point maps ────────────────────────────────────────────────────────────

/** What a map of works (terminals, plants) says about a country: those operating, their capacity
 *  where it is given, and what is on the way. */
function worksSummary(rows, id, { what, of = tr('Their capacity'), size, say, kinds }) {
  const all = rows.filter((r) => r.country === id);
  const running = all.filter((r) => r.state === 'Operating');
  const total = sum(running, (r) => size(r) || 0);
  const count = (state) => all.filter((r) => r.state === state).length;
  return {
    rows: [[tr('{what} operating', { what }), running.length ? number(running.length) : tr('None')], total ? [of, say(total)] : null,
      ...tally(running, (r) => r[kinds]).slice(0, 4).map(([k, n]) => [k, number(n)]),
      count('Being built') ? [tr('Being built'), number(count('Being built'))] : null, count('Planned') ? [tr('Planned'), number(count('Planned'))] : null], // i18n-ignore
    list: top(running.filter((r) => size(r)), size, 3).map((r) => `${r.name}: ${say(size(r))}`),
    note: tr('What the tracker covers (Global Energy Monitor).'),
  };
}

const POINTS = {
  air(rows, id) {
    const r = rows.find((x) => x.id === id);
    if (!r) return { note: tr('The answer has no figure for the capital of this country.') };
    const fine = (v) => (v == null ? null : `${number(v, v < 10 ? 1 : 0)} µg/m³`);
    return {
      rows: [['In', r.name], [tr('European air quality index'), `${number(r.aqi)}, ${r.k.toLowerCase()}`], r.pm25 != null ? [tr('Fine particles (PM2.5)'), fine(r.pm25)] : null, r.pm10 != null ? [tr('Particles (PM10)'), fine(r.pm10)] : null],
      note: tr('Worked out by a model for the capital, not measured there.'),
    };
  },
  earthquakes(rows, id) {
    const list = nearby(rows, id, 200);
    const live = rows[0]?.time != null;
    const strongest = top(list, (r) => r.mag, 1)[0];
    const when = (r) => (live ? new Date(r.time).toISOString().slice(5, 16).replace('T', ' ') : r.year);
    return {
      rows: [[live ? tr('Earthquakes in this period') : tr('Magnitude 6.5 or more since 1950'), list.length ? number(list.length) : tr('None')],
        !live && list.length ? [tr('Of magnitude 7 or more'), number(list.filter((r) => r.mag >= 7).length)] : null,
        strongest ? [tr('Strongest'), `${strongest.mag.toFixed(1)} (${when(strongest)})`] : null],
      list: top(list, (r) => (live ? r.time : r.mag), 4).map((r) => `${r.mag.toFixed(1)}, ${when(r)}: ${r.place}`),
      note: nearNote(200),
    };
  },
  quakedeaths(rows, id) {
    const list = nearby(rows, id, 100);
    return {
      rows: [[tr('Earthquakes with recorded deaths'), list.length ? number(list.length) : tr('None')], list.length ? [tr('Deaths recorded'), number(sum(list, (r) => r.deaths))] : null],
      list: top(list, (r) => r.deaths, 4).map((r) => tr('{year}: {deaths} deaths', { year: yearText(r.year), deaths: number(r.deaths) })),
      note: nearNote(100),
    };
  },
  events(rows, id) {
    const list = nearby(rows, id, 100);
    return {
      rows: [[tr('Events listed here'), list.length ? number(list.length) : tr('None')], ...tally(list, (r) => r.kind).slice(0, 5).map(([k, n]) => [k, number(n)])],
      list: top(list, (r) => r.time, 5).map((r) => `${new Date(r.time).toISOString().slice(5, 10)}: ${r.title}`),
      note: nearNote(100),
    };
  },
  fossils(rows, id) {
    const list = nearby(rows, id, 25);
    const groups = tally(list, (r) => r.group).map(([g]) => [g, list.filter((r) => r.group === g)]).sort((a, b) => sum(b[1], (r) => r.n) - sum(a[1], (r) => r.n));
    return {
      rows: groups.length ? groups.map(([g, l]) => [g, trn(sum(l, (r) => r.n), '{n} find', '{n} finds')]) : [[tr('Finds listed here'), tr('None')]],
      list: top(list, (r) => (r.names ? r.n : 0), 4).filter((r) => r.names).map((r) => `${r.names} (${r.group.toLowerCase()})`),
      note: tr('Finds in the Paleobiology Database. {a} Few finds can mean few searches.', { a: nearNote(25) }),
    };
  },
  eruptions(rows, id) {
    const list = nearby(rows, id, 100);
    return {
      rows: [[tr('Volcanoes with significant eruptions'), list.length ? number(list.length) : tr('None')], list.length ? [tr('Deaths recorded'), number(sum(list, (r) => r.deaths))] : null],
      list: top(list, (r) => (r.vei ?? -1) * 1e5 + r.last, 5).map((r) => tr('{name}{vei}, last listed {year}', { name: r.name, vei: r.vei == null ? '' : tr(', VEI {vei}', { vei: r.vei }), year: yearText(r.last) })),
      note: nearNote(100),
    };
  },
  eruptionlist(rows, id) {
    const list = nearby(rows, id, 100);
    return {
      rows: [[tr('Significant eruptions listed'), list.length ? number(list.length) : tr('None')], list.length ? [tr('Deaths recorded'), number(sum(list, (r) => r.deaths))] : null],
      list: top(list, (r) => r.year, 5).map((r) => `${yearText(r.year)}: ${r.name}${r.vei == null ? '' : tr(', VEI {vei}', { vei: r.vei })}`),
      note: nearNote(100),
    };
  },
  tsunamis(rows, id) {
    const list = nearby(rows, id, 200);
    const high = top(list.filter((r) => r.height != null), (r) => r.height, 3);
    return {
      rows: [[tr('Tsunamis that started here since 1800'), list.length ? number(list.length) : tr('None')], high[0] ? [tr('Highest water'), `${number(high[0].height, high[0].height < 10 ? 1 : 0)} m (${high[0].year})`] : null],
      list: high.map((r) => `${r.year}: ${r.place}`),
      note: nearNote(200),
    };
  },
  datacenters(rows, id) {
    const list = rows.filter((r) => r.country === id);
    const operators = tally(list.filter((r) => r.operator), (r) => r.operator).slice(0, 6);
    return {
      rows: [[tr('Data centers mapped here'), list.length ? number(list.length) : tr('None')]],
      list: operators.map(([name, n]) => `${name}: ${number(n)}`),
      note: tr('Places mapped in OpenStreetMap inside the country. Many are missing in some countries.'),
    };
  },
  airports(rows, id) {
    const list = rows.filter((r) => r.country === id);
    const large = list.filter((r) => r.large);
    return {
      rows: [[tr('Airports with scheduled flights'), list.length ? number(list.length) : tr('None')], list.length ? [tr('Large airports'), number(large.length)] : null],
      list: large.slice(0, 8).map((r) => `${r.name} (${r.iata})`),
      note: large.length > 8 ? tr('And {large} more large airports.', { large: large.length - 8 }) : null,
    };
  },
  lng: (rows, id) => worksSummary(rows, id, { what: tr('LNG terminals'), size: (r) => r.mtpa, say: (v) => tr('{n} million tonnes a year', { n: number(v, v < 10 ? 1 : 0) }), kinds: 'kind' }),
  steel: (rows, id) => worksSummary(rows, id, { what: tr('Iron and steel plants'), of: tr('Their steel capacity'), size: (r) => (r.steel ? r.steel / 1000 : 0), say: (v) => tr('{n} million tonnes a year', { n: number(v, v < 10 ? 1 : 0) }), kinds: 'method' }),
  cement: (rows, id) => worksSummary(rows, id, { what: tr('Cement plants'), size: (r) => r.mtpa, say: (v) => tr('{n} million tonnes a year', { n: number(v, v < 10 ? 1 : 0) }), kinds: 'type' }),
  chemicals: (rows, id) => worksSummary(rows, id, { what: tr('Chemical plants'), size: (r) => (r.ktpa ? r.ktpa / 1000 : 0), say: (v) => tr('{n} million tonnes a year', { n: number(v, v < 10 ? 1 : 0) }), kinds: 'product' }),
  ironore(rows, id) {
    const running = rows.filter((r) => r.country === id && r.state === 'Operating');
    const known = running.filter((r) => r.made != null);
    return {
      rows: [[tr('Iron ore mines operating'), running.length ? number(running.length) : tr('None')], running.length ? [tr('With a reported output'), number(known.length)] : null,
        [tr('Planned'), number(rows.filter((r) => r.country === id && r.state === 'Planned').length)]],
      list: top(known, (r) => r.made, 3).map((r) => tr('{name}: {made} million tonnes in {madeYear}', { name: r.name, made: number(r.made / 1000, 1), madeYear: r.madeYear })),
      note: tr('Mines the tracker covers; their reported years differ, so they are not added up (Global Energy Monitor).'),
    };
  },
  oilgas(rows, id) {
    const all = rows.filter((r) => r.country === id);
    const running = all.filter((r) => r.state === 'Producing');
    const count = (state) => all.filter((r) => r.state === state).length;
    return {
      rows: [[tr('Fields producing'), running.length ? number(running.length) : tr('None')], ...tally(running, (r) => r.fuel).map(([f, n]) => [f, number(n)]),
        count('Being developed') ? [tr('Being developed'), number(count('Being developed'))] : null, count('Discovered') ? [tr('Discovered, not developed'), number(count('Discovered'))] : null], // i18n-ignore
      list: top(running.filter((r) => r.oil), (r) => r.oil, 3).map((r) => tr('{name}: {oil} million barrels of oil ({oilYear})', { name: r.name, oil: number(r.oil), oilYear: r.oilYear })),
      note: tr('Fields the tracker covers; their reported years differ, so output is not added up (Global Energy Monitor).'),
    };
  },
  ecoregions(rows, id) {
    const found = rows.countries?.[id];
    if (!found) return { note: tr('Too small for this map.') };
    const named = Object.fromEntries(rows.map((r) => [r.biome, r.k]));
    return {
      rows: found.biomes.slice(0, 5).map(([biome, p]) => [named[biome] || biome, `${number(p, p < 10 ? 1 : 0)}%`]),
      list: found.regions.map((x) => td(x)),
      note: tr('Share of the land in each biome and the largest ecoregions, worked out by WorldShift from RESOLVE Ecoregions 2017: what would grow there naturally.'),
    };
  },
  mining(rows, id) {
    const list = rows.filter((r) => r.country === id);
    const total = sum(list, (r) => r.km2);
    return {
      rows: [[tr('Land taken by mining, as outlined'), list.length ? `${number(total, total < 10 ? 2 : 0)} km²` : tr('None found')], list.length ? [tr('Outlines'), number(sum(list, (r) => r.n))] : null],
      note: tr('Outlined in satellite pictures by Tang and Werner (2023); not every mine was found.'),
    };
  },
  currents(rows, id) {
    const near = nearby(rows, id, 300);
    const fastest = top(near, (r) => r.speed, 1)[0];
    return {
      rows: [[tr('Currents mapped within 300 km'), near.length ? number(near.length) : tr('None')], fastest ? [tr('Fastest of them, on average'), `${number(fastest.speed * 0.036, 1)} km/h`] : null],
      note: near.length ? tr('Counted by WorldShift: lines whose middle lies within 300 km of the country.') : tr('No sea current near this country.'),
    };
  },
  hospitals(rows, id) {
    const found = rows.countries?.[id];
    if (!found) return { note: tr('No hospital is mapped here.') };
    const [all, emergency, beds] = found;
    const people = val('pop', id)?.v;
    return {
      rows: [[tr('Hospitals mapped here'), number(all)], people ? [tr('Per million people'), number((all / people) * 1e6, 1)] : null, emergency ? [tr('Marked with an emergency room'), number(emergency)] : null, beds ? [tr('With a number of beds'), number(beds)] : null],
      note: tr('Counted by WorldShift from OpenStreetMap: how complete it is differs from country to country.'),
    };
  },
  conflicts(rows, id) {
    const years = rows.countries?.[id];
    if (!years) return { rows: [[tr('Deaths recorded since 1989'), tr('None')]] };
    const all = Object.entries(years).map(([y, v]) => [Number(y), sum(v, (n) => n), v]);
    const kinds = [0, 1, 2].map((i) => sum(all, ([, , v]) => v[i]));
    const last = all.find(([y]) => y === 2025)?.[1] || 0, worst = top(all, ([, n]) => n, 1)[0];
    return {
      rows: [[tr('Deaths in {year}', { year: 2025 }), last ? number(last) : tr('None')], [tr('Deaths recorded since 1989'), number(sum(kinds, (n) => n))], worst[1] ? [tr('Deadliest year'), `${worst[0]} (${number(worst[1])})`] : null,
        ...[tr('Wars and conflicts of states'), tr('Fighting between armed groups'), tr('Attacks on civilians')].map((k, i) => (kinds[i] ? [k, number(kinds[i])] : null))],
      note: tr('Deaths of all sides inside the country.'),
    };
  },
  radio(rows, id) {
    const mine = rows.filter((r) => r.country === id);
    if (!mine.length) return { note: tr('No station of this country has a place on this map.') };
    const langs = tally(mine.filter((r) => !/^Not stated/.test(r.lang)), (r) => r.lang);
    return {
      rows: [[tr('Stations on this map'), number(mine.length)], langs[0] ? [tr('Most common language'), `${langs[0][0]} (${number(langs[0][1])})`] : null, [tr('Playable on this page'), number(mine.filter((r) => r.url).length)]],
      list: [...mine].sort((a, b) => b.votes - a.votes).slice(0, 6).map((r) => r.name),
      note: tr('Counted by WorldShift from Radio Browser: only stations with a place on the map, so the real number is higher. The most voted stations are listed.'),
    };
  },
  eclipses(rows, id) {
    const rings = outline(id);
    if (!rings.length) return { note: tr('No outline for this country.') };
    // a band passes over the country where either holds a point of the other's outline
    const holds = (ring, x, y) => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if ((b > y) !== (d > y) && x < a + ((y - b) / (d - b)) * (c - a)) hit = !hit; } return hit; };
    const pairs = (p) => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
    const crosses = (r) => r.rings.some((p) => {
      const band = pairs(p);
      return band.some(([x, y]) => rings.some((ring) => holds(ring, x, y))) || rings.some((ring) => ring.some(([x, y]) => holds(band, x, y)));
    });
    const list = rows.filter(crosses);
    const today = new Date().toISOString().slice(0, 10);
    const next = list.filter((r) => r.date >= today);
    return {
      rows: [[tr('Central eclipses from now to 2100'), next.length ? number(next.length) : tr('None')], [tr('Of them total'), number(next.filter((r) => r.kind === 'Total').length)],
        [tr('Since 2001'), number(list.length - next.length)]],
      list: next.slice(0, 5).map((r) => `${dayText(r.date)}: ${r.kind.toLowerCase()}`),
      note: tr('Eclipses whose band of totality or ring crosses the country somewhere, from the paths on this map (Fred Espenak, NASA’s GSFC).'),
    };
  },
  meteorites(rows, id) {
    const list = nearby(rows, id, 10);
    return {
      rows: [[tr('Meteorites listed here'), list.length ? number(list.length) : tr('None')]],
      list: top(list.filter((r) => r.mass), (r) => r.mass, 4).map((r) => `${r.name}: ${r.mass >= 1000 ? tr('{mass} tonnes', { mass: number(r.mass / 1000, 1) }) : `${number(r.mass, r.mass < 10 ? 2 : 0)} kg`}`),
      note: tr('Those seen to fall, and those found later that weigh 1 kg or more, up to 2013 (the Meteoritical Society).'),
    };
  },
  coalmines(rows, id) {
    const list = rows.filter((r) => r.country === id);
    const running = list.filter((r) => r.status === 'Operating');
    const capacity = sum(running, (r) => r.mtpa || 0);
    const planned = list.filter((r) => r.status === 'Planned or being built').length;
    return {
      rows: [[tr('Coal mines in operation'), running.length ? number(running.length) : tr('None')], capacity ? [tr('Their capacity'), tr('{n} million tonnes a year', { n: number(capacity, capacity < 10 ? 1 : 0) })] : null, planned ? [tr('Planned or being built'), number(planned)] : null],
      list: top(running.filter((r) => r.mtpa), (r) => r.mtpa, 3).map((r) => `${r.name}: ${tr('{n} million tonnes a year', { n: number(r.mtpa, r.mtpa < 10 ? 1 : 0) })}`),
      note: tr('Mines the tracker covers (Global Energy Monitor).'),
    };
  },
  pipelines(rows, id) {
    // a pipeline drawn in several pieces counts once
    const list = [...new Map(rows.filter((r) => r.countries.split(' ').includes(id)).map((r) => [`${r.kind} ${r.id} ${r.name}`, r])).values()];
    const count = (kind, state) => list.filter((r) => r.kind === kind && r.status === state).length;
    return {
      rows: [[tr('Gas pipelines in operation'), count('Gas', 'operating') ? number(count('Gas', 'operating')) : tr('None')], [tr('Oil and NGL pipelines in operation'), count('Oil and NGL', 'operating') ? number(count('Oil and NGL', 'operating')) : tr('None')], // i18n-ignore
        [tr('Planned or being built'), number(list.filter((r) => r.status !== 'operating').length)]],
      list: top(list.filter((r) => r.status === 'operating' && r.km), (r) => r.km, 3).map((r) => `${r.name}: ${number(r.km)} km`),
      note: tr('Pipelines the tracker places in the country; lengths are of the whole line (Global Energy Monitor).'),
    };
  },
  power(rows, id) {
    const all = rows.filter((r) => r.country === id);
    const list = all.filter((r) => r.state === 'Operating');
    const total = sum(list, (r) => r.mw);
    const gw = (mw) => `${number(mw / 1000, mw < 10000 ? 1 : 0)} GW`;
    const other = (label, state) => { const mw = sum(all.filter((r) => r.state === state), (r) => r.mw); return mw ? [label, gw(mw)] : null; };
    const fuels = tally(list, (r) => r.fuel).map(([f]) => [f, sum(list.filter((r) => r.fuel === f), (r) => r.mw)]).sort((a, b) => b[1] - a[1]);
    return {
      rows: [[tr('Plants of 100 MW or more running'), list.length ? number(list.length) : tr('None')], list.length ? [tr('Their capacity'), gw(total)] : null,
        ...fuels.slice(0, 5).map(([f, mw]) => [td(f), percent(mw / total)]), other(tr('Being built'), 'Being built'), other(tr('Planned'), 'Planned')], // i18n-ignore
      list: top(list, (r) => r.mw, 3).map((r) => `${r.name}: ${number(r.mw)} MW`),
      note: tr('Fuel shares are of the capacity of these large plants only (Global Energy Monitor).'),
    };
  },
  ports(rows, id) {
    const list = nearby(rows, id, 10).sort((a, b) => (b.teu || 0) - (a.teu || 0) || a.rank - b.rank);
    const known = list.filter((r) => r.teu);
    return {
      rows: [[tr('Seaports on this map'), list.length ? number(list.length) : tr('None')],
        known.length ? [tr('Containers at the listed ports'), tr('{n} million a year', { n: number(sum(known, (r) => r.teu) / 1000, 1) })] : null],
      list: list.slice(0, 6).map((r) => (r.teu ? tr('{name}: {teu} million containers ({year})', { name: r.name, teu: number(r.teu / 1000, 1), year: r.year }) : r.name)).filter(Boolean),
      note: `${tr('Busiest first, by containers handled (Wikipedia). Ports without a listed figure follow, in Natural Earth’s order.')} (${citing('wikiports')})`,
    };
  },
  languages(rows, id) {
    const list = nearby(rows, id, 10);
    const count = (...s) => list.filter((r) => s.includes(r.status)).length;
    return {
      rows: [[tr('Languages placed here'), list.length ? number(list.length) : tr('None')],
        list.length ? [tr('Threatened or fading'), number(count('Threatened', 'Shifting', 'Moribund', 'Nearly extinct'))] : null, // i18n-ignore
        list.length ? [tr('Extinct'), number(count('Extinct'))] : null], // i18n-ignore
      list: tally(list, (r) => r.family).slice(0, 4).map(([f, n]) => `${f === 'Isolate' ? tr('Language isolates') : f}: ${number(n)}`),
      note: tr('Languages whose point falls inside the country (or within 10 km of its outline). Each language has one point, so widely spoken ones can be missing.'),
    };
  },
};

/** Any other map of points, lines or areas: what lies in or near the country, by class. */
function anyMap(rows, id) {
  const list = nearby(rows.filter((r) => !r.rings), id, 10);
  const areas = rows.filter((r) => r.rings && nearby([r], id, 10).length);
  // the most important first: a lower rank or class (Natural Earth ranks big ports, rivers and lines
  // lowest), then the largest (stadium capacity, dam height…), never the order the map draws them in
  const size = (r) => r.seats ?? r.launches ?? r.height ?? r.mw ?? r.mag ?? r.vei ?? 0;
  const order = (r) => (typeof (r.rank ?? r.kind) === 'number' ? r.rank ?? r.kind : 0);
  const all = [...list, ...areas].sort((a, b) => order(a) - order(b) || size(b) - size(a));
  return {
    rows: all.length ? tally(all, (r) => r.k).slice(0, 6).map(([k, n]) => [k, number(n)]) : [[tr('Mapped here'), tr('None')]],
    list: [...new Set(all.map((r) => r.name).filter(Boolean))].slice(0, 6),
    note: tr(`Counted by WorldShift: features whose point falls inside the country or within 10 km of its outline on this map.`),
  };
}

export const pointSummary = (map, rows, id) => (POINTS[map] || anyMap)(rows, id);

// ── Picture maps ──────────────────────────────────────────────────────────

const AREA = tr('Calculated by WorldShift from this map, weighting each part by its true area.');

/**
 * Reads values back from a picture of a raster drawn on a canvas: the level (index into the
 * raster's values, or null) of one pixel of its data, or of a list of pixels [column, row].
 */
export function levelReader(raster) {
  const rgb = raster.colors.map((c) => parseInt(c.slice(1), 16));
  const levelOf = new Map(rgb.map((c, i) => [c, i]));
  function at(data, i) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (data[i + 3] < 128) return null;
    const exact = levelOf.get((r << 16) | (g << 8) | b);
    if (exact != null) return exact;
    // browsers that blur canvas reads on purpose: the closest colour, if it is close
    let best = null, bd = 60;
    rgb.forEach((n, k) => { const d = (r - (n >> 16)) ** 2 + (g - ((n >> 8) & 255)) ** 2 + (b - (n & 255)) ** 2; if (d < bd) { bd = d; best = k; } });
    return best;
  }
  function read(ctx, pixels) {
    let x0 = Infinity, y0 = Infinity, x1 = 0, y1 = 0;
    for (const [x, y] of pixels) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const w = x1 - x0 + 1;
    const data = ctx.getImageData(x0, y0, w, y1 - y0 + 1).data;
    return pixels.map(([x, y]) => at(data, ((y - y0) * w + (x - x0)) * 4));
  }
  return { at, read };
}

/** Statistics of a raster inside a country; null when it covers too few pixels. */
function countryCells(m, raster, id, read) {
  const md = mapData();
  const pixels = pixelsInside(ringsOf(id), md.width, md.height, raster.w, raster.h);
  if (pixels.length < 6) return null;
  const rowArea = new Map();
  const area = (row) => {
    if (!rowArea.has(row)) rowArea.set(row, Math.cos((unproject(0, ((row + 0.5) / raster.h) * md.height, md.width, md.height)[1] * Math.PI) / 180) ** 2);
    return rowArea.get(row);
  };
  const levels = read(pixels);
  const stats = areaStats(pixels.map(([, row], i) => ({ v: levels[i] == null ? (m.id === 'lightning' ? 0 : null) : raster.values[levels[i]], a: area(row) })));
  return { stats, small: pixels.length < 40 };
}

/** The climate zones of a country: [code, share of its area, colour], the largest first. */
export function zoneShares(m, raster, id, read) {
  const c = countryCells(m, raster, id, read);
  if (!c || c.stats.mean === null) return { enough: false, zones: [] };
  const zones = raster.values.map((v, i) => [m.zones[v - 1], c.stats.share((x) => x === v) / c.stats.covered, raster.colors[i]]).filter(([, p]) => p >= 0.005).sort((a, b) => b[1] - a[1]);
  return { enough: true, small: c.small, zones };
}

/** The country figures of the speed map are those of the rankings, weighted by tests, not by area. */
function speedSummary(id) {
  const row = (label, ind, unit) => { const p = val(ind, id); return p ? [label, `${number(p.v, p.v < 10 ? 1 : 0)} ${unit}`] : null; };
  const rows = [row(tr('Fixed broadband'), 'ookla_fixed_down', 'Mbit/s'), row(tr('Fixed delay'), 'ookla_fixed_latency', 'ms'), row(tr('Mobile'), 'ookla_mobile_down', 'Mbit/s'), row(tr('Mobile delay'), 'ookla_mobile_latency', 'ms')].filter(Boolean);
  return rows.length ? { rows, note: tr('Averages of all the tests in the country, July to September 2026 (Ookla, non-commercial).') } : { note: tr('Too few speed tests here for a figure.') };
}

/** The fishing map is about the sea: a country's figure is that of the vessels under its flag. */
function fishingSummary(id) {
  const p = val('fishing_hours', id);
  const rows = p ? [[tr('Fishing by vessels under this flag'), tr('{a} hours', { a: number(p.v) })]] : null;
  return rows ? { rows, note: tr('Anywhere in the world in 2024, vessels sending AIS positions only (Global Fishing Watch, non-commercial).') } : { note: tr('No fishing recorded for vessels under this flag in 2024.') };
}

/** The cells of a country were counted from their positions, not read from the picture. */
function cellsSummary(raster, id) {
  const found = (raster.countries || DB.extras.layers.rasters.cells.countries)[id];
  if (!found) return { note: tr('No cells recorded here.') };
  const rows = [[tr('Cells recorded'), number(found[0])], ...['5G', '4G', '3G', '2G'].map((g, i) => [g, number(found[i + 1])])];
  return { rows, note: tr('Cells OpenCellID places in the country. Gathered by volunteers: not an official count.') };
}

/** A country's mean worked out from the grid itself (scripts/python/build_world.py), with its place
 *  among the countries that have one. */
function meanSummary(raster, id, label, unit, from) {
  const v = raster.countries?.[id];
  if (v == null) return { note: tr('This atlas has no figure for this country.') };
  const all = Object.values(raster.countries);
  const rank = all.filter((x) => x > v).length + 1;
  return { rows: [[label, unit === 'm' || unit === 'km' ? measure(v, unit, 1) : `${number(v, 1)}${unit === '%' ? '' : ' '}${unit}`.trim()], [tr('Place among countries, highest first'), tr('{rank} of {total}', { rank: number(rank), total: number(all.length) })]], note: tr('Mean over the country’s land, worked out by WorldShift from {from}.', { from }) };
}

/** The shares of a country's area were worked out from the atlas itself (scripts/python/build_nc.py). */
function skySummary(raster, id) {
  const found = raster.countries[id];
  if (!found) return { note: tr('The atlas has no figure here.') };
  return { rows: [[tr('Area with a light-polluted sky'), `${number(found[0], 1)}%`], [tr('Area where the Milky Way is lost'), `${number(found[1], 1)}%`]], note: tr('Polluted: artificial light above 8% of a natural sky. Atlas of Falchi and others (non-commercial).') };
}

/** `read(pixels)` returns the level of each pixel [column, row] of the picture on screen. */
export function pictureSummary(m, raster, id, read, month) {
  if (hidingNC() && DB.sources[m.src]?.nc) return null;
  if (raster.tables && !raster.countries) return null; // its figures by country are still coming
  if (m.id === 'speed') return speedSummary(id);
  if (m.id === 'fishing') return fishingSummary(id);
  if (m.id === 'aircraft') return { note: tr('This map shows where aircraft flew, so it has no figure for a country. The Airports map lists the airports.') };
  if (m.id === 'ships') return { note: tr('This map is about the sea, so it has no figure for a country. The Seaports map lists its ports.') };
  // the 5G picture has no figures of its own: it shows those of all cells, which come with the tables
  if (m.id === 'cells') return raster.countries || DB.extras.layers.rasters.cells.countries ? cellsSummary(raster, id) : null;
  if (m.id === 'lightpollution') return skySummary(raster, id);
  if (m.id === 'malaria') {
    const years = raster.countries?.[id];
    if (!years) return { note: tr('This model has no falciparum malaria here.') };
    const last = years.length - 1;
    const rate = (v) => (v == null ? tr('n/a') : `${number(v, v < 1 ? 2 : 1)}%`);
    return { rows: [[tr('Children carrying the parasite, {last}', { last: raster.labels[last] }), rate(years[last])], [tr('In {year}', { year: raster.labels[0] }), rate(years[0])]],
      note: tr('Mean over the land the model covers, not weighted by where people live (Malaria Atlas Project).') };
  }
  if (m.id === 'forestloss') {
    const years = raster.countries?.[id];
    if (!years) return { note: tr('Hardly any tree loss recorded here.') };
    const ha = (k) => (k >= 1000 ? tr('{a} million ha', { a: number(k / 1000, 1) }) : tr('{n} thousand ha', { n: number(k, k < 10 ? 1 : 0) }));
    const total = years.reduce((a, b) => a + b, 0);
    const worst = years.indexOf(Math.max(...years));
    return { rows: [[tr('Tree cover lost, 2001 to 2025'), ha(total)], [tr('In {year}', { year: 2025 }), ha(years[24])], [tr('Most in'), `${2001 + worst}: ${ha(years[worst])}`],
      [tr('2021 to 2025 compared with 2001 to 2005'), years.slice(0, 5).reduce((a, b) => a + b, 0) > 0 ? tr('{n} times', { n: number(years.slice(20).reduce((a, b) => a + b, 0) / years.slice(0, 5).reduce((a, b) => a + b, 0), 1) }) : tr('n/a')]],
      note: tr('Added up by WorldShift from Global Forest Change (Hansen/UMD/Google/USGS/NASA): fires and harvests included, regrowth not subtracted, sparse tree cover counted too.') };
  }
  if (m.id === 'seafloor') return { note: tr('This map is about the sea, so it has no figure for a country.') };
  if (m.id === 'remoteness') return meanSummary(raster, id, tr('Distance to the coast, average over land'), 'km', 'Natural Earth'); // i18n-ignore
  if (m.id === 'waterchange') {
    const found = raster.countries?.[id];
    if (!found) return { note: tr('No lasting water') };
    const [won, gone, same] = found, km2 = (v) => measure(v, 'km²');
    return { rows: [[tr('New lasting water'), km2(won)], [tr('Lasting water lost'), km2(gone)], [tr('Water that stayed'), km2(same)]],
      note: tr('Between 1984 and 2024, counted by WorldShift on one point every 600 m: rough for small countries.') };
  }
  if (m.id === 'forestage') {
    const ages = raster.countries?.[id];
    if (!ages) return { note: tr('Little or no forest') };
    const [before, now] = ages, share = (list, from, to) => `${number(sum(list.slice(from, to), (v) => v))}%`;
    return { rows: [[span(0, 20), share(now, 0, 1)], [span(20, 100), share(now, 1, 5)], [span(100, 300), share(now, 5, 8)], [span(300), share(now, 8, 9)], [`${span(0, 20)} (2010)`, share(before, 0, 1)]],
      note: tr('Share of the country’s wooded land by the age of its trees in 2020, estimated by a model.') };
  }
  if (m.id === 'landcover') {
    const shares = raster.countries?.[id];
    if (!shares) return { note: tr('No data for this country.') };
    return { rows: shares.map((p, i) => [m.names[i], p]).filter(([, p]) => p >= 1).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, p]) => [k, `${number(p, p < 10 ? 1 : 0)}%`]),
      note: tr('Share of the country’s land in each class in 2024, worked out by WorldShift from NASA’s MODIS land cover.') };
  }
  if (m.id === 'groundwater') return m.figure ? meanSummary(raster, id, m.figure[0], m.figure[1], 'VIC-WUR') : { note: tr('This atlas has no figure for this country.') }; // i18n-ignore
  if (m.id === 'soils') return meanSummary(raster, id, m.figure[0], m.figure[1], 'SoilGrids');
  if (m.id === 'crops') {
    const found = raster.countries?.[id];
    if (!found) return { note: tr('Little cropland on this map.') };
    const [all, list] = found;
    const ha = (k) => (k >= 1000 ? tr('{a} million ha', { a: number(k / 1000, 1) }) : tr('{n} thousand ha', { n: number(k, k < 10 ? 1 : 0) }));
    return { rows: [[tr('Harvested in a year, all crops'), ha(all)], ...list.slice(0, 6).map(([name, k]) => [td(name[0].toUpperCase() + name.slice(1)), ha(k)])], note: tr('Harvested areas added up by WorldShift from CROPGRIDS, around 2020.') };
  }
  if (m.id === 'cropareas') {
    const v = raster.countries?.[id];
    if (v == null) return { note: tr('Little or none of this crop on this map.') };
    const all = Object.values(raster.countries);
    const ha = v >= 1000 ? tr('{a} million ha', { a: number(v / 1000, 1) }) : tr('{n} thousand ha', { n: number(v, v < 10 ? 1 : 0) });
    return { rows: [[tr('Harvested in a year'), ha], [tr('Share of the world total'), `${number((100 * v) / all.reduce((a, b) => a + b, 0), 1)}%`], [tr('Place among countries'), tr('{rank} of {total}', { rank: number(all.filter((x) => x > v).length + 1), total: number(all.length) })]], note: tr('Harvested areas added up by WorldShift from CROPGRIDS, around 2020.') };
  }
  if (m.id === 'livestock') {
    const v = raster.countries?.[id]; // in thousands
    if (v == null) return { note: tr('Few or none kept here') };
    const all = Object.values(raster.countries), share = (100 * v) / sum(all, (x) => x), people = val('pop', id)?.v;
    return { rows: [[tr('Animals'), v >= 1000 ? compact(v * 1000) : number(Number((v * 1000).toPrecision(2)))], [tr('Share of the world total'), share < 0.1 ? `<${number(0.1, 1)}%` : `${number(share, 1)}%`], [tr('Place among countries'), tr('{rank} of {total}', { rank: number(all.filter((x) => x > v).length + 1), total: number(all.length) })],
      people ? [tr('For every 100 people'), number((v * 1e5) / people, (v * 1e5) / people < 10 ? 1 : 0)] : null], note: tr('Added up by WorldShift from FAO’s Gridded Livestock of the World, for 2020.') };
  }
  if (m.id === 'permafrost') {
    const found = raster.countries?.[id];
    if (!found) return { note: tr('No permafrost on this map.') };
    return { rows: [[tr('Frozen ground'), rough(found[4] * 1000, 'km²')], ...m.names.map((name, i) => [name, percent(found[i] / 100)])],
      note: tr('Share of the country’s land in each class, worked out by WorldShift from the maps of Obu et al.') };
  }
  if (m.id === 'timezones') {
    const found = raster.countries?.[id];
    if (!found) return { note: tr('No figure for this country.') };
    const signed = (v) => `${v < 0 ? '−' : v ? '+' : ''}${lasting(Math.abs(v))}`;
    return { rows: [[tr('Average over the land'), signed(found[0])], [tr('Least'), signed(found[1])], [tr('Most'), signed(found[2])]],
      note: tr('Plus: the clock is ahead of the Sun, so the Sun is at its highest after noon.') };
  }
  if (m.id === 'waterstress') {
    const shares = raster.countries?.[id];
    if (!shares) return { note: tr('No data for this country.') };
    return { rows: shares.map((p, i) => [m.names[i], p]).filter(([, p]) => p >= 0.5).sort((a, b) => b[1] - a[1]).map(([k, p]) => [k, `${number(p, p < 10 ? 1 : 0)}%`]),
      note: tr('Share of the country’s land in each class of water stress, worked out by WorldShift from WRI Aqueduct 4.0.') };
  }
  if (m.id === 'solar') return meanSummary(raster, id, tr('Sunlight on level ground, average day'), 'kWh/m²', tr('the Global Solar Atlas'));
  if (m.id === 'windpower') return meanSummary(raster, id, tr('Wind 100 m up, average over land'), 'm/s', tr('the Global Wind Atlas'));
  if (m.id === 'healthreach') {
    const shares = raster.countries?.[id];
    if (!shares) return { note: tr('No figure for this country.') };
    return { rows: [tr('Within 1 hour of a hospital or clinic'), tr('1 to 6 hours'), tr('6 to 24 hours'), tr('More than a day')].map((k, i) => [k, `${number(shares[i], shares[i] < 10 ? 1 : 0)}%`]),
      note: tr('Shares of the country’s land, not of its people, worked out by WorldShift from the Malaria Atlas Project’s model of 2019.') };
  }
  if (m.id === 'seatemp') return { note: tr('This map shows the temperature of the sea, so it has no figure for the land of a country.') };
  const cells = countryCells(m, raster, id, read);
  if (!cells) return { note: tr('Too small for this picture: it covers fewer than six of its pixels.') };
  const s = cells.stats;
  const note = `${AREA}${cells.small ? tr(' This country covers few pixels, so read it as rough.') : ''}`;
  const none = { note: tr('This map has no data for this country here.') };
  const of = (test) => percent(s.covered ? s.share(test) / s.covered : 0);

  if (m.id === 'nightlights') return { rows: [[tr('Area with light visible from space'), percent(s.covered)]], note };
  if (m.id === 'snow') {
    const lying = s.share((v) => v < 1000), cap = s.share((v) => v >= 1000);
    return {
      rows: [[tr('Under snow in {month}', { month }), percent(lying)], cap >= 0.001 ? [tr('Ice cap'), percent(cap)] : null],
      note: tr('{note} Thin or melting snow can be missed.', { note }),
    };
  }
  if (s.mean === null) return none;
  if (m.zones) {
    const { zones } = zoneShares(m, raster, id, read);
    return { rows: zones.slice(0, 6).map(([z, p]) => [`${DB.extras.koppen[z]} (${z})`, percent(p)]), note: `${note}${zones.length > 6 ? tr(' {zones} not shown.', { zones: trn(zones.length - 6, '{n} smaller zone', '{n} smaller zones') }) : ''}` };
  }
  if (m.id === 'shaking') {
    return { rows: [[tr('Calm (under 0.05 g)'), of((v) => v < 0.05)], [tr('Moderate (0.05 to 0.2 g)'), of((v) => v >= 0.05 && v < 0.2)], [tr('Strong (0.2 to 0.55 g)'), of((v) => v >= 0.2 && v < 0.55)], [tr('Very strong (0.55 g or more)'), of((v) => v >= 0.55)]], note: tr('{note} Shares of the modelled land.', { note }) };
  }
  if (m.id === 'popdensity') {
    return { rows: [[tr('Under 1 person per km²'), of((v) => v < 1)], [tr('1 to 50'), of((v) => v >= 1 && v < 50)], [tr('50 to 300'), of((v) => v >= 50 && v < 300)], [tr('300 or more'), of((v) => v >= 300)]], note: tr('{note} Shares of the land.', { note }) };
  }
  if (m.id === 'traveltime') {
    return { rows: [[tr('Within 1 hour of a city'), of((v) => v < 60)], [tr('1 to 6 hours'), of((v) => v >= 60 && v < 360)], [tr('6 to 24 hours'), of((v) => v >= 360 && v < 1440)], [tr('More than a day'), of((v) => v >= 1440)]], note: tr('{note} Shares of the land.', { note }) };
  }
  if (m.id === 'footprint') {
    return { rows: [[tr('Average (0 to 50)'), number(s.mean, 1)], [tr('Wild (below 1)'), of((v) => v < 1)], [tr('Low (1 to 4)'), of((v) => v >= 1 && v < 4)], [tr('Medium (4 to 12)'), of((v) => v >= 4 && v < 12)], [tr('High (12 or more)'), of((v) => v >= 12)]], note };
  }
  const FORMAT = {
    airtemp: (v) => measure(v, '°C'),
    rain: (v) => tr('{a} mm a day', { a: number(v, 1) }),
    wind: (v) => measure(v * 3.6, 'km/h'),
    vegetation: (v) => number(v, 2),
    topo: (v) => (convert(v, 'm').changed ? measure(v, 'm') : tr('{a} m above the sea', { a: number(Math.round(v / 10) * 10) })),
    lightning: (v) => tr('{n} per km² a year', { n: number(v, v < 10 ? 1 : 0) }),
  };
  const f = FORMAT[m.id];
  return {
    rows: [[month ? tr('Average in {month}', { month }) : tr('Average'), f(s.mean)], [tr('Lowest part'), f(s.min)], [tr('Highest part'), f(s.max)]],
    note: s.covered < 0.9 ? tr('{note} Only {covered} of the country has data here.', { note, covered: percent(s.covered) }) : note,
  };
}
