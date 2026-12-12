import { DB, val, series, longrun, isSovereign, normalize, continents, indicatorsIn, visaPassports, isNC } from '../data.js';
import { imageButton } from '../imageframe.js';
import { tableCanvas, flagImage, sourcesCredit } from '../cardexport.js';
import { h, icon, flag, chip, clear, whenVisible, esc } from '../ui.js';
import { store } from '../store.js';
import { fmt, number, minutesToOffset, WEEKDAYS, list, clockText, dateLang } from '../format.js';
import { lineChart, climateChart, mixBar, holidayStrip } from '../charts.js';
import { road, socket, clock, week, paper, dateParts } from '../illustrations.js';
import { CAL_NAMES, UNIT_NAMES, MEASURE_NAMES, mainEmergency } from '../engine/shift.js';
import { positionOf } from '../engine/ranking.js';
import { DISCOVERIES, evaluate } from '../engine/discover.js';
import { setTitle, sectionHead, indicatorRow, catIcon, STATUS_LABEL, tabs } from './common.js';
import { guideLayout } from './guide.js';
import { tr, trn, td, LOCALE, languageLabel, currencyLabel } from '../i18n.js';

export function render(main, route) {
  const id = route.args[0]?.toUpperCase();
  if (!id) return renderIndex(main, route);
  if (!DB.byId[id]) {
    main.appendChild(h('div.page', h('div.empty', tr('No country with code “{a}”. ', { a: id }), h('a', { href: '#/explore' }, tr('Browse all countries')))));
    return;
  }
  return renderCountry(main, id, route);
}

// ── Index ────────────────────────────────────────────────────────────────
function renderIndex(main, route) {
  setTitle(tr('Explore'));
  let q = route.query.q || '';
  let scope = route.query.s || 'all';
  const listEl = h('div.country-index');
  const input = h('input.input', { type: 'search', placeholder: tr('Filter by name or code…'), value: q, 'aria-label': tr('Filter countries'), oninput: (e) => { q = e.target.value; draw(); } });
  const scopeSel = h('select.select', { 'aria-label': tr('Which entities'), onchange: (e) => { scope = e.target.value; draw(); } },
    h('option', { value: 'all' }, tr('All 218 countries and territories')), h('option', { value: 'sov', selected: scope === 'sov' }, tr('Sovereign states (195)')), h('option', { value: 'ter', selected: scope === 'ter' }, tr('Territories and others')));
  function draw() {
    clear(listEl);
    const n = normalize(q);
    for (const c of continents()) {
      const items = DB.entities.filter((e) => e.continent === c && (!n || e.searchKey.includes(n)) && (scope === 'all' || (scope === 'sov') === isSovereign(e.id))).sort((a, b) => a.name.localeCompare(b.name));
      if (!items.length) continue;
      listEl.appendChild(h('section.continent',
        h('h2', tr(c), h('span.count', ` ${items.length}`)), // i18n-data
        h('div.country-grid', items.map((e) => h('a.country-tile', { href: `#/explore/${e.id}` }, flag(e.id, 'md'), h('span.ct-name', e.name))))));
    }
    if (!listEl.children.length) listEl.appendChild(h('div.empty', tr('No country matches this filter.')));
  }
  main.appendChild(h('div.page',
    sectionHead('explore', tr('Countries'), tr('Practical guides to {entities} countries and territories: customs, money, plugs, climate and numbers.', { entities: DB.entities.length })),
    h('div.row.row-wrap.toolbar', h('div', { style: { flex: '1', minWidth: '220px' } }, input), h('div', { style: { width: '260px' } }, scopeSel)),
    listEl));
  draw();
}

// ── Country profile ──────────────────────────────────────────────────────
const KEY = ['pop', 'gdp_pc_ppp', 'life_exp', 'median_age', 'urban', 'area'];
const TRENDS = ['pop', 'gdp_pc_ppp', 'life_exp', 'internet', 'co2_pc', 'urban', 'fertility', 'renewables_elec'];
const OPEN_BY_DEFAULT = [];

