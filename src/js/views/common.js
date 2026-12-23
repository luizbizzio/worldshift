// Shared building blocks for views.
import { DB, val, stats, continents, subregions, inRegion, isNC, normalize } from '../data.js';
import { h, icon, infoButton, yearTag, clear, combobox, ncBadge } from '../ui.js';
import { setQuery } from '../router.js';
import { fmtParts } from '../format.js';
import { distStrip, sparkline } from '../charts.js';
import { series } from '../data.js';
import { tr, td } from '../i18n.js';

export function setTitle(t) { document.title = t ? tr('{a} · WorldShift', { a: t }) : tr('WorldShift: how the world lives'); }

/** Icon of each section, shown in the navigation and in the section's page header. */
export const SECTION_ICON = { shift: 'shift', explore: 'explore', passports: 'passport', map: 'map', compare: 'compare', rankings: 'rankings', timeline: 'timeline', twin: 'twin', quiz: 'quiz', sources: 'sources', data: 'download' };

/** The header of every section page: section icon (in the section colour), title, one-line description, actions on the right. */
export function sectionHead(view, title, desc, ...actions) {
  return h('header.sec-head', h('span.sec-ic', { html: icon(SECTION_ICON[view] || view) }),
    h('div.sec-txt', h('h1', title), desc ? h('p', desc) : null),
    actions.filter(Boolean).length ? h('div.sec-actions', actions.filter(Boolean)) : null);
}

/** The line under a page of non-commercial data: what the licence allows and where to read it. */
export function ncNote(key) {
  const k = DB.ind[key]?.src || key, s = DB.sources[k];
  return h('p.nc-note', ncBadge(k), h('span', tr('{name}, {license}. You may look at it, not use it commercially. It is not in the WorldShift API or downloads. ', { name: s.name, license: s.license }), h('a', { href: `#/sources?s=${k}` }, tr('About the data'))));
}

/** Turns a download button off while the indicator on screen is under a non-commercial licence. */
export function allowDownload(button, indId) {
  const no = isNC(indId);
  button.disabled = no;
  if (no) button.title = tr('Non-commercial data is not offered for download. Get it from its publisher.');
  else button.removeAttribute('title');
}

export function catIcon(cat) { return h('span.cat-icon', { html: icon(cat), style: { '--cat': `var(--cat-${cat})` } }); }

/** One indicator row: label, value, unit, year, distribution strip, info. */
export function indicatorRow(ind, id, { compareTo, spark = false } = {}) {
  const p = val(ind.id, id);
  const parts = p ? fmtParts(ind, p.v) : null;
  const st = stats(ind.id);
  const sp = spark && ind.ts && p ? sparkline(series(ind.id, id), { w: 64, h: 18 }) : '';
  return h('div.ind',
    h('div.ind-label', h('span', ind.label), infoButton(ind, p?.y)),
    h('div.ind-value', p ? [parts.text, parts.unit ? h('span.u', parts.unit.trim()) : null] : h('span.ind-na', tr('Not available'))),
    h('div.ind-meta',
      p ? distStrip(st, p.v, compareTo ? val(ind.id, compareTo)?.v : null, ind.log) : h('span.dist'),
      sp ? h('span', { html: sp }) : null,
      p ? yearTag(p.y, ind) : null));
}

/** <select> of indicators grouped by category. */
/** The coloured icon of a category (of indicators, or the everyday standards). */
export const categoryMark = (cat) => h('span.ind-ic', { html: icon(cat), style: { '--cat': `var(--cat-${cat})` } });

/**
 * Chooses an indicator: a button showing the current one, which opens a search with every
 * indicator grouped by category. `extra` adds the everyday standards: [{ id, label, words }].
 */
