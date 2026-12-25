// The maps of /map that are not one value per country. A map is a set of points, a picture
// (scripts/python/build_layers.py), a live feed (live.js) or a small tool. Its data is loaded when the map is opened.
import { hidingNC } from './nc.js';
import { DB } from './data.js';
import { convert, measure } from './units-text.js';
import { number, compact, dateLang, lasting } from './format.js';
import { PERIODS, periodOf } from './engine/time.js';
import { AIR_BANDS, airBand } from './engine/air.js';
import { tr, tx, td, trn, trc, regionName } from './i18n.js';
import { citing } from './cited.js';

// Land and nature: what the Earth is made of and what lives on it; Oceans and water; Farming and
// land use: what people make of the ground; Hazards: what happens to it
/** What the sky of the light pollution atlas is like at `v` mcd/m² of artificial light: its class,
 *  how that compares with a natural sky (0.174 mcd/m²) and what is left to see. */
function skyText(v) {
  const times = v / 0.174;
  const [name, seen] = v < 0.014 ? [tr('Almost natural sky'), tr('The Milky Way is clear')]
    : v < 0.087 ? [tr('Slightly polluted sky'), tr('The Milky Way is still seen well')]
    : v < 0.688 ? [tr('Polluted sky'), tr('The Milky Way is fading')]
    : v < 3 ? [tr('Very polluted sky'), tr('The Milky Way cannot be seen')]
    : [tr('Extremely polluted sky'), tr('No Milky Way, and the eyes never fully adapt to the dark')];
  const much = v >= 7 ? tr('Artificial light more than 40 times a natural sky')
    : times >= 2 ? tr('Artificial light about {times} times a natural sky', { times: number(Math.round(times)) })
    : tr('Artificial light about {times}% of a natural sky', { times: number(Math.round(times * 100)) });
  return [name, much, seen];
}

export const GROUPS = [['nature', tr('Land and nature')], ['water', tr('Oceans and water')], ['farm', tr('Farming and land use')], ['hazards', tr('Hazards')], ['climate', tr('Climate')], ['people', tr('People and places')], ['health', tr('Health')], ['infra', tr('Transport and infrastructure')], ['industry', tr('Energy and industry')], ['money', tr('Companies and markets')], ['past', tr('Earth history')], ['sky', tr('Sky and space')], ['tools', tr('Tools')]];