function renderCountry(main, id, route) {
  const e = DB.byId[id];
  const s = DB.standards[id] || {};
  setTitle(e.name);
  store.visit(id);
  const iconBtn = (ic, label, attrs) => h(attrs.href ? 'a.ph-ib' : 'button.ph-ib', { type: attrs.href ? undefined : 'button', title: label, 'aria-label': label, 'data-tip': label, html: icon(ic), ...attrs });
  const caps = s.capitals?.map((c) => c.name) || [];

  const header = h('header.profile-head',
    flag(id, 'lg'),
    h('div.ph-text',
      h('h1', e.name),
      h('p.ph-sub', [tr(e.subregion || e.continent), e.status !== 'un_member' ? STATUS_LABEL[e.status] : null].filter(Boolean).join(' · '))), // i18n-data
    h('div.ph-actions',
      h('a.btn.btn-primary', { href: `#/shift/${store.pref('origin') && store.pref('origin') !== id ? store.pref('origin') + '/' + id : id}` }, h('span', { html: icon('shift') }), tr('Moving here?')),
      visaPassports()[id] ? iconBtn('passport', tr('Passport'), { href: `#/passports/${id}` }) : null,
      iconBtn('compare', tr('Compare'), { href: `#/compare/${id}` }),
      imageButton(icon('image'), () => countryImage(id))));

  const kv = (k) => val(k, id);
  const keyBits = [
    kv('pop') && tr('{n} people', { n: fmt(DB.ind.pop, kv('pop').v) }),
    kv('area') && fmt(DB.ind.area, kv('area').v, { short: true }),
    kv('gdp_pc_ppp') && tr('{n} GDP per person', { n: fmt(DB.ind.gdp_pc_ppp, kv('gdp_pc_ppp').v) }),
    kv('life_exp') && tr('life expectancy {value}', { value: fmt(DB.ind.life_exp, kv('life_exp').v) }),
    kv('median_age') && tr('median age {value}', { value: number(kv('median_age').v, 0) }),
  ].filter(Boolean);
  const keyStats = null;

  const page = h('div.page.profile',
    header,
    keyStats,
    tabs([
      { id: 'everyday', label: tr('Guide'), render: () => guideLayout(id) },
      { id: 'data', label: tr('In numbers'), render: () => [
        DB.categories.map((c) => categorySection(c, id)),
      ] },
      { id: 'trends', label: tr('Over time'), render: () => trendsSection(id) },
    ], route.query.tab));
  main.appendChild(page);
}

/** The country as a card: the main figures of the data and the everyday facts of the guide. */
async function countryImage(id) {
  const e = DB.byId[id], s = DB.standards[id] || {};
  const used = [];
  const figures = [...KEY, 'internet', 'renewables_elec', 'co2_pc', 'fertility', 'tourists'].filter((k) => DB.ind[k] && !isNC(k) && val(k, id)).map((k) => {
    const ind = DB.ind[k], p = val(k, id);
    used.push(DB.sources[ind.src].name);
    return { label: ind.label, cells: [`${fmt(ind, p.v)}${ind.static ? '' : ` (${p.y})`}`] };
  });
  const cur = s.currencies?.[0];
  const everyday = [
    [tr('Capital'), s.capitals?.map((c) => c.name).join(', ')],
    [tr('Driving side'), s.driving && tr('Drive on the {side}', { side: s.driving === 'left' ? tr('left') : tr('right') })],
    [tr('Plugs and power'), (s.plugs || s.voltage) && [s.plugs?.map((p) => tr('Type {type}', { type: p })).join(', '), s.voltage && `${s.voltage.join(' / ')} V`].filter(Boolean).join(' · ')],
    [tr('Money'), cur && `${currencyLabel(cur.code, cur.name)} (${cur.code})`],
    [tr('Languages'), s.languages?.official.map((l) => languageLabel(l.name)).join(', ')],
    [tr('Phone'), s.phone && `+${s.phone.cc}`],
    [tr('Emergency'), s.emergency && mainEmergency(s.emergency).join(', ')],
    [tr('Week'), s.firstDay != null && tr('starts {day} · weekend {weekend}', { day: WEEKDAYS[s.firstDay], weekend: weekendText(s.weekend) })],
  ].filter((r) => r[1]).map(([label, v]) => ({ label, cells: [v] }));
  const rows = [...(figures.length ? [{ group: tr('In numbers') }, ...figures] : []), ...(everyday.length ? [{ group: tr('Everyday life') }, ...everyday] : [])];
  if (!rows.length) throw new Error('nothing to show');
  return {
    name: `worldshift-${id.toLowerCase()}.png`,
    canvas: tableCanvas({
      title: e.name, subtitle: [tr(e.subregion || e.continent), e.status !== 'un_member' ? STATUS_LABEL[e.status] : null].filter(Boolean).join(' · '), // i18n-data
      cols: [{ label: '', flag: await flagImage(id) }], corner: '', first: 520, rows,
      credit: `${sourcesCredit([...new Set(used.map(td))])} ${tr('Country guide facts: see the sources page of the website.')}`, path: `/explore/${id}`,
    }),
  };
}

