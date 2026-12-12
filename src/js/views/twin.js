// Country twins: the countries whose statistics are closest to a chosen country, or the most
// opposite ones. Distance = average gap in standard deviations (see engine/similarity.js).
//   /twin/FR?g=economy,health&mode=opposite&with=DE
import { DB, val } from '../data.js';
import { h, flag, clear, countryPicker, icon, segmented } from '../ui.js';
import { go } from '../router.js';
import { store } from '../store.js';
import { fmt, number } from '../format.js';
import { TWIN_GROUPS, twins, twinIndicators, distance, MIN_SHARED, MIN_OVERLAP } from '../engine/similarity.js';
import { setTitle, sectionHead } from './common.js';
import { tr, td } from '../i18n.js';

const DEFAULT_GROUPS = ['economy', 'society', 'health', 'education'];
const GROUP_ICON = { economy: 'economy', society: 'society', geography: 'geography', infrastructure: 'infrastructure', education: 'education', health: 'health', environment: 'environment' };
/** 0 SD apart → 100% alike; 2.5 SD or more → 0%. */
const alike = (d) => Math.max(0, Math.round(100 * (1 - d / 2.5)));

export function render(main, route) {
  let id = route.args[0]?.toUpperCase();
  if (id && !DB.byId[id]) id = null;
  if (!id) id = store.recent[0] || 'FR';
  let groups = (route.query.g ? route.query.g.split(',') : DEFAULT_GROUPS).filter((g) => TWIN_GROUPS.some((x) => x.id === g));
  let sov = route.query.sov !== '0';
  let opposite = route.query.mode === 'opposite';
  let other = DB.byId[route.query.with?.toUpperCase()] ? route.query.with.toUpperCase() : null;
  const sync = () => go('twin', [id], { g: groups.join(','), sov: sov ? '' : '0', mode: opposite ? 'opposite' : '', with: other || '' }, { replace: true, silent: true });
  const title = () => setTitle(opposite ? tr('Opposites of {name}', { name: DB.byId[id].name }) : tr('Twins of {name}', { name: DB.byId[id].name }));
  title();

  const results = h('div.tw2-results');
  const detailEl = h('div.tw2-detail');
  const picker = countryPicker({ value: id, label: tr('Country'), onChange: (v) => { id = v; other = null; sync(); title(); draw(); } });
  const chips = h('div.tw2-groups', { role: 'group', 'aria-label': tr('Compare on') });
  const chosen = h('span.tw2-chosen');
  const setGroups = (next) => { groups = next; sync(); drawChips(); draw(); };
  const drawChips = () => {
    clear(chips);
    for (const g of TWIN_GROUPS) {
      const on = groups.includes(g.id);
      const n = twinIndicators([g.id]).length;
      chips.appendChild(h('button.tw2-g', { type: 'button', 'aria-pressed': String(on), style: { '--cat': `var(--cat-${GROUP_ICON[g.id]})` }, onclick: () => setGroups(on ? groups.filter((x) => x !== g.id) : [...groups, g.id]) },
        h('span.tw2-g-ic', { html: icon(GROUP_ICON[g.id] || 'info') }),
        h('span.tw2-g-txt', h('b', g.label), h('small', tr('{n} indicators', { n }))),
        h('span.tw2-g-on', { html: icon('check'), 'aria-hidden': 'true' })));
    }
    chosen.textContent = groups.length ? tr('{groups} of {TWIN_GROUPS} categories, {groups2} indicators', { groups: groups.length, TWIN_GROUPS: TWIN_GROUPS.length, groups2: twinIndicators(groups).length }) : tr('Choose at least one category');
  };

  function draw() {
    clear(results);
    const r = twins(id, groups, { limit: 12, sovereignOnly: sov, opposite });
    if (r.error) { results.appendChild(h('div.empty', r.error)); drawDetail(); return; }
    if (!other || !r.results.some((t) => t.id === other)) other = r.results[0]?.id || null;
    results.appendChild(h('p.tw2-note', tr('{considered} countries compared on up to {available} indicators.', { considered: r.considered, available: r.available })));
    results.appendChild(h('ol.tw2-list', r.results.map((t, i) => {
      const pct = alike(t.distance);
      return h('li', h(`button.tw2-card${t.id === other ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(t.id === other), onclick: () => { other = t.id; sync(); draw(); } },
        h('span.tw2-rank', String(i + 1)), flag(t.id, 'md'),
        h('span.tw2-name', h('b', DB.byId[t.id].name), h('small', td(DB.byId[t.id].subregion || DB.byId[t.id].continent))),
        h('span.tw2-score', h('b', `${pct}%`), h('small', tr('alike'))),
        h('span.tw2-meter', h('i', { style: { width: `${pct}%` } }))));
    })));
    drawDetail();
  }

  function drawDetail() {
    clear(detailEl);
    if (!other || !groups.length) return;
    const d = distance(id, other, groups);
    if (!d) { detailEl.appendChild(h('div.empty', tr('Not enough shared data for these two countries.'))); return; }
    const sorted = [...d.contrib].sort((x, y) => x.diff - y.diff);
    const row = (c) => {
      const ind = DB.ind[c.id], va = val(c.id, id), vb = val(c.id, other);
      return h('tr', h('td', ind.label), h('td.v', fmt(ind, va.v, { short: true })), h('td.v', fmt(ind, vb.v, { short: true })));
    };
    detailEl.append(
      h('div.tw2-pair',
        h('div.tw2-who', flag(id, 'md'), h('b', DB.byId[id].name)),
        h('div.tw2-big', h('b', `${alike(d.distance)}%`), h('span', tr('alike · {distance} SD apart on {shared} indicators', { distance: number(d.distance, 2), shared: d.shared }))),
        h('div.tw2-who', flag(other, 'md'), h('b', DB.byId[other].name))),
      h('div.tw2-bars', Object.entries(d.groups).map(([g, v]) => h('div.tw2-bar', h('span.tw2-bar-l', h('span', { html: icon(GROUP_ICON[g] || 'info') }), TWIN_GROUPS.find((x) => x.id === g).label), h('span.tw2-bar-t', h('i', { style: { width: `${alike(v)}%` } })), h('span.tw2-bar-v', `${alike(v)}%`)))),
      h('div.tw2-tables',
        h('div', h('h4', tr('Most alike')), h('table.data.small-table', h('thead', h('tr', h('th', ''), h('th.v', DB.byId[id].name), h('th.v', DB.byId[other].name))), h('tbody', sorted.slice(0, 5).map(row)))),
        h('div', h('h4', tr('Most different')), h('table.data.small-table', h('thead', h('tr', h('th', ''), h('th.v', DB.byId[id].name), h('th.v', DB.byId[other].name))), h('tbody', sorted.slice(-5).reverse().map(row))))),
      h('div.tw2-actions', h('a.btn.btn-sm', { href: `#/compare/${id},${other}` }, tr('Compare in detail')), h('a.btn.btn-sm', { href: `#/shift/${id}/${other}` }, tr('Shift')), h('a.btn.btn-sm.btn-ghost', { href: `#/explore/${other}` }, tr('About {name}', { name: DB.byId[other].name }))));
  }

  main.appendChild(h('div.page.page-wide.tw2',
    sectionHead('twin', tr('Country twins'), tr('Which countries have the most similar statistics, and which are the most opposite.')),
    h('section.tw2-panel', { 'aria-label': tr('Settings') },
      h('div.tw2-prow.tw2-controls',
        h('div.field.tw2-pick', h('span.field-label', tr('Country')), picker),
        h('div.field', h('span.field-label', tr('Show')), segmented([['twin', tr('Most alike')], ['opposite', tr('Most opposite')]], opposite ? 'opposite' : 'twin', (v) => { opposite = v === 'opposite'; other = null; sync(); title(); draw(); }, tr('Show'))),
        h('label.check.tw2-sov', h('input', { type: 'checkbox', checked: sov || undefined, onchange: (e) => { sov = e.target.checked; sync(); draw(); } }), tr('Sovereign states only'))),
      h('div.tw2-prow',
        h('div.tw2-phead', h('h2', tr('Compare on')), chosen,
          h('span.tw2-quick',
            h('button.btn.btn-sm', { type: 'button', onclick: () => setGroups(TWIN_GROUPS.map((g) => g.id)) }, tr('All')),
            h('button.btn.btn-sm', { type: 'button', onclick: () => setGroups([...DEFAULT_GROUPS]) }, tr('Reset')))),
        chips)),
    h('div.tw2-main', results, detailEl),
    h('details.method.card-flat', h('summary', h('b', tr('How it is calculated'))),
      h('ol.small',
        h('li', tr('Each indicator is standardised across all countries with data (distance from the mean in standard deviations, after a log transform for very skewed indicators such as population). Values are capped at ±3.')),
        h('li', tr('Only indicators available for both countries are compared; missing values are never filled in.')),
        h('li', tr('Each category counts equally, whatever its number of indicators.')),
        h('li', tr("A country is listed only if it shares at least {MIN_SHARED} indicators and {MIN_OVERLAP}% of the chosen country's indicators. “Alike” is 100% at no difference and 0% at 2.5 standard deviations or more.", { MIN_SHARED, MIN_OVERLAP: MIN_OVERLAP * 100 }))))));
  drawChips();
  draw();
}
