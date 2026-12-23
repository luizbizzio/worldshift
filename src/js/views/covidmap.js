// The COVID-19 map (/map/covid): the pandemic from January 2020 to March 2023, week by week, as
// confirmed cases, deaths and people vaccinated (scripts/data/covid.mjs). Its first look spreads
// dots over the states, provinces and countries as cases appear; ?look=colours colours countries.
// Vaccinated also shows the vaccines: where each was developed, when it was first authorised and
// when it reached each country (?vax=began, or the name of a vaccine).
import { DB, mapData } from '../data.js';
import { h, clear, icon, flag, segmented, esc, yearOut } from '../ui.js';
import { createMap, project } from '../map.js';
import { setQuery } from '../router.js';
import { loadLayer, loadPoints, dayText } from '../maplayers.js';
import { countryFocus } from './countrycard.js';
import { metaLine, layerTip } from './layermap.js';
import { number, compact, dateLang } from '../format.js';
import { tr } from '../i18n.js';

// the developers and cities of the vaccines come in English with the data: what is not a brand or a place name is translated here
const DEVELOPERS = {
  'Beijing Institute of Biological Products (Sinopharm)': tr('Beijing Institute of Biological Products (Sinopharm)'),
  'Moderna, with the U.S. National Institutes of Health': tr('Moderna, with the U.S. National Institutes of Health'),
  'BioNTech, with Pfizer': tr('BioNTech, with Pfizer'),
  'University of Oxford, with AstraZeneca': tr('University of Oxford, with AstraZeneca'),
  'Bharat Biotech, with the Indian Council of Medical Research': tr('Bharat Biotech, with the Indian Council of Medical Research'),
  'Chumakov Centre of the Russian Academy of Sciences': tr('Chumakov Centre of the Russian Academy of Sciences'),
  'Wuhan Institute of Biological Products (Sinopharm)': tr('Wuhan Institute of Biological Products (Sinopharm)'),
  'Anhui Zhifei Longcom, with the Chinese Academy of Sciences': tr('Anhui Zhifei Longcom, with the Chinese Academy of Sciences'),
  'Research Institute for Biological Safety Problems': tr('Research Institute for Biological Safety Problems'),
  'Gamaleya Research Institute': tr('Gamaleya Research Institute'),
  'Vector State Research Center': tr('Vector State Research Center'),
  'Institute of Medical Biology, Chinese Academy of Medical Sciences': tr('Institute of Medical Biology, Chinese Academy of Medical Sciences'),
  'Shifa Pharmed (Barkat group)': tr('Shifa Pharmed (Barkat group)'),
  'Finlay Vaccine Institute': tr('Finlay Vaccine Institute'),
  'Center for Genetic Engineering and Biotechnology': tr('Center for Genetic Engineering and Biotechnology'),
  'Erciyes University and the Turkish Ministry of Health': tr('Erciyes University and the Turkish Ministry of Health'),
  'Texas Children’s Hospital and Baylor College of Medicine; made by Biological E.': tr('Texas Children’s Hospital and Baylor College of Medicine; made by Biological E.'),
  'Medicago, with GSK': tr('Medicago, with GSK'),
  'Valneva, with Dynavax': tr('Valneva, with Dynavax'),
  'Sanofi, with GSK': tr('Sanofi, with GSK'),
};
const CITIES = {
  'Beijing': tr('Beijing'),
  'Moscow': tr('Moscow'),
  'Tehran': tr('Tehran'),
  'Quebec City': tr('Quebec City'),
  'town not given in the article': tr('town not given in the article'),
};
const devText = (s) => DEVELOPERS[s] || s;
const cityText = (s) => CITIES[s] || s;

const METRICS = { cases: ['c', tr('Cases')], deaths: ['d', tr('Deaths')], vaccinated: ['v', tr('Vaccinated')] };
const RAMPS = {
  cases: ['#1b2a4a', '#2b5d9e', '#2fa5a8', '#c9d35a', '#f0954a', '#e4475c'],
  deaths: ['#2a2038', '#54316d', '#8d3b7a', '#cc4c64', '#ee8350', '#ffd9a0'],
  // few vaccinated in red, many in blue
  vaccinated: ['#8e2433', '#c8453f', '#e8845a', '#efc79a', '#b9d3e8', '#6aa7dd', '#3274c4', '#1b4a9c'],
};
const NS = 'http://www.w3.org/2000/svg';