function essentials(id) {
  const s = DB.standards[id] || {};
  const cards = [];
  const card = (title, body, foot, cls = '') => cards.push(h(`div.ess${cls ? '.' + cls : ''}`, h('div.ess-title', title), h('div.ess-body', body), foot ? h('div.ess-foot', foot) : null));

  if (s.driving) card(tr('Driving side'), h('div', { html: road(s.driving) }), `${tr('Drive on the {side}', { side: s.driving === 'left' ? tr('left') : tr('right') })}${s.speed ? tr(' · speeds in {speed}', { speed: UNIT_NAMES[s.speed] || s.speed }) : ''}`, 'ess-wide');
  if (s.plugs || s.voltage) card(tr('Plugs and power'), h('div.sockets', (s.plugs || []).map((p) => h('div.sock', { html: socket(p) + `<span>${esc(tr('Type {type}', { type: p }))}</span>` }))), `${s.voltage ? s.voltage.join(' / ') + ' V' : tr('voltage n/a')} · ${s.frequency ? s.frequency.join(' / ') + ' Hz' : tr('frequency n/a')}`);
  if (s.emergency) card(tr('Emergency'), h('div.emerg', mainEmergency(s.emergency).slice(0, 3).map((n) => h('span.emerg-n', n))), s.emergency.filter((e) => e.roles.length).slice(0, 4).map((e) => `${e.n} ${td(e.roles[0])}`).join(' · ') || tr('General emergency number'));
  const cur = s.currencies?.[0];
  if (cur) card(tr('Money'), h('div.money', h('div.money-ex', cur.example || cur.code), h('div.small.muted', `${currencyLabel(cur.code, cur.name)} (${cur.code})`)), s.currencies.length > 1 ? tr('Also legal tender: {codes}', { codes: s.currencies.slice(1).map((c) => c.code).join(', ') }) : tr('Symbol {symbol}, written {position} the amount', { symbol: cur.symbol || cur.code, position: cur.position === 'after' ? tr('after') : tr('before') }));
  if (s.date) card(tr('Dates'), h('div.date-ex', { html: dateParts(s.date.short, s.date.order) }), `${s.date.order.split('').join('/')} · ${s.date.long}${s.date.local !== s.date.short ? ' · locally: ' + s.date.local : ''}`);
  if (s.time) card(tr('Time'), h('div', { html: clock(s.time.example, s.time.cycle) }), `${clockText(s.time)} · ${s.timezones ? (s.timezones.count > 1 ? tr('{count} UTC offsets', { count: s.timezones.count }) : minutesToOffset(s.timezones.offsets[0])) : ''}${s.timezones?.dst ? tr(' · daylight saving') : ''}`);
  const more = [
    [tr('Languages'), s.languages?.official.map((l) => languageLabel(l.name)).join(', ') + (s.direction === 'rtl' ? tr(' · written right to left') : '')],
    [tr('Phone'), s.phone ? tr('+{cc} · mobile numbers look like {example}', { cc: s.phone.cc, example: s.phone.mobile?.national || tr('n/a') }) : null],
    [tr('Week'), s.firstDay != null ? `${tr('starts {day} · weekend {weekend}', { day: WEEKDAYS[s.firstDay], weekend: weekendText(s.weekend) })}${s.calendars?.[0] && s.calendars[0] !== 'gregorian' ? tr(' · {calendars} calendar', { calendars: CAL_NAMES[s.calendars[0]] }) : ''}` : null],
    [tr('Numbers'), s.number ? `${s.number.example}` : null],
    [tr('Units'), s.measurement ? [MEASURE_NAMES[s.measurement], UNIT_NAMES[s.temperature], s.speed && (UNIT_NAMES[s.speed] || s.speed)].filter(Boolean).join(' · ') : null],
    [tr('Paper'), s.paper === 'A4' ? 'A4 (210 × 297 mm)' : s.paper ? tr('US Letter (8.5 × 11 in)') : null],
    [tr('Postal codes'), s.address?.zipex ? tr('like {zipex}', { zipex: s.address.zipex }) : s.address ? tr('not used') : null],
  ].filter((r) => r[1]);
  return [h('div.ess-grid', cards), h('dl.ess-more', more.map(([k, v]) => [h('dt', k), h('dd', v)]))];
}

