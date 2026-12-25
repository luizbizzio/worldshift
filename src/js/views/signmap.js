// /map/signlanguages: the sign language of each country, coloured by its family, and the years of the
// laws that recognise it. Countries whose law does not are in a quieter shade of the same colour.
import { DB } from '../data.js';
import { h, clear, flagHTML, esc } from '../ui.js';
import { createMap } from '../map.js';
import { loadLayer } from '../maplayers.js';
import { number } from '../format.js';
import { countryFocus } from './countrycard.js';
import { metaLine, descLine, layerTip } from './layermap.js';
import { tr } from '../i18n.js';

const FAMILIES = {
  French: [tr('French family'), '#4695fc'], British: [tr('British family'), '#ffdc34'], Arab: [tr('Arab family'), '#05cfa2'], Russian: [tr('Russian family'), '#ec5d80'],
  Spanish: [tr('Spanish family'), '#c77a05'], German: [tr('German family'), '#8bf596'], Japanese: [tr('Japanese family'), '#77e0ff'], Swedish: [tr('Swedish family'), '#a33cf5'],
  'South Asian': [tr('South Asian family'), '#faa85c'], '': [tr('Another family, or none known'), '#9d978d'],
};
const LAND = '#1b222d';
/** A colour mixed with that of the land, for the countries without a law. */
const quiet = (c) => `#${[1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * 0.42 + parseInt(LAND.slice(i, i + 2), 16) * 0.58).toString(16).padStart(2, '0')).join('')}`;

export function signMap(page, route, m) {
  let by = {}, gone = false, alone = null;
  const box = h('div.map-wrap.map-layer.map-signs');
  const legend = h('div.ml-legend', tr('Loading the data…'));
  const after = h('div');
  page.append(descLine(m), box, legend, metaLine(m), after);

  const colour = (e) => { const c = FAMILIES[e.l[0][1]][1]; return e.y ? c : quiet(c); };
  const fill = (id) => {
    const e = by[id];
    if (!e) return null;
    if (alone === '#law' ? !e.y : alone != null && !e.l.some(([, f]) => f === alone)) return LAND;
    return colour(e);
  };
  const law = (e) => (e.y ? tr('Recognised in law in {year}', { year: e.y[0] }) : tr('No law on the list'));
  const map = createMap(box, { globe: true, exportable: true, fill,
    tip: (id) => (DB.byId[id] && legend.children.length ? layerTip({ id, lines: by[id] ? [by[id].l.map(([n]) => n).join(' · '), law(by[id]), FAMILIES[by[id].l[0][1]][0]] : [tr('No national sign language on record')] }) : null),
    onSelect: (id) => focus.select(id),
  });
  const focus = countryFocus(box, map, (id) => {
    const e = by[id];
    if (!e) return { rows: [], note: tr('No national sign language on record') };
    return { rows: [...e.l.map(([n, f]) => [n, FAMILIES[f][0]]), [tr('Recognised in law'), e.y ? e.y.join(', ') : tr('No law on the list')]] };
  }, route.query.country);

  function draw() {
    const list = Object.entries(by);
    map.update({ fill });
    clear(legend);
    const key = (k, label, color, n) => h(`button.ml-key${alone != null && alone !== k ? '.off' : ''}`, { type: 'button', 'aria-pressed': String(alone === k || alone == null), title: tr('Click a class to see it alone'), onclick: () => { alone = alone === k ? null : k; const at = [...legend.children].indexOf(document.activeElement); draw(); legend.children[at]?.focus(); } },
      h('i.ml-sw', { style: { background: color, width: '12px', height: '12px' } }), h('span', label), h('span.muted', number(n)));
    legend.append(...Object.entries(FAMILIES).map(([f, [label, color]]) => key(f, label, color, list.filter(([, e]) => e.l[0][1] === f).length)),
      key('#law', tr('Recognised in law (stronger colours)'), 'linear-gradient(90deg, #4695fc 50%, #2d5284 50%)', list.filter(([, e]) => e.y).length));
  }
  function table() {
    clear(after);
    const list = Object.entries(by).sort(([a], [b]) => DB.byId[a].name.localeCompare(DB.byId[b].name));
    after.append(h('section.ml-top.sign-table', h('h2', tr('Sign language of each country')), h('div.table-wrap', h('table.data',
      h('thead', h('tr', h('th', tr('Country')), h('th', tr('Sign language')), h('th', tr('Family')), h('th.v', tr('Recognised in law')))),
      h('tbody', list.map(([id, e]) => h('tr', h('td', h('a', { href: `#/explore/${id}`, html: `${flagHTML(id)} <span>${esc(DB.byId[id].name)}</span>` })), h('td', e.l.map(([n]) => h('div', n))), h('td', FAMILIES[e.l[0][1]][0]), h('td.v', e.y ? String(e.y[0]) : tr('No law on the list')))))))));
  }
  loadLayer(m.id).then((d) => {
    if (gone) return;
    by = Object.fromEntries(Object.entries(d.by).filter(([id]) => DB.byId[id]));
    draw();
    table();
    focus.refresh();
  }).catch(() => { if (!gone) legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; };
}
