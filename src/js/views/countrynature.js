// The maps on a country page: earthquakes, volcanoes and hazards, climate zones, airports,
// power plants, and the layers of the map beside the guide. They use the same files
// and the same calculations as the card of the world map, so the numbers agree, and load only
// when their topic is on screen.
import { DB, mapData } from '../data.js';
import { h, clear, esc, whenVisible, segmented } from '../ui.js';
import { project } from '../map.js';
import { MAPS, loadPoints, loadLayer, pictureURL, rasterOf, dayText, loadTables } from '../maplayers.js';
import { worldStrips } from '../infographics.js';
import { bounds, pixelsInside } from '../engine/area.js';
import { number, compact } from '../format.js';
import { ringsOf, kmPerUnit } from './countrycard.js';
import { pointSummary, pictureSummary, nearby, outline, levelReader, zoneShares, percent } from './countrystats.js';
import { tr, td } from '../i18n.js';

const BLOOD = [['blood_o', tr('Group O')], ['blood_a', tr('Group A')], ['blood_b', tr('Group B')], ['blood_ab', tr('Group AB')], ['blood_neg', tr('Rh negative')]];
const HAZARDS = ['hazard_natural', 'hazard_quake', 'hazard_flood', 'hazard_cyclone', 'hazard_drought', 'low_land', 'low_elev'];
const RATIO = 1.7;

/** A frame of a given shape around the main part of a country, with `km` of room around it. */
function frameAround(id, km, ratio = RATIO) {
  const boxes = outline(id).map(bounds);
  if (!boxes.length) return null;
  const size = (b) => (b[2] - b[0]) * (b[3] - b[1]);
  // the main part: the largest piece and the pieces that lie close to it, one after another
  let best = boxes.reduce((a, b) => (size(b) > size(a) ? b : a));
  const gap = Math.max(best[2] - best[0], best[3] - best[1]) * 0.08;
  let rest = boxes.filter((b) => b !== best);
  for (let grew = true; grew;) {
    const close = rest.filter((b) => b[0] <= best[2] + gap && b[2] >= best[0] - gap && b[1] <= best[3] + gap && b[3] >= best[1] - gap);
    grew = close.length > 0;
    for (const b of close) best = [Math.min(best[0], b[0]), Math.min(best[1], b[1]), Math.max(best[2], b[2]), Math.max(best[3], b[3])];
    rest = rest.filter((b) => !close.includes(b));
  }
  const cx = (best[0] + best[2]) / 2, cy = (best[1] + best[3]) / 2;
  const reach = km / kmPerUnit(cy);
  let w = Math.max(best[2] - best[0] + 2 * reach, 70), hh = Math.max(best[3] - best[1] + 2 * reach, 40);
  if (w / hh < ratio) w = hh * ratio; else hh = w / ratio;
  return [cx - w / 2, cy - hh / 2, w * 1.04, hh * 1.04].map((v, i) => (i === 0 ? v - w * 0.02 : i === 1 ? v - hh * 0.02 : v));
}

/** A still map of the surroundings of a country; `under` goes below the borders, `over` above. */
function miniMap(id, frame, { label, under = '', over = '' }) {
  const md = mapData(), k = 1 / (md.res || 1);
  const all = Object.values(md.shapes).map((s) => s.d).join('') + md.background.map((b) => b.d).join('');
  const own = md.shapes[id]?.d || '';
  return h('div.cn-map', { html: `<svg viewBox="${frame.map((v) => v.toFixed(1)).join(' ')}" role="img" aria-label="${esc(label)}">`
    + `<path class="cn-land" transform="scale(${k})" d="${all}"/><path class="cn-own" transform="scale(${k})" d="${own}"/>${under}`
    + `<path class="cn-borders" transform="scale(${k})" d="${all}"/><path class="cn-edge" transform="scale(${k})" d="${own}"/>${over}</svg>` });
}

/** A source, with its licence where the licence asks to be named. */
const source = (key) => {
  const s = DB.sources[key];
  return [h('a', { href: `#/sources?s=${key}` }, s.name), /public domain|cc0/i.test(s.license) ? null : ` (${s.license})`];
};
const figures = (title, summary, link, text, listed = 3) => h('div.cn-figs',
  h('h3', title),
  h('dl', summary.rows.filter(Boolean).map(([k, v]) => h('div', h('dt', k), h('dd', v)))),
  listed && summary.list?.length ? h('ul', summary.list.slice(0, listed).map((t) => h('li', t))) : null,
  h('p.cn-note', summary.note),
  h('a.cn-more', { href: link }, text));