export function weekendText(w) { if (!w) return tr('n/a'); return w[0] === w[1] ? WEEKDAYS[w[0]] : tr('{first} and {second}', { first: WEEKDAYS[w[0]], second: WEEKDAYS[w[1]] }); }

function highlights(id) {
  const items = [];
  const HL = ['pop', 'area', 'gdp_pc_ppp', 'life_exp', 'median_age', 'density', 'internet', 'renewables_elec', 'co2_pc', 'forest', 'urban', 'temp_mean', 'highest_point', 'public_holidays', 'hours_week', 'fertility', 'tourists', 'migrant_share'];
  if (isSovereign(id)) {
    for (const k of HL) {
      const p = positionOf(k, id);
      if (!p || p.of < 120) continue;
      const ind = DB.ind[k];
      if (p.rank <= 5) items.push(h('li', h('b', tr('#{rank} of {of}', { rank: p.rank, of: p.of })), tr(' sovereign states for {label} ({b})', { label: ind.label.toLowerCase(), b: fmt(ind, val(k, id).v) })));
      else if (p.rank > p.of - 5) items.push(h('li', h('b', p.of - p.rank + 1 === 1 ? tr('The lowest') : tr('{rank} lowest', { rank: ordinal(p.of - p.rank + 1) })), tr(' {label} of {of} sovereign states ({c})', { label: ind.label.toLowerCase(), of: p.of, c: fmt(ind, val(k, id).v) })));
    }
  }
  for (const d of DISCOVERIES) {
    if (d.groups) continue;
    const r = evaluate(d);
    if (r.ids.includes(id) && r.count <= 70) items.push(h('li', d.title, tr(' (one of {count})', { count: r.count })));
  }
  if (!items.length) return null;
  return h('section.section', h('h2.sub-h', tr('What stands out')), h('ul.highlights', items.slice(0, 8)));
}
/** 2nd, 3rd, 4th in English; 2º, 3º, 4º elsewhere. */
const ordinal = (n) => (LOCALE === 'en' ? `${n}${['th', 'st', 'nd', 'rd'][(n % 100 >= 11 && n % 100 <= 13) ? 0 : (n % 10 < 4 ? n % 10 : 0)]}` : `${n}º`);

function categorySection(cat, id) {
  const inds = indicatorsIn(cat.id).filter((i) => !i.sparse || val(i.id, id));
  const s = DB.standards[id] || {};
  const det = h('details.cat', { open: OPEN_BY_DEFAULT.includes(cat.id) || undefined });
  const avail = inds.filter((i) => val(i.id, id)).length;
  det.appendChild(h('summary', catIcon(cat.id), h('h2', cat.label), inds.length ? h('span.count', tr('{avail} of {inds} indicators available', { avail, inds: inds.length })) : null, h('span.chev', { html: icon('chev') })));
  const body = h('div.cat-body');
  det.appendChild(body);
  let done = false;
  const fill = () => {
    if (done) return; done = true;
    const extra = extraBlocks(cat.id, id, s);
    if (extra) body.appendChild(extra);
    if (inds.length) {
      const primary = inds.filter((i) => !i.mix);
      const shown = primary.filter((i) => val(i.id, id));
      const missing = primary.filter((i) => !val(i.id, id));
      body.appendChild(h('div.ind-list', shown.map((i) => indicatorRow(i, id, { spark: true }))));
      if (missing.length) body.appendChild(h('p.small.muted.na-list', tr('Not available for {name}: ', { name: DB.byId[id].name }), missing.map((i) => i.label).join(', '), '.'));
    }
  };
  if (det.open) fill(); else det.addEventListener('toggle', () => det.open && fill(), { once: false });
  return det;
}

