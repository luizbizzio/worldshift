import { embedButton } from '../embed.js';
import { DB, val, series, isNC } from '../data.js';
import { h, icon, flag, clear, combobox, countrySource, download, infoButton, segmented, ncBadge } from '../ui.js';
import { go } from '../router.js';
import { fmt, minutesToOffset, WEEKDAYS, clockText } from '../format.js';
import { lineChart, barList, PALETTE } from '../charts.js';
import { UNIT_NAMES, MEASURE_NAMES, CAL_NAMES, mainEmergency } from '../engine/shift.js';
import { setTitle, sectionHead } from './common.js';
import { weekendText } from './explore.js';
import { store } from '../store.js';
import { tr, td, languageLabel } from '../i18n.js';

import { imageButton } from '../imageframe.js';
import { tableCanvas, flagImage, sourcesCredit } from '../cardexport.js';

const MAX = 5;
const LIMIT = 36; // the indicators that go on the picture
const STRIP = 600, STRIP_PAD = 8; // width and side padding of a strip, in its own units
const DEFAULT = ['US', 'DE', 'JP', 'BR'];

export function render(main, route) {
  let ids = (route.args[0] || '').split(',').map((x) => x.toUpperCase()).filter((x) => DB.byId[x]).slice(0, MAX);
  if (!route.args[0]) {
    const pref = store.recent.filter((x) => DB.byId[x]);
    ids = [...new Set(pref)].slice(0, 3);
    if (ids.length < 2) ids = DEFAULT;
  }
  let cat = route.query.cat || 'all';
  let sortDiff = route.query.sort === 'diff';
  let mode = route.query.v === 'table' ? 'table' : 'chart';
  let open = route.query.i || null;
  setTitle(tr('Compare {names}', { names: ids.map((i) => DB.byId[i].name).join(', ') }));

  const page = h('div.page.page-wide.compare.cmp2');
  main.appendChild(page);
  const cardsEl = h('div.cmp2-cards');
  const bodyEl = h('div.cmp2-body');
  const syncUrl = () => go('compare', [ids.join(',')], { cat: cat !== 'all' ? cat : '', sort: sortDiff ? 'diff' : '', v: mode === 'table' ? 'table' : '', i: open || '' }, { replace: true, silent: true });
  const remove = (id) => { ids = ids.filter((x) => x !== id); syncUrl(); drawAll(); };
  const color = (i) => PALETTE[i % PALETTE.length];

  function drawCards() {
    clear(cardsEl);
    ids.forEach((id, i) => cardsEl.appendChild(h('div.cmp2-card',
      h('a.cmp2-card-main', { href: `#/explore/${id}` }, h('span.cmp2-flag', flag(id, 'md'), h('span.cmp2-key', { style: { background: color(i) }, 'aria-hidden': 'true' })), h('b', DB.byId[id].name)),
      ids.length > 1 ? h('button.cmp-x', { type: 'button', title: tr('Remove {name}', { name: DB.byId[id].name }), 'aria-label': tr('Remove {name} from the comparison', { name: DB.byId[id].name }), html: icon('close'), onclick: () => remove(id) }) : null)));
    if (ids.length < MAX) {
      const cb = combobox({ placeholder: tr('Add a country ({ids} of {MAX})', { ids: ids.length, MAX }), source: countrySource(ids), ariaLabel: tr('Add a country to the comparison'), onSelect: (it, input) => { ids.push(it.id); input.value = ''; syncUrl(); drawAll(); } });
      cb.classList.add('add-country');
      cardsEl.appendChild(cb);
    }
  }

  // one select for the category: 15 choices never crowd the header
  const nIn = (c) => DB.indicators.filter((i) => (c === 'all' || i.cat === c) && i.cmp !== 'none' && !i.mix).length;
  const catsEl = h('select.select.cmp2-cat-select', { 'aria-label': tr('Category'), onchange: (e) => { cat = e.target.value; open = null; syncUrl(); drawBody(); } },
    [{ id: 'all', label: tr('All categories') }, ...DB.categories].map((c) => h('option', { value: c.id, selected: c.id === cat }, `${c.label} (${nIn(c.id)})`)));
  function drawCats() { catsEl.value = cat; }

  function rowsFor() {
    const inds = DB.indicators.filter((i) => (cat === 'all' || i.cat === cat) && i.cmp !== 'none' && !i.mix);
    const rows = inds.map((ind) => {
      const vals = ids.map((id) => val(ind.id, id));
      const present = vals.filter(Boolean).map((p) => p.v);
      let spread = 0;
      if (present.length >= 2) {
        const mx = Math.max(...present), mn = Math.min(...present);
        if (ind.cmp === 'ratio') spread = mn > 0 ? Math.log(mx / mn) : 0;
        else if (ind.cmp === 'pp') spread = (mx - mn) / 25;
        else spread = ((mx - mn) / (Math.max(Math.abs(mx), Math.abs(mn)) || 1)) * 2;
      }
      return { ind, vals, spread, n: present.length };
    }).filter((r) => r.n > 0);
    const order = Object.fromEntries(DB.categories.map((c, i) => [c.id, i]));
    if (sortDiff) rows.sort((a, b) => b.spread - a.spread);
    else rows.sort((a, b) => order[a.ind.cat] - order[b.ind.cat]);
    return rows;
  }

  /** Where each country sits among all countries: a strip with every country as a faint tick. */
  const worldCache = new Map();
  function world(ind) {
    if (worldCache.has(ind.id)) return worldCache.get(ind.id);
    const all = DB.entities.map((e) => val(ind.id, e.id)?.v).filter((v) => v != null).sort((a, b) => a - b);
    const useLog = ind.log && all[0] > 0;
    const tf = useLog ? Math.log10 : (v) => v;
    const lo = tf(all[0]), hi = tf(all[all.length - 1]);
    const x = (v) => (hi === lo ? 0.5 : (tf(v) - lo) / (hi - lo));
    // one tick per country, all in a single path: a page has well over a hundred of these strips
    const ticks = all.map((v) => `M${(STRIP_PAD + x(v) * (STRIP - 2 * STRIP_PAD)).toFixed(1)} 10v10`).join('');
    const w = { all, x, ticks, median: all[Math.floor(all.length / 2)], log: useLog };
    worldCache.set(ind.id, w);
    return w;
  }
  function strip(r) {
    const w = world(r.ind);
    const W = STRIP, P = STRIP_PAD;
    const X = (v) => P + w.x(v) * (W - 2 * P);
    let s = `<svg viewBox="0 0 ${W} 30" class="cmp2-svg" preserveAspectRatio="none" aria-hidden="true"><line x1="${P}" x2="${W - P}" y1="15" y2="15" class="cmp2-axis"/>`;
    s += `<path class="cmp2-tick" d="${w.ticks}"/>`;
    s += `<line x1="${X(w.median).toFixed(1)}" x2="${X(w.median).toFixed(1)}" y1="5" y2="25" class="cmp2-med"/>`;
    r.vals.forEach((p, i) => { if (p) s += `<circle cx="${X(p.v).toFixed(1)}" cy="15" r="7" style="fill:${color(i)}" class="cmp2-dot"/>`; });
    return h('div.cmp2-strip', { html: s + '</svg>' });
  }

  function chartView(rows) {
    const list = h('div.cmp2-rows');
    let lastCat = null;
    for (const r of rows) {
      if (!sortDiff && cat === 'all' && r.ind.cat !== lastCat) {
        lastCat = r.ind.cat;
        list.appendChild(h('h3.cmp2-group', { style: { '--cat': `var(--cat-${lastCat})` } }, h('span', { html: icon(lastCat) }), DB.categories.find((c) => c.id === lastCat).label));
      }
      const present = r.vals.filter(Boolean).map((p) => p.v);
      const mx = Math.max(...present);
      const row = h(`div.cmp2-row${open === r.ind.id ? '.open' : ''}`,
        h('button.cmp2-row-h', { type: 'button', 'aria-expanded': String(open === r.ind.id), onclick: () => { open = open === r.ind.id ? null : r.ind.id; syncUrl(); drawBody(); } },
          h('span.cmp2-label', r.ind.label, ' ', ncBadge(r.ind.id, { short: true })),
          strip(r),
          h('span.cmp2-vals', r.vals.map((p, i) => h(`span.cmp2-v${present.length > 1 && p && p.v === mx ? '.hi' : ''}`, { title: `${DB.byId[ids[i]].name}: ${p ? fmt(r.ind, p.v) + (r.ind.static ? '' : ` (${p.y})`) : tr('no data')}` },
            h('i', { style: { background: color(i) } }), p ? fmt(r.ind, p.v, { short: true }) : h('span.na', tr('n/a')))))));
      if (open === r.ind.id) row.appendChild(detail(r));
      list.appendChild(row);
    }
    return [h('p.cmp2-how', h('span.cmp2-how-tick'), tr('every country'), h('span.cmp2-how-med'), tr('world median'), h('span.cmp2-how-dot'), tr('your countries · click a row for details')), list];
  }

  function detail(r) {
    const ind = r.ind;
    const items = ids.map((id, i) => { const p = val(ind.id, id); return { id, v: p?.v ?? null, y: p?.y, color: color(i) }; });
    return h('div.cmp2-detail',
      h('div.cmp2-detail-h', h('p.small.muted', ind.desc), infoButton(ind)),
      h('div.chart-split',
        h('div', barList(items, ind, { max: ind.cmp === 'pp' ? Math.max(100, ...items.map((x) => x.v || 0)) : undefined })),
        ind.ts ? h('div', lineChart(ids.map((id, i) => ({ id, label: DB.byId[id].name, color: color(i), points: series(ind.id, id) || [] })), { ind, height: 220, log: ind.log, label: ind.label })) : null));
  }

  function tableView(rows) {
    const thead = h('thead', h('tr', h('th', tr('Indicator')), ids.map((id, i) => h('th.v', h('span.th-country', h('i.cmp2-th-key', { style: { background: color(i) } }), flag(id), DB.byId[id].name)))));
    const tbody = h('tbody');
    let lastCat = null;
    for (const r of rows) {
      if (!sortDiff && cat === 'all' && r.ind.cat !== lastCat) {
        lastCat = r.ind.cat;
        tbody.appendChild(h('tr.group', h('th', { colspan: ids.length + 1 }, DB.categories.find((c) => c.id === lastCat).label)));
      }
      const present = r.vals.filter(Boolean).map((p) => p.v);
      const mx = Math.max(...present), mn = Math.min(...present);
      tbody.appendChild(h('tr',
        h('td', h('div.ind-label', h('span', r.ind.label), infoButton(r.ind))),
        r.vals.map((p) => h('td.v', p ? [h(`span${present.length > 1 && p.v === mx ? '.hi' : present.length > 1 && p.v === mn ? '.lo' : ''}`, fmt(r.ind, p.v, { short: true })), r.ind.static ? null : h('span.year', ' ' + p.y)] : h('span.na', tr('n/a'))))));
    }
    return h('div.table-wrap', h('table.data.compare-table', thead, tbody));
  }

  function drawBody() {
    clear(bodyEl);
    if (cat === 'standards') { bodyEl.appendChild(standardsCompare(ids)); return; }
    const rows = rowsFor();
    if (!rows.length) { bodyEl.appendChild(h('div.empty', tr('No data for these countries in this category.'))); return; }
    bodyEl.append(...[].concat(mode === 'table' ? tableView(rows) : chartView(rows)));
  }

  function exportCSV() {
    const esc = (s) => (/[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
    let csv = ['indicator', 'unit', ...ids.flatMap((id) => [tr('{name} value', { name: DB.byId[id].name }), tr('{name} year', { name: DB.byId[id].name })]), 'source'].map(esc).join(',') + '\n';
    const held = [];
    for (const ind of DB.indicators.filter((i) => i.cmp !== 'none')) {
      const vs = ids.map((id) => val(ind.id, id));
      if (!vs.some(Boolean)) continue;
      if (isNC(ind.id)) { held.push(ind.label); continue; }
      csv += [ind.label, ind.unit || ind.fmt, ...vs.flatMap((p) => (p ? [p.v, p.y] : ['', ''])), `${DB.sources[ind.src].name}: ${ind.code}`].map(esc).join(',') + '\n';
    }
    if (held.length) csv += `\n"Left out, non-commercial licences (see the website): ${held.join('; ')}"\n`; // i18n-ignore
    download(`worldshift-compare-${ids.join('-').toLowerCase()}.csv`, csv, 'text/csv');
  }

  /** The comparison on screen as a picture: the rows of the category chosen, the highest value in bold. */
  async function makeImage() {
    const flags = await Promise.all(ids.map(flagImage));
    const cols = ids.map((id, i) => ({ label: DB.byId[id].name, color: color(i), flag: flags[i] }));
    const catName = cat === 'all' ? tr('All categories') : DB.categories.find((c) => c.id === cat)?.label || '';
    let rows, total, used = [];
    if (cat === 'standards') {
      rows = [...bodyEl.querySelectorAll('tbody tr')].map((tr_) => ({ label: tr_.querySelector('th').textContent.trim(), cells: [...tr_.querySelectorAll('td')].map((td_) => (td_.querySelector('.na') ? '' : td_.textContent.trim())) }));
      total = rows.length;
    } else {
      // what the website shows but does not offer for download (non-commercial licences) is not offered here either
      const all = rowsFor().filter((r) => !isNC(r.ind.id));
      total = all.length;
      rows = [];
      let lastCat = null;
      for (const r of all.slice(0, LIMIT)) {
        if (!sortDiff && cat === 'all' && r.ind.cat !== lastCat) { lastCat = r.ind.cat; rows.push({ group: DB.categories.find((c) => c.id === lastCat).label }); }
        const present = r.vals.filter(Boolean).map((p) => p.v), mx = Math.max(...present);
        rows.push({ label: r.ind.label, cells: r.vals.map((p) => (p ? { text: fmt(r.ind, p.v, { short: true }), bold: present.length > 1 && p.v === mx } : '')) });
        used.push(DB.sources[r.ind.src].name);
      }
    }
    const names = ids.map((id) => DB.byId[id].name).join(', ');
    const subtitle = [names, catName, cat !== 'standards' && used.length < total ? tr('{n} of {total} indicators', { n: used.length, total }) : ''].filter(Boolean).join(' · ').slice(0, 120);
    return {
      canvas: tableCanvas({
        title: tr('Compare countries'), subtitle, cols, rows, corner: cat === 'standards' ? tr('Standard') : tr('Indicator'), first: 520,
        note: cat === 'standards' ? '' : tr('The latest value of each country; the year differs from one country to another. The highest value is in bold.'),
        credit: cat === 'standards' ? tr('Country guide facts: see the sources page of the website.') : sourcesCredit([...new Set(used.map(td))]),
        path: `/compare/${ids.join(',')}${cat !== 'all' ? `?cat=${cat}` : ''}`,
      }),
      name: `worldshift-compare-${ids.join('-').toLowerCase()}.png`,
    };
  }

  function drawAll() {
    setTitle(tr('Compare {names}', { names: ids.map((i) => DB.byId[i].name).join(', ') }));
    drawCards(); drawBody();
  }

  page.append(
    sectionHead('compare', tr('Compare countries'), tr('Up to five countries on every indicator, each placed among all the countries of the world.'),
      h('button.btn.btn-sm', { type: 'button', onclick: exportCSV, title: tr('Download this comparison as CSV'), html: `${icon('download')}<span>${tr('Download CSV')}</span>` }),
      imageButton(icon('image'), makeImage),
      embedButton(null, { text: true })),
    h('section.cmp2-panel', { 'aria-label': tr('Comparison settings') },
      h('div.cmp2-panel-row', h('span.cmp2-panel-l', tr('Countries')), cardsEl),
      h('div.cmp2-panel-row.cmp2-tools',
        h('label.cmp2-field', h('span.cmp2-panel-l', tr('Category')), catsEl),
        h('div.cmp2-field', h('span.cmp2-panel-l', tr('View')), segmented([['chart', tr('Chart')], ['table', tr('Table')]], mode, (v) => { mode = v; syncUrl(); drawBody(); }, tr('View'))),
        h('label.check.cmp2-sort', h('input', { type: 'checkbox', checked: sortDiff || undefined, onchange: (e) => { sortDiff = e.target.checked; syncUrl(); drawBody(); } }), tr('Largest differences first')))),
    bodyEl);
  drawCats();
  drawAll();
}

function standardsCompare(ids) {
  const S = (id) => DB.standards[id] || {};
  const rows = [
    [tr('Driving side'), (s) => td(s.driving)],
    [tr('Sockets'), (s) => s.plugs?.map((p) => tr('Type {type}', { type: p })).join(', ')],
    [tr('Voltage / frequency'), (s) => (s.voltage ? `${s.voltage.join('/')} V · ${s.frequency?.join('/') || '?'} Hz` : null)],
    [tr('Short date'), (s) => s.date && `${s.date.short} (${s.date.order})`],
    [tr('Clock'), (s) => s.time && clockText(s.time)],
    [tr('Capital time zone'), (s) => s.capitalZone && [minutesToOffset(Math.min(s.capitalZone.jan, s.capitalZone.jul)), s.capitalZone.jul !== s.capitalZone.jan ? tr('In summer: {time}', { time: minutesToOffset(Math.max(s.capitalZone.jan, s.capitalZone.jul)) }) : null].filter(Boolean).join(' · ')],
    [tr('Week starts'), (s) => s.firstDay != null && WEEKDAYS[s.firstDay]],
    [tr('Weekend'), (s) => weekendText(s.weekend)],
    [tr('Calendar'), (s) => s.calendars && CAL_NAMES[s.calendars[0]]],
    [tr('Currency'), (s) => s.currencies?.[0] && `${s.currencies[0].code} · ${s.currencies[0].example}`],
    [tr('Number format'), (s) => s.number?.example],
    [tr('Measurement'), (s) => MEASURE_NAMES[s.measurement]],
    [tr('Temperature'), (s) => UNIT_NAMES[s.temperature]],
    [tr('Road speed'), (s) => UNIT_NAMES[s.speed]],
    [tr('Paper'), (s) => s.paper],
    [tr('Calling code'), (s) => s.phone && tr('+{cc} (abroad: {intlPrefix})', { cc: s.phone.cc, intlPrefix: s.phone.intlPrefix })],
    [tr('Emergency'), (s) => s.emergency && mainEmergency(s.emergency).join(', ')],
    [tr('Writing direction'), (s) => (s.direction === 'rtl' ? tr('Right to left') : tr('Left to right'))],
    [tr('Official languages'), (s) => s.languages?.official.map((l) => languageLabel(l.name)).join(', ')],
  ];
  return h('div.table-wrap', h('table.data',
    h('thead', h('tr', h('th', tr('Standard')), ids.map((id, i) => h('th', { style: { color: PALETTE[i] } }, DB.byId[id].name)))),
    h('tbody', rows.map(([label, f]) => {
      const vals = ids.map((id) => f(S(id)) || null);
      const allSame = vals.every((v) => v === vals[0]);
      return h(`tr${allSame ? '' : '.differs'}`, h('th', { scope: 'row' }, label, allSame ? null : h('span.differs-dot', { 'aria-label': tr('differs'), 'data-tip': tr('Differs between the countries') })), vals.map((v) => h('td', v || h('span.na', tr('n/a')))));
    }))));
}
