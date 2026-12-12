// Data and API: choose indicators and countries, press "Create link", and get
//   1. a worldshift.org link that reproduces the export (/data?i=…&c=…&f=csv&h=1),
//   2. a download of the table (CSV or JSON),
//   3. the static API files behind it (/api/v1/indicators/{id}.json …),
// with the full list of API endpoints below. The selection lives in the URL.
import { DB, val, series, searchIndicators, isNC } from '../data.js';
import { h, icon, clear, flag, download, segmented, combobox, countrySource, copyLink, toast } from '../ui.js';
import { setQuery } from '../router.js';
import { setTitle, sectionHead } from './common.js';
import { number } from '../format.js';
import { tr, trn, td } from '../i18n.js';

/** Links always point at the public site, also when the page runs locally. */
const SITE = 'https://worldshift.org';
const csvCell = (s) => (s === null || s === undefined ? '' : /[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
const HEAD = ['country_id', 'country', 'indicator_id', 'indicator', 'value', 'year', 'unit'];

export function render(main, route) {
  setTitle(tr('Data and API'));
  const q = route.query;
  let inds = (q.i || '').split(',').filter((x) => DB.ind[x] && !isNC(x));
  let countries = (q.c || '').split(',').map((x) => x.toUpperCase()).filter((x) => DB.byId[x]);
  let format = q.f === 'json' ? 'json' : 'csv';
  let history = q.h === '1';
  // a shared link (with indicators in it) opens straight on the result
  let created = inds.length > 0;
  const sync = () => setQuery({ i: inds.join(','), c: countries.join(','), f: format === 'json' ? 'json' : '', h: history ? '1' : '' });

  const indBox = h('div.dx-chips'), cBox = h('div.dx-chips'), result = h('section.dx-card.dx-result', { 'aria-live': 'polite' });
  const ids = () => (countries.length ? countries : DB.entities.map((e) => e.id));
  const shareUrl = () => {
    const p = new URLSearchParams();
    p.set('i', inds.join(','));
    if (countries.length) p.set('c', countries.join(','));
    if (format === 'json') p.set('f', 'json');
    if (history) p.set('h', '1');
    return `${SITE}/data?${p.toString().replace(/%2C/g, ',')}`;
  };

  function rows() {
    const out = [];
    for (const id of ids()) for (const k of inds) {
      const ind = DB.ind[k];
      if (history && ind.ts) for (const [y, v] of series(k, id) || []) { if (v !== null) out.push([id, DB.byId[id].name, k, ind.label, v, y, ind.unit || '']); }
      else { const p = val(k, id); if (p) out.push([id, DB.byId[id].name, k, ind.label, p.v, p.y, ind.unit || '']); }
    }
    return out;
  }
  function build(r) {
    if (format === 'csv') return [HEAD, ...r].map((x) => x.map(csvCell).join(',')).join('\n') + '\n';
    const sources = [...new Set(inds.map((k) => DB.ind[k].src))].map((s) => ({ id: s, name: DB.sources[s].name, license: DB.sources[s].license, attribution: DB.sources[s].attribution }));
    return JSON.stringify({ dataset: DB.meta.datasetVersion, indicators: inds.map((k) => ({ id: k, label: DB.ind[k].label, unit: DB.ind[k].unit || '', source: DB.ind[k].src })), sources, values: r.map(([id, , k, , v, y]) => ({ country: id, indicator: k, value: v, year: y })) }, null, 1);
  }

  /** Any change to the selection: the old result no longer matches it. */
  const changed = () => { sync(); if (created) { created = false; drawResult(); } };

  function drawPickers() {
    clear(indBox); clear(cBox);
    inds.forEach((k) => indBox.appendChild(h('span.dx-chip', h('span', DB.ind[k].label), h('button', { type: 'button', 'aria-label': tr('Remove {label}', { label: DB.ind[k].label }), html: icon('close'), onclick: () => { inds = inds.filter((x) => x !== k); changed(); drawPickers(); } }))));
    indBox.appendChild(combobox({ placeholder: inds.length ? tr('Add another indicator') : tr('Search indicators, e.g. life expectancy'), ariaLabel: tr('Add an indicator'), keepOpenOnEmpty: true,
      source: (t) => [{ label: '', items: (t.trim() ? searchIndicators(t, 20) : DB.indicators.slice(0, 40)).filter((i) => !inds.includes(i.id) && !isNC(i.id)).map((i) => ({ id: i.id, label: i.label, hint: DB.categories.find((c) => c.id === i.cat)?.label })) }],
      onSelect: (it, input) => { inds.push(it.id); input.value = ''; changed(); drawPickers(); } }));
    if (!countries.length) cBox.appendChild(h('span.dx-all', tr('All {entities} countries and territories', { entities: DB.entities.length })));
    countries.forEach((id) => cBox.appendChild(h('span.dx-chip', flag(id), h('span', DB.byId[id].name), h('button', { type: 'button', 'aria-label': tr('Remove {name}', { name: DB.byId[id].name }), html: icon('close'), onclick: () => { countries = countries.filter((x) => x !== id); changed(); drawPickers(); } }))));
    cBox.appendChild(combobox({ placeholder: countries.length ? tr('Add a country') : tr('Or choose countries'), ariaLabel: tr('Add a country'), source: countrySource(countries), onSelect: (it, input) => { countries.push(it.id); input.value = ''; changed(); drawPickers(); } }));
  }

  const fileRow = (path, what) => h('li', h('a.dx-url', { href: `${SITE}/api/v1/${path}`, target: '_blank', rel: 'noopener' }, `${SITE.replace('https://', '')}/api/v1/${path}`), h('span', what),
    h('button.icon-btn', { type: 'button', title: tr('Copy link'), 'aria-label': tr('Copy link to /api/v1/{path}', { path }), html: icon('link'), onclick: () => copyLink(`${SITE}/api/v1/${path}`) }));

  function drawResult() {
    clear(result);
    result.hidden = !created;
    if (!created) return;
    const r = rows();
    const url = shareUrl();
    const urlInput = h('input.input.dx-link', { type: 'text', readonly: true, value: url, 'aria-label': tr('Link to this export'), onfocus: (e) => e.target.select() });
    result.append(
      h('h2', tr('Your export')),
      h('p.dx-summary', tr('{rows} rows · {indicators} · {countries} countries · {span} · {format}', { rows: number(r.length), indicators: trn(inds.length, '{n} indicator', '{n} indicators'), countries: countries.length || DB.entities.length, span: history ? tr('every year available') : tr('latest year'), format: format.toUpperCase() })),
      h('div.dx-linkrow', urlInput,
        h('button.btn', { type: 'button', onclick: () => copyLink(url) }, h('span', { html: icon('link') }), tr('Copy link')),
        h('button.btn.btn-primary', { type: 'button', onclick: () => download(`worldshift-${inds.slice(0, 3).join('-')}.${format}`, build(r), format === 'csv' ? 'text/csv' : 'application/json') }, h('span', { html: icon('download') }), tr('Download {format}', { format: format.toUpperCase() }))),
      h('p.small.muted', tr('Anyone opening this link gets the same table, ready to download.')),
      h('h3', tr('API files for this selection')),
      h('ul.dx-api',
        inds.flatMap((k) => [fileRow(`indicators/${k}.${format === 'csv' ? 'csv' : 'json'}`, `${DB.ind[k].label}: ${format === 'csv' ? tr('latest value per country') : tr('latest value and yearly history')}`)]),
        countries.map((id) => fileRow(`countries/${id}.json`, tr('{name}: every indicator', { name: DB.byId[id].name })))),
      h('h3', tr('Preview')),
      h('div.table-wrap', h('table.data.dx-table', h('thead', h('tr', HEAD.map((x) => h('th', x)))), h('tbody', r.slice(0, 8).map((x) => h('tr', x.map((v) => h('td', String(v)))))))));
  }

  const create = () => {
    if (!inds.length) { toast(tr('Choose at least one indicator')); return; }
    created = true;
    sync();
    drawResult();
    result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  /** What the website shows and no download or API file carries. */
  function withheld() {
    const keys = Object.keys(DB.sources).filter(isNC);
    if (!keys.length) return null;
    return h('section.dx-card.dx-nc', h('h2', tr('Not in the API or downloads'), h('span.nc-badge', tr('Non-commercial'))),
      h('p', tr('These sources do not allow commercial use. Their data is shown on the website, marked as non-commercial, and is left out of every file here. Get it from the publisher, under the publisher’s terms.')),
      h('ul', keys.map((k) => h('li', h('a', { href: `#/sources?s=${k}` }, `${td(DB.sources[k].name)}: ${td(DB.sources[k].dataset)}`), h('span.muted', ` · ${DB.sources[k].license}`)))));
  }

  main.appendChild(h('div.page.dx',
    sectionHead('data', tr('Data and API'), tr('The openly licensed numbers of WorldShift, as CSV or JSON, with a link you can share. Free to reuse with the credit each source asks for.')),
    withheld(),
    h('section.dx-card',
      h('h2', tr('Choose the data')),
      h('div.dx-field', h('span.dx-l', tr('Indicators')), indBox),
      h('div.dx-field', h('span.dx-l', tr('Countries')), cBox),
      h('div.dx-row',
        h('div.dx-field', h('span.dx-l', tr('Format')), segmented([['csv', 'CSV'], ['json', 'JSON']], format, (v) => { format = v; changed(); }, tr('Format'))),
        h('label.check', h('input', { type: 'checkbox', checked: history || undefined, onchange: (e) => { history = e.target.checked; changed(); } }), tr('Every year (indicators with history)'))),
      h('div.dx-actions', h('button.btn.btn-primary.dx-create', { type: 'button', onclick: create }, tr('Create link')))),
    result,
    h('section.dx-card',
      h('h2', tr('All API endpoints')),
      h('p.muted', tr('Static JSON and CSV files, no key needed. Replace {id} with an indicator id (listed in indicators.json) or a two-letter country code, and {map} with a map listed in maps.json that has data.')),
      h('ul.dx-api',
        fileRow('index.json', tr('List of endpoints')),
        fileRow('countries.json', tr('Countries and territories')),
        fileRow('countries.csv', tr('Countries and territories, as a table')),
        fileRow('indicators.json', tr('Indicators with units and sources')),
        fileRow('indicators.csv', tr('Indicators, as a table')),
        fileRow('indicators/{id}.json', tr('One indicator: latest value per country, plus yearly history')),
        fileRow('indicators/{id}.csv', tr('One indicator: latest value per country')),
        fileRow('countries/{id}.json', tr('One country: every indicator')),
        fileRow('values.csv', tr('All latest values in one table')),
        fileRow('sources.json', tr('Sources, licences and required credits')),
        fileRow('maps.json', tr('The maps of the website, with their sources and licences')),
        fileRow('maps/{map}.json', tr('The places of a map of points (airports, power plants, dams…)')),
        fileRow('maps/{map}.csv', tr('The places of a map of points, as a table'))),
      h('p.small.muted', tr('Data keep the licence of their source (mostly CC BY 4.0, CC BY 3.0 IGO and public domain): name the source when you reuse them. The WorldShift source code is licensed separately under the Apache License 2.0.')))));
  drawPickers();
  drawResult();
}