/** The languages the Factbook names for a country: with their share where it gives one. */
function spokenLanguages(id, l) {
  if (!l?.spoken?.length) return null;
  const figured = l.spoken.filter((x) => x.pct !== null).map((x) => `${languageLabel(x.name)} ${number(x.pct, x.pct % 1 ? 1 : 0)}%`);
  const rest = l.spoken.filter((x) => x.pct === null).map((x) => (x.under ? tr('{name} (under 1%)', { name: languageLabel(x.name) }) : languageLabel(x.name)));
  const about = [l.year ? tr('Figures of {year}', { year: l.year }) : '', l.measure ? l.measure[0].toUpperCase() + l.measure.slice(1) : ''].filter(Boolean).join('. ');
  return h('div',
    figured.length ? h('div', figured.join(', ')) : null,
    rest.length ? h('div', figured.length ? tr('Also named: {names}', { names: rest.join(', ') }) : rest.join(', ')) : null,
    h('div.small.muted', figured.length ? (about ? `${about}. ` : '') : tr('The source gives no percentages. '), h('a', { href: `#/map/speakers?country=${id}` }, tr('On the map'))));
}

/** Some places with miles per hour are known from their road signs; elsewhere it is CLDR. */
const speedSrc = (s) => s.speedSrc || 'cldr';

function factRow(label, value, src) {
  if (!value) return null;
  return h('div.fact', h('div.fact-l', label), h('div.fact-v', value), src ? h('a.fact-s', { href: `#/sources?s=${src}` }, DB.sources[src]?.name) : null);
}