/** Loads when the block comes into view; shows a message if it cannot. */
function lazy(cls, load) {
  const el = h(`div.${cls}`, h('p.muted', tr('Loading the map…')));
  whenVisible(el, () => load().then((nodes) => { clear(el); el.append(...[].concat(nodes).filter(Boolean)); })
    .catch((e) => { console.warn(e); clear(el); el.append(h('p.muted', tr('This map could not be loaded. Check the connection and open the page again.'))); }));
  return el;
}

/** Earthquakes and volcanoes around a country. */
function quakesAndVolcanoes(id) {
  const frame = frameAround(id, 200);
  if (!frame) return null;
  const md = mapData();
  const place = (rows) => rows.map((r) => { [r.x, r.y] = project(r.lon, r.lat, md.width, md.height); return r; });
  return lazy('cn', () => Promise.all([loadPoints('earthquakes'), loadPoints('eruptions'), loadLayer('plates')]).then(([q, v, plates]) => {
    const quakes = place(q), volcanoes = place(v);
    const classes = MAPS.earthquakes.classes;
    const color = Object.fromEntries(classes.list.map((c) => [c.label, c]));
    const dots = nearby(quakes, id, 200).sort((a, b) => a.mag - b.mag).map((r) => {
      const c = color[classes.key(r)];
      return `<path class="cn-dot" d="M${r.x.toFixed(1)} ${r.y.toFixed(1)}h0" style="stroke:${c.color};stroke-width:${c.size * 1.5}px"><title>${esc(`${r.mag.toFixed(1)}, ${r.year}: ${r.place}`)}</title></path>`;
    }).join('');
    const s = frame[2] * 0.012;
    const peaks = nearby(volcanoes, id, 100).map((r) => `<path class="cn-volcano" d="M${(r.x - s).toFixed(1)} ${(r.y + s * 0.8).toFixed(1)}L${r.x.toFixed(1)} ${(r.y - s).toFixed(1)}L${(r.x + s).toFixed(1)} ${(r.y + s * 0.8).toFixed(1)}Z"><title>${esc(r.name)}</title></path>`).join('');
    let lines = '';
    for (const l of plates) {
      l.forEach(([lon, lat], i) => {
        const [x, y] = project(lon, lat, md.width, md.height);
        lines += `${i === 0 || Math.abs(lon - l[i - 1][0]) > 180 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
      });
    }
    return [
      miniMap(id, frame, { label: tr('Earthquakes, volcanoes and plate boundaries around {name}', { name: DB.byId[id].name }), under: `<path class="cn-plates" d="${lines}"/>`, over: dots + peaks }),
      h('p.cn-key', classes.list.map((c) => h('span', h('i.cn-q', { style: { background: c.color } }), c.label)), h('span', h('i.cn-v'), tr('Volcano')), h('span', h('i.cn-p'), tr('Plate boundary'))),
      h('div.cn-cols',
        figures(tr('Strong earthquakes since 1950'), pointSummary('earthquakes', quakes, id), `#/map/earthquakes?country=${id}`, tr('See on the world map')),
        figures(tr('Volcanoes'), pointSummary('eruptions', volcanoes, id), `#/map/eruptions?country=${id}`, tr('See on the world map'))),
      h('p.cn-src', tr('Sources: '), source('usgs'), ', ', source('ncei'), ', ', source('plates'), '.'),
    ];
  }));
}

// ── The figures of other maps ─────────────────────────────────────────────
// each map's own card for the country, from figures already worked out for every country

/** A map's card as a block of figures; nothing where the map has no figure for the country. */
function ofMap(id, mapId, heading, summary, { listed = 0 } = {}) {
  return summary?.rows?.length ? figures(heading, summary, `#/map/${mapId}?country=${id}`, tr('See on the world map'), listed) : null;
}
const picture = (id, mapId, raster, extra = {}) => pictureSummary({ ...MAPS[mapId], ...extra }, rasterOf({ raster }), id);

/** How much of the country a higher sea would cover. */
function seaSummary(id) {
  const R = rasterOf(MAPS.sealevel);
  const shares = R.countries?.[id];
  if (!shares) return null;
  const at = (v) => shares[R.levels.indexOf(v)];
  const say = (v) => (v >= 99.5 ? tr('all of it') : v && v < 0.1 ? tr('under 0.1%') : `${number(v, v < 10 ? 1 : 0)}%`);
  return at(66) >= 0.1 ? { rows: [[tr('Land under water with the sea 1 m higher'), say(at(1))], [tr('5 m higher'), say(at(5))], [tr('With all ice melted (66 m)'), say(at(66))]],
    note: tr('On a grid of about 900 m, without dikes or sea walls.') } : null;
}

/** Nature, farming and water of a country, from the maps made of large published files. */
function landUse(id) {
  return lazy('cn.cn-land-use', () => Promise.all([loadPoints('ecoregions'), loadPoints('mining'), loadTables()]).then(([regions, mines]) => {
    for (const r of regions) r.k = MAPS.ecoregions.classes.key(r);
    const blocks = [
      ofMap(id, 'ecoregions', tr('Natural biomes'), regions.countries?.[id] ? pointSummary('ecoregions', regions, id) : null, { listed: 3 }),
      ofMap(id, 'landcover', tr('What covers the ground'), picture(id, 'landcover', 'landcover')),
      ofMap(id, 'crops', tr('Crops'), picture(id, 'crops', 'crops')),
      ofMap(id, 'forestloss', tr('Forest loss'), picture(id, 'forestloss', 'forestloss')),
      ofMap(id, 'waterstress', tr('Water stress'), picture(id, 'waterstress', 'waterstress')),
      ofMap(id, 'sealevel', tr('If the sea rose'), seaSummary(id)),
      ofMap(id, 'mining', tr('Mining'), pointSummary('mining', mines, id)),
    ].filter(Boolean);
    if (!blocks.length) return [h('p.muted', tr('These maps have no figures for this country.'))];
    return [h('h3', tr('Nature, farming and water')), h('div.cn-cols', blocks),
      h('p.cn-src', tr('Sources: '), ['resolve', 'landcover', 'cropgrids', 'hansen', 'aqueduct', 'etopo', 'mining'].flatMap((k, i) => [i ? ', ' : '', ...source(k)]), '.')];
  }));
}

/** Sunlight and wind, for the page's section on electricity. */
export function sunAndWind(id) {
  return lazy('cn.cn-energy', () => loadTables().then(() => {
    const blocks = [ofMap(id, 'solar', tr('Sunlight'), picture(id, 'solar', 'solar')), ofMap(id, 'windpower', tr('Wind'), picture(id, 'windpower', 'windpower'))].filter(Boolean);
    return blocks.length ? [h('div.cn-cols', blocks), h('p.cn-src', tr('Sources: '), source('solaratlas'), ', ', source('windatlas'), '.')] : [h('p.muted', tr('The solar and wind atlases have no figures for this country.'))];
  }));
}

/** The shares of the land within reach of a hospital, with the one on foot beside them. */
function reachSummary(id) {
  const summary = picture(id, 'healthreach', 'healthdrive');
  const walk = rasterOf({ raster: 'healthwalk' }).countries?.[id];
  if (!summary?.rows || !walk) return summary;
  return { ...summary, rows: [...summary.rows, [tr('Within 1 hour on foot only'), `${number(walk[0], walk[0] < 10 ? 1 : 0)}%`]] };
}

/** COVID-19, malaria, blood types, hospitals and the way to them, for the page's section on health. */
export function healthFigures(id) {
  return lazy('cn.cn-health', () => Promise.all([loadLayer('covid'), loadPoints('hospitals'), loadTables()]).then(([d, gathered]) => {
    const hospitals = gathered.countries?.[id] ? pointSummary('hospitals', gathered, id) : null;
    const c = d.countries[id];
    const end = d.weeks.length - 1;
    const per = (v) => (c.pop ? tr(' ({pop} per 100,000)', { pop: number(Math.round((v / c.pop) * 100000)) }) : '');
    const covid = c ? { rows: [[tr('Confirmed cases'), `${compact(c.c[end], 3)}${per(c.c[end])}`], [tr('Reported deaths'), `${compact(c.d[end], 3)}${per(c.d[end])}`],
      c.v?.[end] != null ? [tr('At least one vaccine dose'), `${number(c.v[end], 1)}%`] : null],
      note: tr('From January 2020 to {end} (Johns Hopkins University; Our World in Data).', { end: dayText(d.weeks[end]) }) } : null;
    const s = DB.standards[id];
    const from = s?.bloodSource;
    const blood = from ? { rows: [[tr('Most common type'), s.blood], ...BLOOD.map(([key, label]) => { const v = DB.values[key]?.[id]?.[0]; return v == null ? null : [label, `${number(v, v < 10 ? 1 : 0)}%`]; }).filter(Boolean)],
      note: [h('a', { href: from.url, target: '_blank', rel: 'noopener' }, from.name === 'Published study' ? tr('Published study') : from.name), ` (${from.year})`, from.place ? `, ${tr('measured in {place}', { place: from.place })}` : '', '.'] } : null;
    const blocks = [ofMap(id, 'covid', 'COVID-19', covid), ofMap(id, 'malaria', tr('Malaria'), picture(id, 'malaria', 'malaria')), ofMap(id, 'bloodtypes', tr('Blood types'), blood), ofMap(id, 'hospitals', tr('Hospitals'), hospitals), ofMap(id, 'healthreach', tr('Reaching a hospital'), reachSummary(id))].filter(Boolean);
    return blocks.length ? [h('div.cn-cols', blocks), h('p.cn-src', tr('Sources: '), source('jhucovid'), ', ', source('owidvax'), ', ', source('malaria'), ', ', source('bloodgroups'), ', ', source('osmhospitals'), ', ', source('healthaccess'), '.')] : [h('p.muted', tr('No health figures for this country.'))];
  }));
}

/** The "Land and nature" blocks of a country page. */
export function landNature(id) {
  const strips = worldStrips(id, HAZARDS);
  return [
    landUse(id),
    quakesAndVolcanoes(id),
    strips ? h('div.cn-hazards',
      h('h3', tr('Hazards and low land')),
      h('p.cn-note', tr('Exposure runs from 0 to 10 in the INFORM Risk Index; higher means more people and places exposed.')),
      strips,
      h('a.cn-more', { href: `#/map/hazard_natural?country=${id}` }, tr('See on the world map'))) : null,
  ];
}

/** The climate zones inside a country, as a map and as shares of its area. */
export function climateZones(id) {
  const frame = ringsOf(id).length ? frameAround(id, 40) : null;
  if (!frame) return null;
  const md = mapData(), raster = rasterOf(MAPS.climate);
  const url = pictureURL('koppen');
  return lazy('cn.cn-climate', () => new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error(url));
    img.src = url;
  }).then((img) => {
    const canvas = document.createElement('canvas');
    canvas.width = raster.w;
    canvas.height = raster.h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const { zones, small, enough } = zoneShares(MAPS.climate, raster, id, (pixels) => levelReader(raster).read(ctx, pixels));
    if (!enough) return h('p.muted', tr('This country is too small for the climate zone map.'));
    const clip = `cz-${id}`;
    const k = 1 / (md.res || 1);
    return [
      h('h3', tr('Climate zones across the country')),
      h('div.cn-cols',
        miniMap(id, frame, { label: tr('Climate zones of {name}', { name: DB.byId[id].name }), under: `<clipPath id="${clip}"><path transform="scale(${k})" d="${md.shapes[id].d}"/></clipPath><image href="${url}" x="0" y="0" width="${md.width}" height="${md.height}" preserveAspectRatio="none" clip-path="url(#${clip})"/>` }),
        h('ul.cn-zones', zones.slice(0, 8).map(([code, share, color]) => h('li', h('i', { style: { background: color } }), h('span', DB.extras.koppen[code] || code, h('span.muted', ` ${code}`)), h('b', percent(share)))),
          zones.length > 8 ? h('li.muted', tr('{zones} smaller zones not listed', { zones: number(zones.length - 8) })) : null)),
      h('p.cn-src', `${tr('Shares calculated by WorldShift from the climate zones of 1991 to 2020, weighting each part by its true area.')}${small ? tr(' This country covers few cells of the map, so read them as rough.') : ''}${tr(' Source: ')}`, source('koppen'), '.'),
      h('a.cn-more', { href: `#/map/climate?country=${id}` }, tr('See on the world map')),
    ];
  }));
}

