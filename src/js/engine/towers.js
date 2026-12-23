// The outlines of tall buildings, in metres and to scale. The best known are drawn one by one (simplified, from the front); those
// whose parts are mapped in OpenStreetMap get their real silhouette (data/processed/layers/towershapes.json); the others one of a few common shapes,
// always the same for the same building, at its real width where that is known.

import { tr } from '../i18n.js';

/** A side of a building: [how far from its middle, at what height], from the ground up. */
const both = (...p) => [p, p];
const steps = (...p) => { const out = []; p.forEach(([w, to], i) => { out.push([w, i ? p[i - 1][1] : 0], [w, to]); }); return out; };

// name in the data: { h: height, year, sides: [left, right], also: more shapes ({ d } filled, { hole }, { line }) }
const DRAWN = {
  'Burj Khalifa': { h: 828, year: 2010, city: 'Dubai', sides: [steps([56, 85], [49, 165], [43, 245], [36, 325], [29, 405], [22, 475], [16, 540], [10, 600], [5, 690], [2, 770], [0.8, 828]), steps([56, 55], [49, 125], [43, 205], [36, 285], [29, 365], [22, 440], [16, 510], [10, 585], [5, 690], [2, 770], [0.8, 828])] }, // i18n-ignore
  'Merdeka 118': { h: 679, year: 2023, city: 'Kuala Lumpur', sides: [[[40, 0], [34, 170], [36, 300], [25, 480], [6, 520], [1, 679]], [[36, 0], [39, 150], [31, 330], [28, 450], [8, 510], [1, 679]]], also: [{ line: 'M-40 0L-6 300L-25 480M36 0L4 200L-6 300L28 450' }] }, // i18n-ignore
  'Shanghai Tower': { h: 632, year: 2015, city: 'Shanghai', sides: [[[44, 0], [41, 120], [37, 280], [31, 440], [26, 570], [23, 632]], [[44, 0], [40, 120], [35, 280], [29, 440], [24, 560], [20, 596]]], also: [{ line: 'M8 0C-4 160 26 330 6 480S-14 600 -10 622' }] }, // i18n-ignore
  'Makkah Clock Royal Tower Hotel': { h: 601, year: 2012, city: 'Mecca', sides: both(...steps([62, 60], [40, 210], [30, 385], [27, 450]), [20, 470], [13, 520], [5, 550], [2, 575], [1, 601]), also: [{ hole: 'M-21 417a21 21 0 1 0 42 0a21 21 0 1 0-42 0', soft: true }, { line: 'M0 417V433M0 417L10 411' }] }, // i18n-ignore
  'Ping An Finance Centre': { h: 599, year: 2017, city: 'Shenzhen', sides: both([36, 0], [31, 60], [30, 380], [25, 490], [13, 555], [3, 580], [1, 599]), also: [{ line: 'M-20 30L-17 490L0 575L17 490L20 30' }] }, // i18n-ignore
  'Lotte World Tower': { h: 556, year: 2017, city: 'Seoul', sides: both([37, 0], [36, 150], [32, 300], [25, 440], [17, 530], [13, 556]), also: [{ hole: 'M-2 556L-1.5 440H1.5L2 556Z' }] }, // i18n-ignore
  'One World Trade Center': { h: 546, year: 2014, city: 'New York', sides: both(...steps([31, 57]), [31, 57], [22, 415], [22, 417], [7, 417], [7, 425], [2, 426], [1, 546]), also: [{ line: 'M-31 57L0 415L31 57M-22 415L0 57L22 415' }] }, // i18n-ignore
  'CTF Finance Centre': { h: 530, year: 2016, city: 'Guangzhou', sides: both(...steps([34, 40], [30, 300], [26, 400], [21, 475], [16, 530])) }, // i18n-ignore
  'Tianjin Chow Tai Fook Binhai Center': { h: 530, year: 2019, city: 'Tianjin', sides: both([33, 0], [33, 120], [27, 300], [20, 440], [15, 530]), also: [{ line: 'M-20 0C-14 200 -20 380 -6 530M20 0C14 200 20 380 6 530' }] }, // i18n-ignore
  'China Zun': { h: 528, year: 2018, city: 'Beijing', sides: both([39, 0], [33, 130], [28, 300], [27, 385], [30, 470], [35, 528]) }, // i18n-ignore
  'Taipei 101': { h: 508, year: 2004, city: 'Taipei', sides: both([31, 0], [23, 112], ...Array.from({ length: 8 }, (_, i) => [[22, 113 + i * 33.6], [28, 146 + i * 33.6]]).flat(), [16, 382], [16, 408], [9, 409], [9, 438], [3, 448], [1, 508]) }, // i18n-ignore
  'Shanghai World Financial Center': { h: 494, year: 2008, city: 'Shanghai', sides: both([33, 0], [30, 160], [24, 390], [22, 494]), also: [{ hole: 'M-13 480H13L9 440H-9Z' }] }, // i18n-ignore
  'International Commerce Centre': { h: 484, year: 2010, city: 'Hong Kong', sides: both([41, 0], [34, 28], [33, 300], [30, 470], [29, 484]) }, // i18n-ignore
  'Central Park Tower': { h: 472, year: 2020, city: 'New York', sides: [steps([22, 88], [30, 200], [16, 330], [13, 420], [11, 472]), steps([22, 230], [17, 340], [13, 430], [11, 472])] }, // i18n-ignore
  'Lakhta Centre': { h: 462, year: 2019, city: 'Saint Petersburg', sides: both([28, 0], [30, 70], [27, 180], [19, 300], [9, 395], [1, 462]), also: [{ line: 'M-14 0C18 150 -14 290 0 440M14 0C-18 150 14 290 0 440' }] }, // i18n-ignore
  'Landmark 81': { h: 462, year: 2018, city: 'Ho Chi Minh City', sides: [steps([34, 95], [28, 180], [22, 260], [16, 330], [10, 390], [4, 415], [1, 462]), steps([34, 130], [28, 215], [22, 300], [16, 360], [10, 400], [4, 415], [1, 462])] }, // i18n-ignore
  'Empire State Building': { h: 443, year: 1931, city: 'New York', sides: both(...steps([62, 24], [48, 78], [36, 100], [29, 300], [24, 320], [9, 365]), [5, 381], [1.4, 382], [0.7, 443]) }, // i18n-ignore
  'Petronas Towers': { h: 452, year: 1998, city: 'Kuala Lumpur', twin: 48, sides: both(...steps([23, 245], [21, 290], [17, 330], [13, 362], [8, 380]), [4, 392], [1.4, 405], [0.8, 452]), also: [{ d: 'M-26 170H26V178H-26ZM-27 112L-3 170H3L27 112V103L0 164L-27 103Z' }] }, // i18n-ignore
  'Zifeng Tower': { h: 450, year: 2010, city: 'Nanjing', sides: [[[31, 0], [30, 230], [25, 232], [24, 316], [17, 318], [16, 366], [5, 381], [1, 450]], [[31, 0], [31, 200], [22, 215], [20, 366], [5, 381], [1, 450]]] }, // i18n-ignore
  'Kingkey 100': { h: 442, year: 2011, city: 'Shenzhen', sides: both([24, 0], [26, 120], [24, 280], [18, 390], [9, 430], [0.5, 442]) }, // i18n-ignore
  'Willis Tower': { h: 442, year: 1974, city: 'Chicago', sides: [steps([34, 205], [34, 270], [11, 442]), steps([34, 205], [11, 368], [11, 442])], also: [{ line: 'M-11 0V442M11 0V442' }, { d: 'M-8 442H-6V527H-8ZM6 442H8V524H6Z', faint: true }] }, // i18n-ignore
  'Guangzhou International Finance Center': { h: 440, year: 2010, city: 'Guangzhou', sides: both([29, 0], [32, 140], [30, 270], [23, 440]), also: [{ line: 'M-29 0L32 140L-30 280L23 440M29 0L-32 140L30 280L-23 440' }] }, // i18n-ignore
  'One Vanderbilt': { h: 427, year: 2020, city: 'New York', sides: [[[31, 0], [29, 90], [25, 91], [22, 220], [17, 221], [14, 330], [8, 395], [1.5, 396], [0.8, 427]], [[31, 0], [28, 140], [23, 141], [20, 280], [14, 281], [11, 370], [5, 390], [1.5, 396], [0.8, 427]]] }, // i18n-ignore
  '432 Park Avenue': { h: 426, year: 2015, city: 'New York', sides: both([14.3, 0], [14.3, 426]) }, // i18n-ignore
  'Jin Mao Tower': { h: 421, year: 1999, city: 'Shanghai', sides: both([32, 0], [28, 5], [27, 105], [29, 110], [26, 112], [25, 190], [27, 195], [23, 197], [22, 255], [24, 260], [20, 262], [19, 300], [21, 305], [16, 307], [15, 335], [17, 340], [11, 342], [10, 360], [5, 378], [1.5, 385], [0.8, 421]) }, // i18n-ignore
  'Two International Finance Centre': { h: 412, year: 2003, city: 'Hong Kong', sides: both([28, 0], [27, 220], [25, 330], [21, 385], [14, 412]), also: [{ hole: 'M-9 412L-8 396H-5L-5 412ZM5 412L5 396H8L9 412Z' }] }, // i18n-ignore
  'Bank of China Tower': { h: 367, year: 1990, city: 'Hong Kong', sides: [[[26, 0], [26, 205], [0.5, 305]], [[26, 0], [26, 305], [13, 315], [0.5, 305]]], also: [{ line: 'M-26 0L26 52L-26 104L26 156L-26 205M26 0L-26 52L26 104L-26 156L26 208M0 305L26 208V305' }, { d: 'M7 310H8.4V367H7ZM16 310H17.4V367H16Z' }] }, // i18n-ignore
  'Jumeirah Burj Al Arab': { h: 321, year: 1999, city: 'Dubai', sides: [[[28, 0], [28, 250], [27, 285], [26, 321]], [[50, 0], [47, 60], [36, 140], [16, 210], [-8, 255], [-22, 285], [-25, 321]]], also: [{ line: 'M-28 28H49M-28 95H43M-28 160H31' }] }, // i18n-ignore
  'Chrysler Building': { h: 319, year: 1930, city: 'New York', sides: both(...steps([31, 50], [25, 70], [22, 105], [16, 205]), [16, 206], [15, 225], [12, 245], [8, 262], [4, 275], [1.5, 284], [0.4, 319]), also: [{ line: 'M-13 215Q0 250 13 215M-10 232Q0 262 10 232M-6 248Q0 270 6 248' }] }, // i18n-ignore
  'The Shard': { h: 310, year: 2012, city: 'London', sides: [[[34, 0], [3, 300], [2, 310]], [[34, 0], [4, 292], [0, 304]]], also: [{ line: 'M-10 0L-1 300M14 0L1 296' }] }, // i18n-ignore
};
/** The names in the data that stand for the same buildings. */
const SAME = { 'Abraj Al Bait': 'Makkah Clock Royal Tower Hotel', 'Clock Towers': 'Makkah Clock Royal Tower Hotel' }; // i18n-ignore