function extraBlocks(cat, id, s) {
  const fb = s.factbook || {};
  const wrap = h('div.extra');
  if (cat === 'geography') {
    wrap.appendChild(h('div.facts',
      factRow(tr('Climate'), fb.climate, 'factbook'),
      factRow(tr('Highest point'), s.highestPoint ? `${s.highestPoint.name}, ${number(s.highestPoint.m)} m` : null, s.highestPoint?.src || 'factbook'),
      factRow(tr('Lowest point'), s.lowestPoint ? `${s.lowestPoint.name}, ${number(s.lowestPoint.m)} m` : null, 'factbook'),
      factRow(tr('Land neighbours'), DB.byId[id].neighbors.length ? h('span.chips', DB.byId[id].neighbors.map((n) => chip(n))) : tr('None (no land borders)'), 'naturalearth'),
      factRow(tr('Time zones'), s.timezones ? `${s.timezones.offsets.map(minutesToOffset).join(', ')}${s.timezones.dst ? tr(' (with daylight saving)') : ''}` : null, 'tz'),
      factRow(tr('Major urban areas'), fb.urbanAreas, 'factbook')));
    if (s.climate) wrap.appendChild(h('div.card-flat.climate-card', h('h4', tr('Average monthly temperature, {period}', { period: s.climate.period })), climateChart([{ months: s.climate.months, color: 'var(--brass)' }]), h('p.tiny.muted', tr('ERA5 reanalysis, national area average (Copernicus via Our World in Data).'))));
  }
  if (cat === 'economy') {
    wrap.appendChild(h('div.facts', factRow(tr('Main industries'), fb.industries, 'factbook'), factRow(tr('Currency'), s.currencies?.map((c) => `${currencyLabel(c.code, c.name)} (${c.code})`).join(', '), 'cldr')));
    const sec = ['agri_va', 'industry_va', 'services_va'].map((k) => val(k, id));
    if (sec.every(Boolean)) wrap.appendChild(h('div.sector', h('h4', tr('Value added by sector ({sec})', { sec: sec[0].y })), h('div.mix-bar', [[tr('Agriculture'), '#8fd18b', sec[0]], [tr('Industry'), '#b08a5a', sec[1]], [tr('Services'), '#5db8e8', sec[2]]].map(([l, c, p]) => h('span', { style: { width: Math.max(0, p.v) + '%', background: c }, 'data-tip': tr('{a}: {b}% of GDP', { a: l, b: number(p.v, 1) }) }))), h('div.legend.small', [[tr('Agriculture'), '#8fd18b', sec[0]], [tr('Industry'), '#b08a5a', sec[1]], [tr('Services'), '#5db8e8', sec[2]]].map(([l, c, p]) => h('span', { html: `<i style="background:${c}"></i>${l} ${number(p.v, 0)}%` })), h('span.muted', tr('Shares at basic prices; the remainder is net taxes on products.')))));
  }
  if (cat === 'cost') {
    wrap.appendChild(h('p.note', tr('Price levels compare how much the same basket costs at market exchange rates. Wages and prices of individual items are not included unless an open, comparable source exists; see Sources for what is missing and why.')));
  }
  if (cat === 'employment') {
    wrap.appendChild(h('p.note', tr('Hours are hours actually worked by all employed people. Legal entitlements (leave, retirement) come from Women, Business and the Law and describe the law in the largest business city; collective agreements and regional rules can differ.')));
  }
  if (cat === 'education') {
    wrap.appendChild(h('p.note', tr('Grading scales and typical university degree lengths are not shown: no open, consistently structured dataset covers them for all countries.')));
  }
  if (cat === 'health') {
    const g = val('health_gov_share', id), o = val('health_oop_share', id);
    if (g && o) wrap.appendChild(h('div.sector', h('h4', tr('Who pays for health care ({a})', { a: g.y })), h('div.mix-bar', [[tr('Government'), '#5db8e8', g.v], [tr('Out of pocket'), '#f2a65a', o.v], [tr('Other (insurance, donors…)'), '#6b6f78', Math.max(0, 100 - g.v - o.v)]].map(([l, c, v]) => h('span', { style: { width: v + '%', background: c }, 'data-tip': `${l}: ${number(v, 0)}%` }))), h('div.legend.small', [[tr('Government'), '#5db8e8', g.v], [tr('Out of pocket'), '#f2a65a', o.v], [tr('Other'), '#6b6f78', Math.max(0, 100 - g.v - o.v)]].map(([l, c, v]) => h('span', { html: `<i style="background:${c}"></i>${l} ${number(v, 0)}%` })))));
  }
  if (cat === 'society') {
    wrap.appendChild(h('div.facts',
      factRow(tr('Government type'), fb.government || s.governmentForms?.join(', '), fb.government ? 'factbook' : 'wikidata'),
      factRow(tr('Voting age'), fb.suffrage, 'factbook'),
      factRow(tr('Legal system'), fb.legal, 'factbook'),
      factRow(tr('Administrative divisions'), fb.divisions, 'factbook'),
      factRow(tr('Official languages'), s.languages?.official.map((l) => languageLabel(l.name) + (l.deFacto ? tr(' (de facto)') : '')).join(', '), s.languages?.src),
      factRow(tr('Working languages'), s.languages?.working?.join(', '), s.languages?.src),
      factRow(tr('Regional official languages'), s.languages?.regional.length ? s.languages.regional.map(languageLabel).join(', ') : null, 'cldr'),
      factRow(tr('Religious affiliation'), fb.religions ? `${fb.religions}` : null, 'factbook')));
  }
  if (cat === 'infrastructure') {
    wrap.appendChild(h('div.facts',
      factRow(tr('Mains electricity'), s.voltage ? `${s.voltage.join(' / ')} V, ${s.frequency ? s.frequency.join(' / ') + ' Hz' : tr('frequency n/a')}` : null, s.powerSrc),
      factRow(tr('Socket types'), s.plugs ? s.plugs.map((p) => tr('Type {type}', { type: p })).join(', ') : null, s.powerSrc),
      factRow(tr('Internet country domain'), s.tld?.join(', '), 'wikidata')));
  }
  if (cat === 'transport') {
    wrap.appendChild(h('div.facts',
      factRow(tr('Driving side'), s.driving ? tr('Traffic keeps to the {driving}', { driving: td(s.driving) }) : null, 'wikidata'),
      factRow(tr('Road speeds'), UNIT_NAMES[s.speed], speedSrc(s)),
      factRow(tr('Fuel sold by'), UNIT_NAMES[s.fuel], 'cldr')));
    wrap.appendChild(h('p.note', tr('Road-sign conventions are not shown: no open dataset covers them consistently.')));
  }
  if (cat === 'standards') {
    wrap.appendChild(standardsTable(id));
  }
  if (cat === 'culture') {
    wrap.appendChild(h('div.facts',
      factRow(tr('National holiday'), fb.nationalHoliday, 'factbook'),
      factRow(tr('Languages spoken'), spokenLanguages(id, s.languages), 'factbook'),
      factRow(tr('Weekend'), weekendText(s.weekend), s.weekendSrc || 'cldr'),
      factRow(tr('Calendars in use'), s.calendars?.map((c) => CAL_NAMES[c] || c).join(', '), 'cldr')));
    if (s.holidays?.length) {
      wrap.appendChild(h('div.card-flat',
        h('h4', tr('{holidays} in 2026', { holidays: trn(s.holidays.length, '{n} nationwide public holiday', '{n} nationwide public holidays') })),
        h('div', { html: holidayStrip(s.holidays) }),
        h('ul.holiday-list', s.holidays.map(([d, n]) => h('li', h('span.mono.muted', new Date(d + 'T12:00:00Z').toLocaleDateString(dateLang(), { day: 'numeric', month: 'short', timeZone: 'UTC' })), ' ', td(n)))),
        h('p.tiny.muted', tr('python-holidays library; regional holidays excluded.'))));
    }
    wrap.appendChild(h('p.note', tr('Tipping, greetings, forms of address, meal times and etiquette are not included: no openly licensed, verifiable dataset documents them consistently across countries, and WorldShift does not generate cultural claims.')));
  }
  if (cat === 'environment') {
    const mb = mixBar(id);
    if (mb) wrap.appendChild(h('div.sector', h('h4', tr('Electricity generation mix')), mb));
  }
  return wrap.children.length ? wrap : null;
}