const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
function colorAt(stops, t) {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x));
  const a = rgb(stops[i]), b = rgb(stops[i + 1]);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * (x - i))).join(',')})`;
}
// dots by size: from how many cases (or deaths), and how wide in pixels
const DOTS = [[1, 2.4], [10, 3.2], [100, 4.2], [1000, 5.4], [10000, 7], [100000, 9], [1000000, 11.5], [10000000, 15]];
const DOT_COLOR = { cases: '#ff3d47', deaths: '#cf8bff' };
// when something began: [until this day, label, colour], the earliest darkest
const WHEN = [['2020-12-31', 'In 2020', '#0f3d8c'], ['2021-02-28', tr('January or February 2021'), '#2463b5'], ['2021-04-30', tr('March or April 2021'), '#4a90d6'],
  ['2021-08-31', tr('May to August 2021'), '#86bce6'], ['9999', tr('Later'), '#cfe5f5']];
const WAITING = '#8e2433', NONE_USED = '#262f3d', UNDATED = '#7d7a96';
const whenColor = (day) => WHEN.find(([until]) => day <= until)[2];

/** A short figure: 12, 0.4, 1.2 thousand. */
const short = (v) => (v >= 10000 ? compact(v, 2) : v >= 10 ? number(Math.round(v)) : v ? number(v, v < 1 ? 2 : 1) : '0');

export function covidMap(page, route, m) {
  const q = route.query;
  let metric = METRICS[q.by] ? q.by : 'cases';
  let weekly = q.p === 'week', total = q.s === 'total';
  let at = null, data = null, gone = false, timer = 0, focus = null;
  let colours = q.look === 'colours', places = null, asked = false;
  let vax = null, vaxAsked = false, pick = q.vax || 'share'; // what the vaccinated view shows
  const spreading = () => !colours && metric !== 'vaccinated';

  const box = h('div.map-wrap.map-layer.map-covid');
  const legend = h('div.ml-legend');
  const figures = h('dl.cv-figures');
  const charts = h('section.cv-charts');
  const after = h('div');
  const note = h('p.ml-state', { role: 'status' }, tr('Loading the data…'));
  const what = segmented(Object.entries(METRICS).map(([k, v]) => [k, v[1]]), metric, (v) => { metric = v; setQuery({ by: v === 'cases' ? '' : v }); change(); }, tr('What to show'));
  const period = segmented([['sum', tr('Since the start')], ['week', tr('In that week')]], weekly ? 'week' : 'sum', (v) => { weekly = v === 'week'; setQuery({ p: weekly ? 'week' : '' }); change(); }, tr('Which period'));
  const scale = segmented([['per', tr('Per 100,000 people')], ['total', tr('Total')]], total ? 'total' : 'per', (v) => { total = v === 'total'; setQuery({ s: total ? 'total' : '' }); change(); }, tr('Which scale'));
  const look = segmented([['dots', tr('Spreading dots')], ['colours', tr('Country colours')]], colours ? 'colours' : 'dots', (v) => { colours = v === 'colours'; setQuery({ look: colours ? 'colours' : '' }); change(); }, tr('How it is drawn'));
  const label = yearOut('.cv-week');
  const chooser = h('select.select.cv-pick', { 'aria-label': tr('Which vaccine'), hidden: true, onchange: () => { pick = chooser.value; setQuery({ vax: pick === 'share' ? '' : pick }); change(); } });
  const ticks = h('div.cv-ticks', { hidden: true });
  const range = h('input.mv-range', { type: 'range', min: '0', max: '0', step: '1', 'aria-label': tr('Week'), oninput: () => { halt(); set(Number(range.value)); }, onchange: () => save() });
  const play = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', 'aria-label': tr('Play through the weeks'), 'aria-pressed': 'false', html: icon('play'), onclick: () => {
    if (!data) return;
    if (timer) { halt(); save(); return; }
    play.setAttribute('aria-pressed', 'true');
    play.innerHTML = icon('pause');
    if (at >= data.weeks.length - 1) set(0);
    const tick = () => { if (gone) return; set(at + 1); if (at >= data.weeks.length - 1) { halt(); save(); } else timer = setTimeout(tick, 180); };
    timer = setTimeout(tick, 100);
  } });
  const first = h('span.mv-y0', '2020'), last = h('span.mv-y1', '2023');
  function halt() { clearTimeout(timer); timer = 0; play.setAttribute('aria-pressed', 'false'); play.innerHTML = icon('play'); }
  const save = () => setQuery({ w: data && at < data.weeks.length - 1 ? data.weeks[at] : '' });

  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', what, look, period, scale, chooser),
    h('div.ml-timeline', h('div.mv-years.ml-months', play, first, h('div.cv-range', range, ticks), last, label)),
    figures, box, note, legend, charts, metaLine(m), after);

  const md = mapData(), W = md.width, H = md.height;
  const map = createMap(box, { globe: true, exportable: true, onSelect: (id) => focus.select(id),
    overlay: () => '<g class="cv-dots"></g><g class="cv-new"></g><g class="cv-sites"></g>',
    onView: (k) => box.style.setProperty('--dot', (Math.min(2.4, k ** 0.4) * Math.max(0.55, Math.min(1, (box.clientWidth || 820) / 760))).toFixed(2)),
    probe: (x, y, id, unit1) => {
      if (!data) return null;
      const site = metric === 'vaccinated' ? siteAt(x, y, unit1) : null;
      if (site) return layerTip({ title: site.map((v) => v.label).join(', '), lines: site.flatMap(siteLines) });
      const spot = spreading() ? nearest(x, y, unit1) : null;
      if (spot) return layerTip({ title: spot.name ? `${spot.name}, ${nameOf(spot.country)}` : nameOf(spot.country), lines: [`${number(figure(spot, at, 'cases'))} ${weekly ? tr('new cases that week') : tr('confirmed cases')}`, `${number(figure(spot, at, 'deaths'))} ${weekly ? tr('deaths that week') : tr('deaths')}`] });
      if (!id) return null;
      if (spreading()) return layerTip({ id, lines: [tr('{n} confirmed cases', { n: number(data.countries[id]?.c[at] || 0) })] });
      const line = said(value(data.countries[id], at));
      return layerTip({ id, lines: metric === 'vaccinated' && vax ? [line, ...vaccineLines(id).slice(0, 5)] : [line] });
    },
  });
  const nameOf = (id) => DB.byId[id]?.name || (id === 'EU' ? tr('the European Union') : id);

  // ── vaccines ──
  /** The day, or only the month where that is all that is known, a vaccine was first authorised. */
  const authorisedText = (v) => (v.authorised.length > 7 ? dayText(v.authorised) : new Date(`${v.authorised}-15T00:00:00Z`).toLocaleDateString(dateLang(), { month: 'long', year: 'numeric', timeZone: 'UTC' }));
  const byKey = () => Object.fromEntries((vax?.vaccines || []).map((v) => [v.key, v]));
  const nameOfVaccine = (key) => byKey()[key]?.label || key; // the name people know it by
  const today = () => data.weeks[at];
  const usedIn = (key) => Object.values(vax.countries).filter((c) => c.used.includes(key)).length;
  /** The vaccines whose developers are on the map this week: the one picked, or all authorised so far. */
  const sitesNow = () => (!vax || metric !== 'vaccinated' ? [] : vax.vaccines.filter((v) => v.authorised <= today() && (!byKey()[pick] || v.key === pick)));
  function siteLines(v) {
    return [tr('Developed by {developer}, {city}', { developer: devText(v.developer), city: cityText(v.city) }), tr('First authorised {a} in {by}', { a: authorisedText(v), by: nameOf(v.by) }), tr('Used in {key} countries', { key: number(usedIn(v.key)) })];
  }
  function siteAt(x, y, unitsPerPixel) {
    const near = sitesNow().filter((v) => Math.hypot(v.x - x, v.y - y) / unitsPerPixel <= 9);
    return near.length ? near : null;
  }
  /** A square where each vaccine was developed; the ones first authorised this week flash. */
  function drawSites() {
    const g = box.querySelector('.cv-sites');
    const list = data && vax ? sitesNow() : [];
    const before = at ? data.weeks[at - 1] : '';
    const mark = (v, cls, s) => `<path class="${cls}" d="M${v.x.toFixed(1)} ${v.y.toFixed(1)}h0" style="--s:${s}"/>`;
    g.innerHTML = list.map((v) => (v.authorised > before ? mark(v, 'ml-dot cv-pulse cv-site-new', 22) : '') + mark(v, 'cv-site-edge', 12) + mark(v, 'cv-site', 8)).join(''); // i18n-ignore
  }
  function loadVaccines() {
    if (vax || vaxAsked) return;
    vaxAsked = true;
    loadLayer('covid-vaccines').then((d) => {
      if (gone) return;
      vax = d;
      for (const v of vax.vaccines) [v.x, v.y] = project(v.lon, v.lat, W, H);
      clear(chooser);
      chooser.append(h('option', { value: 'share' }, tr('Share of people vaccinated')), h('option', { value: 'began' }, tr('When each country began')),
        h('optgroup', { label: tr('Where one vaccine went') }, vax.vaccines.map((v) => h('option', { value: v.key }, v.label))));
      if (pick !== 'share' && pick !== 'began' && !byKey()[pick]) pick = 'share';
      chooser.value = pick;
      if (data) change();
    }).catch(() => { vaxAsked = false; });
  }
  /** Marks along the slider where vaccines were first authorised; a click goes there. */
  function drawTicks() {
    clear(ticks);
    ticks.hidden = metric !== 'vaccinated' || !vax || !data;
    if (ticks.hidden) return;
    const n = data.weeks.length - 1;
    for (const v of vax.vaccines) {
      const i = data.weeks.findIndex((w) => w >= v.authorised);
      if (i < 0) continue;
      ticks.append(h('button.cv-tick', { type: 'button', title: tr('{label}: first authorised {b}', { label: v.label, b: authorisedText(v) }), 'aria-label': tr('{label}, first authorised {b}', { label: v.label, b: authorisedText(v) }),
        class: v.key === pick ? 'on' : null, style: { left: `${(100 * i) / n}%` }, onclick: () => { halt(); pick = v.key; chooser.value = pick; setQuery({ vax: pick }); at = i; change(); save(); } }));
    }
  }
  /** The colour of a country in the vaccinated view. */
  function vaxColor(id) {
    if (pick === 'share' || !vax) return colour(value(data.countries[id], at));
    const c = vax.countries[id];
    if (!c) return null;
    if (pick === 'began') return !c.first ? null : c.first > today() ? WAITING : whenColor(c.first);
    if (!c.used.includes(pick)) return NONE_USED;
    const since = c.since[pick];
    // no start day recorded: used at some time, once the vaccine existed
    if (!since) return byKey()[pick].authorised > today() ? WAITING : UNDATED;
    return since > today() ? WAITING : whenColor(since);
  }
  /** What the vaccinated view says about a country: the share, and its vaccines. */
  function vaccineLines(id) {
    const c = vax.countries[id];
    if (!c) return [];
    const share = (key) => c.shares?.[key]?.[at];
    return c.used.map((key) => {
      const s = share(key), since = c.since[key];
      return [key, s ?? -1, `${nameOfVaccine(key)}${s != null && s > 0 ? tr(': {pct}% of doses', { pct: number(s, s < 10 ? 1 : 0) }) : ''}${since ? tr('{sep}from {date}', { sep: s != null && s > 0 ? ', ' : ': ', date: dayText(since) }) : ''}`];
    }).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map((x) => x[2]);
  }
  /** The vaccines in the order they were first authorised. */
  function vaccineTable() {
    if (!vax) return null;
    return h('section.ml-top.cv-vaccines', h('h2', tr('The vaccines, in the order they were first authorised')),
      h('div.table-wrap', h('table.data',
        h('thead', h('tr', h('th', tr('Vaccine')), h('th', tr('Developed in')), h('th', tr('First authorised')), h('th', tr('Countries')), h('th', { 'aria-label': tr('Map') }))),
        h('tbody', vax.vaccines.map((v) => h(`tr${v.authorised > today() ? '.cv-later' : ''}${v.key === pick ? '.cv-on' : ''}`,
          h('td', h('b', v.label), v.label.includes(v.full) ? null : h('span.muted.cv-full', v.full)),
          h('td', `${cityText(v.city)}, ${nameOf(v.country)}`, h('span.muted.cv-full', devText(v.developer))),
          h('td', authorisedText(v), h('span.muted.cv-full', tr('in {country}', { country: nameOf(v.by) }))),
          h('td', number(usedIn(v.key))),
          h('td.v', h('button.btn.btn-sm', { type: 'button', onclick: () => { halt(); pick = v.key; chooser.value = pick; setQuery({ vax: pick }); change(); box.scrollIntoView({ block: 'nearest' }); } }, tr('Show')))))))),
      h('p.muted.small', tr('A first authorisation is the first time a regulator allowed the vaccine, in an emergency or in full; some were given to some groups before. The yellow square on the map stands at the developer’s city; the marks under the slider are these dates.')));
  }

  /** A place's cases or deaths at week i: so far, or in that week. */
  function figure(p, i, key = metric) {
    const series = p[key === 'deaths' ? 'deaths' : 'cases'], k = i - p.start;
    if (k < 0) return 0;
    if (!weekly) return series[k] || 0;
    if (!k) return p.split ? 0 : series[0];
    return Math.max(0, series[k] - series[k - 1]);
  }
  function nearest(x, y, unitsPerPixel) {
    let best = null, bd = 6;
    for (const p of places || []) {
      const v = figure(p, at);
      if (!v) continue;
      const d = Math.max(0, Math.hypot(p.x - x, p.y - y) / unitsPerPixel - sizeOf(v) / 2);
      if (d <= bd) { best = p; bd = d; }
    }
    return best;
  }
  const sizeOf = (v) => DOTS.reduce((s, [from, size]) => (v >= from ? size : s), 0);
  /** One path for each size of dot, and one for the places whose first cases are this week. */
  function drawDots() {
    const dots = box.querySelector('.cv-dots'), fresh = box.querySelector('.cv-new');
    if (!spreading() || !places) { dots.innerHTML = ''; fresh.innerHTML = ''; return; }
    const paths = new Map(), news = [];
    for (const p of places) {
      const v = figure(p, at);
      if (!v) continue;
      const s = sizeOf(v), d = `M${p.x.toFixed(1)} ${p.y.toFixed(1)}h0`;
      paths.set(s, (paths.get(s) || '') + d);
      if (at === p.start && !p.split && at) news.push(d);
    }
    const colour = DOT_COLOR[metric];
    dots.innerHTML = [...paths].sort((a, b) => b[0] - a[0]).map(([s, d]) => `<path class="ml-dot cv-dot" d="${d}" style="--s:${s};stroke:${colour}"/>`).join('');
    fresh.innerHTML = news.length ? `<path class="ml-dot cv-pulse" d="${news.join('')}" style="--s:16;stroke:${colour}"/>` : '';
  }
  function loadPlaces() {
    if (places || asked) return;
    asked = true;
    loadPoints('covid-places').then((rows) => {
      if (gone) return;
      for (const p of rows) [p.x, p.y] = project(p.lon, p.lat, W, H);
      places = rows;
      if (data) set(at);
    }).catch(() => { asked = false; });
  }

  /** The figure of a country (or the world) at week i for what is shown; null where there is none. */
  function value(c, i, { m: key = METRICS[metric][0], week = weekly, abs = total } = {}) {
    const series = c?.[key];
    if (!series) return null;
    if (key === 'v') return series[i];
    const v = week ? Math.max(0, series[i] - (i ? series[i - 1] : 0)) : series[i];
    return abs ? v : c.pop ? (v / c.pop) * 100000 : null;
  }
  /** The range of the colours, the same for every week, so that they can be compared. */
  function domain() {
    if (metric === 'vaccinated') return [0, 100];
    let max;
    const all = [];
    for (const c of Object.values(data.countries)) for (let i = 0; i < data.weeks.length; i++) { const v = value(c, i); if (v > 0) all.push(v); }
    all.sort((a, b) => a - b);
    max = all[Math.floor(all.length * 0.995)] || 1;
    // ends on a round number, four tenfolds from its start
    const top = 10 ** Math.ceil(Math.log10(max));
    return [top / 10000, top];
  }
  let span = [0, 1];
  const position = (v) => (metric === 'vaccinated' ? v / 100 : v <= 0 ? 0 : (Math.log10(v) - Math.log10(span[0])) / (Math.log10(span[1]) - Math.log10(span[0])));
  const colour = (v) => (v == null ? null : metric !== 'vaccinated' && v <= 0 ? '#232b38' : colorAt(RAMPS[metric], position(v)));
  const unit = () => (metric === 'vaccinated' ? tr('% of people with at least one dose') : `${metric === 'cases' ? tr('confirmed cases') : 'deaths'}${total ? '' : ' per 100,000 people'}${weekly ? tr(' in the week') : tr(' since the start')}`);
  const said = (v) => (v == null ? tr('No figure') : metric === 'vaccinated' ? tr('{pct}% with at least one dose', { pct: number(v, v < 10 ? 1 : 0) }) : `${short(v)} ${unit()}`);

  function drawLegend() {
    clear(legend);
    if (metric === 'vaccinated' && pick !== 'share' && vax) {
      const key = (color, text) => h('span', h('i.ml-sw', { style: { background: color } }), text);
      const v = byKey()[pick];
      legend.append(h('div.ml-zones.cv-when', h('span.ml-label', v ? tr('When {label} arrived', { label: v.label }) : tr('When the first doses were given')), WHEN.map(([, text, color]) => key(color, text)),
        key(WAITING, tr('Not yet by this week')), v ? key(UNDATED, tr('Used, start day not recorded')) : null, v ? key(NONE_USED, tr('Not used')) : null,
        h('span.mv-nodata', { html: `<i class="hatch-sw"></i>${esc(tr('No data'))}` }), key('#ffd34d', tr('Where a vaccine was developed'))));
      return;
    }
    if (spreading()) {
      const sample = (v) => h('span.cv-key', h('i', { style: { width: `${sizeOf(v)}px`, height: `${sizeOf(v)}px`, background: DOT_COLOR[metric] } }), compact(v, 1));
      legend.append(h('div.cv-dotkey', h('span.ml-label', `${metric === 'cases' ? tr('Confirmed cases') : tr('Deaths')}${weekly ? tr(' in the week') : tr(' since the start')}`),
        [1, 100, 10000, 1000000].map(sample), h('span.muted', tr('A dot for each state, province or country in the reports; new ones flash.'))));
      return;
    }
    const ticks = metric === 'vaccinated' ? [0, 25, 50, 75, 100] : [0, 0.25, 0.5, 0.75, 1].map((t) => 10 ** (Math.log10(span[0]) + t * (Math.log10(span[1]) - Math.log10(span[0]))));
    legend.append(h('div.mv-legend.ml-scale',
      h('div.mv-bar-wrap', h('div.mv-bar', { style: { background: `linear-gradient(90deg, ${RAMPS[metric].join(', ')})` } }),
        h('div.mv-ticks', ticks.map((v, i) => h('span', { style: { left: `${i * 25}%` } }, short(v))))),
      h('span.mv-unit', unit()), h('span.mv-nodata', { html: `<i class="hatch-sw"></i>${esc(tr('No figure'))}` })));
  }
  /** The land under the dots: a country with cases turns a darker red the more of its people they are. */
  function land(id) {
    const c = data.countries[id];
    if (!c) return null;
    if (!c.c[at]) return '#2a3342';
    return colorAt(['#3a3340', '#4d2f3b', '#6a2a36', '#842632'], Math.log10(Math.max(1, (c.c[at] / (c.pop || 1e6)) * 100000)) / 4.8);
  }
  function paint() {
    map.update({ fill: (id) => (spreading() ? land(id) : metric === 'vaccinated' ? vaxColor(id) : colour(value(data.countries[id], at))) });
    drawDots();
    drawSites();
  }
  function drawFigures() {
    const w = data.world;
    const week = (s) => Math.max(0, s[at] - (at ? s[at - 1] : 0));
    clear(figures);
    const item = (k, v, sub) => h('div', h('dt', k), h('dd', h('b', v), sub ? h('span.muted', sub) : null));
    const reached = Object.values(data.countries).filter((c) => c.c[at] > 0).length;
    figures.append(item(tr('Countries and territories with cases'), number(reached), tr('of {countries} in the reports', { countries: number(Object.keys(data.countries).length) })),
      item(tr('Confirmed cases'), compact(w.c[at], 3), tr('+{a} that week', { a: compact(week(w.c), 2) })),
      item(tr('Deaths'), compact(w.d[at], 3), tr('+{a} that week', { a: compact(week(w.d), 2) })),
      item(tr('People vaccinated'), w.v?.[at] != null ? `${number(w.v[at], 1)}%` : tr('None yet'), w.v?.[at] != null ? tr('of the world, at least one dose') : null));
  }
  /** A chart of every week of a series, as bars, with the week shown marked; a click moves there. */
  function weekChart(title, series, color) {
    const n = series.length, W = 1000, H = 120;
    const max = Math.max(1, ...series);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('class', 'cv-chart');
    const bar = W / n;
    const rects = series.map((v, i) => `M${(i * bar).toFixed(1)} ${H}v${(-(v / max) * (H - 4)).toFixed(1)}h${(bar * 0.82).toFixed(1)}V${H}z`).join('');
    svg.innerHTML = `<path d="${rects}" style="fill:${color}"/><path class="cv-now" d="M${((at + 0.41) * bar).toFixed(1)} 0V${H}"/>`;
    svg.addEventListener('pointerdown', (e) => { const r = svg.getBoundingClientRect(); halt(); set(Math.floor(((e.clientX - r.left) / r.width) * n)); save(); });
    return h('figure', h('figcaption', h('b', title), h('span.muted', tr('highest week {max}', { max: compact(max, 2) }))), svg);
  }
  const weeksOf = (s) => s.map((v, i) => Math.max(0, v - (i ? s[i - 1] : 0)));
  function drawCharts() {
    const id = focus?.id, c = (id && data.countries[id]) || data.world;
    const who = id && data.countries[id] ? DB.byId[id].name : tr('World');
    clear(charts);
    if (metric === 'vaccinated') {
      if (c.v) charts.append(weekChart(tr('{who}: people with at least one dose, per cent', { who }), c.v.map((v) => v || 0), '#4a90d6'));
      return;
    }
    charts.append(weekChart(tr('{who}: new confirmed cases each week', { who }), weeksOf(c.c), '#4f9fd8'), weekChart(tr('{who}: deaths each week', { who }), weeksOf(c.d), '#d2647e'));
  }
  function drawTop() {
    clear(after);
    if (metric === 'vaccinated') { const t = vaccineTable(); if (t) after.append(t); }
    const list = Object.keys(data.countries).filter((id) => DB.byId[id]).map((id) => [id, value(data.countries[id], at)]).filter(([, v]) => v > 0)
      // per head, very small places would fill the table: it starts at 500,000 people
      .filter(([id]) => total && metric !== 'vaccinated' ? true : (data.countries[id].pop || 0) >= 500000)
      .sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (!list.length) return;
    after.append(h('section.ml-top', h('h2', tr('Highest {what}{limit}', { what: metric === 'vaccinated' ? tr('share vaccinated') : unit(), limit: total && metric !== 'vaccinated' ? '' : tr(', countries of 500,000 people or more') })),
      h('div.table-wrap', h('table.data',
        h('thead', h('tr', h('th', '#'), h('th', tr('Country')), h('th', metric === 'vaccinated' ? tr('At least one dose') : METRICS[metric][1]), h('th', { 'aria-label': tr('Map') }))),
        h('tbody', list.map(([id, v], i) => h('tr', h('td.muted', String(i + 1)), h('td', h('span.cv-name', flag(id, 'sm'), h('b', DB.byId[id].name))), h('td', metric === 'vaccinated' ? `${number(v, 1)}%` : short(v)),
          h('td.v', h('button.btn.btn-sm', { type: 'button', onclick: () => { focus.select(id); box.scrollIntoView({ block: 'nearest' }); } }, tr('Show'))))))))));
  }
  function summary(id) {
    if (!data) return null;
    const c = data.countries[id];
    if (metric === 'vaccinated') {
      if (!vax) return null;
      const v = vax.countries[id];
      if (!v) return { note: tr('No record of vaccines here.') };
      return {
        rows: [c?.v?.[at] != null ? [tr('At least one dose by {at}', { at: dayText(data.weeks[at]) }), `${number(c.v[at], 1)}%`] : null,
          v.first ? [tr('First doses counted'), dayText(v.first)] : null, [tr('Vaccines used'), number(v.used.length)]],
        list: vaccineLines(id),
        note: `${v.shares ? tr('Shares are of the doses given by this week. ') : ''}${tr('Start days only where reported (Our World in Data; World Health Organization).')}`,
      };
    }
    if (!c) return { note: tr('No figures for this country or territory in these sources.') };
    const end = data.weeks.length - 1;
    const weeks = weeksOf(c.c), peak = weeks.indexOf(Math.max(...weeks));
    const per = (v) => (c.pop ? tr(' ({pop} per 100,000)', { pop: short((v / c.pop) * 100000) }) : '');
    return {
      rows: [[tr('Confirmed cases by {at}', { at: dayText(data.weeks[at]) }), `${number(c.c[at])}${per(c.c[at])}`], [tr(`Deaths by then`), `${number(c.d[at])}${per(c.d[at])}`],
        c.v?.[at] != null ? [tr('At least one vaccine dose'), `${number(c.v[at], 1)}%`] : null,
        at < end ? [tr('By March 2023'), tr('{end} cases, {end2} deaths', { end: compact(c.c[end], 3), end2: compact(c.d[end], 3) })] : null,
        weeks[peak] > 0 ? [tr('Week with most cases'), tr('to {date}', { date: dayText(data.weeks[peak]) })] : null],
      note: tr('Confirmed cases and reported deaths (Johns Hopkins University); vaccinations from Our World in Data.'),
    };
  }

  function set(i) {
    at = Math.max(0, Math.min(data.weeks.length - 1, i));
    range.value = String(at);
    label.textContent = dayText(data.weeks[at]);
    paint(); drawFigures(); drawCharts(); drawTop();
    if (metric === 'vaccinated') ticks.querySelectorAll('.cv-tick').forEach((t, k) => t.classList.toggle('past', vax.vaccines[k]?.authorised <= data.weeks[at]));
    focus?.refresh();
  }
  /** Which choices apply: the share vaccinated is of people so far, and dots are counts. */
  function choices() {
    chooser.hidden = metric !== 'vaccinated';
    period.hidden = look.hidden = metric === 'vaccinated';
    scale.hidden = metric === 'vaccinated' || !colours;
  }
  function change() {
    choices();
    if (spreading()) loadPlaces();
    if (metric === 'vaccinated') loadVaccines();
    if (!data) return;
    span = domain();
    drawLegend();
    drawTicks();
    set(at);
  }

  loadLayer('covid').then((d) => {
    if (gone) return;
    data = d;
    note.textContent = '';
    range.max = String(d.weeks.length - 1);
    const week = q.w ? d.weeks.findIndex((w) => w >= q.w) : -1;
    at = week >= 0 ? week : d.weeks.length - 1;
    focus = countryFocus(box, map, summary, null);
    const select = focus.select;
    // the charts under the map follow the country picked
    focus.select = (id, instant) => { select(id, instant); drawCharts(); };
    box.addEventListener('click', (e) => { if (e.target.closest('.mx-card-head .icon-btn')) setTimeout(drawCharts, 0); });
    change();
    if (q.country) focus.select(q.country, true);
  }).catch((err) => { console.error(err); note.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });

  choices();
  if (spreading()) loadPlaces();
  if (metric === 'vaccinated') loadVaccines();
  return () => { gone = true; halt(); };
}