export function indicatorPicker(value, onChange, { filter = () => true, extra = [], label = tr('Indicator') } = {}) {
  const wrap = h('div.picker.ind-picker');
  const catOf = (id) => DB.ind[id]?.cat || 'standards';
  const nameOf = (id) => DB.ind[id]?.label || extra.find((e) => e.id === id)?.label || '';
  function source(q) {
    const text = normalize(q.trim());
    const has = (words) => !text || normalize(words).includes(text);
    const group = (cat, name, items) => ({ label: name, icon: categoryMark(cat), items: items.map((i) => ({ id: i.id, label: i.label, hint: isNC(i.id) ? tr('Non-commercial') : undefined })) });
    return [
      ...DB.categories.map((c) => group(c.id, c.label, DB.indicators.filter((i) => i.cat === c.id && filter(i) && has(i.label)))),
      group('standards', tr('Everyday standards'), extra.filter((e) => has(`${e.label} ${e.words || ''}`))),
    ];
  }
  function button() {
    clear(wrap);
    wrap.appendChild(h('button.picker-btn', { type: 'button', 'aria-label': tr('{label}: {value}. Change', { label, value: nameOf(value) }), onclick: search },
      categoryMark(catOf(value)), h('span.ind-name', nameOf(value)), h('span.chev', { html: icon('chev') })));
  }
  function search() {
    clear(wrap);
    const box = combobox({
      placeholder: tr('Search indicators'), ariaLabel: label, autofocus: true, source,
      onSelect: (it) => { value = it.id; button(); onChange(it.id); },
    });
    box.input.addEventListener('blur', () => setTimeout(() => { if (wrap.contains(box) && !wrap.contains(document.activeElement)) button(); }, 150));
    box.input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { button(); wrap.querySelector('button').focus(); } });
    wrap.appendChild(box);
  }
  button();
  return wrap;
}

export function regionSelect(value, onChange) {
  const sel = h('select.select', { 'aria-label': tr('Region'), onchange: (e) => onChange(e.target.value) }, h('option', { value: '' }, tr('All regions')));
  for (const c of continents()) {
    const g = h('optgroup', { label: td(c) });
    g.appendChild(h('option', { value: `c:${c}`, selected: value === `c:${c}` }, tr('{a} (all)', { a: td(c) })));
    for (const s of subregions(c)) g.appendChild(h('option', { value: `s:${s}`, selected: value === `s:${s}` }, td(s)));
    sel.appendChild(g);
  }
  return sel;
}

/** Brings a region chosen in regionSelect into view, or the whole world. The countries with land far away do not count for a whole continent. */
export function zoomRegion(map, region) {
  if (!region) { map.reset(); return; }
  const ids = DB.entities.filter((e) => inRegion(e, region)).map((e) => e.id).filter((id) => !['RU', 'FR', 'US', 'NO', 'NZ', 'GL', 'KI', 'FJ'].includes(id) || region.startsWith('s:'));
  const bb = map.bboxOf(ids);
  if (bb) map.zoomTo(bb);
}

export const STATUS_LABEL = { un_member: tr('UN member state'), un_observer: tr('UN observer state'), partially_recognized: tr('Partially recognized'), territory: tr('Territory') };

/** Tab strip that renders one panel at a time; the active tab is kept in the URL (?tab=). */
export function tabs(list, active) {
  if (!list.some((t) => t.id === active)) active = list[0].id;
  const bar = h('div.tabs', { role: 'tablist' });
  const panel = h('div.tab-panel', { role: 'tabpanel' });
  const show = (id, push) => {
    active = id;
    for (const b of bar.children) b.setAttribute('aria-selected', String(b.dataset.id === id));
    clear(panel);
    const out = list.find((t) => t.id === id).render();
    for (const n of [].concat(out).flat()) if (n) panel.appendChild(n);
    if (push) setQuery({ tab: id === list[0].id ? '' : id });
  };
  for (const t of list) bar.appendChild(h('button.tab', { type: 'button', role: 'tab', dataset: { id: t.id }, onclick: () => show(t.id, true) }, t.label));
  bar.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = list.findIndex((t) => t.id === active);
    const n = list[(i + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length];
    show(n.id, true);
    bar.querySelector(`[data-id="${n.id}"]`).focus();
  });
  show(active, false);
  return h('div.tabbed', bar, panel);
}