/** Old friends to measure the others by. */
export const MARKS = [
  { name: tr('Eiffel Tower'), h: 330, year: 1889, country: 'FR', city: 'Paris', sides: [[[62, 0], [47, 40], [36, 57], [36, 62], [24, 100], [17, 116], [17, 121], [9, 180], [5, 240], [4, 276], [5, 278], [4, 292], [1, 300], [0.6, 330]], null], also: [{ hole: 'M-38 0C-34 30 -18 47 0 47S34 30 38 0ZM-26 64L-13 113H13L26 64ZM-10 124L0 210L10 124Z' }] }, // i18n-ignore
  { name: tr('Great Pyramid of Giza'), h: 139, year: -2560, country: 'EG', city: 'Giza', sides: [[[115, 0], [4, 136], [3, 139]], null], also: [{ line: 'M-95 24H95M-75 48H75M-55 72H55M-35 96H35' }] }, // i18n-ignore
  { name: tr('Statue of Liberty'), h: 93, year: 1886, country: 'US', city: 'New York', sides: [[[20, 0], [19, 18], [10, 20], [8, 46], [6, 48], [6.5, 62], [5, 74], [3, 77], [2.4, 84], [0.5, 87]], [[20, 0], [19, 18], [10, 20], [8, 46], [6, 48], [6, 62], [5, 74], [6.5, 84], [6, 90], [6.8, 93], [5, 93], [4.4, 84], [2.6, 77], [2.4, 84], [0.5, 87]]] }, // i18n-ignore
];

