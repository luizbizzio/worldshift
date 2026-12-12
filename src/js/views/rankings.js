import { embedButton } from '../embed.js';
import { DB, series, isNC } from '../data.js';
import { h, clear, flag, infoButton, download, icon } from '../ui.js';
import { go } from '../router.js';
import { fmt } from '../format.js';
import { rank, yearsOf } from '../engine/ranking.js';
import { setTitle, sectionHead, indicatorPicker, regionSelect, allowDownload, ncNote } from './common.js';
import { tr } from '../i18n.js';
import { rankingImageButton } from '../chartexport.js';

export function render(main, route) {
  let indId = DB.ind[route.args[0]] && DB.ind[route.args[0]].rank !== false ? route.args[0] : 'life_exp';
  let region = route.query.r || '';
  let order = route.query.o === 'asc' ? 'asc' : 'desc';
  let sov = route.query.sov !== '0';
  let year = route.query.y ? Number(route.query.y) : null;
  const listEl = h('div.rank-list');
  const head = h('div.rank-head');
  const yearSel = h('select.select', { 'aria-label': tr('Reference year'), onchange: (e) => { year = e.target.value ? Number(e.target.value) : null; sync(); draw(); } });
  const sync = () => go('rankings', [indId], { r: region, o: order === 'asc' ? 'asc' : '', sov: sov ? '' : '0', y: year || '' }, { replace: true, silent: true });

  function fillYears() {
    clear(yearSel);
    yearSel.appendChild(h('option', { value: '' }, tr('Latest available')));
    if (DB.ind[indId].ts) for (const y of yearsOf(indId, series).slice(0, 66)) yearSel.appendChild(h('option', { value: y, selected: y === year }, String(y)));
    yearSel.disabled = !DB.ind[indId].ts;
  }

  const csvBtn = h('button.btn.btn-sm', { type: 'button', onclick: () => exportCSV(), html: `${icon('download')}<span>${tr('Download CSV')}</span>` });

  // how many countries go on the picture of the list: the first 10, 25, 50 or 100, or all of them
  const topSel = h('select.select.sel-sm', { 'aria-label': tr('Countries in the image') },
    [10, 25, 50, 100].map((n) => h('option', { value: n, selected: n === 25 || undefined }, tr('Top {n}', { n }))), h('option', { value: 0 }, tr('All countries')));
  const imgBtn = rankingImageButton(() => ({ indId, page: document.querySelector('.page.rankings'), top: Number(topSel.value) }));

  function draw() {
    const ind = DB.ind[indId];
    allowDownload(csvBtn, indId);
    allowDownload(imgBtn, indId);
    topSel.disabled = imgBtn.disabled;
    setTitle(tr('Ranking: {label}', { label: ind.label }));
    clear(head); clear(listEl);
    const { rows, missing } = rank(indId, { region, sovereignOnly: sov, order, year });
    head.appendChild(h('div', h('div.row', h('h2', ind.label), infoButton(ind)), h('p.small.muted', `${ind.desc} ${tr('{n} ranked', { n: rows.length })}${missing.length ? tr(', {missing} without data', { missing: missing.length }) : ''}${year ? tr(' · year {year}', { year }) : tr(' · latest available year per country')}.`)));
    if (isNC(indId)) listEl.appendChild(ncNote(indId));
    if (!rows.length) { listEl.appendChild(h('div.empty', tr('No data for this selection.'))); return; }
    const max = Math.max(...rows.map((r) => Math.abs(r.v)));
    const min = Math.min(...rows.map((r) => r.v));
    const ol = h('ol.ranks');
    for (const r of rows) {
      const e = DB.byId[r.id];
      const w = min < 0 ? (Math.abs(r.v) / Math.max(max, Math.abs(min))) * 100 : (r.v / (max || 1)) * 100;
      ol.appendChild(h('li.rk', h('span.rk-n', String(r.rank)), h('a.rk-c', { href: `#/explore/${r.id}` }, flag(r.id), h('span', e.name)), h('span.rk-bar', h('span', { class: r.v < 0 ? 'neg' : '', style: { width: Math.max(0.6, w) + '%' } })), h('span.rk-v', fmt(ind, r.v, { short: true })), h('span.year', ind.static ? '' : String(r.y))));
    }
    listEl.appendChild(ol);
    if (missing.length) listEl.appendChild(h('details.missing', h('summary', tr('No data for {missing} countries', { missing: missing.length })), h('p.small.muted', missing.map((id) => DB.byId[id].name).join(', '))));
    listEl.appendChild(h('p.note', { style: { marginTop: '16px' } }, tr('A ranking orders countries on one indicator only. It does not say which country is better overall, and small differences are often within measurement error. Ties share a rank.')));
  }

  const orderBtn = h('button.btn', { type: 'button', onclick: () => { order = order === 'desc' ? 'asc' : 'desc'; orderBtn.textContent = order === 'desc' ? tr('Highest first ↓') : tr('Lowest first ↑'); sync(); draw(); } }, order === 'desc' ? tr('Highest first ↓') : tr('Lowest first ↑'));
  const exportCSV = () => {
    const { rows } = rank(indId, { region, sovereignOnly: sov, order, year });
    const ind = DB.ind[indId];
    download(`worldshift-ranking-${indId}.csv`, 'rank,country,iso2,value,year\n' + rows.map((r) => `${r.rank},"${DB.byId[r.id].name}",${r.id},${r.v},${r.y}`).join('\n') + `\n\nSource: ${DB.sources[ind.src].name} (${ind.code}), ${DB.sources[ind.src].license}\n`, 'text/csv');
  };
  main.appendChild(h('div.page.rankings',
    sectionHead('rankings', tr('Rankings'), tr('Countries ordered by one indicator, for any year with data.'), csvBtn, topSel, imgBtn, embedButton(null, { text: true })),
    h('div.toolbar.rank-controls',
      h('div.field.field-ind', h('span.field-label', tr('Indicator')), indicatorPicker(indId, (v) => { indId = v; year = null; fillYears(); sync(); draw(); }, { filter: (i) => i.rank !== false })),
      h('label.field', tr('Region'), regionSelect(region, (v) => { region = v; sync(); draw(); })),
      h('label.field', tr('Year'), yearSel),
      h('div.field', h('span.field-label', tr('Order')), orderBtn),
      h('label.check', { style: { alignSelf: 'flex-end', paddingBottom: '8px' } }, h('input', { type: 'checkbox', checked: sov || undefined, onchange: (e) => { sov = e.target.checked; sync(); draw(); } }), tr('Sovereign states only'))),
    head, listEl));
  fillYears();
  draw();
}
