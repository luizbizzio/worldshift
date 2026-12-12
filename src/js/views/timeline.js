import { DB, series, isNC } from '../data.js';
import { h, clear, chip, combobox, countrySource, infoButton, icon, download } from '../ui.js';
import { go } from '../router.js';
import { lineChart, PALETTE } from '../charts.js';
import { fmt } from '../format.js';
import { store } from '../store.js';
import { setTitle, sectionHead, indicatorPicker, allowDownload, ncNote } from './common.js';
import { tr } from '../i18n.js';
import { timelineImageButton } from '../chartexport.js';

const BRIDGE = 3; // the longest run of missing years a dashed line may cross

export function render(main, route) {
  let indId = DB.ind[route.args[0]]?.ts ? route.args[0] : 'life_exp';
  let ids = (route.args[1] || '').split(',').map((x) => x.toUpperCase()).filter((x) => DB.byId[x]).slice(0, 8);
  if (!ids.length) ids = store.recent.filter((x) => DB.byId[x]).slice(0, 3);
  if (!ids.length) ids = ['CN', 'IN', 'US', 'NG'];
  let log = route.query.log === '1';
  let from = Number(route.query.from) || null;
  let gaps = route.query.gaps === '1';

  const chartEl = h('div.card.timeline-chart');
  let yearsShown = ''; // the years the chart covers, for the picture of it
  const chips = h('div.chips');
  const sync = () => go('timeline', [indId, ids.join(',')], { log: log ? '1' : '', from: from || '', gaps: gaps ? '1' : '' }, { replace: true, silent: true });

  function drawChips() {
    clear(chips);
    ids.forEach((id, i) => chips.appendChild(chip(id, { onRemove: ids.length > 1 ? () => { ids = ids.filter((x) => x !== id); sync(); drawAll(); } : null, style: { borderColor: PALETTE[i] } })));
    if (ids.length < 8) {
      const cb = combobox({ placeholder: tr('Add a country…'), source: countrySource(ids), ariaLabel: tr('Add a country'), onSelect: (it, input) => { ids.push(it.id); input.value = ''; sync(); drawAll(); } });
      cb.classList.add('add-country');
      chips.appendChild(cb);
    }
  }
  function drawChart() {
    const ind = DB.ind[indId];
    setTitle(tr('Timeline: {label}', { label: ind.label }));
    clear(chartEl);
    const ser = ids.map((id, i) => ({ id, label: DB.byId[id].name, color: PALETTE[i], points: series(indId, id) || [] }));
    const years = ser.flatMap((s) => s.points.filter((p) => p[1] !== null).map((p) => p[0]));
    const minY = years.length ? Math.min(...years) : 1960;
    const maxY = years.length ? Math.max(...years) : 2025;
    yearsShown = `${from ? Math.max(from, minY) : minY}–${maxY}`;
    const startSel = h('select.select.sel-sm', { 'aria-label': tr('Start year'), onchange: (e) => { from = Number(e.target.value) || null; sync(); drawChart(); } },
      h('option', { value: '' }, tr('From {minY}', { minY })), [1970, 1980, 1990, 2000, 2010].filter((y) => y > minY && y < maxY - 3).map((y) => h('option', { value: y, selected: y === from }, tr('From {y}', { y }))));
    allowDownload(csvBtn, indId);
    allowDownload(imgBtn, indId);
    if (isNC(indId)) chartEl.appendChild(ncNote(indId));
    chartEl.appendChild(h('div.row.row-wrap.tl-head', h('h2', ind.label), infoButton(ind), h('span.spacer'), startSel,
      h('label.check', h('input', { type: 'checkbox', checked: gaps || undefined, onchange: (e) => { gaps = e.target.checked; sync(); drawChart(); } }), tr('Connect gaps up to {BRIDGE} years', { BRIDGE: ind.bridge || BRIDGE })),
      h('label.check', h('input', { type: 'checkbox', checked: log || undefined, disabled: !ser.every((s) => s.points.every((p) => p[1] === null || p[1] > 0)) || undefined, onchange: (e) => { log = e.target.checked; sync(); drawChart(); } }), tr('Log scale'))));
    chartEl.appendChild(lineChart(ser, { ind, log, legend: true, bridge: gaps ? ind.bridge || BRIDGE : 0, height: 360, label: ind.label, yearRange: from ? [Math.max(from, minY), maxY] : null }));
    const missing = ser.filter((s) => !s.points.some((p) => p[1] !== null));
    chartEl.appendChild(h('p.small.muted.tl-note', gaps ? tr('Dashed lines cross gaps of up to {BRIDGE} years between two real values. No value is estimated for those years, and longer gaps stay open. ', { BRIDGE: ind.bridge || BRIDGE }) : tr('Gaps mean the source has no value for that year; lines are not drawn across missing years. '), missing.length ? tr('No history for {names}.', { names: missing.map((s) => s.label).join(', ') }) : ''));
  }
  const csvBtn = h('button.btn.btn-sm', { type: 'button', onclick: () => exportCSV(), html: `${icon('download')}<span>${tr('Download CSV')}</span>` });
  const imgBtn = timelineImageButton(() => ({ indId, ids, chartEl, years: yearsShown }));
  function drawAll() { drawChips(); drawChart(); }
  const exportCSV = () => {
    const ind = DB.ind[indId];
    const years = new Set();
    const per = ids.map((id) => Object.fromEntries((series(indId, id) || []).map((p) => [p[0], p[1]])));
    per.forEach((m) => Object.keys(m).forEach((y) => years.add(Number(y))));
    const ys = [...years].sort();
    download(`worldshift-timeline-${indId}.csv`, `year,${ids.map((id) => `"${DB.byId[id].name}"`).join(',')}\n` + ys.map((y) => [y, ...per.map((m) => m[y] ?? '')].join(',')).join('\n') + `\n\n"${ind.label} (${ind.unit || ind.fmt}). Source: ${DB.sources[ind.src].name}, ${ind.code}. Empty = no data."\n`, 'text/csv'); // i18n-ignore
  };

  main.appendChild(h('div.page.timeline',
    sectionHead('timeline', tr('Timeline'), tr('How countries changed over the years, one indicator at a time.'), csvBtn, imgBtn),
    h('div.toolbar', h('div.field.field-ind', h('span.field-label', tr('Indicator')), indicatorPicker(indId, (v) => { indId = v; sync(); drawChart(); }, { filter: (i) => i.ts }))),
    chips, chartEl));
  drawAll();
}