const xy = (side, s) => side.map(([w, y]) => `${(w * s).toFixed(1)} ${(-y).toFixed(1)}`);
/** The shape of a building as SVG paths around the middle of its foot, y going up as negative numbers. */
function paths(b) {
  const [l, r] = [b.sides[0], b.sides[1] || b.sides[0]], body = (at) => `M${[...xy(l, -1), ...xy(r, 1).reverse()].map((p) => { const [x, y] = p.split(' ').map(Number); return `${(x + at).toFixed(1)} ${y}`; }).join('L')}Z`;
  return {
    body: b.twin ? body(-b.twin) + body(b.twin) : body(0),
    more: (b.also || []).map((a) => ({ kind: a.hole ? 'hole' : a.line ? 'line' : 'part', soft: a.soft, faint: a.faint, d: a.hole || a.line || a.d })),
    half: Math.max(...l.map((p) => p[0]), ...r.map((p) => p[0])) + (b.twin || 0),
  };
}

/** A shape for a building nobody drew here: one of seven, chosen by its name. */
function common(name, height, half) {
  let k = 7;
  for (const c of name) k = (k * 31 + c.charCodeAt(0)) >>> 0;
  const w = half || Math.max(11, Math.min(30, 9 + height * 0.045)) * (0.85 + ((k >> 8) % 30) / 100), H = height;
  const shapes = [
    () => both([w, 0], [w, H]),
    () => both(...steps([w * (half ? 1 : 1.25), H * 0.1], [w * (half ? 0.96 : 1), H * 0.72], [w * 0.8, H * 0.9], [w * 0.55, H])),
    () => both([w * 1.1, 0], [w * 0.95, H * 0.6], [w * 0.6, H]),
    () => both([w, 0], [w, H * 0.8], [w * 0.7, H * 0.88], [w * 0.12, H * 0.9], [w * 0.05, H]),
    () => [[[w, 0], [w, H]], [[w, 0], [w, H * 0.88]]],
    () => both([w * 0.95, 0], [w * 1.05, H * 0.4], [w * 0.85, H * 0.85], [w * 0.5, H * 0.97], [w * 0.2, H]),
    () => [steps([w, H * 0.6], [w * 0.75, H * 0.8], [w * 0.5, H]), steps([w, H * 0.75], [w * 0.7, H])],
  ];
  return { sides: shapes[half > H * 0.16 ? 0 : k % shapes.length]() }; // a broad one has no spire
}

