import { DB, normalize } from '../data.js';
import { h, icon, toast, ncBadge, esc } from '../ui.js';
import { number } from '../format.js';
import { MIN_SHARED, MIN_OVERLAP } from '../engine/similarity.js';
import { setTitle, sectionHead } from './common.js';
import { tocSpy } from '../toc.js';
import { tr, trn, td } from '../i18n.js';
import { citing } from '../cited.js';

const GROUPS = [
  [tr('Statistics'), ['wdi', 'extdebt', 'sipri', 'icp2021', 'wgi', 'findex', 'wbl', 'ilo', 'owid_co2', 'ember', 'owid_median_age', 'owid_hdi', 'owid_migrants', 'owid_temp', 'owid_fao', 'owid_vdem', 'owid_wpp', 'maddison', 'minerals', 'fas', 'navies', 'mlab', 'ookla', 'epi', 'inform', 'gcat', 'openmeteo']],
  [tr('Standards and reference data'), ['cldr', 'wikidata', 'constitutions', 'osm', 'roadnotices', 'libphonenumber', 'address', 'tz', 'holidays', 'geonames', 'wup', 'unmigration', 'un']],
  [tr('Guides, travel and entry'), ['wikivoyage', 'visarules', 'visas', 'freemove', 'advisories', 'workers', 'wikitables', 'treaties', 'ourairports', 'factbook']],
  [tr('Maps and graphics'), ['naturalearth', 'tzbb', 'permafrost', 'glw', 'ucdp', 'nuclearaccidents', 'knownworld', 'signlaws', 'gami', 'got', 'gebco', 'gsw', 'landsat', 'aquifers', 'vicwur', 'meip', 'bourses', 'kp', 'igrf', 'ncep', 'movebank', 'phylopic', 'flags', 'passportphotos', 'usgs', 'swpc', 'ncei', 'ibtracs', 'plates', 'cliopatria', 'hyde', 'histflags', 'histtexts', 'celestrak', 'eonet', 'ssc', 'gbif', 'openmeteoair', 'openmeteomarine', 'eumetsat', 'wikiports', 'egm96', 'slab2', 'lola', 'mola', 'messenger', 'messengerphoto', 'magellan', 'magellanradar', 'planetfacts', 'saturnrings', 'saturnphoto', 'saturnfacts', 'gazetteer', 'moonphoto', 'viking', 'hyg', 'prem', 'atmosphere', 'paleomap', 'pbdb', 'celestial', 'gibs', 'gpw', 'koppen', 'map_access', 'footprint', 'bloodgroups', 'unesco', 'gdat', 'meteoritical', 'placephotos', 'osmhospitals', 'malaria', 'healthaccess', 'gaia', 'radiobrowser', 'metros', 'drifters', 'jhucovid', 'owidvax', 'whovax', 'wikivaccines', 'etopo', 'hansen', 'landcover', 'soilgrids', 'cropgrids', 'aqueduct', 'solaratlas', 'windatlas', 'shipdensity', 'eclipses', 'resolve', 'gemfaults', 'mining', 'energymonitor', 'gemhazard', 'gfw', 'lightatlas', 'opencellid', 'glottolog']],
];

const SECTIONS = [
  ['overview', tr('Overview')],
  ['sources', tr('Data sources')],
  ['method', tr('Methodology')],
  ['coverage', tr('Coverage and gaps')],
  ['limitations', tr('Known limitations')],
  ['indicators', tr('Indicator catalogue')],
  ['cite', tr('How to cite')],
  ['privacy', tr('Privacy')],
  ['licences', tr('Licences')],
];