// ── Points of one map inside a country ────────────────────────────────────

const place = (rows) => {
  const md = mapData();
  for (const r of rows) [r.x, r.y] = project(r.lon, r.lat, md.width, md.height);
  return rows;
};

/** A map of the points of /maps/<mapId> in a country, beside the figures of its card. */
function pointsOf(id, mapId, { heading, classes, pick, label, empty }) {
  const frame = frameAround(id, 30);
  if (!frame) return null;
  return lazy('cn', () => loadPoints(mapId).then((all) => {
    const rows = place(all);
    const own = pick(rows);
    if (!own.length) return [h('h3', heading), h('p.cn-note', empty)];
    for (const r of own) { r.k = classes.key(r); r.size = classes.size ? classes.size(r) : classes.list.find((c) => c.label === r.k).size; }
    const color = Object.fromEntries(classes.list.map((c) => [c.label, c.color]));
    const dots = [...own].sort((a, b) => a.size - b.size).map((r) => `<path class="cn-dot" d="M${r.x.toFixed(1)} ${r.y.toFixed(1)}h0" style="stroke:${color[r.k]};stroke-width:${r.size * 1.5}px"><title>${esc(label(r))}</title></path>`).join('');
    const shown = classes.list.filter((c) => own.some((r) => r.k === c.label));
    return [
      h('div.cn-cols',
        h('div',
          miniMap(id, frame, { label: tr('{heading} of {name}', { heading, name: DB.byId[id].name }), over: dots }),
          h('p.cn-key', shown.map((c) => h('span', h('i.cn-q', { style: { background: c.color } }), c.label)))),
        figures(heading, pointSummary(mapId, rows, id), `#/map/${mapId}?country=${id}`, tr('See on the world map'), 0)),
      h('p.cn-src', tr('Source: '), source(MAPS[mapId].src), '.'),
    ];
  }));
}