/** Whether a building has an outline of its own here. */
export const isDrawn = (name) => Object.hasOwn(DRAWN, name);
/** The height, year and shape of a building of the data ({ name, height, year, country }); a mark is given as it is. */
export function tower(b, shape = null) {
  const own = b.sides ? b : Object.hasOwn(DRAWN, b.name) && Math.abs(DRAWN[b.name].h - b.height) < 60 ? DRAWN[b.name] : null; // not another of the same name
  const height = own ? own.h : b.height;
  const found = !own && shape?.[1] ? { body: shape[1], more: [], half: Math.max(...[...shape[1].matchAll(/[MH](-?[\d.]+)/g)].map((m) => Math.abs(m[1]))) } : null;
  return { name: b.name, country: b.country, city: own?.city || '', height, year: own?.year ?? b.year, drawn: !!own, lon: b.lon, lat: b.lat, ...(found || paths(own || common(b.name || `${b.lon}`, height, shape ? shape[0] / 2 : 0))) };
}
/**
 * The buildings to compare: finished ones only (those with a year or a photograph, or that OpenStreetMap has standing there), each once, the tallest first.
 * `shapes`: their measured outlines, by "lon lat height" (scripts/data/towershapes.mjs): [width, outline in metres | 0 when only the ground is known].
 */
export function lineUp(rows, shapes = {}) {
  const of = (r) => shapes[`${r.lon} ${r.lat} ${r.height}`];
  const got = new Set();
  return rows.filter((r) => (r.year || r.photo || isDrawn(r.name) || (of(r) && of(r)[1] !== 0)) && !SAME[r.name]).sort((a, b) => b.height - a.height).filter((r) => { const k = `${r.lon} ${r.lat} ${r.name}`; if (got.has(k)) return false; got.add(k); return true; }).map((r) => tower(r, of(r))).sort((a, b) => b.height - a.height);
}