function standardsTable(id) {
  const s = DB.standards[id] || {};
  const rows = [
    [tr('Locale used for examples'), s.locale + (s.localeExact ? '' : tr(' (closest available)')), 'cldr'],
    [tr('Short date'), s.date ? `${s.date.short} (${s.date.order})` : null, 'cldr'],
    [tr('Long date'), s.date?.long, 'cldr'],
    [tr('Clock'), s.time ? clockText(s.time) : null, 'cldr'],
    [tr('First day of week'), s.firstDay != null ? WEEKDAYS[s.firstDay] : null, 'cldr'],
    [tr('Weekend'), weekendText(s.weekend), s.weekendSrc || 'cldr'],
    [tr('Number'), s.number ? `${s.number.example}` : null, 'cldr'],
    [tr('Digits'), s.number?.system && s.number.system !== 'latn' ? tr('{system} digits by default', { system: s.number.system }) : tr('Latin (0–9)'), 'cldr'],
    [tr('Currency format'), s.currencies?.[0]?.example, 'cldr'],
    [tr('Measurement system'), MEASURE_NAMES[s.measurement], 'cldr'],
    [tr('Temperature'), UNIT_NAMES[s.temperature], 'cldr'],
    [s.speed ? tr('Distances / speed') : tr('Distances'), [UNIT_NAMES[s.distance] || s.distance, s.speed && (UNIT_NAMES[s.speed] || s.speed)].filter(Boolean).join(' · '), speedSrc(s)],
    [tr('Paper size'), s.paper === 'A4' ? 'A4 (210 × 297 mm)' : tr('US Letter (8.5 × 11 in)'), 'cldr'],
    [tr('Writing direction'), s.direction === 'rtl' ? tr('Right to left') : tr('Left to right'), 'cldr'],
    [tr('Telephone code'), s.phone ? `${tr('+{cc} · international prefix {prefix}', { cc: s.phone.cc, prefix: s.phone.intlPrefix })}${s.phone.nationalPrefix ? tr(' · trunk prefix {prefix}', { prefix: s.phone.nationalPrefix }) : ''}` : null, 'libphonenumber'],
    [tr('Mobile number example'), s.phone?.mobile ? `${s.phone.mobile.national} · ${s.phone.mobile.international}` : null, 'libphonenumber'],
    [tr('Emergency numbers'), s.emergency?.map((e) => e.n + (e.roles.length ? ` (${e.roles.map((r) => td(r)).join(', ')})` : '')).join(' · '), 'libphonenumber'],
    [tr('Postal code'), s.address?.zip ? tr('{example} · pattern {pattern}', { example: s.address.zipex || '', pattern: s.address.zip }) : tr('No postal code in address data'), 'address'],
    [tr('Internet domain'), s.tld?.join(', '), 'wikidata'],
  ];
  return h('div.table-wrap', h('table.data', h('tbody', rows.filter((r) => r[1]).map(([l, v, src]) => h('tr', h('th', { scope: 'row' }, l), h('td', v), h('td.small', h('a', { href: `#/sources?s=${src}` }, DB.sources[src].name)))))));
}