export function render(main, route) {
  setTitle(tr('Sources and methodology'));
  const focus = route.query.s;
  const m = DB.meta;
  const perCountry = Object.values(DB.coverage.perCountry || {});
  const avg = perCountry.length ? perCountry.reduce((a, b) => a + b, 0) / perCountry.length : 0;
  const ext = { target: '_blank', rel: 'noopener noreferrer' };
  const nInd = (k) => DB.indicators.filter((i) => i.src === k).length;

  // ── Header band ─────────────────────────────────────────────────────────
  const header = h('div.page.src-top',
    sectionHead('sources', tr('Sources and methodology'), tr('Open data from international organisations and open reference projects: every source, its licence, and how the data is processed and compared.')),
    h('dl.doc-meta',
      h('div', h('dt', tr('Application')), h('dd', tr('Version {app}', { app: m.app }))),
      // the dataset version is the date of its newest download, so the two are one item
      h('div', h('dt', tr('Dataset')), h('dd', m.datasetVersion), h('dd.doc-sub', m.retrievedFrom === m.retrievedTo ? tr('Retrieved {retrievedTo}', { retrievedTo: m.retrievedTo }) : tr('Retrieved {retrievedFrom} to {retrievedTo}', { retrievedFrom: m.retrievedFrom, retrievedTo: m.retrievedTo }))),
      m.schemaVersion ? h('div', h('dt', tr('Data schema')), h('dd', tr('Version {schemaVersion}', { schemaVersion: m.schemaVersion }))) : null,
      h('div', h('dt', tr('Coverage')), h('dd', tr('{entities} countries and territories', { entities: number(DB.entities.length) }))),
      h('div', h('dt', tr('Sources')), h('dd', number(Object.keys(DB.sources).length))),
      h('div', h('dt', tr('Code licence')), h('dd', 'Apache-2.0'))));

  // ── Sources table ───────────────────────────────────────────────────────
  const sourceRow = (k) => {
    const s = DB.sources[k];
    if (!s) return null;
    const n = nInd(k);
    return h(`details.src-row${focus === k ? '.focus' : ''}`, { id: `s-${k}`, open: focus === k || undefined },
      h('summary',
        h('span.sr-org', td(s.name)),
        h('span.sr-ds', td(s.dataset)),
        h('span.sr-lic', h('span.lic', td(s.license).replace(/\s*\(.*\)$/, '')), ncBadge(k)),
        h('span.sr-use', n ? trn(n, '{n} indicator', '{n} indicators') : tr('Reference')),
        h('span.sr-chev', { html: icon('chev') })),
      h('div.sr-body',
        h('dl',
          h('dt', tr('Publisher')), h('dd', td(s.name)),
          h('dt', tr('Website')), h('dd', h('a', { href: s.url, ...ext }, s.url.replace(/^https?:\/\//, '').replace(/\/$/, ''))),
          h('dt', tr('Licence')), h('dd', h('a', { href: s.licenseUrl, ...ext }, td(s.license))),
          h('dt', tr('Attribution')), h('dd', td(s.attribution), citing(k) ? ` (${citing(k)})` : ''),
          s.versionKind === 'release' ? [h('dt', tr('Version')), h('dd', s.version)] : null,
          h('dt', tr('Retrieved')), h('dd', s.retrieved || tr('Not applicable')),
          h('dt', tr('Processing')), h('dd', td(s.method)),
          h('dt', tr('Limitations')), h('dd', td(s.limits)),
          n ? [h('dt', tr('Indicators')), h('dd', (() => { const l = DB.indicators.filter((i) => i.src === k).map((i) => i.label); return l.length > 10 ? tr('{list} and {n} more (see section 6).', { list: l.slice(0, 10).join(', '), n: l.length - 10 }) : l.join(', '); })())] : null)));
  };

  // ── Indicator catalogue ─────────────────────────────────────────────────
  const tbody = h('tbody', DB.indicators.map((i) => h('tr', { dataset: { cat: i.cat } },
    h('td', h('span.ic-name', i.label), h('span.ic-desc', i.desc)),
    h('td', DB.categories.find((c) => c.id === i.cat).label),
    h('td', DB.sources[i.src].name, ' ', ncBadge(i.src), h('span.ic-code', i.code)),
    h('td.v', number(i.n)))));
  const count = h('span.ic-count', tr('{indicators} indicators', { indicators: DB.indicators.length }));
  let q = '', cat = '';
  const applyFilter = () => {
    let shown = 0;
    for (const row of tbody.children) {
      const ok = (!cat || row.dataset.cat === cat) && (!q || normalize(row.textContent).includes(q));
      row.hidden = !ok;
      if (ok) shown++;
    }
    count.textContent = tr('{shown} of {indicators} indicators', { shown, indicators: DB.indicators.length });
  };
  const catalogue = h('div',
    h('div.ic-tools',
      h('input.input', { type: 'search', placeholder: tr('Search indicators'), 'aria-label': tr('Search indicators'), oninput: (e) => { q = normalize(e.target.value.trim()); applyFilter(); } }),
      h('select.select', { 'aria-label': tr('Category'), onchange: (e) => { cat = e.target.value; applyFilter(); } }, h('option', { value: '' }, tr('All categories')), DB.categories.map((c) => h('option', { value: c.id }, c.label))),
      count),
    h('div.table-wrap.ic-wrap', h('table.data.doc-table', h('thead', h('tr', h('th', tr('Indicator')), h('th', tr('Category')), h('th', tr('Source')), h('th.v', tr('Countries')))), tbody)));

  const citation = tr('WorldShift ({datasetVersion}). WorldShift: how the world lives. Version {app}, dataset {datasetVersion2}. Data from the World Bank, ILO, United Nations, Unicode CLDR, Wikidata, Wikivoyage and other sources listed at the source.', { datasetVersion: m.datasetVersion.slice(0, 4), app: m.app, datasetVersion2: m.datasetVersion });

  const content = h('div.doc-content',
    sec('overview', 1, tr('Overview'),
      h('p', tr('WorldShift compares how everyday life works in different countries: practical standards such as plugs, date formats and emergency numbers, statistics on income, work, health and the environment, and cultural notes for newcomers.')),
      h('div.principles',
        principle('check', tr('Sourced'), tr('Every value shows its source and reference year.')),
        principle('info', tr('Not estimated'), tr('Missing values stay missing. Nothing is interpolated or filled in.')),
        principle('sources', tr('Open data'), tr('Only datasets whose licence allows redistribution are used. The few that forbid commercial use are marked and kept out of the API.')),
        principle('rankings', tr('No overall score'), tr('Countries are never rated as better or worse overall.')))),

    sec('sources', 2, tr('Data sources'),
      h('p', tr('{sources} sources are used. Select a row for the full attribution, processing notes and limitations.', { sources: Object.keys(DB.sources).length })),
      GROUPS.map(([title, keys]) => h('div.src-group',
        h('h3', title),
        h('div.src-table',
          h('div.src-th', h('span', tr('Publisher')), h('span', tr('Dataset')), h('span', tr('Licence')), h('span', tr('Used for')), h('span')),
          keys.map(sourceRow))))),

    sec('method', 3, tr('Methodology'),
      sub('3.1', tr('Reference years'), tr('For each country and indicator, WorldShift uses the most recent year with data, provided it is not older than the indicator’s minimum year (2005 for most indicators). Countries can therefore be compared across different years; the year is always shown next to the value.')),
      sub('3.2', tr('Differences'), tr('Quantities such as income or population are compared as ratios (× or %). Shares are compared in percentage points. Durations, ages and temperatures are compared as absolute differences.')),
      sub('3.3', tr('Prices and purchasing power'), tr('Values marked PPP are converted with purchasing power parities, which adjust for price differences between countries. Price levels from the International Comparison Program 2021 compare the cost of the same basket of goods at market exchange rates. Values in local currency are never compared across countries.')),
      sub('3.4', tr('Everyday standards'), tr('Date, number and currency formats are the default conventions of Unicode CLDR for the most widely spoken official language of each country, generated when the dataset is built so that every browser shows the same examples. Emergency numbers from Wikidata are kept only when they agree with Google’s libphonenumber. Official languages are those the CIA World Factbook marks official, or Wikidata’s where it marks none, with reviewed exceptions listed in the source code.')),
      sub('3.5', tr('Country twins'), tr('Indicators are standardised across countries (z-scores, with skewed indicators log-transformed and values clipped at ±3). Only indicators available for both countries are compared, each category has equal weight, and a country is listed only if it shares at least {MIN_SHARED} indicators and {MIN_OVERLAP}% of the selected country’s indicators. The result is a statistical resemblance, not a measure of quality of life.', { MIN_SHARED, MIN_OVERLAP: MIN_OVERLAP * 100 })),
      sub('3.6', tr('Rankings'), tr('Countries are ordered by one indicator using standard competition ranking, so ties share a rank. Countries without data are listed separately and are never ranked.')),
      sub('3.7', tr('Cultural notes'), tr('Etiquette, tipping, food, safety and similar notes are excerpts of English Wikivoyage articles, shortened at sentence boundaries and linked to the exact revision. They describe general tendencies reported by travellers, not rules about individuals.'))),

    sec('coverage', 4, tr('Coverage and gaps'),
      h('p', tr('On average a country has {avg} of the {indicators} indicators. Small states and territories often lack survey-based statistics. The following topics are not covered because no open and comparable source exists:', { avg: number(avg, 0), indicators: DB.indicators.length })),
      h('ul.doc-list',
        h('li', tr('Prices of individual goods, rents and utilities in money terms (only relative price levels are available openly).')),
        h('li', tr('The legal standard working week (hours actually worked are shown instead).')),
        h('li', tr('University degree lengths and grading scales.')),
        h('li', tr('Road-sign conventions, and speed limits and drinking ages in a form that can be compared.')),
        h('li', tr('Cultural dimension scores such as Hofstede’s, which are proprietary.'))),
      h('p', tr('A full country-by-indicator coverage matrix is published with the source code.'))),

    sec('limitations', 5, tr('Known limitations'),
      h('ul.doc-list',
        h('li', tr('National averages hide regional differences, especially in large countries.')),
        h('li', tr('Parental leave and retirement ages describe the law in each country’s largest business city.')),
        h('li', tr('Wikidata and Wikivoyage are edited by volunteers; values are range-checked and cross-checked where a second source exists.')),
        h('li', tr('Socket drawings are simplified illustrations, not engineering drawings.')),
        h('li', tr('Map boundaries are de facto boundaries from Natural Earth and imply no position on disputed territories.')),
        h('li', tr('Religious holidays based on lunar calendars are calculated and may differ by a day from official announcements.')))),

    sec('indicators', 6, tr('Indicator catalogue'), catalogue),

    sec('cite', 7, tr('How to cite'),
      h('p', tr('If you use WorldShift in a publication, please cite the application and the original data sources.')),
      h('div.cite', h('p', citation), h('button.btn.btn-sm', { type: 'button', onclick: () => navigator.clipboard?.writeText(citation).then(() => toast(tr('Citation copied'))), html: `${icon('link')}<span>${esc(tr('Copy citation'))}</span>` }))),

    sec('privacy', 8, tr('Privacy'),
      h('p', tr('WorldShift has no accounts, no advertising and no cookies of its own. Live maps contact their source only after you press “Just once” or “Always”. Recent countries and quiz results stay in your browser. The details are in the '), h('a', { href: '#/privacy' }, tr('privacy policy')), '.')),

    sec('licences', 9, tr('Licences'),
      h('p', tr('The WorldShift source code is © 2026 Luiz Bizzio, under the Apache License 2.0; the name and logo are not covered by it. Data and graphics keep the licence of their source, listed in section 2: Wikivoyage excerpts and Wikipedia tables remain under CC BY-SA 4.0.')),
      h('p', tr('Sources marked “Non-commercial” (CC BY-NC, CC BY-NC-SA, or a service that is free for non-commercial use only) may be read here but not used for commercial purposes. Their data is not part of the API or of any download; WorldShift shows it without charging and without advertising.')),
      Object.entries(DB.licenseTexts).map(([title, text]) => h('details.license-text', h('summary', title), h('pre', text))),
      h('p.doc-small', tr('Component versions: CLDR {cldr}, tz {tz}, Natural Earth {naturalEarth}, libphonenumber {libphonenumber}, python-holidays {holidays}, flag-icons {flagIcons}.', { cldr: m.versions.cldr, tz: m.versions.tz, naturalEarth: m.versions.naturalEarth, libphonenumber: m.versions.libphonenumber, holidays: m.versions.holidays, flagIcons: m.versions.flagIcons }))));

  const toc = h('nav.doc-toc', { 'aria-label': tr('On this page') },
    h('p.toc-h', tr('On this page')),
    h('ol', SECTIONS.map(([id, t]) => h('li', h('a', { href: `#/sources?s=${id}`, dataset: { sec: id } }, t)))));

  main.appendChild(h('div.doc', header, h('div.page.doc-body', toc, content)));

  // Highlight the current section in the table of contents
  const links = [...toc.querySelectorAll('a')];
  // the address may name a section, or one source inside a section
  const wanted = focus ? content.querySelector(`#s-${CSS.escape(focus)}, #sec-${CSS.escape(focus)}`) : null;
  const stop = tocSpy(links, [...content.querySelectorAll('.doc-sec')], wanted?.closest('.doc-sec')?.id.replace('sec-', ''));

  if (focus) setTimeout(() => (document.getElementById(`s-${focus}`) || document.getElementById(`sec-${focus}`))?.scrollIntoView({ block: 'start' }), 50);
  return stop;
}

function sec(id, n, title, ...body) {
  return h('section.doc-sec', { id: `sec-${id}` }, h('h2', h('span.sec-n', String(n)), title), body);
}

function sub(n, title, text) {
  return h('div.doc-sub', h('h3', h('span.sec-n', n), title), h('p', text));
}

function principle(ic, title, text) {
  return h('div.principle', h('span.pr-ic', { html: icon(ic) }), h('div', h('b', title), h('p', text)));
}