const year = (y) => (y < 0 ? tr('{y} BC', { y: -y }) : String(y));
export const dayText = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(dateLang(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const country = (id) => DB.byId[id]?.name || '';
const metres = (v) => `${number(v, v < 10 ? 1 : 0)} m`;
const place = (...parts) => parts.filter(Boolean).join(', ');
const PLATES = { label: tr('Plate boundaries'), file: 'plates' };
// every standard time on the map, in hours from UTC
const TZ = [-12, -11, -10, -9.5, -9, -8, -7, -6, -5, -4, -3.5, -3, -2, -1, 0, 1, 2, 3, 3.5, 4, 4.5, 5, 5.5, 5.75, 6, 6.5, 7, 8, 8.75, 9, 9.5, 10, 10.5, 11, 12, 12.75, 13, 14];
const noonAt = (v) => `${Math.floor((720 + v) / 60)}:${String((720 + v) % 60).padStart(2, '0')}`;
const tzLabel = (z) => `${z < 0 ? '−' : z > 0 ? '+' : '±'}${Math.trunc(Math.abs(z))}${z % 1 ? `:${String(Math.round((Math.abs(z) % 1) * 60)).padStart(2, '0')}` : ''}`;

/** Classes of a numeric column: [from, label, colour, dot size in px]; `null` values use the first one. */
const steps = (col, list) => ({
  key: (r) => { let k = 0; list.forEach(([from], i) => { if (r[col] != null && r[col] >= from) k = i; }); return list[k][1]; },
  list: list.map(([, label, color, size]) => ({ label, color, size })),
});
/** Classes of a text column; anything not listed counts as the last one. */
const named = (col, list, size) => ({
  key: (r) => (list.some(([n]) => n === td(r[col])) ? td(r[col]) : list[list.length - 1][0]),
  list: list.map(([label, color]) => ({ label, color })),
  size,
});

const coalSize = (r) => (r.mtpa >= 20 ? 8 : r.mtpa >= 5 ? 5.4 : r.mtpa >= 1 ? 3.8 : 2.8);

/** The states a plant can be in, as the maps of Global Energy Monitor choose between them. */
const STATES = [['operating', tx('Operating')], ['building', tx('Being built')], ['planned', tx('Planned')], ['idle', tx('Idle or shelved')], ['retired', tx('Retired')]];
const FUELS = [[tr('Coal'), '#c8c7c7'], [tr('Gas'), '#f26d25'], [tr('Oil'), '#9b4635'], [tr('Nuclear'), '#9768e8'], [tr('Hydro'), '#58a5ff'], [tr('Wind'), '#0bb082'], [tr('Solar'), '#ffee18'], [tr('Bioenergy'), '#95ce4c'], [tr('Geothermal'), '#cc3a6f'], [tr('Other'), '#df86bf']];
const FAMILIES = [['Atlantic-Congo', '#c77a05'], [tr('Austronesian'), '#77e0ff'], ['Indo-European', '#4695fc'], ['Sino-Tibetan', '#ec5d80'], ['Afro-Asiatic', '#ffdc34'], [tr('Nuclear Trans New Guinea'), '#8bf596'], ['Pama-Nyungan', '#c394cd'], [tr('Otomanguean'), '#05cfa2'], [tr('Austroasiatic'), '#faa85c'], [tr('Isolate'), '#f7f5f1'], [tr('Sign languages'), '#a33cf5'], [tr('Other families'), '#645f5b']];
const STATUS = [[tr('Not endangered'), '#33b99c'], [tr('Threatened'), '#f3ec4a'], [tr('Shifting'), '#e98304'], [tr('Moribund'), '#ffd0b6'], [tr('Nearly extinct'), '#c4202c'], [tr('Extinct'), '#8a8a8a'], [tr('Not assessed'), '#4d5f74']];
const TRAVEL = { 15: '15 min', 60: '1 h', 240: '4 h', 1440: '1 day', 4320: '3 days' };

/** The three kinds of organised violence UCDP tells apart. */
const CONFLICT = { 'State conflict': tr('Wars and conflicts of states'), 'Conflict between groups': tr('Fighting between armed groups'), 'Attack on civilians': tr('Attacks on civilians') };

/** A span of ages in years, from none (0) or without an end. */
export const ageSpan = (a, b) => (!a ? tr('Under {n} years', { n: b }) : b ? tr('{a} to {b} years', { a, b }) : tr('Over {n} years', { n: a }));

const EVENTS = [['Severe Storms', tr('Storms'), '#008dce'], ['Floods', tr('Floods'), '#4a6efe'], ['Wildfires', tr('Wildfires'), '#fb6a00'], ['Volcanoes', tr('Volcanoes'), '#e4475d'], ['Sea and Lake Ice', tr('Icebergs'), '#d7d7d7'], ['Earthquakes', tr('Earthquakes'), '#e8a415'], ['Landslides', tr('Landslides'), '#a9662a'], ['Drought', tr('Drought'), '#ebd474'], ['Dust and Haze', tr('Dust and haze'), '#b0b492'], ['Snow', tr('Snow'), '#ffffff'], ['Temperature Extremes', tr('Extreme temperatures'), '#d594e0'], ['', tr('Other'), '#8794a8']]; // i18n-ignore
const eventName = (r) => (EVENTS.find(([k]) => k === r.kind) || EVENTS[EVENTS.length - 1])[1];
// the biomes of RESOLVE Ecoregions 2017: their name there, a shorter one, and a colour
const BIOMES = [['Tropical & Subtropical Moist Broadleaf Forests', tr('Tropical rainforest'), '#00a370'], ['Tropical & Subtropical Dry Broadleaf Forests', tr('Tropical dry forest'), '#c3c501'], // i18n-ignore
  ['Tropical & Subtropical Coniferous Forests', tr('Tropical conifer forest'), '#00635b'], ['Temperate Broadleaf & Mixed Forests', tr('Temperate broadleaf forest'), '#8af853'], // i18n-ignore
  ['Temperate Conifer Forests', tr('Temperate conifer forest'), '#027fa3'], ['Boreal Forests/Taiga', tr('Taiga'), '#3658ce'], ['Tropical & Subtropical Grasslands, Savannas & Shrublands', tr('Savanna'), '#cd7200'], // i18n-ignore
  ['Temperate Grasslands, Savannas & Shrublands', tr('Temperate grassland'), '#f9fcae'], ['Flooded Grasslands & Savannas', tr('Flooded grassland'), '#50e1eb'], ['Montane Grasslands & Shrublands', tr('Mountain grassland'), '#8e481b'], // i18n-ignore
  ['Tundra', tr('Tundra'), '#a8a8a8'], ['Mediterranean Forests, Woodlands & Scrub', tr('Mediterranean'), '#fc5b72'], ['Deserts & Xeric Shrublands', tr('Desert and dry shrubland'), '#fabc9f'], ['Mangroves', tr('Mangrove'), '#b45ecf'], ['Rock and ice', tr('Rock and ice'), '#ffffff']]; // i18n-ignore

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

const FOSSILS = [[tr('Dinosaurs'), '#46a216'], [tr('Pterosaurs'), '#6de1ff'], [tr('Marine reptiles'), '#58a4ff'], [tr('Trilobites'), '#875cc9'], [tr('Ammonites'), '#e1b48d'], [tr('Mammoths and elephants'), '#fffb3c'], [tr('Sabre-toothed cats'), '#d0718a'], [tr('Early humans'), '#f5f5f5']];
const PERIOD_COLORS = ['#f9f27f', '#ffe619', '#fd9a52', '#7fc64e', '#34b2c9', '#a05ab5', '#f04028', '#67a599', '#cb8c37', '#b3e1b6', '#009270', '#7fa056', '#f74370']; // the usual colours of the geological time scale
const findSize = (r) => (r.n >= 100 ? 8 : r.n >= 20 ? 5.6 : 3.4);
export const million = (v) => (v < 0.1 ? tr('{e6} years', { e6: number(Math.round(v * 1e6)) }) : tr('{n} million years', { n: number(v, v < 10 ? 1 : 0) }));
const ages = (r) => (million(r.old) === million(r.young) ? tr('About {old} old', { old: million(r.old) }) : r.young < 0.1 ? tr('Between {old} and {young} old', { old: million(r.old), young: million(r.young) }) : tr('Between {old} and {young} old', { old: number(r.old, r.old < 10 ? 1 : 0), young: million(r.young) }));

/** A time to travel, from minutes: "45 min", "3 h", "2 days". */
const travelTime = (v) => (v < 60 ? tr('{n} min', { n: number(v) }) : v < 2880 ? tr('{n} h', { n: number(v / 60, v < 600 ? 1 : 0) }) : tr('{n} days', { n: number(v / 1440) }));
const MONTHLY = tr('Monthly means of the chosen year');
// the same storm has a different name in each ocean (IBTrACS basins)
const STORM = { NA: tr('Hurricane'), EP: tr('Hurricane'), WP: tr('Typhoon'), NI: tr('Cyclone'), SI: tr('Cyclone'), SP: tr('Cyclone'), SA: tr('Cyclone') };
const OCEAN = { NA: tr('North Atlantic'), EP: tr('Eastern Pacific'), WP: tr('Western Pacific'), NI: tr('North Indian Ocean'), SI: tr('South Indian Ocean'), SP: tr('South Pacific'), SA: tr('South Atlantic') };

// who set off nuclear tests: the Soviet Union's stay under its name
const TESTERS = { US: [regionName('US', 'United States'), '#4695ee'], SU: [tr('Soviet Union'), '#f3442f'], FR: [regionName('FR', 'France'), '#e394ec'], GB: [regionName('GB', 'United Kingdom'), '#ffc685'], CN: [regionName('CN', 'China'), '#f4e230'], IN: [regionName('IN', 'India'), '#67c586'], PK: [regionName('PK', 'Pakistan'), '#70ecd2'], KP: [regionName('KP', 'North Korea'), '#e66c97'] }; // i18n-ignore
const SOUTH_ATLANTIC = tr('Off Brazil only Catarina, in 2004, is known to have reached hurricane strength; most of the weaker storms there are not in the archive.');
const TEST_KINDS = { ground: tr('Under the ground'), air: tr('In the air or on the surface'), water: tr('Under water') };
const testPower = (kt) => (kt == null ? tr('Not known') : kt < 20 ? '< 20 kt' : kt < 150 ? '20 – 150 kt' : kt < 1000 ? '150 kt – 1 Mt' : '≥ 1 Mt');
const ACCIDENTS = { reactor: [tr('Reactors'), '#f3442f'], fuel: [tr('Nuclear fuel and weapons'), '#ffb347'], source: [tr('Lost or stolen sources'), '#e394ec'], use: [tr('Hospitals and industry'), '#5fd39a'], vehicle: [tr('Submarines, aircraft and spacecraft'), '#4695ee'] };
const inesText = (n) => (n ? tr('Level {n}', { n: number(n) }) : tr('No level'));
const accidentSize = (r) => Math.max([4.5, 4.5, 5, 6, 7.5, 9.5, 12, 15][r.ines || 0], !r.deaths ? 0 : r.deaths < 5 ? 5.5 : r.deaths < 30 ? 7.5 : 10);
const testSize = (r) => (r.kt == null || r.kt < 20 ? 3.2 : r.kt < 150 ? 4.4 : r.kt < 1000 ? 6.2 : r.kt < 10000 ? 9 : 14);

/** The classes of the earthquake hazard picture (scripts/python/build_nc.py), in g. */
export const PGA = [0, 0.01, 0.02, 0.03, 0.05, 0.08, 0.13, 0.2, 0.35, 0.55, 0.9, 1.5];
const shakingText = (v) => {
  const i = Math.max(0, PGA.findIndex((x) => x > v) - 1);
  return i >= PGA.length - 2 ? tr('{PGA} g or more', { PGA: PGA[PGA.length - 2] }) : tr('{a} to {b} g', { a: PGA[i], b: PGA[i + 1] });
};

export const MAPS = {
  // ── Nature ──
  earthquakes: {
    group: 'hazards', label: tr('Earthquakes'), icon: 'quake', kind: 'quakes', src: 'usgs', decades: true, lines: PLATES, lineSrc: 'plates',
    desc: tr('Every recorded earthquake of magnitude 6.5 or more since 1950. Most line up along the edges of the tectonic plates.'),
    // the latest ones, asked for from the source (the periods other than "since 1950")
    live: {
      src: 'usgs', host: 'earthquake.usgs.gov', when: '',
      desc: tr('The latest earthquakes as the U.S. Geological Survey publishes them, a few minutes after they happen.'),
      legend: tr('Magnitude'),
      classes: steps('mag', [[-10, tr('Under 4'), '#94690c', 3.4], [4, tr('4.0 to 4.9'), '#ffdb2e', 5], [5, tr('5.0 to 5.9'), '#f8761a', 7.5], [6, tr('6.0 and more'), '#e8257a', 11.5]]),
      title: (r) => r.place,
      rows: (r) => [tr('Magnitude {mag}', { mag: r.mag.toFixed(1) }), tr('{time} UTC', { time: new Date(r.time).toISOString().slice(0, 16).replace('T', ' ') }), tr('{depth} km deep', { depth: number(r.depth) })],
      top: { title: tr('Latest earthquakes'), head: [tr('Magnitude'), tr('Place'), tr('Time (UTC)')], by: (r) => r.time, cells: (r) => [r.mag.toFixed(1), r.place, new Date(r.time).toISOString().slice(5, 16).replace('T', ' ')] },
      note: tr('First estimates are often revised. Small earthquakes far from seismometers can be missing.'),
    },
    legend: tr('Magnitude'),
    classes: steps('mag', [[0, tr('6.5 to 6.9'), '#94690c', 3.2], [7, tr('7.0 to 7.4'), '#ffdb2e', 4.6], [7.5, tr('7.5 to 7.9'), '#f8761a', 7], [8, tr('8.0 and more'), '#e8257a', 11]]),
    title: (r) => r.place,
    rows: (r) => [tr('Magnitude {mag}', { mag: r.mag.toFixed(1) }), tr('{year}, {depth} km deep', { year: r.year, depth: number(r.depth) })],
    top: { title: tr('Strongest earthquakes since 1950'), head: [tr('Magnitude'), tr('Place'), tr('Year')], by: (r) => r.mag, cells: (r) => [r.mag.toFixed(1), r.place, String(r.year)] },
    // the last choice of the periods (?p=deaths): the earthquakes that killed, from antiquity (NOAA)
    deadliest: {
      src: 'ncei', file: 'quakedeaths', decades: true, cumulative: true, since: 1500, when: tr('From antiquity to today'),
      how: 1, desc: tr('The earthquakes with recorded deaths, from antiquity to today. Move the slider, or press play, to see them gather; the table lists the deadliest up to the year shown.'),
      legend: tr('Deaths'),
      classes: steps('deaths', [[1, tr('Under 100'), '#94690c', 3], [100, tr('100 to 999'), '#ffdb2e', 4.2], [1000, tr('1,000 to 9,999'), '#f8761a', 6], [10000, tr('10,000 to 99,999'), '#e8257a', 8.6], [100000, tr('100,000 or more'), '#ffbdda', 12]]),
      title: (r) => r.place,
      rows: (r) => [tr('{deaths} recorded deaths', { deaths: number(r.deaths) }), year(r.year), r.mag == null ? null : tr('Magnitude {mag}', { mag: r.mag })],
      top: { title: tr('Deadliest earthquakes listed'), head: [tr('Deaths'), tr('Place'), tr('Year')], by: (r) => r.deaths, cells: (r) => [number(r.deaths), r.place, year(r.year)] },
      note: tr('The earthquakes NOAA counts as significant that have a death toll. Old tolls are rough estimates, and many old earthquakes are missing altogether, above all outside China, the Mediterranean and Japan. The first step of the slider holds everything before 1510. Deaths include those of the tsunamis and landslides an earthquake set off, where the source counts them.'),
    },
    // the third view of the switch (?view=3d): the same earthquakes at their depth
    three: {
      scene: 'quakes', also: ['slab2', tr('sinking plates')], when: '',
      desc: tr('The earthquakes at their depth inside a see-through Earth. Add the sinking plates to see that the deep ones happen inside them.'),
      note: tr('Positions and depths of the U.S. Geological Survey; the plates are the USGS Slab2 model, the top of each one down to 700 km.'),
    },
  },
  eruptions: {
    group: 'hazards', label: tr('Volcanic eruptions'), icon: 'volcano', kind: 'points', regions: true, src: 'ncei', lines: PLATES, lineSrc: 'plates',
    desc: tr('Volcanoes with significant eruptions in recorded history, by their largest eruption. The explosivity index (VEI) runs from 0 to 8, and each step is about ten times more material.'),
    legend: tr('Largest eruption'),
    classes: steps('vei', [[-1, tr('Unknown'), '#94a3b8', 4], [0, tr('VEI 0 to 2'), '#94690c', 4.6], [3, tr('VEI 3'), '#ffdb2e', 5.6], [4, tr('VEI 4'), '#f8761a', 7], [5, tr('VEI 5'), '#e8257a', 9], [6, tr('VEI 6 and 7'), '#ffbdda', 12]]),
    title: (r) => place(r.name, r.country),
    rows: (r) => [r.vei == null ? null : tr('Largest eruption: VEI {vei}', { vei: r.vei }), tr('{eruptions}, the last in {year}', { eruptions: trn(r.n, '{n} significant eruption', '{n} significant eruptions'), year: year(r.last) }), r.deaths ? tr('{deaths} recorded deaths', { deaths: number(r.deaths) }) : null],
    top: { title: tr('Deadliest volcanoes on record'), head: [tr('Deaths'), tr('Volcano'), tr('Last listed eruption')], by: (r) => r.deaths, cells: (r) => [number(r.deaths), place(r.name, r.country), year(r.last)] },
    note: tr('Deaths are those in the source and are missing for many old eruptions.'),
    // the same list twice: each volcano once, or every eruption by itself on a timeline (?era=time)
    eras: [['volcanoes', tr('By volcano')], ['time', tr('Eruption by eruption')]],
    time: {
      file: 'eruptionlist', decades: true, cumulative: true, since: 1500, when: tr('Significant eruptions of recorded history'),
      how: 1, desc: tr('Every significant eruption by itself, from antiquity to today. Move the slider, or press play, to see them gather; the table lists the deadliest up to the year shown.'),
      legend: tr('Explosivity'),
      title: (r) => place(r.name, r.country),
      rows: (r) => [tr('Erupted in {year}', { year: year(r.year) }), r.vei == null ? null : tr('Explosivity: VEI {vei}', { vei: r.vei }), r.deaths ? tr('{deaths} recorded deaths', { deaths: number(r.deaths) }) : null],
      top: { title: tr('Deadliest eruptions listed'), head: [tr('Deaths'), tr('Volcano'), tr('Year')], by: (r) => r.deaths, cells: (r) => [number(r.deaths), place(r.name, r.country), year(r.year)] },
      note: tr('Only the eruptions NOAA counts as significant, far more complete for recent centuries. The first step of the slider holds everything before 1510. Deaths are those in the source and are missing for many old eruptions.'),
    },
  },
  tsunamis: {
    group: 'hazards', label: tr('Tsunamis'), icon: 'tsunami', kind: 'points', src: 'ncei', decades: true, lines: PLATES, lineSrc: 'plates',
    eras: [['all', tr('All tsunamis')], ['wave', tr('Follow a wave')]],
    wave: {
      desc: `${tr('How long a tsunami takes to reach each coast: choose one that happened, or imagine one that starts elsewhere. The time does not depend on the size of the tsunami: the deeper the sea, the faster it goes.')} ${tr('Point at the wave or at a country to see how high the water is and what it destroys.')}`,
      note: `${tr('Worked out by WorldShift from the depth of the sea, so the times are estimates, good to about half an hour on a far coast. Not for warnings.')} ${tr('The heights are rough guesses from what past tsunamis left on the coasts.')}`,
      also: ['etopo', tr('Depth')], lineSrc: undefined,
    },
    desc: tr('Where the tsunamis recorded since 1800 started, coloured by the highest water measured on any coast, or by what set them off.'),
    views: {
      height: { label: tr('Highest water'), classes: steps('height', [[-1, tr('Unknown or under 1 m'), '#3c668c', 3.6], [1, tr('1 to 5 m'), '#35b3ff', 5], [5, tr('5 to 10 m'), '#00f1c1', 6.6], [10, tr('10 to 30 m'), '#f1d037', 8.6], [30, tr('30 m and more'), '#f36850', 12]]) },
      cause: { label: tr('Cause'), classes: named('cause', [[tr('Earthquake'), '#51a7e1'], [tr('Earthquake with a landslide'), '#77f7d0'], [tr('Volcano'), '#e4552d'], [tr('Landslide'), '#d4a246'], [tr('Weather'), '#926ced'], [tr('Explosion'), '#e77ba8'], [tr('Tide'), '#ebd66d'], [tr('Not known'), '#707070']], (r) => (r.height >= 10 ? 7.4 : r.height >= 1 ? 5 : 3.8)) },
    },
    title: (r) => r.place,
    rows: (r) => [r.height == null ? null : tr('Water up to {height}', { height: metres(r.height) }), String(r.year), r.coast ? tr('Shown where it was measured: where it began is not known') : null, r.cause === 'Not known' ? null : tr('Cause: {cause}', { cause: td(r.cause).toLowerCase() }), r.mag ? tr('Earthquake of magnitude {mag}', { mag: r.mag }) : null, r.deaths ? tr('{deaths} deaths from the wave', { deaths: number(r.deaths) }) : null, r.total > r.deaths ? tr('{total} deaths with the earthquake or eruption behind it', { total: number(r.total) }) : null],
    top: [{ title: tr('Highest tsunamis since 1800'), head: [tr('Height'), tr('Start'), tr('Year')], by: (r) => r.height ?? 0, cells: (r) => [metres(r.height), r.place, String(r.year)] },
      { title: tr('Deadliest tsunamis since 1800'), head: [tr('Deaths from the wave'), tr('Start'), tr('Year')], by: (r) => r.deaths, cells: (r) => [number(r.deaths), r.place, String(r.year)] }],
    note: tr('The deadliest are ranked by the deaths the source puts down to the wave itself, which are missing for many events. Heights are the highest point the water reached, so a landslide into a narrow bay can rank above an ocean-wide tsunami. Events the source rates as definite or probable.'),
  },
  lightning: {
    group: 'hazards', label: tr('Lightning'), icon: 'bolt', kind: 'picture', src: 'gibs', when: tr('Average of 1995 to 2013'),
    desc: tr('How often lightning flashes over each square kilometre in an average year. Lake Maracaibo in Venezuela and the east of the Congo basin lead.'),
    ticks: [0.5, 5, 20, 50, 100, 150], unit: tr('flashes per km² a year'),
    value: (v) => (v < 1 ? tr('Under 1 flash per km² a year') : tr('About {n} flashes per km² a year', { n: number(v) })),
    note: tr('Measured from space by the LIS and OTD instruments.'),
  },
  shaking: {
    group: 'hazards', label: tr('Earthquake hazard'), icon: 'quake', kind: 'picture', raster: 'seismic', src: 'gemhazard', when: tr('Model of 2023'),
    desc: tr('How hard the ground may shake: the strongest shaking with a 1 in 10 chance of being passed in the next 50 years.'),
    gap: tr('Not modelled'),
    ticks: [0.02, 0.08, 0.2, 0.55, 0.9], unit: tr('peak ground acceleration (g)'), value: (v) => shakingText(v),
    note: tr('For rock: soft ground can shake much more. A hazard model, not a forecast of any one earthquake, and not for building or insurance decisions.'),
    three: {
      scene: 'hazard', when: '',
      desc: tr('The earthquake hazard as terrain: the higher the ground stands, the harder it may shake.'),
      note: tr('The GEM model: peak ground acceleration with a 1 in 10 chance of being passed in 50 years, averaged over quarter-degree squares (half degree on a small screen). Not for building or insurance decisions.'),
    },
  },
  // asked for by the browser from the source itself (src/js/live.js)
  fires: {
    group: 'hazards', label: tr('Fires'), icon: 'fire', kind: 'live', src: 'gibs', host: 'gibs.earthdata.nasa.gov',
    desc: tr('Places where NASA satellites detected unusual heat on one day: wildfires, but also farm burning, gas flares and lava.'),
    note: tr('MODIS on the Terra and Aqua satellites, in pixels of about 1 km. Clouds and smoke hide fires, and small or short ones are missed.'),
  },
  floods: {
    group: 'hazards', label: tr('Floods'), icon: 'wave', kind: 'live', src: 'gibs', host: 'gibs.earthdata.nasa.gov',
    // only the flood classes are kept: NASA's picture also paints normal water and, in grey, every
    // place hidden by clouds, which covered most of the land
    tiles: { layer: 'VIIRS_Combined_Flood_2-Day', top: 9, days: 8, only: 'warm', key: [['#fa1e24', tr('Flood')], ['#ffff00', tr('Flooded most years')]] },
    desc: tr('Water where satellites usually see dry land, over two days: rivers that burst their banks, flooded fields and towns. Places that flood in most years are shown apart.'),
    note: tr('NASA’s flood product from the VIIRS cameras on the NOAA-20 and NOAA-21 satellites, in pixels of about 250 m. Clouds hide the ground, so a flood under cloud is not seen, and cloud shadows can look like water. Small floods show only when zoomed in.'),
  },
  species: {
    group: 'nature', label: tr('Species'), icon: 'leaf', kind: 'live', src: 'gbif', host: 'api.gbif.org',
    desc: tr('Where a plant, animal or fungus has been recorded: search for one to see the places people and museums have found it.'),
    note: tr('Records gathered by GBIF from museums, surveys and observers. Many records mean many observers as much as many animals, and some places are hardly searched.'),
  },
  air: {
    group: 'climate', label: tr('Air quality now'), icon: 'airq', kind: 'live', src: 'openmeteoair', host: 'air-quality-api.open-meteo.com',
    desc: tr('The air in the capitals of the world this hour, by the European air quality index: the higher, the worse.'),
    note: tr('A model of the Copernicus Atmosphere Monitoring Service (about 11 km over Europe, 45 km elsewhere), not a measurement in the street. Generated using Copernicus Atmosphere Monitoring Service information 2026.'),
    classes: { key: (r) => airBand(r.aqi), list: AIR_BANDS.map(([, label, color]) => ({ label, color, size: 7.4 })) },
    title: (r) => place(r.name, country(r.id)),
    rows: (r) => [tr('Air quality index {aqi}: {b}', { aqi: number(r.aqi), b: r.k.toLowerCase() }), r.pm25 == null ? null : tr('Fine particles (PM2.5) {pm25} µg/m³', { pm25: number(r.pm25, 1) }), r.pm10 == null ? null : tr('PM10 {pm10} µg/m³', { pm10: number(r.pm10, 1) })],
    top: { title: tr('Capitals with the worst air now'), head: [tr('Index'), tr('Capital'), 'PM2.5'], by: (r) => r.aqi, cells: (r) => [number(r.aqi), place(r.name, country(r.id)), r.pm25 == null ? tr('n/a') : `${number(r.pm25, 1)} µg/m³`] },
  },
  clouds: {
    group: 'climate', label: tr('Clouds now'), icon: 'layers', kind: 'live', src: 'eumetsat', host: 'view.eumetsat.int',
    tiles: { only: 'clouds', top: 5, now: tr('The latest picture EUMETSAT has put together, renewed every few hours.') },
    desc: tr('The clouds over the whole world, as weather satellites see them in infrared, day and night. The brighter, the higher and colder the cloud.'),
    note: tr('A mosaic of the pictures of several satellites. Low warm clouds are hard to see in infrared, and the poles are not covered. Contains modified EUMETSAT data 2026.'),
  },
  waves: {
    group: 'water', label: tr('Waves now'), icon: 'wave', kind: 'live', src: 'openmeteomarine', host: 'marine-api.open-meteo.com',
    desc: tr('How high the waves are this hour across the oceans, and which way they go.'),
    note: tr('A wave model, not a measurement from buoys, at points about 800 km apart: storms between two points do not show. Not for navigation.'),
  },
  aurora: {
    group: 'sky', label: tr('Aurora'), icon: 'aurora', kind: 'live', in3d: true, src: 'swpc', host: 'services.swpc.noaa.gov',
    eras: [['now', tr('Now')], ['past', tr('Since 1932')]],
    past: {
      src: 'kp', host: undefined, live: undefined, also: ['igrf', tr('Magnetic latitude')],
      desc: tr('On how many days of a year the aurora stood overhead at each place, and how far from the poles it came on any day.'),
      note: tr('Worked out by WorldShift from the strongest Kp index of each day, not observed. Clouds and daylight are not counted, and the magnetic poles are placed where they are now.'),
    },
    desc: tr('Where the northern and southern lights are likely within the next hour or so, and how stormy the Earth’s magnetic field has been and is expected to be.'),
    note: tr('A model driven by measurements of the solar wind. Seeing an aurora also needs a dark and clear sky.'),
  },

  events: {
    group: 'hazards', label: tr('Natural events'), icon: 'bolt', kind: 'live', src: 'eonet', host: 'eonet.gsfc.nasa.gov', lines: { label: tr('Paths') },
    desc: tr('Storms, floods, wildfires, eruptions and icebergs that NASA is following, each at its latest position, with the path of those that move.'),
    classes: { key: eventName, list: EVENTS.map(([, label, color]) => ({ label, color })), size: (r) => (r.kind === 'Wildfires' ? 3.6 : 8) },
    title: (r) => r.title,
    rows: (r) => [eventName(r), `${new Date(r.time).toISOString().slice(0, 10)}${r.closed ? tr(' (over)') : ''}`, r.size],
    top: { title: tr('Latest events'), head: [tr('Event'), tr('Kind'), tr('Date (UTC)')], by: (r) => r.time + (r.kind === 'Wildfires' ? -1e11 : 0), cells: (r) => [r.title, eventName(r), new Date(r.time).toISOString().slice(0, 10)] },
    note: tr('NASA picks the events from other agencies, so the list is not complete, and what counts as an event differs from one agency to another. A flood is placed at the middle of its area.'),
  },

  cyclones: {
    group: 'hazards', label: tr('Hurricanes and typhoons'), icon: 'cyclone', kind: 'points', src: 'ibtracs', decades: true,
    eras: [['all', tr('All paths')], ['season', tr('Play a season')]],
    season: {
      desc: tr('One year of tropical storms, day by day: where they are born, how strong they grow and where they end.'),
      note: `${tr('Tropical storms with winds of 63 km/h or more, by the highest one-minute mean. The newest seasons are provisional.')} ${SOUTH_ATLANTIC}`,
      year: 2005, stormOf: (basin) => STORM[basin] || tr('Cyclone'),
    },
    desc: tr('The path of every tropical cyclone since 1980 that reached hurricane strength, coloured by the strongest wind it had. Hurricane, typhoon and cyclone are names for the same storm in different oceans.'),
    legend: tr('Strongest category'),
    classes: { key: (r) => tr('Category {cat}', { cat: r.cat }), list: [[1, '#4fb3f5', 0.9], [2, '#2b9a48', 1.1], [3, '#ffec4a', 1.4], [4, '#ff9130', 1.7], [5, '#b01c50', 2.1]].map(([c, color, size]) => ({ label: tr('Category {a}', { a: c }), color, size })) },
    title: (r) => [STORM[r.basin] || tr('Cyclone'), r.name].filter(Boolean).join(' ') + ` (${r.year})`,
    rows: (r) => [tr('Category {cat}, winds up to {wind} km/h', { cat: r.cat, wind: number(r.wind * 1.852) }), r.pres ? tr('Lowest pressure {pres} hPa', { pres: number(r.pres) }) : null, OCEAN[r.basin] || null],
    top: { title: tr('Strongest storms since 1980'), head: [trc('weather', 'Wind'), tr('Storm'), tr('Year')], by: (r) => r.wind, cells: (r) => [`${number(r.wind * 1.852)} km/h`, [STORM[r.basin] || tr('Cyclone'), r.name].filter(Boolean).join(' '), String(r.year)] },
    note: `${tr('Wind is the highest one-minute mean the U.S. agencies estimated. Positions every six hours. Before satellites watched every ocean, around 1980, many storms were missed, so the map starts then.')} ${SOUTH_ATLANTIC}`,
  },
  rivers: {
    group: 'water', label: tr('Rivers and lakes'), icon: 'river', kind: 'points', src: 'naturalearth',
    desc: tr('The main rivers and lakes of the world. The thicker the line, the larger the river.'),
    classes: { key: (r) => (r.rank <= 2 ? tr('Largest rivers') : r.rank <= 5 ? tr('Large rivers') : tr('Other rivers')), list: [[tr('Other rivers'), '#39567e', 0.9], [tr('Large rivers'), '#1c9eff', 1.6], [tr('Largest rivers'), '#b1dcff', 2.6]].map(([label, color, size]) => ({ label, color, size })) },
    title: (r) => (r.name ? td(r.name) : tr('River')),
    rows: () => [],
    note: tr('Natural Earth at the scale of 1:10 million: small rivers are left out, and the lines are simplified.'),
  },
  topo: {
    group: 'nature', label: tr('Elevation'), icon: 'mountain', kind: 'picture', src: 'gibs', when: tr('ASTER global elevation model'),
    desc: tr('How high the land rises above the sea, from the coasts to the Himalayas.'),
    ticks: [0, 500, 1000, 2000, 3000, 5000], unit: tr('m above the sea'), value: (v) => tr('About {a} m above the sea', { a: number(v) }),
    note: tr('Each pixel of this map shows one point of a grid about 10 km wide, and about 1 km as the map is enlarged, so the highest peaks rarely show their full height. Land below the sea, such as the shores of the Dead Sea, is left blank.'),
    three: {
      scene: 'relief', src: 'paleomap', when: '',
      desc: tr('The mountains and the floor of the sea, raised from the globe. Take the water away to see ocean ridges and trenches.'),
      note: tr('Today’s heights of the PALEOMAP elevation model: colours every tenth of a degree (about 11 km), the surface every fifth, so single peaks are lower than they really are. Heights are exaggerated so they can be seen.'),
    },
  },

  // RESOLVE Ecoregions 2017 (scripts/python/build_world.py)
  ecoregions: {
    group: 'nature', label: tr('Biomes and ecoregions'), icon: 'biome', kind: 'points', src: 'resolve', edge: '#10151d',
    how: 1, desc: tr('The natural regions of the land: 846 ecoregions, each coloured by its biome, the kind of life its climate supports. Point anywhere to read the region.'),
    legend: tr('Biome'),
    classes: { key: (r) => BIOMES.find(([k]) => k === r.biome)?.[1] ?? tr('Rock and ice'), list: BIOMES.map(([, label, color]) => ({ label, color, size: 1 })) },
    title: (r) => td(r.name),
    rows: (r) => [BIOMES.find(([k]) => k === r.biome)?.[1], r.realm ? tr('{realm} realm', { realm: td(r.realm) }) : null],
    note: tr('What would grow naturally, not what grows there today: cities and farms are not shown. Outlines are simplified and small islands left out.'),
  },
  // GEM Global Active Faults (CC BY-SA 4.0), whose credit with both links stands under the map
  faults: {
    group: 'hazards', label: tr('Geological faults'), icon: 'fault', kind: 'points', src: 'gemfaults', linkLicense: true,
    desc: tr('The active faults of the world: the breaks in the crust that move and cause earthquakes, coloured by how their two sides move, or by how fast.'),
    views: {
      kind: { label: tr('Movement'), classes: { key: (r) => td(r.kind), list: [[tr('Not recorded'), '#6c6c6c'], [tr('Fold'), '#8fca2b'], [tr('Spreading ridge'), '#43d3f6'], [tr('Normal'), '#3e8df2'], [tr('Strike-slip'), '#fde77e'], [tr('Reverse (thrust)'), '#c67904'], [tr('Subduction'), '#fc9fa8']].map(([label, color]) => ({ label, color, size: label === tr('Subduction') ? 1.7 : 1.1 })) } },
      speed: { label: tr('Speed'), classes: steps('rate', [[-1, tr('Speed not measured'), '#6e6c6c', 1], [0, tr('Under 1 mm a year'), '#56a2fe', 1.1], [1, tr('1 to 5 mm a year'), '#51b334', 1.2], [5, tr('5 to 20 mm a year'), '#f7df5a', 1.4], [20, tr('20 mm a year or more'), '#ff8fa0', 1.8]]) },
    },
    title: (r) => r.name || tr('Fault'),
    rows: (r) => [r.kind === 'Not recorded' ? null : r.kind === 'Fold' ? tr('A fold in the rock') : td(r.kind), r.rate ? tr('Slips about {rate} mm a year', { rate: number(r.rate, r.rate < 10 ? 1 : 0) }) : null],
    note: tr('A compilation of regional catalogues of very different detail, so some countries show many more faults than others. Many faults are unknown or have no measured rate. Not for building or insurance decisions.'),
  },
  // the path tables of Fred Espenak (scripts/data/eclipses.mjs)
  eclipses: {
    group: 'sky', label: tr('Solar eclipses'), icon: 'eclipse', kind: 'points', src: 'eclipses', decades: true, decade: 2020, see: true,
    eras: [['all', tr('All eclipses')], ['shadow', tr('Watch the shadow')]],
    shadow: {
      desc: tr('An eclipse minute by minute, and the Sun as it looks from the place you choose.'),
      note: tr('Worked out from the elements NASA publishes, for places at sea level: good to a few seconds. Never look at the Sun without eclipse glasses. Eclipse Predictions by Fred Espenak, NASA’s GSFC.'),
    },
    how: 1, desc: tr('The paths of the total and annular eclipses of the Sun from 2001 to 2100: only inside these bands does the Moon cover the middle of the Sun. Choose a country to see which pass over it.'),
    classes: { key: (r) => td(r.kind), list: [[tr('Annular'), '#ff9922'], [tr('Hybrid'), '#a374cc'], [tr('Total'), '#a0d4ff']].map(([label, color]) => ({ label, color, size: 1 })) },
    title: (r) => tr('{kind} eclipse, {date}', { kind: td(r.kind), date: dayText(r.date) }),
    rows: (r) => [r.seconds == null ? null : (r.kind === 'Annular' ? tr('The ring lasts up to {min} min {s} s', { min: Math.floor(r.seconds / 60), s: r.seconds % 60 }) : tr('Darkness lasts up to {min} min {s} s', { min: Math.floor(r.seconds / 60), s: r.seconds % 60 })), r.width ? tr('Band about {width} km wide where it is longest', { width: number(r.width) }) : null],
    top: { title: tr('Longest total eclipses of the century'), head: [tr('Longest darkness'), tr('Date')], by: (r) => (r.kind === 'Total' ? r.seconds : 0), cells: (r) => [tr('{min} min {s} s', { min: Math.floor(r.seconds / 60), s: r.seconds % 60 }), dayText(r.date)] },
    note: tr('Never look at the Sun without proper eclipse glasses, except during the minutes of a total eclipse when it is wholly covered. Eclipse Predictions by Fred Espenak, NASA’s GSFC.'),
  },
  meteorites: {
    group: 'sky', label: tr('Meteorites'), icon: 'meteor', kind: 'points', src: 'meteoritical', decades: true, cumulative: true, since: 1800, undated: true,
    how: 1, desc: tr('Rocks from space that reached the ground, where they were found. Bigger dots are heavier. Move the slider, or press play, to see them appear by the year they fell or were found.'),
    classes: steps('mass', [[-1, tr('Mass not recorded'), '#6b7688', 3], [0, tr('Under 10 kg'), '#a0660c', 3.4], [10, tr('10 kg to 1 tonne'), '#f59a30', 5.4], [1000, tr('1 tonne or more'), '#fff2a8', 8.5]]),
    title: (r) => r.name,
    rows: (r) => [r.mass == null ? null : r.mass >= 1000 ? tr('{mass} tonnes', { mass: number(r.mass / 1000, 1) }) : tr('{mass} kg', { mass: number(r.mass, r.mass < 10 ? 2 : 0) }), r.year ? (r.fell ? tr('Seen falling in {year}', { year: year(r.year) }) : tr('Found in {year}', { year: year(r.year) })) : null],
    top: { title: tr('Heaviest meteorites listed'), head: [tr('Mass'), tr('Meteorite')], by: (r) => r.mass || 0, cells: (r) => [r.mass >= 1000 ? `${number(r.mass / 1000, 1)} t` : `${number(r.mass)} kg`, r.name] },
    note: tr('The Meteoritical Society’s list, as NASA published it in 2013: every meteorite seen to fall, and those found later that weigh 1 kg or more. They are found most in deserts and on the ice of Antarctica, where they are easy to see, so this is not where more of them fall.'),
  },
  // ── Climate ──
  climate: {
    group: 'climate', label: tr('Climate zones'), icon: 'globe', kind: 'picture', raster: 'koppen', src: 'koppen', when: tr('Six periods from 1901 to 2099'),
    how: 1, desc: tr('The Köppen–Geiger climate zones, from the temperature and rain of each period. Move the slider to see how they shifted since 1901, and where they are expected to go by 2100.'),
    note: tr('The two future periods are projections under a middle-of-the-road emissions scenario (SSP2-4.5), not measurements.'),
    gap: tr('No data'),
    zones: ['Af', 'Am', 'Aw', 'BWh', 'BWk', 'BSh', 'BSk', tr('Csa'), tr('Csb'), tr('Csc'), tr('Cwa'), tr('Cwb'), tr('Cwc'), tr('Cfa'), tr('Cfb'), tr('Cfc'), tr('Dsa'), tr('Dsb'), tr('Dsc'), tr('Dsd'), tr('Dwa'), tr('Dwb'), tr('Dwc'), tr('Dwd'), tr('Dfa'), tr('Dfb'), tr('Dfc'), tr('Dfd'), 'ET', 'EF'],
  },
  atmosphere: {
    group: 'climate', label: tr('Atmosphere'), icon: 'layers', kind: 'planet', in3d: true, src: 'atmosphere',
    how: 1, desc: tr('The layers of the air from the ground to space, with the temperature and pressure at each height. Click a layer, or point at any height.'),
    note: tr('Temperature, pressure and density up to 86 km follow the U.S. Standard Atmosphere of 1976, an average for mid-latitudes: the air of a real day differs. The layers’ limits and what happens in them follow NOAA.'),
  },
  rainnow: {
    group: 'climate', label: tr('Rain now'), icon: 'umbrella', kind: 'live', src: 'gibs', host: 'gibs.earthdata.nasa.gov',
    // the legend is drawn by the site, in the colours of NASA's picture (its GPM_Precipitation_Rate
    // colour map): [millimetres an hour, colour], on a logarithmic scale
    tiles: { layer: 'IMERG_Precipitation_Rate', top: 6, ticks: [0.1, 0.3, 1, 3, 10, 30], scales: [
      [tr('Rain'), [[0.1, '#00764e'], [0.3, '#09aa00'], [1, '#c3e400'], [3, '#ff7a1a'], [10, '#e70000'], [30, '#710000'], [53, '#330000']]],
      [tr('Snow'), [[0.1, '#b1faee'], [0.3, '#79cde8'], [1, '#4f73c4'], [3, '#4838da'], [10, '#770bd1'], [30, '#69056e'], [53, '#3a0330']]],
    ], now: tr('The latest half hour NASA has put together, usually from a few hours ago.') },
    desc: tr('Where it is raining or snowing in the latest half hour NASA has measured from space, and how hard.'),
    note: tr('NASA’s IMERG early run, which merges the passes of several satellites over a grid of about 10 km. It arrives a few hours late and can miss light rain.'),
  },
  airtemp: {
    group: 'climate', label: tr('Air temperature'), icon: 'thermo', kind: 'picture', src: 'gibs', when: MONTHLY,
    desc: tr('The mean temperature of the air, day and night together, month by month.'),
    gap: tr('No data'),
    ticks: [-40, -20, 0, 10, 20, 30, 40], unit: '°C', value: (v) => (convert(v, '°C').changed ? measure(v, '°C') : tr('About {a} °C', { a: number(v) })),
    note: tr('MERRA-2 reanalysis on a grid of about 50 km: in mountains a valley town can be several degrees warmer than its square.'),
  },
  rain: {
    group: 'climate', label: tr('Rain'), icon: 'umbrella', kind: 'picture', src: 'gibs', when: MONTHLY,
    desc: tr('How much rain and snow falls on land each day, month by month. Watch the monsoon reach South Asia from June to September.'),
    gap: tr('No data'),
    ticks: [1, 5, 10, 20, 30, 40], unit: tr('mm a day'), value: (v) => tr('About {a} mm a day', { a: number(v) }),
    note: tr('GLDAS land model on a grid of about 110 km, in steps of 0.9 mm a day: deserts and dry months fall in the lowest step.'),
  },
  wind: {
    group: 'climate', label: trc('weather', 'Wind'), icon: 'wind', kind: 'picture', src: 'gibs', when: MONTHLY,
    flow: { file: 'flow-wind', pace: 7, label: tr('Moving air'), slow: 0.3 }, also: ['ncep', tr('Direction')],
    desc: tr('The mean speed of the wind over land and sea, month by month.'),
    ticks: [0, 5, 10, 15], unit: 'm/s', value: (v) => (convert(v * 3.6, 'km/h').changed ? measure(v * 3.6, 'km/h') : tr('About {a} km/h ({b} m/s)', { a: number(v * 3.6), b: number(v, 1) })),
    note: tr('MERRA-2 reanalysis. A monthly mean hides gusts and storms.'),
  },
  haze: {
    group: 'climate', label: tr('Haze, smoke and dust'), icon: 'wind', kind: 'picture', raster: 'aerosol', src: 'gibs', when: MONTHLY,
    desc: tr('How much haze, smoke and dust hangs in the air, month by month: desert dust over Africa and Arabia, smoke from fires, and pollution over crowded plains.'),
    ends: [tr('Clear'), tr('Hazy')], ticks: [0, 0.25, 0.5, 1, 1.5], unit: tr('aerosol optical depth'), value: (v) => tr('Aerosol optical depth {a}', { a: number(v, 2) }),
    note: tr('MERRA-2 reanalysis of aerosol optical depth: how much sunlight the particles in the whole column of air block, not the air people breathe at ground level. Above 1 the sky is thick with haze.'),
  },
  snow: {
    group: 'climate', label: tr('Snow'), icon: 'snow', kind: 'picture', src: 'gibs', when: MONTHLY, cap: tr('Ice cap'),
    desc: tr('How much snow lies on the land, month by month, as the water it would leave if it melted.'),
    ticks: [2, 10, 30, 80, 180], unit: tr('mm of water in the snow'), value: (v) => (v >= 1000 ? tr('Ice cap: ice all year') : tr('Snow holding about {a} mm of water', { a: number(v) })),
    note: tr('NASA’s SMAP Level 4 model, which joins satellite measurements to a model of the land, on a grid of about 9 km: the mean of four days in each month. A valley town can have less snow than its square, and the ski slopes above it more. Ice caps are taken from the Köppen–Geiger map.'),
  },
  vegetation: {
    group: 'climate', label: tr('Vegetation'), icon: 'environment', kind: 'picture', src: 'gibs', when: MONTHLY,
    desc: tr('How green the land is, month by month: bare ground is near 0, dense forest is above 0.7.'),
    gap: tr('Not measured (polar night or cloud)'),
    ticks: [0, 0.2, 0.4, 0.6, 0.8, 1], unit: tr('vegetation index (NDVI)'), value: (v) => tr('Vegetation index {a}', { a: number(v, 2) }),
    note: tr('MODIS on NASA’s Terra satellite. It needs daylight, so the polar night is blank.'),
  },
  methane: {
    group: 'climate', label: tr('Methane'), icon: 'methane', kind: 'picture', src: 'gibs', when: MONTHLY,
    desc: tr('How much methane the middle of the atmosphere holds, month by month since 2002: a gas that traps heat, from wetlands, farming, fossil fuels and waste.'),
    gap: tr('Not measured'), gapOn: 'all',
    ends: [tr('Less'), tr('More')], ticks: [1700, 1750, 1800, 1850, 1900], unit: tr('parts per billion'), value: (v) => tr('About {a} parts of methane per billion', { a: number(v) }),
    note: tr('AIRS on NASA’s Aqua satellite, daytime passes, at about 7 km up (the 400 hPa level), not in the air at the ground, on a coarse grid of 1°. The world average rises over the years. NASA has no picture for May and June 2025, and gaps are where the satellite could not measure.'),
  },
  landtemp: {
    group: 'climate', label: tr('Ground temperature'), icon: 'landtemp', kind: 'picture', src: 'gibs', when: MONTHLY,
    desc: tr('The temperature of the land surface as a satellite sees it, by day, month by month: bare rock and sand get far hotter than the air above them.'),
    gap: tr('Not measured (cloud or ice)'),
    ticks: [-40, -20, 0, 20, 40, 60], unit: '°C', value: (v) => (convert(v, '°C').changed ? measure(v, '°C') : tr('About {a} °C at the ground', { a: number(v) })),
    note: tr('MODIS on NASA’s Terra satellite, in the morning: the temperature of the surface itself, not of the air at 2 m that the map of air temperature shows. Clouds hide the ground, so places and months that are mostly cloudy rest on few clear days.'),
  },
  soilmoisture: {
    group: 'farm', label: tr('Soil moisture'), icon: 'drought', kind: 'picture', src: 'gibs', when: MONTHLY,
    desc: tr('How much water the top layer of soil holds, month by month: deserts are near 0, and wet forests and flooded plains hold the most.'),
    gap: tr('No value (ice sheet)'),
    ends: [tr('Dry'), tr('Wet')], ticks: [0, 10, 20, 30, 40], unit: tr('mm of water in the top 10 cm'), value: (v) => tr('About {a} mm of water in the top 10 cm of soil', { a: number(v) }),
    note: tr('NASA’s GLDAS land model (Noah), on a grid of 1° (about 110 km): a model fed with satellite and weather data, not a measurement at each place. Only the top 10 cm, which dries and wets faster than the deeper soil. Places the model leaves out are blank.'),
  },
  salinity: {
    group: 'water', label: tr('Sea salinity'), icon: 'salt', kind: 'picture', src: 'gibs', when: tr('Monthly means of the chosen year, from April 2015'),
    desc: tr('How salty the surface of the sea is, month by month: rivers, rain and melting ice dilute it, and hot, dry seas concentrate it.'),
    gap: tr('Not measured (ice, coast or no picture)'), gapOn: 'sea',
    ends: [tr('Fresher'), tr('Saltier')], ticks: [30, 32, 34, 36, 38], unit: tr('practical salinity units (PSU)'), value: (v) => (v < 30 ? tr('Less than 30 PSU: diluted by rivers or ice') : tr('About {a} PSU', { a: number(v, 1) })),
    note: tr('The SMAP satellite measures the salinity of the surface of the sea with microwaves, since April 2015. Some months are missing (in 2022 and all of 2024). The open ocean holds about 35; near coasts, ice and heavy rain the measure is less reliable, and the sea under ice is blank.'),
  },
  carbonmonoxide: {
    group: 'climate', label: tr('Carbon monoxide'), icon: 'gas', kind: 'picture', src: 'gibs', when: MONTHLY,
    desc: tr('Where carbon monoxide builds up in the middle of the atmosphere, month by month since 2002: smoke from fires and from cities and industry, carried by the wind.'),
    gap: tr('Not measured'), gapOn: 'all',
    ends: [tr('Less'), tr('More')], ticks: [60, 100, 140, 180, 220], unit: tr('parts per billion'), value: (v) => tr('About {a} parts of carbon monoxide per billion', { a: number(v) }),
    note: tr('AIRS on NASA’s Aqua satellite, daytime passes, at about 5 km up (the 500 hPa level), not in the air people breathe at the ground, on a grid of 1°. It rises where fires burn and downwind of them. NASA has no picture for May and June 2025, and gaps are where the satellite could not measure.'),
  },
  watervapour: {
    group: 'climate', label: tr('Water vapour'), icon: 'vapour', kind: 'picture', src: 'gibs', when: MONTHLY,
    desc: tr('How much water the air holds, month by month: little over deserts and the poles, a lot over the tropical oceans and forests.'),
    ends: [tr('Dry air'), tr('Moist air')], ticks: [0, 10, 25, 40, 55, 70], unit: tr('mm of water in the air above'), value: (v) => tr('About {a} mm of water in the column of air above', { a: number(v) }),
    note: tr('MERRA-2 reanalysis, a model joined to satellite and weather observations, on a grid of about 50 km: the water vapour in the whole column of air above each place, as the depth of water it would make if it all fell as rain.'),
  },
  albedo: {
    group: 'climate', label: tr('Reflectivity (albedo)'), icon: 'albedo', kind: 'picture', src: 'gibs', when: MONTHLY,
    desc: tr('How much of the sunlight each place reflects back to space, month by month: snow reflects the most, dark forests and open ground absorb most of it.'),
    gap: tr('No value (polar night)'),
    ends: [tr('Dark'), tr('Bright')], ticks: [0, 0.1, 0.2, 0.4, 0.6], tick: (v) => number(v, 1), unit: tr('share of sunlight reflected'), value: (v) => tr('Reflects about {a}% of the sunlight', { a: number(v * 100) }),
    note: tr('MERRA-2 reanalysis, on a grid of about 50 km. The value changes with the seasons as snow comes and goes, and with the angle of the sun.'),
  },
  plankton: {
    group: 'water', label: tr('Plankton in the sea'), icon: 'plankton', kind: 'picture', src: 'gibs', when: tr('Monthly means of the chosen year, from March 2024'),
    desc: tr('The green of the sea seen from space: chlorophyll, the pigment of the tiny plants (phytoplankton) that feed the ocean and make about half of the oxygen we breathe.'),
    gap: tr('Not measured (cloud, ice or polar night)'), gapOn: 'sea',
    ends: [tr('Little'), tr('Much')], ticks: [0.01, 0.05, 0.2, 1, 5, 20], tick: (v) => number(v, v < 1 ? 2 : 0), unit: tr('mg of chlorophyll per m³'), value: (v) => tr('About {a} mg of chlorophyll per m³ of water', { a: number(v, v < 1 ? 2 : 1) }),
    note: tr('The OCI instrument on NASA’s PACE satellite, which flies since February 2024: the mean, in logarithms, of up to eight days in each month. The colours are on a logarithmic scale; the coasts and the places where deep water rises are the richest. Clouds hide the sea, so places that are cloudy every day are blank.'),
  },
  seatemp: {
    group: 'climate', label: tr('Sea temperature'), icon: 'wave', kind: 'picture', src: 'gibs', when: MONTHLY,
    desc: tr('The temperature at the surface of the sea, month by month.'),
    gap: tr('Not measured (cloud or ice)'), gapOn: 'sea',
    ticks: [0, 5, 10, 15, 20, 25, 30], unit: '°C', value: (v) => (convert(v, '°C').changed ? measure(v, '°C') : tr('About {a} °C at the surface', { a: number(v) })),
    note: tr('MODIS on NASA’s Aqua satellite, by day. Gaps are clouds and ice.'),
  },

  // NOAA ETOPO 2022 (scripts/python/build_sea.py), coloured in the browser (views/seamap.js)
  sealevel: {
    group: 'water', label: tr('Sea level rise'), icon: 'flood', kind: 'sea', raster: 'sealevel', src: 'etopo',
    desc: tr('Choose how high the sea stands and watch the coasts, and then whole countries, go under the water.'),
    note: tr('Where the ocean would reach if it stood this much higher, through the lowest way in, on a grid of about 900 m. No dikes, tides, storms or sinking ground are counted, and small islands and narrow channels are poorly resolved, so it shows exposure, not a forecast. Melting all the ice on land would raise the sea about 66 m; beyond that there is not enough water on Earth.'),
  },
  // NOAA drifting buoys (scripts/python/build_world.py)
  // NASA GOT5.5 (scripts/python/build_world.py tides)
  tides: {
    group: 'water', label: tr('Tides'), icon: 'tide', kind: 'picture', src: 'got', when: tr('Model of 2024'),
    eras: [['range', tr('How far it rises')], ['now', tr('Hour by hour')]],
    now: {
      when: '',
      how: 1, desc: tr('How high the tide stands over every sea, hour by hour for the next three days. To see the tide of a place, press the button and then click on the sea.'),
      note: tr('Worked out by WorldShift from the seven main waves of NASA’s GOT5.5 model: right to a few centimetres in the open ocean, less so on the coast. Not for navigation or safety.'),
    },
    desc: tr('How far the sea rises from low to high water at spring tides. The greatest are in the Bay of Fundy, the Bristol Channel and the Gulf of Saint-Malo.'),
    gap: tr('No data'), gapOn: 'sea',
    ticks: [0.5, 1, 2, 4, 6, 10], unit: tr('m between low and high water'), value: (v) => `≈ ${number(v, 1)} ${tr('m between low and high water')}`,
    note: tr('The head of a narrow bay can have more. Not for navigation.'),
  },
  currents: {
    group: 'water', label: tr('Ocean currents'), icon: 'currents', kind: 'points', src: 'drifters', when: tr('Mean of many years'),
    flow: { file: 'flow-sea', pace: 46, label: tr('Moving water') },
    eras: [['flow', tr('Ocean currents')], ['bottle', tr('Throw a bottle')]],
    bottle: {
      field: 'flow-sea', when: '',
      desc: tr('Click on the sea to drop a hundred bottles there, and see where the currents take them in 30 years.'),
      note: tr('An experiment by WorldShift: the bottles follow the mean current measured by drifting buoys, with random steps for the eddies. Wind, waves and seasons are left out.'),
    },
    desc: tr('How the surface of the sea moves in an average year, as drifting buoys have measured it: the Gulf Stream, the Kuroshio, the great loops of each ocean. The arrows point the way the water goes.'),
    legend: tr('Mean speed'),
    classes: steps('speed', [[0, tr('Under 10 cm/s'), '#34547c', 0.8], [10, tr('10 to 25 cm/s'), '#3f9ccc', 1.1], [25, tr('25 to 50 cm/s'), '#7fe0c0', 1.6], [50, tr('50 cm/s or more'), '#ffe08a', 2.2]]),
    title: () => tr('Ocean current'),
    rows: (r) => [tr('About {speed} km/h ({speed2} cm/s) on average', { speed: number(r.speed * 0.036, 1), speed2: number(r.speed) }), tr('Flowing towards the {heading}', { heading: COMPASS[Math.round(r.heading / 45) % 8] })],
    note: tr('Measured by buoys drifting at 15 metres depth, averaged over the years, so eddies and the changes of the seasons do not show. Lines are drawn by WorldShift through that mean flow.'),
  },
  // GEBCO Type Identifier grid (scripts/python/build_world.py seafloor)
  seafloor: {
    group: 'water', label: tr('Mapped sea floor'), icon: 'sonar', kind: 'picture', src: 'gebco', when: '2026', land: '#1a212c',
    desc: tr('Where the bottom of the sea has really been measured, and where its depth is still a guess. We have better maps of the Moon and Mars.'),
    names: [tr('Scanned by sonar, strip by strip'), tr('Measured only at some points'), tr('Copied from nautical charts and older maps'), tr('Not measured, only estimated')],
    note: tr('Where nobody has measured, satellites give a blurred idea of the depth. From far away the lines of the ships are drawn wider than they are: counted on the full grid, {pct}% of the sea floor has been measured.', { pct: number(29.9, 1) }),
  },
  // JRC Global Surface Water (scripts/python/build_world.py waterchange)
  waterchange: {
    group: 'water', label: tr('Water that came and went'), icon: 'shore', kind: 'picture', src: 'gsw', when: '1984–2024', land: '#1a212c', places: true, also: ['landsat', tr('pictures of the places')],
    how: 1, desc: tr('Lakes that dried up, reservoirs that filled and coasts won from the sea in forty years of satellite pictures. Choose one of the places, or click its dot, to watch it change since 1985.'),
    names: [tr('Water that stayed'), tr('New water'), tr('Water that is gone'), tr('Water only at times')],
    blank: tr('No lasting water'),
    note: tr('From far away the changes are drawn larger than they are; get closer to see their true shape. In the far north the first years have few pictures, so some changes there may not be real.'),
  },
  // from the coasts of Natural Earth (scripts/python/build_world.py remoteness)
  remoteness: {
    group: 'nature', label: tr('Most remote places'), icon: 'island', kind: 'picture', src: 'naturalearth', when: '',
    desc: tr('How far each place is from the coast, on land and at sea. At Point Nemo, in the South Pacific, the closest people are often astronauts passing overhead.'),
    ticks: [50, 200, 450, 800, 1250, 1750, 2300], unit: 'km', value: (v) => tr('About {km} from the coast', { km: measure(v, 'km') }),
    spots: { title: tr('The farthest from the coast'), head: [tr('Distance'), tr('Where')], names: { sea: tr('Point Nemo'), eurasia: tr('Eurasia'), africa: tr('Africa'), northamerica: tr('North America'), southamerica: tr('South America'), australia: tr('Australia'), antarctica: tr('Antarctica') } },
    note: tr('Worked out by WorldShift from the coastlines of Natural Earth, islands included. The Caspian Sea counts as a lake. Other sources may give places some kilometres away.'),
  },
  // VIC-WUR and MODFLOW 6; Jasechko et al. 2024 (scripts/python/build_world.py groundwater)
  groundwater: {
    group: 'water', label: tr('Groundwater'), icon: 'aquifer', kind: 'picture', src: 'vicwur', land: '#222b37', variantLabel: tr('What to show'),
    variants: { depth: ['waterdepth', tr('Depth')], recharge: ['recharge', tr('Water that seeps in')], trend: ['aquifers', tr('Rising or falling')] },
    desc: tr('The water under the ground, which feeds wells, springs and rivers and gives about half of the world its drinking water.'),
    per: {
      depth: {
        desc: tr('How deep one would have to dig to reach the water table. Where it is close to the surface it feeds rivers, lakes and marshes.'),
        when: tr('Average, {from} to {to}', { from: 1980, to: 2009 }), figure: [tr('Mean depth of the water table'), 'm'], ticks: [2, 7.5, 30, 120, 480], unit: 'm', value: (v) => tr('Water at about {depth} under the ground', { depth: measure(v, 'm', v < 10 ? 1 : 0) }),
        note: tr('A model in squares of about 9 km, without wells and pumping: a real well may find water higher or deeper, above all in mountains.'),
      },
      recharge: {
        desc: tr('How much water of rain, snow and rivers seeps down each year and fills the groundwater again.'),
        when: tr('Average, {from} to {to}', { from: 1980, to: 2009 }), figure: [tr('Water that reaches the groundwater in a year'), 'mm'], ticks: [6, 37.5, 150, 400], unit: 'mm', value: (v) => tr('About {mm} a year reach the groundwater', { mm: measure(v, 'mm') }),
        note: tr('A model in squares of about 9 km, without wells and pumping: a real well may find water higher or deeper, above all in mountains.'),
      },
      trend: {
        src: 'aquifers', when: '2000–2022',
        desc: tr('Whether the water in the wells of an aquifer rises or falls. In more than a third of them it falls by 10 cm a year or more, mostly under dry farmland.'),
        names: [tr('Rising more than 0.5 m a year'), tr('Rising 0.1 to 0.5 m a year'), tr('Little change'), tr('Falling 0.1 to 0.5 m a year'), tr('Falling 0.5 to 1 m a year'), tr('Falling more than 1 m a year')],
        blank: tr('No published records of wells'),
        spots: { title: tr('Where the water falls fastest'), head: [tr('Metres a year'), tr('Aquifer')], value: (v) => measure(v, 'm', 2) },
        note: tr('Median of the wells of each aquifer: in some it falls while a few wells rise. Shares count the area of the 1,693 aquifers with records, in about 40 countries.'),
      },
    },
  },
  // WRI Aqueduct 4.0 (scripts/python/build_world.py)
  waterstress: {
    group: 'water', label: tr('Water stress'), icon: 'drought', kind: 'picture', src: 'aqueduct', when: tr('Long-term average, 1979 to 2019'),
    desc: tr('How much of the water that renews itself each year is already taken by farms, industry and homes, river basin by river basin.'),
    gap: tr('No data'),
    names: [tr('Low: under 10% used'), tr('Low to medium: 10 to 20%'), tr('Medium to high: 20 to 40%'), tr('High: 40 to 80%'), tr('Extremely high: over 80%'), tr('Arid, with little water use')],
    note: tr('Baseline water stress of WRI Aqueduct: the higher the share taken, the less is left and the harder a dry year bites. A model by basin: a city may fare better or worse than its basin.'),
  },

  // CROPGRIDS (scripts/python/build_world.py)
  crops: {
    group: 'farm', label: tr('Main crops'), icon: 'wheat', kind: 'picture', src: 'cropgrids', when: tr('Around 2020'), land: '#222b37',
    desc: tr('What the fields grow: in each square, the crop harvested on the most land.'),
    names: [tr('Wheat'), tr('Maize'), tr('Rice'), tr('Soybeans'), tr('Barley'), tr('Sorghum'), tr('Millet'), tr('Cassava'), tr('Potatoes'), tr('Sugar cane'), tr('Cotton'), tr('Oil palm'), tr('Rapeseed'), tr('Sunflower'), tr('Groundnuts'), tr('Beans'), tr('Coffee'), tr('Cocoa'), tr('Olives'), tr('Another crop')],
    blank: tr('Little or no cropland here'),
    note: tr('Of 173 crops of CROPGRIDS. Squares of about 5 km where less than 1% is harvested are left blank. The largest crop of a square can still be a small part of what grows there.'),
  },
  cropareas: {
    group: 'farm', label: tr('Where crops grow'), icon: 'sprout', kind: 'picture', src: 'cropgrids', when: tr('Around 2020'), land: '#222b37', variantLabel: tr('Which crop'),
    variants: { wheat: ['cropwheat', tr('Wheat')], maize: ['cropmaize', tr('Maize')], rice: ['croprice', tr('Rice')], soybean: ['cropsoybean', tr('Soybeans')], sugarcane: ['cropsugarcane', tr('Sugar cane')], cotton: ['cropcotton', tr('Cotton')], oilpalm: ['cropoilpalm', tr('Oil palm')], coffee: ['cropcoffee', tr('Coffee')], cocoa: ['cropcocoa', tr('Cocoa')] },
    desc: tr('Where each of the large crops grows, and how much of the land there it takes.'),
    ticks: [0.5, 2, 7, 15, 30, 70], unit: tr('% of the square harvested'), value: (v) => (v >= 70 ? tr('More than 70% of the land here harvested') : tr('About {pct}% of the land here harvested', { pct: number(v, v < 10 ? 1 : 0) })),
    blank: tr('Little or none grown here'),
    note: tr('Harvested area from CROPGRIDS in squares of about 5 km; land harvested twice a year counts twice, so a share can pass 100%.'),
  },

  // FAO's Gridded Livestock of the World (scripts/python/build_world.py livestock)
  livestock: {
    group: 'farm', label: tr('Livestock'), icon: 'cow', kind: 'picture', src: 'glw', when: '2020', land: '#222b37', variantLabel: tr('Which animal'),
    variants: { cattle: ['herdcattle', tr('Cattle')], pigs: ['herdpigs', tr('Pigs')], chickens: ['herdchickens', tr('Chickens')], sheep: ['herdsheep', tr('Sheep')], goats: ['herdgoats', tr('Goats')], buffaloes: ['herdbuffaloes', tr('Buffaloes')] },
    desc: tr('Where the farm animals of the world live, and how many there are on each square kilometre.'),
    ticks: [1, 5, 20, 70, 150, 500], unit: tr('animals per km²'), value: (v) => tr('About {n} animals per km²', { n: number(v, v < 10 ? 1 : 0) }),
    blank: tr('Few or none kept here'),
    per: { chickens: { ticks: [20, 100, 400, 1500, 3000, 10000] } },
    note: tr('An estimate: a model spreads the animals counted in each region over the land that suits them, in squares of about 10 km, and the totals match FAO’s statistics for 2020.'),
  },

  // Global Forest Change (scripts/python/build_forest.py)
  forestloss: {
    group: 'farm', label: tr('Forest loss'), icon: 'stump', kind: 'picture', src: 'hansen', when: tr('2001 to 2025'), land: '#222b37', frameEnds: [tr('All'), '2025'],
    how: 1, desc: tr('Where trees have been lost since 2000, seen by satellite: cleared for farms and pasture, logged, burnt or blown down. Move the slider through the periods.'),
    ticks: [1, 4, 10, 20, 40, 70], unit: tr('% of the land that lost its trees in the period shown'), value: (v) => (v >= 70 ? tr('More than 70% of the land here lost its trees') : tr('About {pct}% of the land here lost its trees', { pct: number(v, v < 10 ? 1 : 0) })),
    blank: tr('Little or no tree loss here'),
    note: tr('Loss of tree cover is not always deforestation: harvested plantations and forests that grow back count too, and regrowth is not subtracted. Every lost pixel counts, however sparse the trees were, so totals are higher than those of Global Forest Watch, which by default counts only land at least 30% tree-covered. Later years are measured with better methods, so compare periods with care.'),
  },
  // GAMI (scripts/python/build_world.py forestage)
  forestage: {
    group: 'farm', label: tr('Age of forests'), icon: 'rings', kind: 'picture', src: 'gami', when: '2020', land: '#222b37',
    desc: tr('How old the forests are: young ones that grow back after felling, fire or farming, and old ones left alone for centuries.'),
    names: [[0, 20], [20, 40], [40, 60], [60, 80], [80, 100], [100, 140], [140, 200], [200, 300], [300]].map(([a, b]) => ageSpan(a, b)),
    blank: tr('Little or no forest'),
    note: tr('In each square of about 11 km, half of the forest is older and half is younger than the age shown. The ages are estimated by a model and are least certain in the tropics.'),
  },
  // NASA MODIS and SoilGrids (scripts/python/build_world.py)
  landcover: {
    group: 'farm', label: tr('Land cover'), icon: 'patches', kind: 'picture', src: 'landcover', when: '2024', land: '#222b37',
    desc: tr('What covers the ground today: forests of several kinds, shrubs, grass, crops, towns, ice and bare earth.'),
    names: [tr('Evergreen needleleaf forest'), tr('Evergreen broadleaf forest'), tr('Deciduous needleleaf forest'), tr('Deciduous broadleaf forest'), tr('Mixed forest'), tr('Closed shrubland'), tr('Open shrubland'), tr('Woody savanna'), tr('Savanna'), tr('Grassland'), tr('Wetland'), tr('Cropland'), tr('Towns and cities'), tr('Cropland mixed with natural land'), tr('Snow and ice'), tr('Bare ground')],
    blank: tr('Water'),
    note: tr('The yearly MODIS land cover in the classes of the International Geosphere-Biosphere Programme, classified by computer from satellite pictures.'),
  },
  soils: {
    group: 'farm', label: tr('Soils'), icon: 'soil', kind: 'picture', src: 'soilgrids', when: tr('Predictions published in 2020'), land: '#222b37', variantLabel: tr('Which property'),
    variants: { ph: ['soilph', tr('Acidity')], carbon: ['soilcarbon', tr('Organic carbon')], clay: ['soilclay', tr('Clay')], sand: ['soilsand', tr('Sand')] },
    desc: tr('The top five centimetres of the ground: how acid it is, how much carbon from living things it holds and what its grains are.'),
    note: tr('SoilGrids predicts the soil from samples and satellite data: rougher where few samples were taken. No data on water, ice and some built land.'),
    per: {
      ph: { figure: [tr('Acidity of the topsoil (pH)'), ''], ticks: [4.5, 5.5, 6.5, 7.5, 8.5], unit: tr('pH (7 is neutral, lower is acid)'), value: (v) => tr('pH about {a}', { a: number(v, 1) }) },
      carbon: { figure: [tr('Organic carbon in the topsoil'), 'g/kg'], ticks: [5, 15, 30, 55, 100], unit: tr('g of organic carbon per kg'), value: (v) => tr('About {a} g of organic carbon per kg', { a: number(v) }) },
      clay: { figure: [tr('Clay in the topsoil'), '%'], ticks: [5, 15, 25, 35, 50], unit: tr('% clay'), value: (v) => tr('About {a}% clay', { a: number(v) }) },
      sand: { figure: [tr('Sand in the topsoil'), '%'], ticks: [10, 30, 50, 70, 90], unit: tr('% sand'), value: (v) => tr('About {a}% sand', { a: number(v) }) },
    },
  },

  // ── Health ──
  // Johns Hopkins University and Our World in Data (scripts/data/covid.mjs, views/covidmap.js)
  covid: {
    group: 'health', label: tr('COVID-19 pandemic'), icon: 'microbe', kind: 'covid', src: 'jhucovid', also: ['owidvax', tr('vaccinations, with WHO and Wikipedia for the vaccines')], when: tr('January 2020 to March 2023'),
    desc: tr('Watch the pandemic spread from its first weeks to March 2023: a dot appears where cases are first reported and grows with them. Vaccinated shows the vaccines too: where and when each was first authorised, and when it reached each country.'),
    note: tr('Dots stand where the reports place a state, province or country; no worldwide source goes down to cities, and some countries only ever reported a national figure. Confirmed cases are far fewer than infections: many were never tested, and testing differed greatly between countries and years. Deaths are those countries reported; studies of excess deaths find many more. Countries revised their figures, and a revision can show as an odd week. Johns Hopkins University stopped counting in March 2023.'),
  },

  // Malaria Atlas Project (scripts/python/build_world.py)
  malaria: {
    group: 'health', label: tr('Malaria'), icon: 'mosquito', kind: 'picture', src: 'malaria', when: tr('Yearly estimates, 2000 to 2025'), land: '#222b37',
    how: 1, desc: tr('Where malaria is caught: the share of children of 2 to 10 who carry the most dangerous malaria parasite, year by year. Move the slider to see it retreat since 2000.'),
    ticks: [0.5, 2, 7, 15, 30, 55], unit: tr('% of children carrying the parasite'), value: (v) => (v >= 55 ? tr('More than half of the children carry the parasite') : tr('About {pct}% of children carry the parasite', { pct: number(v, v < 10 ? 1 : 0) })),
    blank: tr('Little or no falciparum malaria, or not modelled'),
    note: tr('Modelled from surveys of blood samples. Only Plasmodium falciparum, the deadliest kind; the milder vivax malaria, common in Asia and South America, is not in this picture. The cases of each country are among the rankings (Malaria cases).'),
  },
  // OpenStreetMap (scripts/python/build_world.py): gathered in the world view, each one as the map is enlarged
  hospitals: {
    group: 'health', label: tr('Hospitals'), icon: 'hospital', kind: 'points', src: 'osmhospitals', linkLicense: true, parts: 'hospitals', when: tr('As mapped in December 2026'),
    desc: tr('The hospitals of the world as mapped in OpenStreetMap. From far away, nearby ones are gathered into one dot; enlarge the map to see each one with its name.'),
    classes: {
      key: (r) => (r.n == null ? (r.emergency ? tr('Hospital with an emergency room') : tr('Hospital')) : r.n >= 20 ? tr('20 or more here') : r.n >= 5 ? tr('5 to 19 here') : r.n >= 2 ? tr('2 to 4 here') : '1 here'),
      list: [['1 here', '#4e84b6', 2.6], [tr('2 to 4 here'), '#30e2db', 3.6], [tr('5 to 19 here'), '#fbbc2c', 5], [tr('20 or more here'), '#e2512d', 7], [tr('Hospital'), '#4eb4fd', 3.8], [tr('Hospital with an emergency room'), '#fa8993', 4.4]].map(([label, color, size]) => ({ label, color, size })),
    },
    title: (r) => (r.n == null ? r.name || tr('Hospital without a name') : r.n === 1 ? tr('A hospital') : tr('{n} hospitals around here', { n: number(r.n) })),
    rows: (r) => (r.n == null ? [r.emergency ? tr('Has an emergency room') : null, r.beds ? tr('{beds} beds', { beds: number(r.beds) }) : null, country(r.country)] : [country(r.country), tr('Enlarge the map to see their names')]),
    note: tr('How complete the map is differs greatly: a country with few dots may simply be little mapped. Emergency rooms and beds are only recorded for some.'),
    // two sources: every hospital mapped today, and the ones whose founding year is recorded (?era=time)
    // the switch names the sources: no single one has both every hospital and when each was founded
    eras: [['today', tr('Today (OpenStreetMap)')], ['time', tr('Through time (Wikidata)')]],
    time: {
      file: 'hospitalhistory', src: 'wikidata', parts: undefined, linkLicense: false, decades: true, cumulative: true, since: 1500, when: tr('Founding years recorded in Wikidata'),
      how: 2, desc: tr('Watch hospitals appear, from before 1500 to today. Press play, or move the slider. No source has both every hospital and when it was founded, so this view holds only those Wikidata dates: far fewer than the ones mapped today.'),
      classes: steps('year', [[-9999, tr('Before 1800'), '#fcdb1c', 4.2], [1800, tr('1800 to 1899'), '#e6b890', 3.6], [1900, tr('1900 to 1949'), '#e17187', 3.4], [1950, tr('1950 to 1999'), '#71b8ef', 3.2], [2000, tr('2000 and after'), '#52c630', 3.2]]),
      title: (r) => r.name,
      rows: (r) => [tr('Founded {year}', { year: year(r.year) })],
      top: { title: tr('The oldest hospitals listed'), head: [tr('Founded'), tr('Hospital')], by: (r) => 3000 - r.year, cells: (r) => [year(r.year), r.name] },
      note: tr('Only the hospitals Wikidata dates, about one in fifteen of those mapped, and far more complete in Europe and North America than elsewhere. Closed hospitals are included.'),
    },
  },
  // Malaria Atlas Project (scripts/python/build_world.py): ?by=walk
  healthreach: {
    group: 'health', label: tr('Time to a hospital'), icon: 'ambulance', kind: 'picture', src: 'healthaccess', when: '2019', land: '#222b37', variantLabel: tr('How you travel'),
    variants: { motor: ['healthdrive', tr('With motor transport')], walk: ['healthwalk', tr('On foot only')] },
    desc: tr('How long it takes to reach the nearest hospital or clinic from each place on land: by the fastest mix of road, rail, boat and foot, or walking only.'),
    gap: tr('No data'),
    ticks: [15, 60, 240, 1440, 4320], unit: tr('travel time'), tick: (v) => TRAVEL[v],
    value: (v) => tr('About {time} to the nearest hospital or clinic', { time: travelTime(v) }),
    note: tr('A model of the fastest journey to a hospital or clinic listed in mid-2019: where one is missing from the lists the journey looks longer than it is. Waiting, traffic, weather and what the trip costs are not counted, and neither are flights.'),
  },
  // data/curated/blood-types.json (scripts/data/blood.mjs)
  bloodtypes: {
    group: 'health', label: tr('Blood types'), icon: 'blood', kind: 'set',
    desc: tr('The most common blood type of each country, and the share of each group. Each figure comes from a blood service or a published study, linked on the page of the country.'),
    views: [['std:blood', tr('Most common')], ['blood_o', tr('Group O')], ['blood_a', tr('Group A')], ['blood_b', tr('Group B')], ['blood_ab', tr('Group AB')], ['blood_neg', tr('Rh negative')]],
  },
  // World Bank series (scripts/indicators.mjs)
  diseases: {
    group: 'health', label: tr('Diseases and vaccines'), icon: 'health', kind: 'set',
    desc: tr('How common some of the great diseases are in each country, and how many children are vaccinated (World Bank, from WHO, UNAIDS and the International Diabetes Federation). Malaria has a map of its own.'),
    views: [['tb_incidence', tr('Tuberculosis')], ['hiv_prev', 'HIV'], ['diabetes', tr('Diabetes')], ['measles_vax', tr('Measles vaccine')], ['dpt_vax', tr('DPT vaccine')]],
  },
  mothers: {
    group: 'health', label: tr('Mothers and babies'), icon: 'baby', kind: 'set',
    desc: tr('Birth in each country: how many mothers and newborns die, how many births have skilled help, and how many mothers are teenagers.'),
    views: [['maternal_mort', tr('Deaths of mothers')], ['neonatal_mort', tr('Deaths of newborns')], ['births_attended', tr('Skilled help at birth')], ['teen_births', tr('Teenage mothers')]],
  },
  nutrition: {
    group: 'health', label: tr('Nutrition'), icon: 'bowl', kind: 'set',
    desc: tr('Who goes hungry in each country, and how young children grow.'),
    views: [['undernourishment', tr('Undernourishment')], ['stunting', tr('Short for age')], ['wasting', tr('Thin for height')], ['child_overweight', tr('Overweight children')]],
  },
  risks: {
    group: 'health', label: tr('Health risks'), icon: 'warning', kind: 'set',
    desc: tr('Some of what harms health in each country.'),
    views: [['air_deaths', tr('Air pollution')], ['wash_deaths', tr('Unsafe water')], ['anaemia', tr('Anaemia')], ['alcohol', tr('Alcohol')], ['smoking', tr('Tobacco')]],
  },
  treatment: {
    group: 'health', label: tr('Medical treatment'), icon: 'pill', kind: 'set',
    desc: tr('How far people are treated: for HIV, for tuberculosis and in operating theatres.'),
    views: [['hiv_treatment', tr('HIV treatment')], ['tb_success', tr('Tuberculosis treatment')], ['surgeries', tr('Operations')]],
  },

  // ── People ──
  // non-commercial: the world atlas of Falchi and others
  lightpollution: {
    group: 'people', label: tr('Light pollution'), icon: 'stars', kind: 'picture', raster: 'skyglow', src: 'lightatlas', when: tr('Atlas published in 2016, from satellite data of 2014'), land: '#1a212c',
    how: 1, desc: tr('How much brighter than natural the night sky is overhead, because of artificial light. Point anywhere to read the sky there.'),
    ticks: [0.0035, 0.014, 0.087, 0.688, 3], tick: (v) => ({ 0.0035: '2%', 0.014: '8%', 0.087: '50%', 0.688: '4×', 3: '17×' })[v], unit: tr('artificial light, compared with a natural sky'),
    value: (v) => skyText(v), blank: [tr('No measurable light pollution'), tr('Artificial light under 1% of a natural sky')],
    note: tr('A model, for clear nights and the sky straight overhead. Places with no colour are within 1% of a natural sky. The classes are those of the atlas’s authors.'),
  },
  photo: {
    group: 'nature', label: tr('Satellite photo'), icon: 'globe', kind: 'live', src: 'gibs', host: 'gibs.earthdata.nasa.gov',
    desc: tr('The Earth as photographed from space: a view without clouds, or what a satellite saw on any day since February 2000. Play the last year day by day.'),
    note: tr('One pixel covers about 250 metres at best, so towns show but not streets. Daily pictures have clouds, dark stripes between passes and polar night. Days before 2018 come from NASA’s Terra satellite.'),
  },
  nightlights: {
    group: 'people', label: tr('Night lights'), icon: 'moon', kind: 'picture', src: 'gibs', when: tr('2012 and 2016'), land: '#10161f',
    desc: tr('The lights of the world at night, seen from space: cities, roads and gas flares.'),
    ends: [tr('Dim'), tr('Bright')], note: tr('From NASA’s Black Marble picture. Brightness is relative.'),
  },
  popdensity: {
    group: 'people', label: tr('Population density'), icon: 'people', kind: 'picture', src: 'gpw', when: tr('Every five years from 2000 to 2020'),
    desc: tr('How many people live on each square kilometre.'),
    gap: tr('No data'),
    ticks: [1, 10, 50, 250, 1000], unit: tr('people per km²'),
    value: (v) => (v >= 1000 ? tr('More than 1,000 people per km²') : v < 1 ? tr('Under 1 person per km²') : tr('About {a} people per km²', { a: compact(v, 2) })),
    note: tr('Census counts spread over a grid, so it is only as fine as the census areas.'),
    three: {
      scene: 'people', when: '',
      desc: tr('Where people live, as mountains on the globe: the more people on each square kilometre, the higher and brighter.'),
      note: tr('The population grid of the density map: its colours as they are, the heights averaged over quarter-degree squares (half degree on a small screen). Heights grow with the square root of the density and stop at 2,000 people per km², so cities do not hide everything else.'),
    },
  },
  traveltime: {
    group: 'people', label: tr('Travel time to cities'), icon: 'clock', kind: 'picture', src: 'map_access', when: '2015',
    desc: tr('How long it takes to reach the nearest city of 50,000 people by the fastest mix of road, rail, boat and foot.'),
    gap: tr('No data'),
    ticks: [15, 60, 240, 1440, 4320], unit: tr('travel time'), tick: (v) => TRAVEL[v],
    value: (v) => tr('About {time} to the nearest city', { time: travelTime(v) }),
    note: tr('Flights are not counted.'),
  },
  footprint: {
    group: 'people', label: tr('Human footprint'), icon: 'footprint', kind: 'picture', src: 'footprint', when: tr('2000, 2005, 2010 and 2013'),
    desc: tr('How much people change the land through buildings, farms, pasture, roads, railways, lights and waterways, from 0 (wild) to 50.'),
    gap: tr('No data'),
    ticks: [0, 10, 20, 30, 40, 50], unit: tr('human footprint'), value: (v) => tr('Human footprint {a} of 50', { a: number(v) }),
  },
  airports: {
    group: 'infra', label: tr('Airports'), icon: 'plane', kind: 'points', regions: true, src: 'ourairports',
    desc: tr('Airports with scheduled flights, coloured by their size or by how high they stand.'),
    views: {
      size: { label: tr('Size'), classes: { key: (r) => (r.large ? tr('Large') : tr('Medium and small')), list: [{ label: tr('Medium and small'), color: '#6f97c8', size: 3 }, { label: tr('Large'), color: '#f5c451', size: 5.4 }] } },
      height: { label: tr('Altitude'), classes: steps('elev', [[-99999, tr('Altitude not recorded'), '#605f5f', 3], [-500, tr('Under 500 m'), '#61a0d9', 3], [500, tr('500 to 1,499 m'), '#69d15e', 3.8], [1500, tr('1,500 to 2,999 m'), '#ffef9d', 4.8], [3000, tr('3,000 m and more'), '#d86952', 6.4]]) },
    },
    title: (r) => `${r.name} (${r.iata})`,
    rows: (r) => [place(r.city, country(r.country)), r.elev == null ? null : tr('{elev} m above the sea', { elev: number(r.elev) })],
    top: { title: tr('Highest airports with scheduled flights'), head: [tr('Metres above the sea'), tr('Airport')], by: (r) => r.elev || 0, cells: (r) => [number(r.elev), place(`${r.name} (${r.iata})`, country(r.country))] },
  },
  power: {
    group: 'industry', label: tr('Power plants'), icon: 'plug', kind: 'points', regions: true, src: 'energymonitor', when: tr('September 2026'), decades: true, cumulative: true, since: 1900, undated: true, timed: [tx('Operating'), tx('Retired')],
    how: 1, desc: tr('Power plants of 100 megawatts or more, by fuel: running, being built, planned, idle or retired. Bigger dots are more capacity. For running and retired plants, move the slider or press play to see them appear.'),
    states: STATES,
    classes: named('fuel', FUELS, (r) => (r.mw >= 2000 ? 8 : r.mw >= 750 ? 5.4 : 3.2)),
    title: (r) => r.name,
    rows: (r) => [tr('{fuel}, {mw} MW in {units}', { fuel: td(r.fuel), mw: number(r.mw), units: trn(r.units, '{n} unit', '{n} units') }), td(r.state), r.year ? tr('Oldest unit: {year}', { year: r.year }) : null, r.owner ? tr('Owner: {owner}', { owner: r.owner }) : null, country(r.country)],
    top: { title: tr('Largest power plants'), head: [tr('Capacity'), tr('Plant'), tr('Fuel')], by: (r) => r.mw, cells: (r) => [`${number(r.mw)} MW`, place(r.name, country(r.country)), td(r.fuel)] },
    note: tr('On the timeline a plant appears in the year the oldest of its listed units started, at its size of today; plants with no year recorded show only under All years, and plants since retired are under Retired. The units of a plant that share a fuel and a state are one dot; sites under 100 MW and cancelled projects are left out. Solar farms known only from TransitionZero’s satellite survey are not included (its licence is non-commercial), so solar is undercounted.'),
  },
  // country figures shown from the list of maps (src/js/views/mapview.js)
  military: {
    group: 'people', label: tr('Military strength'), icon: 'shieldstar', kind: 'set',
    desc: tr('How strong the armed forces of each country are: what they spend, how many troops they have, their aircraft carriers and their nuclear warheads.'),
    views: [['mil_spend_usd', tr('Spending')], ['mil_spend', tr('Share of GDP')], ['armed_forces', tr('Troops')], ['carriers', tr('Aircraft carriers')], ['nuclear_warheads', tr('Nuclear warheads')]],
  },
  // UCDP's events with deaths (CC BY 4.0; scripts/data/conflicts.mjs): r.now is the deaths of the year on the slider
  conflicts: {
    group: 'people', label: tr('Armed conflicts'), icon: 'swords', kind: 'points', regions: true, src: 'ucdp', yearly: true, decade: 2025, when: tr('{from} to {to}', { from: 1989, to: 2025 }),
    desc: tr('Where people were killed in wars, in fighting between armed groups and in attacks on civilians, year by year since 1989.'),
    classes: {
      key: (r) => CONFLICT[r.kind],
      list: [['State conflict', '#ff5a4f'], ['Conflict between groups', '#ffc23d'], ['Attack on civilians', '#b18cff']].map(([k, color]) => ({ label: CONFLICT[k], color, size: 6 })), // i18n-ignore
      // the same dot stands for ten times as many deaths when all the years are added up
      size: (r) => { const n = r.now ?? r.deaths / 10; return n >= 1000 ? 13 : n >= 100 ? 8.6 : n >= 25 ? 5.6 : 3.4; },
    },
    title: (r) => r.place || country(r.country) || CONFLICT[r.kind],
    rows: (r) => [`${r.now ? tr('Deaths in {year}', { year: r.when }) : tr('Deaths recorded since 1989')}: ${number(r.now || r.deaths)}`, CONFLICT[r.kind], r.place ? country(r.country) : null],
    top: { title: tr('Deadliest places since 1989'), inYear: (y, rows) => tr('Deadliest places in {year}, of {n} deaths on the map', { year: y, n: number(rows.reduce((s, r) => s + (r.years[y] || 0), 0)) }),
      head: [tr('Deaths'), tr('Place'), tr('Kind')], by: (r) => r.now ?? r.deaths, cells: (r) => [number(r.now ?? r.deaths), place(r.place, country(r.country)), CONFLICT[r.kind]] },
    note: tr('Best estimate by the Uppsala Conflict Data Program: deaths in fighting and attacks, not from hunger or disease. Only groups that killed 25 people or more in some year are counted. Events within about 25 km are one dot.'),
  },
  // United Nations, International Migrant Stock 2024 (scripts/python/build_stories.py migration)
  migration: {
    group: 'people', label: tr('Migration between countries'), icon: 'migration', kind: 'tale', src: 'unmigration', when: tr('{from} to {to}', { from: 1990, to: 2024 }),
    ways: [['wheel', tr('Wheel')]],
    wheel: {
      desc: tr('Where people born in each region of the world live now. The wider the ribbon, the more people.'),
      note: tr('People living in a country they were not born in, not those who moved each year: nobody counts that between every pair of countries. Some countries count citizenship instead.'),
    },
    how: 1, desc: tr('Where people born in one country live now. Click a country to see where its people went, or where those born elsewhere came from.'),
    note: tr('People living in a country they were not born in, not those who moved each year: nobody counts that between every pair of countries. Some countries count citizenship instead.'),
  },
  // exchange_calendars (scripts/python/build_companies.py bourses)
  bourses: {
    group: 'money', label: tr('Stock exchanges open now'), icon: 'bourse', kind: 'tale', src: 'bourses', also: ['wdi', tr('size of the markets')],
    how: 2, desc: tr('Which stock exchanges are trading at this moment. Move the slider, or press play, to follow the day around the world. The larger the circle, the more the listed companies of the country are worth.'),
    note: tr('Holidays and short days are included. Bangkok, Jakarta and Manila also stop at midday, which the data does not say, and holidays announced late can be missing.'),
  },
  // World Bank series (scripts/indicators.mjs)
  externaldebt: {
    group: 'money', label: tr('External debt'), icon: 'economy', kind: 'set',
    desc: tr('What the government, banks and companies of each country owe to the rest of the world, year by year.'),
    views: [['external_debt', tr('Compared with GDP')], ['external_debt_usd', tr('Total')]],
  },
  stockmarkets: {
    group: 'money', label: tr('Size of stock markets'), icon: 'economy', kind: 'set',
    desc: tr('What the listed companies of each country are worth on the stock market, in dollars and next to the size of its economy, and how many there are.'),
    views: [['market_cap_usd', tr('Value')], ['market_cap', tr('Compared with GDP')], ['listed', tr('Listed companies')]],
  },
  // OECD and United Nations (scripts/python/build_companies.py giants)
  multinationals: {
    group: 'money', label: tr('Largest multinationals'), icon: 'briefcase', kind: 'tale', src: 'meip', when: '2024',
    how: 1, desc: tr('Where the headquarters of 500 of the largest companies of the world are. Click a company, or look for it, to see the countries where it has subsidiaries.'),
    note: tr('The OECD and the United Nations chose the 500 worth the most on the stock market. Missing are those not listed, such as Huawei and Bosch, and those that sell a lot but were worth less, such as Ford and Carrefour. Companies of the same city stand around it.'),
  },
  newbusiness: { group: 'money', label: tr('New businesses'), icon: 'shop', kind: 'alias', alias: 'new_business', desc: `${tr('New limited liability companies registered in a year for every 1,000 people aged 15 to 64.')} ${tr('Small tax havens register many companies that do business elsewhere.')}` },
  // Movebank Data Repository (scripts/python/build_stories.py journeys)
  journeys: {
    group: 'nature', label: tr('Journeys of animals'), icon: 'paw', kind: 'tale', src: 'movebank', also: ['phylopic', tr('drawings')],
    how: 1, desc: tr('Where birds, whales and turtles go in a year, as the trackers they carried recorded it. Choose an animal, or click one on the map.'),
    note: `${tr('With all the animals on the map, one of each species is shown; choose a species to see up to five.')} ${tr('A few animals of each species, each on its own year over the same calendar. Others of the same species take other ways.')} ${tr('Where the line is dotted, the tracker gave no position: it shows the shortest way, or the way by sea for sea animals.')}`,
  },
  // UN World Urbanization Prospects 2025 (scripts/python/build_stories.py cities)
  citygrowth: {
    group: 'people', label: tr('Growth of cities'), icon: 'skyscraper', kind: 'tale', src: 'wup', when: tr('{from} to {to}', { from: 1975, to: 2050 }),
    how: 1, desc: tr('How the large cities of the world grew since 1975 and are expected to grow until 2050. Move the slider, or press play.'),
    note: tr('The whole dense urban area of cities that reach half a million people. After 2025 the figures are projections of the United Nations.'),
  },
  // Wikidata (scripts/python/build_stories.py nuclear)
  nucleartests: {
    group: 'people', label: tr('Nuclear tests'), icon: 'nuclear', kind: 'points', src: 'wikidata', decades: true, everyYear: true, cumulative: true,
    how: 1, desc: tr('Every nuclear test since 1945, by who did it, its power or where it went off. Press play to watch them add up.'),
    views: {
      by: { label: tr('Country'), classes: { key: (r) => TESTERS[r.by][0], list: Object.values(TESTERS).map(([label, color]) => ({ label, color })), size: testSize } },
      power: { label: tr('Power'), classes: { key: (r) => testPower(r.kt), list: [[tr('Not known'), '#6b7688'], ['< 20 kt', '#f5d76e'], ['20 – 150 kt', '#ffab4a'], ['150 kt – 1 Mt', '#f2603f'], ['≥ 1 Mt', '#d13bd1']].map(([label, color]) => ({ label, color })), size: testSize } },
      where: { label: tr('Where'), classes: { key: (r) => TEST_KINDS[r.kind] || tr('Not known'), list: [[TEST_KINDS.ground, '#c9a06a'], [TEST_KINDS.air, '#8fd3ff'], [TEST_KINDS.water, '#2f86e0'], [tr('Not known'), '#6b7688']].map(([label, color]) => ({ label, color })), size: testSize } },
    },
    title: (r) => r.name || tr('Nuclear tests'),
    rows: (r) => [TESTERS[r.by][0], r.date.length > 4 ? dayText(r.date) : r.date, r.kt ? (r.kt >= 1000 ? `${number(r.kt / 1000, 1)} Mt` : `${number(r.kt, r.kt < 10 ? 1 : 0)} kt`) : null, r.site || null, TEST_KINDS[r.kind] || null],
    top: { title: tr('The most powerful tests'), head: [tr('Power'), tr('Name'), tr('Date')], by: (r) => r.kt || 0, cells: (r) => [r.kt >= 1000 ? `${number(r.kt / 1000, 1)} Mt` : `${number(r.kt || 0)} kt`, r.name, r.date.length > 4 ? dayText(r.date) : r.date] },
    note: tr('Explosions recorded in Wikidata, so tests of several bombs count more than once. Hiroshima and Nagasaki were not tests and are not here.'),
  },
  // compiled by hand from the reports of UNSCEAR and the IAEA (data/curated/nuclear-accidents.json)
  nuclearaccidents: {
    group: 'people', label: tr('Nuclear accidents'), icon: 'nuclear', kind: 'points', src: 'nuclearaccidents', photo: true, also: ['placephotos', tr('photographs')], decades: true, everyYear: true, cumulative: true,
    desc: tr('Accidents with radiation since 1945: reactors, weapons plants, sources lost or stolen, hospitals, submarines and satellites. The larger the dot, the worse the accident.'),
    views: {
      kind: { label: tr('Kind'), classes: { key: (r) => ACCIDENTS[r.kind][0], list: Object.values(ACCIDENTS).map(([label, color]) => ({ label, color })), size: accidentSize } },
      ines: { label: tr('Level'), classes: { key: (r) => inesText(r.ines), list: [[null, '#6b7688'], [1, '#8fd3ff'], [3, '#4fc49a'], [4, '#f5d76e'], [5, '#ffab4a'], [6, '#f2603f'], [7, '#d13bd1']].map(([n, color]) => ({ label: inesText(n), color })), size: accidentSize } },
    },
    title: (r) => `${r.name} (${r.year})`,
    rows: (r) => [r.country ? country(r.country) : tr('At sea'), ACCIDENTS[r.kind][0], r.date.length > 7 ? dayText(r.date) : null, r.ines ? tr('Level {n} of 7 on the INES scale', { n: number(r.ines) }) : null, r.deaths == null ? null : r.deaths ? `${tr('Deaths')}: ${number(r.deaths)}` : tr('No deaths in the accident'),
      td(r.story)], // i18n-data
    top: { title: tr('The deadliest accidents'), head: [tr('Deaths'), tr('What happened')], by: (r) => r.deaths || 0, cells: (r) => [number(r.deaths || 0), [`${r.name}, ${r.date.length > 7 ? dayText(r.date) : r.year}`,
      td(r.story)]] }, // i18n-data
    note: tr('The main accidents, not all of them. Only deaths in the accident and from strong radiation soon after are counted, not later cancers or deaths in evacuations. In the submarines most died of fire or drowning. The INES scale began in 1990, so many accidents have no level.'),
  },
  landlocked: { group: 'people', label: tr('Landlocked countries'), icon: 'border', kind: 'alias', alias: 'std:landlocked', desc: tr('Countries with no coast on the open sea. Doubly landlocked ones have only landlocked neighbours, so reaching the sea means crossing two borders.') },
  // Ookla's tiles (non-commercial): ?by=mobile for the other network
  speed: {
    group: 'people', label: tr('Internet speed'), icon: 'wifi', kind: 'picture', src: 'ookla', when: tr('July to September 2026'),
    variants: { fixed: ['netfixed', tr('Fixed broadband')], mobile: ['netmobile', tr('Mobile')] },
    desc: tr('How fast the internet was where people tested it: the average download speed of the Speedtest tests run in each area.'),
    gap: tr('Too few tests'),
    ticks: [5, 20, 50, 100, 250, 500], unit: 'Mbit/s', value: (v) => tr('About {n} Mbit/s', { n: number(v, v < 10 ? 1 : 0) }),
    note: tr('Squares of about 11 km with fewer than three tests are left blank, and most squares with a colour are towns and roads. Enlarged, the map shows squares of about 1 km with any test at all, so a single test can colour one. For a country figure that may also be used commercially, see the ranking of Internet download speed (Measurement Lab).'),
  },
  // World Bank and IMF (scripts/python/build_world.py): ?by=cargo, fishing…
  ships: {
    group: 'infra', label: tr('Shipping routes'), icon: 'ship', kind: 'picture', src: 'shipdensity', when: tr('2015 to February 2021'), land: '#2c3644',
    variants: { all: ['ships', tr('All ships')], cargo: ['shipscargo', tr('Cargo and tankers')], fishing: ['shipsfishing', tr('Fishing')], passenger: ['shipspassenger', tr('Passenger')], oil: ['shipsoil', tr('Oil and gas')], leisure: ['shipsleisure', tr('Leisure')] },
    variantLabel: tr('Which ships'),
    desc: tr('Where the world’s ships go: the sea lanes, ports and fishing grounds, from the positions ships reported over six years.'),
    ends: [tr('Quiet'), tr('Busiest')], value: (v) => (v >= 11 ? tr('Among the busiest waters') : v >= 9 ? tr('Very busy') : v >= 7 ? tr('Busy') : v >= 5 ? tr('Some traffic') : tr('Little traffic')),
    blank: tr('No ship positions here'),
    note: tr('AIS positions of moving and moored ships, so ports and anchorages glow. Shown only as more or less busy, each kind of ship on its own scale: the published counts are much larger than their description suggests, so no number is given. Many small boats send no AIS, and reception varies. Shipping has changed since 2021.'),
  },
  // adsb.lol (CC0): scripts/python/build_aircraft.py reads each day, build_world.py draws it
  // GAIA (Teoh et al. 2024; non-commercial): scripts/python/build_world.py draws each month
  aircraft: {
    group: 'infra', label: tr('Aircraft'), icon: 'plane', kind: 'picture', src: 'gaia', when: tr('Month by month, 2019 to 2021'), land: '#2c3644', frameEnds: 'labels',
    how: 1, desc: tr('Where aircraft flew, month by month, over land and over the oceans. Move the slider and watch air traffic collapse in the spring of 2020, when COVID-19 closed the borders, and come back.'),
    ends: [tr('Quiet'), tr('Busiest')], value: (v) => (v >= 14 ? tr('Among the busiest skies') : v >= 11 ? tr('Very busy') : v >= 8 ? tr('Busy') : v >= 5 ? tr('Some traffic') : tr('Little traffic')),
    blank: tr('Hardly any flights here'),
    note: tr('The distance flown in a month over each 1,000 km², added up from squares of one degree (about 110 km) and smoothed, all months on one scale and shown as more or less busy. Flights seen by satellite and ground ADS-B receivers, so the oceans are included, but military flights and aircraft without ADS-B are not. The data ends in December 2021.'),
  },
  // non-commercial: Global Fishing Watch
  fishing: {
    group: 'people', label: tr('Fishing at sea'), icon: 'fish', kind: 'picture', src: 'gfw', when: '2024', land: '#2c3644',
    byMonth: true, flagsAt: 'fishing-flags',
    how: 1, desc: tr('Where fishing vessels were seen fishing in 2024: the hours in each square, worked out from the position signals the vessels send. Point at the sea to see which countries’ flags fish there.'),
    ticks: [1, 10, 100, 1000, 10000], unit: tr('fishing hours per 100 km², in the year or month shown'), value: (v) => (v >= 10000 ? tr('More than 10,000 fishing hours per 100 km²') : tr('About {n} fishing hours per 100 km²', { n: number(v, v < 10 ? 1 : 0) })),
    note: tr('Only vessels that send AIS positions: most small boats do not, some switch it off, and some seas are poorly received, so a dark sea may still be fished. Fishing is recognised by a computer model; the hours say nothing about the catch. A flag is the country a vessel is registered in, not whose waters it fishes in. The map stops at 56° south.'),
  },
  // OpenCellID (CC BY-SA 4.0), whose credit with both links stands under the map: ?by=nr, lte…
  cells: {
    group: 'infra', label: tr('Mobile network cells'), icon: 'antenna', kind: 'picture', src: 'opencellid', when: tr('Cells seen in 2025 and 2026'), land: '#222b37', linkLicense: true,
    variants: { all: ['cells', tr('All networks')], nr: ['cells5g', '5G'], lte: ['cells4g', '4G'], umts: ['cells3g', '3G'], gsm: ['cells2g', '2G'] },
    desc: tr('Where mobile network cells have been observed: how many there are in each square.'),
    ticks: [1, 10, 100, 1000, 10000], unit: tr('cells per 100 km²'), value: (v) => (v >= 10000 ? tr('More than 10,000 cells per 100 km²') : tr('About {n} cells per 100 km²', { n: number(v, v < 10 ? 1 : 0) })),
    note: tr('Gathered by volunteers, so places where few take part look emptier than they are: not a coverage map. One tower carries several cells. Counted by WorldShift into squares of a tenth of a degree, and of about 1 km as the map is enlarged; the figure under the pointer is that of the larger square.'),
  },
  // Radio Browser (public domain; scripts/data/radio.mjs): each dot is a station, played from its own server
  radio: {
    group: 'infra', label: tr('Radio stations'), icon: 'radio', kind: 'points', regions: true, src: 'radiobrowser', play: true, when: tr('Stations working in December 2026'),
    how: 1, desc: tr('Internet radio stations of the world that have a place on the map. Click a dot to listen, or take a random station: the sound comes straight from the station.'),
    views: {
      lang: { label: tr('Language'), classes: named('lang', [[tr('English'), '#07a6ff'], [tr('Spanish'), '#fe923f'], [tr('German'), '#f5e4aa'], [tr('Portuguese'), '#4bc886'], [tr('French'), '#925fd8'], [tr('Dutch'), '#d53845'], [tr('Italian'), '#6bfbed'], [tr('Arabic'), '#c4e73a'], [tr('Other languages'), '#e3b2d7'], [tr('Not stated'), '#767676']], () => 2.6) },
      genre: { label: tr('Genre'), classes: named('genre', [[tr('News and talk'), '#4fbcff'], [tr('Sport'), '#76d5a4'], [tr('Religion'), '#e5c963'], [tr('Rock and metal'), '#fb596a'], [tr('Hip hop and R&B'), '#be6502'], [tr('Dance and electronic'), '#a772f1'], [tr('Jazz, blues and classical'), '#aaf5ed'], [tr('Folk and regional'), '#dcff59'], [tr('Pop and hits'), '#cb9dc2'], [tr('Community and public'), '#ec8e00'], [tr('Other or not stated'), '#675858']], () => 2.6) },
    },
    title: (r) => r.name,
    rows: (r) => [country(r.country), [r.genre, r.lang].filter((x) => x && !/^(Other or not|Not stated)/.test(x)).join(' · ') || null, tr('Click to listen')],
    top: { title: tr('Most voted stations'), head: [tr('Votes'), tr('Station')], by: (r) => r.votes, cells: (r) => [number(r.votes), r.name] },
    note: tr('Only the stations Radio Browser checks and finds working and whose volunteers gave a place: far fewer than exist, and far more in the United States, Europe and Latin America than in Africa and Asia. The place is a city or an office, not always the transmitter. Genre and language come from free-text tags, and most stations state no genre. Listening connects your browser straight to the station, which also tells it the song on air where its server allows (about one station in four).'),
  },
  // Global Energy Monitor (CC BY 4.0)
  coalmines: {
    group: 'industry', label: tr('Coal mines'), icon: 'mountain', kind: 'points', regions: true, src: 'energymonitor', when: tr('August 2026'), decades: true, cumulative: true, since: 1900, undated: true,
    how: 1, desc: tr('Coal mines running, planned, being built, idle or closed, coloured by their state, depth or number of workers. Bigger dots can dig more coal in a year. Move the slider, or press play, to see them open.'),
    views: {
      status: { label: tr('State'), classes: named('status', [[tr('Closed'), '#606060'], [tr('Idle or shelved'), '#b094b8'], [tr('Planned or being built'), '#2ea8ff'], [tr('Operating'), '#ffc04d']], coalSize) },
      depth: { label: tr('Depth'), classes: { ...steps('depth', [[-1, tr('Depth not recorded'), '#797979'], [0, tr('Under 100 m'), '#66b6ec'], [100, tr('100 to 299 m'), '#54c54e'], [300, tr('300 to 599 m'), '#ffec8e'], [600, tr('600 m and more'), '#d54328']]), size: coalSize } },
      workers: { label: tr('Workers'), classes: { ...steps('workers', [[-1, tr('Workers not recorded'), '#797979'], [0, tr('Under 200 workers'), '#66b6ec'], [200, tr('200 to 999'), '#54c54e'], [1000, tr('1,000 to 4,999'), '#ffec8e'], [5000, tr('5,000 and more'), '#d54328']]), size: coalSize } },
    },
    title: (r) => r.name,
    rows: (r) => [td(r.status), r.year ? (r.closed ? tr('Opened {year}, closed {closed}', { year: r.year, closed: r.closed }) : tr('Opened {year}', { year: r.year })) : r.closed ? tr('Closed {closed}', { closed: r.closed }) : null, r.mtpa != null ? tr('Capacity {n} million tonnes a year', { n: number(r.mtpa, r.mtpa < 10 ? 1 : 0) }) : null,
      r.made != null ? (r.madeYear ? tr('Dug {n} million tonnes in {year}', { n: number(r.made, r.made < 10 ? 1 : 0), year: r.madeYear }) : tr('Dug {n} million tonnes', { n: number(r.made, r.made < 10 ? 1 : 0) })) : null, r.depth ? tr('About {depth} m deep', { depth: number(r.depth) }) : null, r.workers ? tr('About {workers} workers', { workers: number(r.workers) }) : null, td(r.coal) || null, r.owner ? tr('Owner: {owner}', { owner: r.owner }) : null, country(r.country)],
    top: { title: tr('Largest coal mines in operation, by capacity'), head: [tr('Million tonnes a year'), tr('Mine')], by: (r) => (r.status === 'Operating' ? r.mtpa || 0 : 0), cells: (r) => [number(r.mtpa), place(r.name, country(r.country))] },
    note: tr('On the timeline a mine appears in the year it opened, closed ones too; those with no year show only under All years. Depths are often the tracker’s estimates. Cancelled projects are left out, and many smaller mines, above all in China, are covered only from a size threshold.'),
  },
  pipelines: {
    group: 'industry', label: tr('Oil and gas pipelines'), icon: 'pipe', kind: 'points', src: 'energymonitor', when: '2026', decades: true, cumulative: true, since: 1920, undated: true, edge: '#e6eefb',
    how: 1, desc: tr('The long pipelines that carry gas, oil and natural gas liquids, running, planned or being built. Move the slider, or press play, to see the network grow.'),
    classes: { key: (r) => td(`${r.kind}, ${r.status}`), list: [[tr('Gas, planned or being built'), '#21819b', 0.9], [tr('Oil and NGL, planned or being built'), '#906123', 0.9], [tr('Gas, operating'), '#45d3f7', 1.2], [tr('Oil and NGL, operating'), '#efa84d', 1.2]].map(([label, color, size]) => ({ label, color, size })) },
    title: (r) => r.name,
    rows: (r) => [td(`${r.kind}, ${r.status}`), r.km ? tr('About {km} km', { km: number(r.km) }) : null, r.year ? `${r.status === 'operating' ? tr('Started') : tr('Expected to start')} ${r.year}` : null, r.owner ? tr('Owner: {owner}', { owner: r.owner }) : null, r.countries ? r.countries.split(' ').map(country).filter(Boolean).slice(0, 6).join(', ') : null],
    note: tr('On the timeline a line appears in the year it started, or is expected to; about a third have no year and show only under All years. Many routes are only schematic: the tracker draws about a fifth of the gas lines as straight lines between their ends. Routes are simplified here, and pipelines without a known route are not drawn.'),
  },
  lng: {
    group: 'industry', label: tr('Gas terminals (LNG)'), icon: 'tank', kind: 'points', regions: true, src: 'energymonitor', when: tr('October 2026'), decades: true, cumulative: true, since: 1960, undated: true, timed: [tx('Operating'), tx('Retired')],
    how: 1, desc: tr('The ports where natural gas is chilled to a liquid and shipped out, or taken in and warmed again. For running and retired ones, move the slider or press play to see them appear.'),
    states: STATES,
    classes: named('kind', [[tr('Export'), '#f2a65a'], [tr('Import'), '#58cdec']], (r) => (r.mtpa >= 15 ? 7.5 : r.mtpa >= 7 ? 5.6 : r.mtpa >= 3 ? 4.4 : 3.4)),
    title: (r) => r.name,
    rows: (r) => [tr('{kind} terminal, {state}', { kind: td(r.kind), state: td(r.state).toLowerCase() }), r.mtpa != null ? tr('{n} million tonnes a year', { n: number(r.mtpa, r.mtpa < 10 ? 1 : 0) }) : null, r.owner ? tr('Owner: {owner}', { owner: r.owner }) : null, country(r.country)],
    top: { title: tr('Largest terminals'), head: [tr('Million tonnes a year'), tr('Terminal'), tr('Direction')], by: (r) => r.mtpa || 0, cells: (r) => [number(r.mtpa, 1), place(r.name, country(r.country)), td(r.kind)] },
    note: tr('On the timeline each appears in the year the tracker records it started, at its size of today; those with no year show only under All years. The units of a terminal that share a direction and a state are one dot. Cancelled projects are left out.'),
  },
  oilgas: {
    group: 'industry', label: tr('Oil and gas fields'), icon: 'derrick', kind: 'points', src: 'energymonitor', when: '2026', decades: true, cumulative: true, since: 1900, undated: true,
    how: 1, desc: tr('The fields oil and gas come out of: producing, being developed, discovered or idle. Move the slider, or press play, to see when they were found.'),
    states: [['producing', tx('Producing')], ['developing', tx('Being developed')], ['discovered', tx('Discovered')], ['idle', tx('Idle or shelved')]],
    classes: named('fuel', [[tr('Oil'), '#d3874d'], [tr('Gas'), '#75dffb'], [tr('Oil and gas'), '#a87afa']], () => 3.4),
    title: (r) => r.name,
    rows: (r) => [`${td(r.fuel)}, ${td(r.state).toLowerCase()}${r.shore ? `, ${td(r.shore)}` : ''}`, r.oil != null ? `${tr('Oil: {n} million barrels a year', { n: number(r.oil, r.oil < 10 ? 1 : 0) })}${r.oilYear ? ` (${r.oilYear})` : ''}` : null, r.gas != null ? `${tr('Gas: {n} million m³ a year', { n: number(r.gas) })}${r.gasYear ? ` (${r.gasYear})` : ''}` : null, r.year ? tr('Discovered in {year}', { year: r.year }) : null, r.start ? tr('Producing since {start}', { start: r.start }) : null, r.owner ? tr('Owner: {owner}', { owner: r.owner }) : null, country(r.country)],
    top: { title: tr('Largest reported oil production'), head: [tr('Million barrels a year'), tr('Field'), tr('Year')], by: (r) => r.oil || 0, cells: (r) => [number(r.oil), place(r.name, country(r.country)), String(r.oilYear || '')] },
    note: tr('On the timeline a field appears in the year it was discovered; fields with no year show only under All years. Owners are recorded for about half. The fields the tracker covers, which are not all of them. Production is reported for only some, and for different years.'),
  },
  steel: {
    group: 'industry', label: tr('Iron and steel plants'), icon: 'factory', kind: 'points', regions: true, src: 'energymonitor', when: tr('September 2026'), decades: true, cumulative: true, since: 1900, undated: true, timed: [tx('Operating'), tx('Retired')],
    how: 1, desc: tr('The large works that make iron and steel, by the way they make it. Bigger dots have more capacity. For running and retired ones, move the slider or press play to see them appear.'),
    states: STATES,
    classes: named('method', [[tr('Blast furnace'), '#b8495e'], [tr('Electric furnace'), '#f9d821'], [tr('Direct reduced iron'), '#44b999'], [tr('Other or not recorded'), '#d2cbe6']], (r) => { const t = r.steel || r.iron || 0; return t >= 10000 ? 8 : t >= 4000 ? 5.6 : t >= 1500 ? 4.2 : 3; }),
    title: (r) => r.name,
    rows: (r) => [`${td(r.method)}, ${td(r.state).toLowerCase()}`, r.steel ? tr('Steel: {n} million tonnes a year', { n: number(r.steel / 1000, 1) }) : null, r.iron ? tr('Iron: {n} million tonnes a year', { n: number(r.iron / 1000, 1) }) : null, r.owner ? tr('Owner: {owner}', { owner: r.owner }) : null, country(r.country)],
    top: { title: tr('Largest steel works, by capacity'), head: [tr('Million tonnes a year'), tr('Plant'), tr('Method')], by: (r) => r.steel || 0, cells: (r) => [number(r.steel / 1000, 1), place(r.name, country(r.country)), td(r.method)] },
    note: tr('On the timeline each appears in the year the tracker records it started, at its size of today; those with no year show only under All years. Mostly plants of 500,000 tonnes a year or more. Capacity is what a plant could make, not what it made.'),
  },
  cement: {
    group: 'industry', label: tr('Cement plants'), icon: 'bricks', kind: 'points', regions: true, src: 'energymonitor', when: tr('July 2026'), decades: true, cumulative: true, since: 1900, undated: true, timed: [tx('Operating'), tx('Retired')],
    how: 1, desc: tr('The plants that make cement: whole works with their kilns, and mills that only grind. For running and retired ones, move the slider or press play to see them appear.'),
    states: STATES,
    classes: named('type', [[tr('Integrated'), '#a380ff'], [tr('Grinding only'), '#fea33e'], [tr('Clinker only'), '#59deba'], [tr('Not recorded'), '#879a8a']], (r) => (r.mtpa >= 5 ? 6.5 : r.mtpa >= 2 ? 4.4 : 3)),
    title: (r) => r.name,
    rows: (r) => [`${td(r.type)}, ${td(r.state).toLowerCase()}`, r.mtpa != null ? tr('{mtpa} million tonnes of cement a year', { mtpa: number(r.mtpa, 1) }) : null, r.owner ? tr('Owner: {owner}', { owner: r.owner }) : null, country(r.country)],
    top: { title: tr('Largest cement plants, by capacity'), head: [tr('Million tonnes a year'), tr('Plant')], by: (r) => r.mtpa || 0, cells: (r) => [number(r.mtpa, 1), place(r.name, country(r.country))] },
    note: tr('On the timeline each appears in the year the tracker records it started, at its size of today; those with no year show only under All years. The tracker is not complete everywhere. Capacity is what a plant could make, not what it made.'),
  },
  ironore: {
    group: 'industry', label: tr('Iron ore mines'), icon: 'ore', kind: 'points', regions: true, src: 'energymonitor', when: tr('September 2026'), decades: true, cumulative: true, since: 1900, undated: true, timed: [tx('Operating'), tx('Retired')],
    how: 1, desc: tr('The mines the world’s iron ore comes from. Bigger dots dig more. For running and retired ones, move the slider or press play to see them appear.'),
    states: [['operating', tx('Operating')], ['planned', tx('Planned')], ['idle', tx('Idle or shelved')], ['retired', tx('Retired')]],
    classes: { key: () => tr('Iron ore mine'), list: [{ label: tr('Iron ore mine'), color: '#e0784f' }], size: (r) => { const t = r.made ?? r.capacity ?? 0; return t >= 30000 ? 8 : t >= 10000 ? 5.6 : t >= 2000 ? 4.2 : 3; } },
    title: (r) => r.name,
    rows: (r) => [td(r.state), r.made != null ? tr('Dug {made} million tonnes in {year}', { made: number(r.made / 1000, 1), year: r.year }) : null, r.capacity != null ? tr('Built for {capacity} million tonnes a year', { capacity: number(r.capacity / 1000, 1) }) : null, r.owner ? tr('Owner: {owner}', { owner: r.owner }) : null, country(r.country)],
    top: { title: tr('Mines that dug the most, in their latest reported year'), head: [tr('Million tonnes'), tr('Mine'), tr('Year')], by: (r) => r.made || 0, cells: (r) => [number(r.made / 1000, 1), place(r.name, country(r.country)), String(r.year || '')] },
    note: tr('On the timeline each appears in the year the tracker records it started, at its size of today; those with no year show only under All years. Little more than half of the running mines have a year. Production is reported for only some mines, and for different years.'),
  },
  chemicals: {
    group: 'industry', label: tr('Chemical plants'), icon: 'flask', kind: 'points', regions: true, src: 'energymonitor', when: tr('November 2026'), decades: true, cumulative: true, since: 1920, undated: true, timed: [tx('Operating'), tx('Retired')],
    how: 1, desc: tr('The plants that make the basic chemicals of fertiliser, plastics and fuel: ammonia, methanol, olefins and aromatics. For running and retired ones, move the slider or press play to see them appear.'),
    states: STATES,
    classes: named('product', [[tr('Ammonia'), '#53c147'], [tr('Methanol'), '#ffe887'], [tr('Olefins'), '#cb3b56'], [tr('Aromatics'), '#8a88fc'], [tr('Not recorded'), '#b6b6b6']], (r) => (r.ktpa >= 2000 ? 6.5 : r.ktpa >= 800 ? 4.8 : 3.2)),
    title: (r) => r.name,
    rows: (r) => [`${td(r.product)}, ${td(r.state).toLowerCase()}`, r.makes ? tr('Makes {makes}', { makes: r.makes }) : null, r.ktpa != null ? tr('{ktpa} million tonnes a year', { ktpa: number(r.ktpa / 1000, 2) }) : null, r.owner ? tr('Owner: {owner}', { owner: r.owner }) : null, country(r.country)],
    top: { title: tr('Largest chemical plants, by capacity'), head: [tr('Million tonnes a year'), tr('Plant'), tr('Mainly')], by: (r) => r.ktpa || 0, cells: (r) => [number(r.ktpa / 1000, 1), place(r.name, country(r.country)), td(r.product)] },
    note: tr('On the timeline each appears in the year the tracker records it started, at its size of today; those with no year show only under All years. Only these four groups of chemicals. A plant takes the colour of the group it has most capacity for.'),
  },
  // mining areas drawn from satellite pictures (scripts/python/build_world.py)
  mining: {
    group: 'industry', label: tr('Mining areas'), icon: 'pickaxe', kind: 'points', src: 'mining',
    desc: tr('Where the ground has been taken over by mining, as drawn from satellite pictures: pits, waste heaps, tailings ponds and plants. Bigger dots are more land.'),
    classes: steps('km2', [[0, tr('Under 1 km²'), '#854f00', 2.8], [1, tr('1 to 5 km²'), '#da9900', 4.4], [5, tr('5 to 25 km²'), '#fff1bb', 6.4], [25, tr('25 km² or more'), '#e44d67', 9]]),
    title: (r) => (country(r.country) ? tr('Mining in {country}', { country: country(r.country) }) : tr('Mining area')),
    rows: (r) => [tr('{km2} km² of mined land', { km2: number(r.km2, r.km2 < 10 ? (r.km2 < 0.1 ? 3 : 2) : 0) }), tr('{outlines} in this square of about 11 km', { outlines: trn(r.n, '{n} outline', '{n} outlines') })],
    top: { title: tr('Squares with the most mined land'), head: ['km²', tr('Place')], by: (r) => r.km2, cells: (r) => [number(r.km2), `${country(r.country) || tr('At sea')} (${number(Math.abs(r.lat), 1)}° ${r.lat < 0 ? 'S' : 'N'}, ${number(Math.abs(r.lon), 1)}° ${r.lon < 0 ? 'W' : 'E'})`] },
    note: tr('About 66,000 km² outlined by Tang and Werner (2023) in high-resolution pictures of various dates. Not every mine was found, and small or hidden ones are missing; what is mined is not recorded.'),
  },
  minerals: {
    group: 'industry', label: tr('Critical minerals'), icon: 'battery', kind: 'set',
    desc: tr('Which countries dig the minerals of batteries, magnets and electronics, by mine production in a year (U.S. Geological Survey). Reserves of lithium, cobalt, nickel and rare earths are in the rankings.'),
    views: [['mine_lithium', tr('Lithium')], ['mine_cobalt', tr('Cobalt')], ['mine_nickel', tr('Nickel')], ['mine_graphite', tr('Graphite')], ['mine_rare_earths', tr('Rare earths')], ['mine_manganese', tr('Manganese')], ['mine_tin', tr('Tin')], ['mine_vanadium', tr('Vanadium')]],
  },
  // Global Solar Atlas and Global Wind Atlas (scripts/python/build_world.py)
  solar: {
    group: 'industry', label: tr('Solar potential'), icon: 'panel', kind: 'picture', src: 'solaratlas', when: tr('Long-term average'), land: '#222b37',
    desc: tr('How much sunlight reaches level ground in an average day: the raw material of solar power.'),
    ticks: [2, 3.2, 4.3, 5.2, 6.1, 6.7], unit: tr('kWh per m² a day'), value: (v) => tr('About {a} kWh of sunlight per m² a day', { a: number(v, 1) }),
    note: tr('Global horizontal irradiation. A panel yields only part of it, depending on how it is made, tilted and kept clean. No data far north or over the open sea.'),
  },
  windpower: {
    group: 'industry', label: tr('Wind potential'), icon: 'turbine', kind: 'picture', src: 'windatlas', when: tr('2008 to 2017'), land: '#222b37',
    desc: tr('The average speed of the wind 100 metres up, about the height of a large turbine, on land and near the coasts.'),
    ticks: [3, 4, 5, 6, 7, 8.5, 10, 13], unit: 'm/s', value: (v) => tr('Wind of about {a} m/s on average, 100 m up', { a: number(v, 1) }),
    note: tr('Power in the wind grows with the cube of its speed, so 8 m/s holds more than twice the power of 6 m/s. Averaged over about 2 km: ridges and passes can be much windier.'),
  },
  datacenters: {
    group: 'infra', label: tr('Data centers'), icon: 'server', kind: 'points', regions: true, src: 'osm',
    desc: tr('Buildings full of servers, as mapped by volunteers. The largest operators have a colour of their own.'),
    classes: { key: (r) => td(r.group), list: [[tr('Operator not mapped'), '#686868', 3], [tr('Another operator'), '#d7d7d7', 3.4], [tr('Equinix'), '#d47a80', 4.6], [tr('Digital Realty'), '#2b86f6', 4.6], [tr('Amazon'), '#ff9a11', 4.6], [tr('Microsoft'), '#60acc0', 4.6], [tr('Google'), '#78cb7d', 4.6], [tr('Meta'), '#b2a2fe', 4.6], [tr('NTT'), '#f9da13', 4.6]].map(([label, color, size]) => ({ label, color, size })) },
    title: (r) => r.name || r.operator || tr('Data center'),
    rows: (r) => [r.name && r.operator ? r.operator : null, country(r.country)],
    note: tr('Far from complete, and unevenly: some countries are mapped much better than others. A point says nothing about the size of a site.'),
  },
  railways: {
    group: 'infra', label: tr('Railways'), icon: 'train', kind: 'points', src: 'naturalearth',
    desc: tr('The railways of the world. Main lines are the ones Natural Earth draws on maps of a whole continent.'),
    classes: { key: (r) => (r.rank <= 6 ? tr('Main lines') : tr('Other lines')), list: [[tr('Other lines'), '#8a7fb8', 0.9], [tr('Main lines'), '#c3b5ff', 1.6]].map(([label, color, size]) => ({ label, color, size })) },
    title: () => tr('Railway'),
    rows: (r) => [r.rank <= 6 ? tr('Main line') : null],
    note: tr('Natural Earth at the scale of 1:10 million: lines are simplified, and short branches and city networks are left out.'),
  },
  roads: {
    group: 'infra', label: tr('Roads'), icon: 'road', kind: 'points', src: 'naturalearth',
    desc: tr('The highways and main roads that link cities and countries.'),
    classes: { key: (r) => (r.kind === 1 ? tr('Highways') : tr('Main roads')), list: [[tr('Main roads'), '#8c7a55', 0.9], [tr('Highways'), '#e8c06a', 1.6]].map(([label, color, size]) => ({ label, color, size })) },
    title: (r) => r.name || (r.kind === 1 ? tr('Highway') : tr('Main road')),
    rows: (r) => [r.name ? (r.kind === 1 ? tr('Highway') : tr('Main road')) : null],
    note: tr('Natural Earth at the scale of 1:10 million: smaller roads are left out and the lines are simplified. Road names are the route numbers where Natural Earth has them.'),
  },
  ports: {
    group: 'infra', label: tr('Seaports'), icon: 'anchor', kind: 'points', regions: true, src: 'naturalearth', also: ['wikiports', tr('container figures')],
    desc: tr('Seaports of the world; the busiest container ports are larger and brighter the more containers they handle.'),
    classes: { key: (r) => (r.teu >= 10000 ? tr('10 million containers or more') : r.teu >= 3000 ? tr('3 to 10 million') : r.teu ? tr('Under 3 million') : tr('Traffic not listed')), list: [[tr('Traffic not listed'), '#3d7998', 3.2], [tr('Under 3 million'), '#60d1e9', 5], [tr('3 to 10 million'), '#f68f3f', 6.6], [tr('10 million containers or more'), '#ffdfa1', 8.4]].map(([label, color, size]) => ({ label, color, size })) },
    title: (r) => r.name || tr('Seaport'),
    rows: (r) => [r.teu ? tr('{teu} million containers (TEU) in {year}', { teu: number(r.teu / 1000, 1), year: r.year }) : null],
    note: `${tr('Containers are counted in twenty-foot units (TEU), as listed by Wikipedia for the busiest ports; ports that mostly ship ore, oil or grain can be large without appearing there.')} (${citing('wikiports')})`,
  },
  caves: {
    group: 'nature', label: tr('Caves and canyons'), icon: 'cave', kind: 'points', regions: true, src: 'wikidata',
    desc: tr('Caves, sinkholes, canyons and gorges of the world, with how long or deep they are where it is known.'),
    classes: { key: (r) => (r.kind === 'Cave' ? (r.length >= 10 ? tr('Caves of 10 km or more') : tr('Caves')) : r.kind === 'Sinkhole' ? tr('Sinkholes') : tr('Canyons and gorges')), list: [[tr('Caves'), '#daa954', 2.8], [tr('Canyons and gorges'), '#c63800', 3.2], [tr('Sinkholes'), '#70c4ff', 3.6], [tr('Caves of 10 km or more'), '#ffedb5', 5.4]].map(([label, color, size]) => ({ label, color, size })) },
    title: (r) => r.name || r.kind,
    rows: (r) => [td(r.kind), r.length ? tr('{n} km long', { n: number(r.length, r.length < 10 ? 1 : 0) }) : null, r.depth ? tr('{depth} m deep', { depth: number(r.depth) }) : null],
    note: tr('Places recorded in Wikidata with coordinates: well covered in parts of Europe and thin in much of the world, and most have no length or depth recorded.'),
  },
  dams: {
    group: 'infra', label: tr('High dams'), icon: 'dam', kind: 'points', regions: true, src: 'gdat', photo: true, also: [['wikidata', tr('dams it lacks')], ['placephotos', tr('photographs')]], decades: true, cumulative: true, since: 1900, undated: true,
    how: 1, desc: tr('Dams 100 m high or more, by height. Move the slider, or press play, to see them being built.'),
    classes: steps('height', [[100, tr('100 to 150 m'), '#3165b9', 3.6], [150, tr('150 to 200 m'), '#75bcf7', 4.8], [200, tr('200 m or more'), '#e6f2ff', 6.2]]),
    title: (r) => r.name,
    rows: (r) => [tr('{height} m high', { height: r.height }), r.river || null, r.year ? tr('Built {year}', { year: year(r.year) }) : null],
    note: tr('From the Global Dam Tracker, which gathers national registers: most dams finished after 2015 are missing. Heights are measured from the riverbed in some countries and from the foundation in others. Dams it lacks that Wikidata has were added, without a year.'),
  },
  // Wikidata (scripts/data/places.mjs): buildings 150 m or taller that it measures, with photographs from Wikimedia Commons
  skyscrapers: {
    group: 'infra', label: tr('Skyscrapers'), icon: 'skyscraper', kind: 'points', regions: true, src: 'wikidata', photo: true, also: [['osm', tr('buildings')], ['placephotos', tr('photographs')]], decades: true, cumulative: true, since: 1880, undated: true,
    ways: [['side', tr('Side by side')]],
    side: {
      also: ['osm', tr('buildings')],
      desc: tr('The tall buildings of the world at one scale, side by side.'),
      note: tr('The best known are drawn by WorldShift, simplified. The others have the outline mapped in OpenStreetMap; where only the width is mapped, or nothing is, the shape is a common one. Only finished buildings are shown.') + ' ' + tr('Those without a recorded name are only on the map.'),
    },
    how: 1, desc: tr('Buildings 150 m tall or more, by height or by when they were finished. Move the slider, or press play, to watch the skylines rise.'),
    views: {
      height: { label: tr('Height'), classes: steps('height', [[0, tr('150 to 199 m'), '#4f7fc0', 3.2], [200, tr('200 to 299 m'), '#96d8f5', 4.2], [300, tr('300 to 399 m'), '#ffdc4a', 5.4], [400, tr('400 m or more'), '#f2603f', 7]]) },
      built: { label: tr('Built'), classes: { ...steps('year', [[0, tr('Year not recorded'), '#705844', 3.2], [1000, tr('Before 1950'), '#fce25f', 3.2], [1950, tr('1950 to 1979'), '#fd9812', 3.2], [1980, tr('1980 to 1999'), '#e6627e', 3.2], [2000, tr('2000 to 2009'), '#8f9df9', 3.2], [2010, tr('2010 or later'), '#74d6a0', 3.2]]), size: (r) => (r.height >= 400 ? 7 : r.height >= 300 ? 5.4 : r.height >= 200 ? 4.2 : 3.2) } },
    },
    title: (r) => r.name || tr('Name not recorded'),
    rows: (r) => [`${tr('Height')}: ${measure(r.height, 'm')}`, r.floors ? tr('{floors} floors', { floors: number(r.floors) }) : null, r.year ? tr('Finished {year}', { year: year(r.year) }) : null, country(r.country)],
    top: { title: tr('The tallest buildings listed'), head: [tr('Height'), tr('Building')], by: (r) => r.height, cells: (r) => [measure(r.height, 'm'), r.name || tr('Name not recorded')] },
    note: tr('Buildings of 150 m or more recorded in Wikidata and in OpenStreetMap. Both are written by volunteers, so some places are better covered than others and some heights or names are wrong or missing. Most have no year and show only under All years.'),
  },
  // Wikipedia’s list of metro systems (scripts/data/metros.mjs), placed in the city, opened year by year
  metros: {
    group: 'infra', label: tr('Metro systems'), icon: 'metro', kind: 'points', regions: true, src: 'metros', linkLicense: true, decades: true, cumulative: true, since: 1860, undated: true,
    how: 1, desc: tr('The metro, subway and underground systems of the world, by the length of their lines. Move the slider, or press play, to see the cities that opened one.'),
    classes: steps('km', [[0, tr('Under 25 km'), '#727272', 3.4], [25, tr('25 to 99 km'), '#6dbefd', 4.6], [100, tr('100 to 299 km'), '#fdde59', 6.2], [300, tr('300 km or more'), '#ff7e5c', 8.2]]),
    title: (r) => r.name,
    rows: (r) => [place(r.city, country(r.country)), `${tr('{km} km', { km: number(r.km, r.km < 100 ? 1 : 0) })}${r.stations ? tr(', {stations} stations', { stations: number(r.stations) }) : ''}`, r.year ? tr('Opened {year}', { year: r.year }) : null, r.riders ? tr('{riders} million trips a year', { riders: number(r.riders) }) : null],
    top: { title: tr('The longest systems'), head: [tr('Length'), tr('System')], by: (r) => r.km, cells: (r) => [`${number(r.km, 0)} km`, `${r.name}, ${r.city}`] },
    note: tr('One dot a city, where its system starts: lines that run far out are not drawn. Metro systems as the English Wikipedia lists them with at least one line of true metro; light rail, trams and suburban railways are mostly not in the list. Length and stations are as of the last expansion the list records, and ridership is the year each city reports.'),
  },
  timezones: {
    group: 'people', label: tr('Time zones'), icon: 'clock', kind: 'points', src: 'tzbb',
    eras: [['zones', tr('Time zones')], ['sun', tr('Clock and Sun')]],
    // how far the clock runs ahead of the Sun (scripts/python/build_world.py clocks)
    sun: {
      kind: 'picture', land: '#2c3644', variantLabel: tr('Which time'),
      variants: { standard: ['sunclock', tr('Standard time')], summer: ['sunclocksummer', tr('Summer time')] },
      desc: tr('How far the clock of each place runs ahead of the Sun or behind it. Where the two agree, the Sun is at its highest at noon; in the red places it is much later.'),
      ticks: [-30, 0, 60, 120], tick: (v) => (v ? `${v < 0 ? '−' : '+'}${lasting(Math.abs(v))}` : '0'), unit: tr('clock compared with the Sun'),
      value: (v) => (!v ? tr('The clock agrees with the Sun') : (v > 0 ? tr('Clock about {time} ahead: the Sun is at its highest at about {hour}', { time: lasting(v), hour: noonAt(v) }) : tr('Clock about {time} behind: the Sun is at its highest at about {hour}', { time: lasting(-v), hour: noonAt(v) }))),
      note: tr('An average over the year: the Sun runs up to about a quarter of an hour early or late with the seasons. Worked out by WorldShift with the rules for 2027. In Xinjiang many people keep a clock two hours behind the legal time shown here.'),
    },
    desc: tr('The standard time of each part of the world, as hours ahead of or behind UTC. The colours leave summer time out.'),
    legend: tr('Hours from UTC'),
    classes: { key: (r) => tzLabel(r.zone), list: TZ.map((z) => ({ label: tzLabel(z), color: `hsl(${Math.round(((z + 12) / 26) * 290)} ${z % 1 ? 45 : 62}% ${z % 1 ? 72 : 58}%)`, size: 1 })) },
    title: (r) => `UTC${tzLabel(r.zone)}`,
    // the countries with towns inside the zone
    rows: (r) => [r.countries?.length ? r.countries.map(([id, part]) => (part ? tr('{country} (part)', { country: country(id) || regionName(id, id) }) : country(id) || regionName(id, id))).sort((a, b) => a.localeCompare(b)).join(', ') : null, r.summer !== r.zone ? tr('In summer: {time}', { time: `UTC${tzLabel(r.summer)}` }) : null],
    note: tr('Borders from OpenStreetMap, hours from the time zone database with the rules for 2027. Disputed areas show the time kept there.'),
  },
  heritage: {
    group: 'people', label: tr('World Heritage sites'), icon: 'heritage', kind: 'points', regions: true, src: 'unesco', linkLicense: true, photo: true, also: ['placephotos', tr('photographs')], decades: true,
    how: 1, desc: tr('The places on UNESCO’s World Heritage List, cultural, natural or both. Move the slider to see the list grow since 1978.'),
    classes: { key: (r) => td(r.kind), list: [[tr('Cultural'), '#ffbf2f', 4.2], [tr('Natural'), '#46aa72', 4.2], [tr('Mixed'), '#bd8be5', 4.8]].map(([label, color, size]) => ({ label, color, size })) },
    title: (r) => (r.name ? td(r.name) : tr('World Heritage site')),
    rows: (r) => [tr('{kind} site', { kind: td(r.kind) }), tr('Listed in {year}', { year: r.year }), r.danger ? tr('In danger since {year}', { year: r.danger }) : null],
    note: tr('UNESCO’s own list, with one point for each site: those made of many places are shown at one of them.'),
  },
  stadiums: {
    group: 'people', label: tr('Large stadiums'), icon: 'stadium', kind: 'points', regions: true, src: 'wikidata', photo: true, also: ['placephotos', tr('photographs')], decades: true, cumulative: true, since: 1900, undated: true,
    how: 1, desc: tr('Stadiums with 40,000 seats or more, by capacity. Move the slider, or press play, to see them open.'),
    classes: steps('seats', [[40000, tr('40,000 to 60,000'), '#814f3d', 3.6], [60000, tr('60,000 to 80,000'), '#fc7400', 4.8], [80000, tr('80,000 or more'), '#ffe0af', 6.2]]),
    title: (r) => r.name,
    rows: (r) => [tr('{seats} seats', { seats: number(r.seats) }), r.year ? tr('Opened {year}', { year: year(r.year) }) : null],
    note: tr('About a third have no year recorded and show only under All years. Capacities as recorded in Wikidata; some count standing places, and stadiums without a recorded capacity are missing.'),
  },
  landforms: {
    group: 'nature', label: tr('Deserts and mountains'), icon: 'mountain', kind: 'points', src: 'naturalearth',
    desc: tr('The great deserts, mountain ranges and plateaus of the world, with their names.'),
    classes: { key: (r) => td(r.kind), list: [[tr('Plateaus'), '#aaa200', 1], [tr('Mountain ranges'), '#964000', 1], [tr('Deserts'), '#ffe9b2', 1]].map(([label, color, size]) => ({ label, color, size })) },
    title: (r) => td(r.name),
    rows: (r) => [td(r.kind.replace(/s$/, ''))],
    note: tr('Natural Earth draws these as rough areas for labelling a map: their edges are not measured borders.'),
  },
  seas: {
    group: 'water', label: tr('Oceans and seas'), icon: 'wave', kind: 'points', src: 'naturalearth', edge: '#e6eefb',
    how: 1, desc: tr('Where each ocean and sea begins and ends: every ocean has its colour, and its seas, gulfs and bays a lighter shade of it. Point at the water to read its name.'),
    classes: { key: (r) => (r.basin === 'Inland' ? tr('Inland seas') : r.kind === 'ocean' ? td(`${r.basin} Ocean`) : td(`${r.basin} seas, gulfs, bays`)), list: [
      [tr('Atlantic Ocean'), '#0864ca'], [tr('Atlantic seas, gulfs, bays'), '#62abff'], [tr('Pacific Ocean'), '#228e82'], [tr('Pacific seas, gulfs, bays'), '#10e2c1'],
      [tr('Indian Ocean'), '#c06e34'], [tr('Indian seas, gulfs, bays'), '#eb9f51'], [tr('Arctic Ocean'), '#a8a8a8'], [tr('Arctic seas, gulfs, bays'), '#f5f5f5'],
      [tr('Southern Ocean'), '#7669a3'], [tr('Southern seas, gulfs, bays'), '#9d6aee'], [tr('Inland seas'), '#b1df50'],
    ].map(([label, color]) => ({ label, color, size: 1 })) },
    title: (r) => td(r.name),
    rows: (r) => [r.kind === 'ocean' ? tr('Ocean') : r.basin === 'Inland' ? tr('Inland seas') : td(`${r.basin} seas, gulfs, bays`)],
    note: tr('Natural Earth draws these areas to place their names, so their limits are approximate and not official ones; which ocean a sea belongs to is worked out by WorldShift from where it lies. The Southern Ocean lies below the edge of the flat map: see it on the globe.'),
  },
  inside: {
    group: 'nature', label: tr('Inside the Earth'), icon: 'layers', kind: 'planet', in3d: true, src: 'prem',
    how: 1, desc: tr('The Earth cut open, from the crust to the inner core: what each layer is, how deep it goes and how dense and squeezed it is. Click a layer, or point at any depth.'),
    note: tr('The Preliminary Reference Earth Model is a global average built from earthquake waves; pressure is worked out from its densities. Temperatures inside the Earth are only estimates that differ widely between studies, so none are shown.'),
  },
  geoid: {
    group: 'nature', label: tr('Geoid'), icon: 'globe', kind: 'three', src: 'egm96',
    desc: tr('The shape the sea would take under the Earth’s gravity and spin alone. Where gravity pulls differently, it bulges or sinks by up to about 100 metres; drawn thousands of times larger, the Earth looks like a potato.'),
    note: tr('Heights of the EGM96 geoid above or below the WGS 84 ellipsoid, the smooth slightly flattened ball used by maps and GPS. The ellipsoid’s own flattening (about 21 km) is not drawn.'),
  },
  // Obu et al. (scripts/python/build_world.py permafrost)
  permafrost: {
    group: 'nature', label: tr('Permafrost'), icon: 'frozen', kind: 'picture', src: 'permafrost', when: tr('{from} to {to}', { from: 2000, to: 2016 }), land: '#222b37', facing: [100, 58],
    desc: tr('Where the ground stays frozen all year round, and how much of it.'),
    names: [tr('Over 90% of the ground'), tr('50 to 90%'), tr('10 to 50%'), tr('Under 10%')],
    blank: tr('No permafrost here, or under an ice sheet'),
    note: tr('A model based on the temperature of the ground and the snow seen by satellites. Permafrost under the sea and under ice sheets is left out. In the Andes, Africa and New Zealand it was not checked against boreholes.'),
  },
  glaciers: {
    group: 'nature', label: tr('Glaciers'), icon: 'snow', kind: 'points', src: 'naturalearth',
    desc: tr('Glaciers and ice caps outside the great polar ice sheets, from the Alps to the Himalayas and Patagonia.'),
    classes: { key: () => tr('Glaciers and ice caps'), list: [{ label: tr('Glaciers and ice caps'), color: '#bfe3ff', size: 1 }] },
    title: (r) => (r.name ? td(r.name) : tr('Glacier')),
    rows: () => [],
    note: tr('Natural Earth at the scale of 1:10 million, from around 2010: small glaciers are left out, and glaciers have shrunk since.'),
  },
  reefs: {
    group: 'water', label: tr('Reefs'), icon: 'coral', kind: 'points', src: 'naturalearth',
    desc: tr('The reefs of the world’s seas, most of them coral reefs in the warm waters near the tropics.'),
    classes: { key: () => tr('Reefs'), list: [{ label: tr('Reefs'), color: '#ff8fa3', size: 1.6 }] },
    title: () => tr('Reef'),
    rows: () => [],
    note: tr('Natural Earth at the scale of 1:10 million: the outlines are simplified and small reefs are left out.'),
  },
  lighthouses: {
    group: 'infra', label: tr('Lighthouses'), icon: 'lighthouse', kind: 'points', regions: true, src: 'wikidata', decades: true, cumulative: true, since: 1700, undated: true,
    how: 1, desc: tr('Lighthouses along the coasts of the world, coloured by the year they were built. Move the slider, or press play, to see them go up.'),
    classes: { key: (r) => (r.year == null ? tr('Year not recorded') : r.year < 1850 ? tr('Before 1850') : r.year < 1900 ? tr('1850 to 1899') : tr('1900 or later')), list: [[tr('Year not recorded'), '#6d6d6d', 2.6], [tr('1900 or later'), '#7fb7f2', 3.2], [tr('1850 to 1899'), '#fed879', 3.6], [tr('Before 1850'), '#fb7239', 4.2]].map(([label, color, size]) => ({ label, color, size })) },
    title: (r) => r.name,
    rows: (r) => [r.year ? tr('Built {year}', { year: year(r.year) }) : null, r.height ? tr('{height} m tall', { height: r.height }) : null],
    note: tr('About a third have no year recorded and show only under All years. Lighthouses recorded in Wikidata: well covered in Europe and North America, much less elsewhere.'),
  },
  speakers: {
    group: 'people', label: tr('Spoken languages'), icon: 'language', kind: 'speakers', src: 'factbook',
    how: 1, desc: tr('The languages spoken in each country. Choose one to see where, and by what share of the people when the source gives a figure.'),
    note: tr('Figures come from different years and measure different things; many countries have none. Where no figure settles which language is spoken most, the card says it is an estimate and why (the Factbook and Unicode CLDR).'),
  },
  languages: {
    group: 'people', label: tr('Language origins'), icon: 'globe', kind: 'points', src: 'glottolog',
    desc: tr('Where each spoken language comes from: a point for each one, living or extinct. A point says nothing about the number of speakers; for that, see Spoken languages. Sign languages are shown too.'),
    views: {
      family: { label: tr('Family'), classes: named('family', FAMILIES, () => 3.4) },
      status: { label: tr('Endangerment'), classes: named('status', STATUS, () => 3.4) },
    },
    title: (r) => r.name,
    rows: (r) => [r.family === 'Isolate' ? tr('Language isolate') : r.family === 'Sign languages' ? tr('Sign language') : tr('{family} family', { family: r.family }), r.status ? td(r.status) : null],
    note: tr('Glottolog places each language at one point, even when it is spoken across a continent.'),
  },
  signlanguages: {
    group: 'people', label: tr('Sign languages'), icon: 'hand', kind: 'signs', src: 'glottolog', also: ['signlaws', tr('laws')],
    desc: tr('The sign language of each country, and since when its law recognises it. The colour is the family the language belongs to.'),
    note: tr('A sign language does not follow the spoken one: many came from the first schools for the deaf, so the one of the United States is related to the French and not to the British. What each law grants varies from country to country, and the list (June 2026) leaves some out, such as that of France for its schools (2005).'),
  },

  // ── Earth history ──
  paleo: {
    group: 'past', label: tr('Continents through time'), icon: 'layers', kind: 'paleo', src: 'paleomap',
    how: 1, desc: tr('The land and the sea over the last 540 million years. Choose a country to follow the ground it stands on as the continents join into Pangaea and break apart.'),
    note: tr('A reconstruction: the positions come from magnetism, rocks and fossils, and the older the map, the less certain it is. Heights are in relation to the sea of that time. Land that formed later is missing from earlier maps.'),
  },
  history: {
    group: 'past', label: tr('History of humanity'), icon: 'landmark', kind: 'history', src: 'cliopatria', also: ['hyde', tr('people and farmland')],
    how: 1, desc: tr('How people spread over the Earth, turned it into farmland and divided it into states, from 10,000 BCE to today. Move through the years and watch the world change; the borders begin with the first cities of Sumer.'),
    note: tr('Old borders are reconstructions and often rough: many peoples had no fixed frontier, and large parts of the world are blank because nothing is drawn for them, not because nobody lived there. A flag appears only where Wikidata dates it to the year.'),
  },
  knownworld: {
    group: 'past', label: tr('The known world'), icon: 'compass', kind: 'known', src: 'knownworld',
    how: 1, desc: tr('How the world came to be known on paper: land lights up in the year a traveller, a book or a map first described it. In 1400 almost all of the Americas is still dark in the records of Europe, of the Islamic world and of China. Play the years and watch the map fill in.'),
    note: `${tr('Dark means unknown to those who wrote, not empty: people already lived in almost all of these lands. The outlines are approximate and a first account may be second-hand or forgotten later. The lists of the Islamic world and of China end when their atlases already followed those of Europe.')} ${tr('These three are followed because their travel accounts and maps of the world reach across the centuries; other peoples also knew and recorded distant lands, and are not on this map. The source of each record gives who and when; how far the land reached is an estimate.')}`,
  },
  fossils: {
    group: 'past', label: tr('Fossils'), icon: 'fossil', kind: 'points', src: 'pbdb',
    desc: tr('Where fossils of some well-known groups have been found. Finds of the same group and period within about 50 km share a point (100 km for trilobites and ammonites).'),
    views: {
      group: { label: tr('Group'), classes: { ...named('group', FOSSILS), size: findSize } },
      period: { label: tr('Period'), classes: { key: (r) => periodOf((r.old + r.young) / 2).name, list: PERIODS.map((p, i) => ({ label: p.name, color: PERIOD_COLORS[i] })), size: findSize } },
    },
    title: (r) => r.group,
    rows: (r) => [r.names || null, trn(r.n, '{n} find', '{n} finds'), ages(r)],
    top: { title: tr('Places with the most finds'), head: [tr('Finds'), tr('Group'), tr('Most common'), tr('Age')], by: (r) => r.n, cells: (r) => [number(r.n), td(r.group), r.names || tr('Not named'), ages(r)] },
    note: tr('The map shows where people have looked as much as where the animals lived. Finds are those entered in the database, without footprints.'),
  },

  // ── Sky ──
  orbits: {
    group: 'sky', label: tr('Satellites'), icon: 'orbit', kind: 'live', src: 'celestrak', host: 'celestrak.org', hosts: ['sscweb.gsfc.nasa.gov', 'celestrak.org'],
    desc: tr('Satellites where they are right now: space stations, the brightest ones, navigation, weather, the ring far above the equator and the Starlink swarm.'),
    note: tr('Calculated in your browser from the published orbits with a simplified model, good to some tens of kilometres. Satellites near the poles fall outside this map.'),
    // the first choice of the map: the International Space Station alone, with NASA's own positions
    iss: {
      src: 'ssc', host: 'sscweb.gsfc.nasa.gov',
      how: 1, desc: tr('Where the International Space Station is now and where it goes next. Choose a country to see when it passes over the capital.'),
      note: tr('Positions are predictions for each minute, good to a few kilometres; the station sometimes changes its orbit.'),
    },
    three: {
      scene: 'satellites',
      desc: tr('Satellites around the Earth at their true height, moving as they do now: from the space station just above the air to the ring far out over the equator.'),
      note: tr('Calculated in your browser from the published orbits with a simplified model, good to some tens of kilometres. Dots are far larger than the satellites.'),
    },
  },
  mercury: {
    group: 'sky', label: tr('Mercury'), icon: 'mercury', kind: 'three', src: 'messenger', also: [['gazetteer', tr('names')], ['planetfacts', tr('figures')]],
    desc: tr('Mercury, the closest planet to the Sun, with its craters, plains and long cliffs, mapped from orbit.'),
    note: tr('Heights and photograph from NASA’s MESSENGER, which orbited Mercury from 2011 to 2015. “Photo” is grey, as an eye would see the planet; “Rocks” shows colours strongly enhanced to tell kinds of rock apart. Height colours show height, with shading from a finer model.'),
  },
  venus: {
    group: 'sky', label: tr('Venus'), icon: 'venus', kind: 'three', src: 'magellan', also: [['gazetteer', tr('names')], ['planetfacts', tr('figures')]],
    desc: tr('The surface of Venus under its clouds: highlands, volcanoes and plains, measured by radar from orbit.'),
    note: tr('Heights and picture from the radar of NASA’s Magellan, which mapped Venus from 1990 to 1994: thick clouds hide the ground from cameras. In the “Radar” picture bright places are rough ground, not light-coloured ones. Where the radar did not see, the picture is a flat grey and the height a middle value.'),
  },
  moon: {
    group: 'sky', label: tr('The Moon'), icon: 'moon', kind: 'three', src: 'lola', also: [['gazetteer', tr('names')], ['planetfacts', tr('figures')]],
    desc: tr('The Moon with its mountains and craters, measured by laser from orbit. The face we see from Earth is the one shown first.'),
    note: tr('Heights and photograph from NASA’s Lunar Reconnaissance Orbiter; the picture is the colour map of NASA’s Scientific Visualization Studio, adjusted to look natural rather than to be measured. Height colours show height, with shading from a finer model.'),
  },
  mars: {
    group: 'sky', label: tr('Mars'), icon: 'mars', kind: 'three', src: 'mola', also: [['gazetteer', tr('names')], ['planetfacts', tr('figures')]],
    desc: tr('Mars with the largest volcanoes and canyons known, measured by laser from orbit.'),
    note: tr('Heights from NASA’s Mars Global Surveyor. The photograph is the mosaic of the Viking orbiters coloured by NASA Ames (USGS): its colours are enhanced, not exactly what an eye would see. Height colours show height, with shading from a finer model.'),
  },
  saturn: {
    group: 'sky', label: tr('Saturn'), icon: 'saturn', kind: 'three', src: 'saturnrings', also: [['saturnphoto', tr('colours')], ['saturnfacts', tr('sizes')], ['planetfacts', tr('figures')]],
    desc: tr('Saturn and its rings at their true proportions: the rings are countless separate pieces of ice and rock.'),
    note: tr('A drawing from measurements, not a photograph. The sizes are true, how dense the rings are was measured by the Cassini probe, and the colours are those of its picture of 2004 (the north half copied from the south); the swirls of the clouds are an illustration. The pieces circle as they do, the inner ones faster: one second here is six minutes at Saturn. They are far too many and too small to show one by one. Some rings are only about ten metres thick.'),
  },
  stars3d: {
    group: 'sky', label: tr('Stars near the Sun'), icon: 'stars', kind: 'three', src: 'hyg',
    desc: tr('The stars around us where they are in space, with the Sun in the middle. Turn the picture to see their depth.'),
    note: tr('Sizes show how much light a star really gives, colours its heat; neither is to scale. Many faint red stars nearby are missing from the catalogue. The circles lie in the plane of the Earth’s equator. Sunlight takes 8 minutes to reach the Earth and 4.2 years to reach the nearest star: if the Earth were 1 cm from the Sun, that star would be 2.7 km away. Zoom in, or choose “The Earth”, to go down to the Earth’s orbit.'),
  },
  observatories: {
    group: 'sky', label: tr('Observatories'), icon: 'telescope', kind: 'points', regions: true, src: 'wikidata',
    desc: tr('Astronomical observatories, coloured by how high they stand: thin dry air on high mountains gives the clearest view of the sky.'),
    classes: { key: (r) => (r.alt == null ? tr('Height not recorded') : r.alt >= 2000 ? tr('2,000 m or higher') : r.alt >= 500 ? tr('500 to 2,000 m') : tr('Below 500 m')), list: [[tr('Height not recorded'), '#74695a', 2.8], [tr('Below 500 m'), '#3497fe', 3.2], [tr('500 to 2,000 m'), '#a8cefb', 3.8], [tr('2,000 m or higher'), '#fcdf8f', 4.8]].map(([label, color, size]) => ({ label, color, size })) },
    title: (r) => r.name,
    rows: (r) => [r.alt != null ? tr('{alt} m above the sea', { alt: number(r.alt) }) : null, r.year ? tr('Founded {year}', { year: year(r.year) }) : null],
    note: tr('Observatories recorded in Wikidata, including old and closed ones and some small public ones.'),
  },
  launchsites: {
    group: 'sky', label: tr('Launch sites'), icon: 'rocket', kind: 'points', src: 'gcat', yearly: true,
    how: 1, desc: tr('Every place on Earth a rocket has been launched into orbit from, by the number of orbital launches. Move the slider, or press play, to follow them year by year since 1957.'),
    // r.now is what the site did in the year on the slider: [launches, failures, rockets]
    classes: {
      key: (r) => { const n = r.now ? r.now[0] : r.launches; return n >= 100 ? tr('100 or more') : n >= 10 ? tr('10 to 99') : tr('Fewer than 10 launches'); },
      list: [[tr('Fewer than 10 launches'), '#696868', 5.4], [tr('10 to 99'), '#f67619', 7.6], [tr('100 or more'), '#ffe3a9', 10.4]].map(([label, color, size]) => ({ label, color, size })),
    },
    title: (r) => r.name,
    rows: (r) => {
      const [n, failed, rockets] = r.now || [r.launches, r.failed, r.rockets];
      return [trn(n, '{n} orbital launch', '{n} orbital launches'), r.now ? null : r.first ? (r.first === r.last ? String(r.first) : tr('{first} to {last}', { first: r.first, last: r.last })) : null,
        failed ? tr('{failed} of them failed', { failed: number(failed) }) : null, rockets.length ? tr('Rockets: {list}', { list: rockets.map(([name, k]) => `${name} (${number(k)})`).join(', ') }) : null];
    },
    top: { title: tr('Busiest launch sites'), head: [tr('Launches'), tr('Site'), tr('Most used rocket')], by: (r) => (r.now ? r.now[0] : r.launches), cells: (r) => [number(r.now ? r.now[0] : r.launches), r.name, (r.now ? r.now[2] : r.rockets)[0]?.[0] || tr('Not recorded')] },
    note: tr('Launches that reached orbit or were meant to, failures included, from Jonathan McDowell’s catalogue (GCAT). Places used under different names over the years are counted together.'),
  },
  constellations: {
    group: 'sky', label: tr('Constellations'), icon: 'stars', kind: 'sky', src: 'celestial',
    desc: tr('From where on Earth each of the 88 constellations can be seen.'),
    note: tr('Calculated by WorldShift from the lines of each figure. Mountains, haze and the thick air near the horizon hide more than a flat horizon does.'),
  },

  // ── Tools ──
  truesize: { group: 'tools', label: tr('True size'), icon: 'ruler', kind: 'tool' },
  daynight: {
    group: 'sky', label: tr('Day and night'), icon: 'clockhalf', kind: 'tool',
    desc: tr('Where it is day and where it is night at any moment, with the three stages of twilight between them.'),
  },
  antipodes: {
    group: 'tools', label: tr('Antipodes'), icon: 'antipode', kind: 'tool',
    desc: tr('The exact opposite side of the world. Orange is the land you would reach by going straight through the Earth: point at a place to see what is on its other side.'),
  },
};
for (const [id, m] of Object.entries(MAPS)) m.id = id;
/** Whether a map is left out because the visitor hides non-commercial data. */
export const hiddenMap = (m) => hidingNC() && !!DB.sources[m.src]?.nc;
export const shownMaps = () => Object.values(MAPS).filter((m) => !hiddenMap(m));
export const mapsOf = (group) => shownMaps().filter((m) => m.group === group);

export const assetURL = (file) => `/assets/layers/${file}?v=${DB.extras.layers?.v || ''}`;
export const pictureURL = (raster, frame) => assetURL(`${raster}${frame ? `-${frame}` : ''}.webp`);
export const rasterOf = (m) => DB.extras.layers.rasters[m.raster || m.id];

const cache = {};
/** A layer file of this site: the only request the app makes after it starts. */
export function loadLayer(file) {
  return (cache[file] ||= fetch(assetURL(`${file}.json`))
    .then((r) => { if (!r.ok) throw new Error(`${file}: ${r.status}`); return r.json(); })
    .catch((e) => { delete cache[file]; throw e; }));
}
/** Puts the figures of each country on the pictures that have them (raster.tables says which). */
export function loadTables() {
  return loadLayer('country-tables').then((tables) => {
    for (const [name, countries] of Object.entries(tables)) if (DB.extras.layers.rasters[name]) DB.extras.layers.rasters[name].countries = countries;
  });
}
/** Rows of a point layer as objects. */
export const loadPoints = (file) => loadLayer(file).then(({ cols, rows, areas, countries, parts }) => {
  const out = rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));
  if (areas) out.areas = areas; // filled outlines drawn under the rest (lakes)
  if (countries) out.countries = countries; // figures worked out for each country
  if (parts) out.parts = parts; // the files that hold the single places of this layer
  return out;
});