export const airportsMap = (id) => pointsOf(id, 'airports', {
  heading: tr('Airports'), classes: MAPS.airports.views.size.classes,
  pick: (rows) => rows.filter((r) => r.country === id), label: (r) => `${r.name} (${r.iata})`,
  empty: tr('No airport with scheduled flights is listed for this country.'),
});

export const powerMap = (id) => pointsOf(id, 'power', {
  heading: tr('Large power plants'), classes: MAPS.power.classes,
  pick: (rows) => rows.filter((r) => r.country === id && r.state === 'Operating'), label: (r) => `${r.name}: ${td(r.fuel)}, ${number(r.mw)} MW`,
  empty: tr('No power plant of 100 MW or more is listed for this country.'),
});

// ── Layers of the map beside the guide ────────────────────────────────────

const LAYERS = {
  climate: { label: tr('Climate'), map: 'climate', raster: 'koppen', caption: tr('Climate zones, 1991 to 2020') },
  lights: { label: tr('Lights'), map: 'nightlights', raster: 'nightlights', caption: tr('Lights seen from space at night, 2016') },
  density: { label: tr('People'), map: 'popdensity', raster: 'popdensity', caption: tr('People per km², 2020: the brighter, the more crowded') },
};

/** The country's shape, with a switch to see its climate, night lights or population on it. */
export function countryLayers(id, shape) {
  if (!shape) return null;
  const md = mapData(), rasters = DB.extras.layers.rasters;
  // countries of a handful of picture cells would only show blocks
  if (!md.shapes[id] || pixelsInside(ringsOf(id), md.width, md.height, rasters.koppen.w, rasters.koppen.h).length < 40) return shape;
  const stage = h('div.ib-stage', shape);
  const caption = h('p.ib-caption', { hidden: true });
  function show(key) {
    const layer = LAYERS[key];
    if (!layer) {
      clear(stage);
      stage.append(shape);
      stage.style.height = '';
      caption.hidden = true;
      return;
    }
    // the picture takes the place of the shape, at the same size
    const box = stage.getBoundingClientRect();
    if (!stage.style.height) stage.style.height = `${Math.round(box.height)}px`;
    const frame = frameAround(id, 5, (box.width || 260) / (parseFloat(stage.style.height) || 260));
    const k = 1 / (md.res || 1), clip = `ib-clip-${key}-${id}`;
    clear(stage);
    stage.append(miniMap(id, frame, { label: `${layer.caption}: ${DB.byId[id].name}`, under: `<clipPath id="${clip}"><path transform="scale(${k})" d="${md.shapes[id].d}"/></clipPath><image href="${pictureURL(layer.raster)}" x="0" y="0" width="${md.width}" height="${md.height}" preserveAspectRatio="none" clip-path="url(#${clip})"/>` }));
    stage.firstChild.classList.add(`ib-${key}`);
    clear(caption);
    caption.append(`${layer.caption}. `, h('a', { href: `#/map/${layer.map}?country=${id}` }, tr('See on the world map')));
    caption.hidden = false;
  }
  const choose = segmented([['shape', tr('Terrain')], ...Object.entries(LAYERS).map(([k, l]) => [k, l.label])], 'shape', show, tr('Map layer'));
  choose.classList.add('ib-switch');
  return h('div.ib-layers', stage, choose, caption);
}