/** Every year from the first to the last, with null where the database has no estimate: the chart draws a dashed line over those years, never a solid one. */
function withGaps(points) {
  const have = new Map(points);
  const out = [];
  for (let y = points[0][0]; y <= points[points.length - 1][0]; y++) out.push([y, have.has(y) ? have.get(y) : null]);
  return out;
}

/** Centuries of population and income of a country (Maddison), under the yearly charts. Years the database has, nothing between. */
function longrunSection(id) {
  const box = h('div.longrun');
  longrun().then((all) => {
    const pop = all?.pop[id], gdp = all?.gdp[id];
    if (!pop && !gdp) return;
    const card = (title, unit, points) => h('div.card.trend', h('div.row', h('h3', { style: { margin: 0 } }, title), h('span.spacer'), h('span.small', `${points[0][0]}–${points[points.length - 1][0]}`)),
      lineChart([{ id, label: DB.byId[id].name, color: 'var(--brass)', points: withGaps(points) }], { height: 220, log: true, bridge: 4000, markers: true, label: `${title}, ${DB.byId[id].name}` }), h('p.small.muted', unit));
    box.append(
      h('h3.sub-h', tr('Over centuries')),
      h('div.grid.grid-2.trends', pop ? card(tr('Population'), tr('People, logarithmic scale'), pop) : null, gdp ? card(tr('GDP per person'), tr('International dollars of 2011, logarithmic scale'), gdp) : null),
      h('p.small.muted', tr('Estimates by historians, uncertain before 1900 and shown only for the years the database has. They are not joined to the World Bank figures above: another price base and another method.'), ' ', h('a', { href: '#/sources?s=maddison' }, DB.sources.maddison.name), ', Bolt and van Zanden (2024)')); // i18n-ignore
  });
  return box;
}

function trendsSection(id) {
  const avail = TRENDS.filter((k) => series(k, id)?.filter((p) => p[1] !== null).length >= 3);
  const grid = h('div.grid.grid-2.trends');
  const sec = h('div', grid, longrunSection(id));
  if (!avail.length) grid.appendChild(h('div.empty', tr('No yearly history for this country.')));
  whenVisible(sec, () => {
    for (const k of avail) {
      const ind = DB.ind[k];
      grid.appendChild(h('div.card.trend', h('div.row', h('h3', { style: { margin: 0 } }, ind.label), h('span.spacer'), h('a.small', { href: `#/timeline/${k}/${id}` }, tr('Compare →'))), lineChart([{ id, label: DB.byId[id].name, color: 'var(--brass)', points: series(k, id) }], { ind, height: 190, label: `${ind.label}, ${DB.byId[id].name}` })));
    }
  });
  return sec;
}
