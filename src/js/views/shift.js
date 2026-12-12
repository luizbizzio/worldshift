import { DB, val, visa } from '../data.js';
import { convert, measure } from '../units-text.js';
import { h, icon, clear, countryPicker, infoButton } from '../ui.js';
import { go } from '../router.js';
import { store } from '../store.js';
import { fmt, diff, number, minutesToOffset, hoursText, WEEKDAYS, list, clockText, clockShort, stayText } from '../format.js';
import { climateChart, holidayStrip, mixBar } from '../charts.js';
import { road, socket, clock, week, paper, thermometer, speedo, dateParts, addressCard, phoneDial } from '../illustrations.js';
import { practical, statRows, STAT_GROUPS, purchasingPower, summary, CAL_NAMES, UNIT_NAMES, MEASURE_NAMES, mainEmergency } from '../engine/shift.js';
import { setTitle, tabs, sectionHead } from './common.js';
import { shiftGuide, workYear, topicNav, visaBlock, advisoryBlock, VISA } from './guide.js';
import { priceChart } from '../infographics.js';
import { weekendText } from './explore.js';
import { tr, td, LOCALE, currencyLabel } from '../i18n.js';

const O = 'var(--origin)', D = 'var(--dest)';

export function render(main, route) {
  let a = route.args[0]?.toUpperCase();
  let b = route.args[1]?.toUpperCase();
  if (a && !DB.byId[a]) a = null;
  if (b && !DB.byId[b]) b = null;
  if (!a && store.pref('origin')) a = store.pref('origin');

  const page = h('div.page.shift.shift2');
  main.appendChild(page);
  const pickA = countryPicker({ value: a, label: tr('From'), onChange: (v) => { a = v; store.pref('origin', v); nav(); } });
  const pickB = countryPicker({ value: b, label: tr('To'), exclude: a ? [a] : [], onChange: (v) => { b = v; nav(); } });
  const nav = () => { if (a && b && a !== b) go('shift', [a, b]); else go('shift', [a || '', b || ''].filter(Boolean), {}, { replace: true }); };
  const swap = h('button.btn.btn-icon.swap', { type: 'button', 'aria-label': tr('Swap origin and destination'), 'data-tip': tr('Swap'), html: icon('swap'), disabled: !(a && b), onclick: () => { if (a && b) go('shift', [b, a]); } });
  const bar = h('div.s2-bar',
    h('label.s2-field', h('span', tr('From')), pickA),
    swap,
    h('label.s2-field', h('span', tr('To')), pickB));

  if (!a || !b || a === b) {
    setTitle(tr('Shift'));
    page.append(h('div.s2-center', sectionHead('shift', tr('What changes when you move?'), tr('Choose where you live and where you are going: plugs, driving side, money, time, visas and more, side by side.')),
      h('div.s2-start',
      bar,
      a === b && a ? h('p.callout', tr('Choose two different countries.')) : null)));
    return;
  }
  store.visit(b);
  const A = DB.byId[a], B = DB.byId[b];
  setTitle(`${A.name} → ${B.name}`);
  const items = practical(a, b);
  const sum = summary(a, b);

  // key figures at a glance
  const tz = items.find((i) => i.key === 'timezone');
  const v = visa(a, b), fm = DB.extras.freeMove?.[a]?.[b];
  const pa = val('pli_hh', a), pb = val('pli_hh', b);
  const priceDiff = pa && pb ? (pb.v / pa.v - 1) * 100 : null;
  const pills = [
    (fm || v) && ['passport', fm ? tr('Free movement') : VISA[v.code][0], fm ? tr('live and work') : v.stay ? tr('up to {stay}', { stay: stayText(v.stay) }) : tr('entry rule'), fm || ['F', 'N'].includes(v?.code) ? 'ok' : ['A', 'E'].includes(v?.code) ? 'mid' : 'no'],
    tz && ['clock', tz.jan === 0 ? tr('Same time') : `${tz.jan > 0 ? '+' : '−'}${hoursText(Math.abs(tz.jan))}`, tz.jan !== tz.jul ? tr('{difference} in July', { difference: tz.jul === 0 ? tr('same') : (tz.jul > 0 ? '+' : '−') + hoursText(Math.abs(tz.jul)) }) : tr('time difference')],
    priceDiff != null && ['coins', Math.abs(priceDiff) < 5 ? tr('Similar prices') : (priceDiff > 0 ? tr('{pct}% pricier', { pct: number(Math.abs(priceDiff), 0) }) : tr('{pct}% cheaper', { pct: number(Math.abs(priceDiff), 0) })), tr('everyday prices')],
    sum.distance && ['map', measure(Math.round(sum.distance / 10) * 10, 'km'), tr('between capitals')],
    ['shift', tr('{changes} changes', { changes: number(sum.changes) }), tr('{same} stay the same', { same: number(sum.same) })],
  ].filter(Boolean);

  page.append(
    bar,
    h('header.s2-head',
      h('h1.sr-only', tr('{a} to {b}', { a: A.name, b: B.name })), // the From and To fields above already show it
      h('div.s2-pills', pills.map(([ic, v1, v2, tone]) => h(`div.s2-pill${tone ? '.t-' + tone : ''}`, h('span.s2-pill-ic', { html: icon(ic) }), h('b', v1), h('span', v2))))),
    tabs([
      { id: 'overview', label: tr('Overview'), render: () => overview(a, b, items) },
      { id: 'guide', label: tr('Guide'), render: () => {
        const secs = shiftGuide(a, b, []).filter(Boolean);
        const credit = secs.find((n) => n.classList?.contains('wv-credit'));
        return topicNav(secs.filter((n) => n.dataset?.title && n.dataset.key !== 'Visa and entry'), { credit });
      } },
      { id: 'money', label: tr('Money'), render: () => moneySection(a, b) },
      { id: 'work', label: tr('Work'), render: () => statSection('work') },
      { id: 'health', label: tr('Health & school'), render: () => statSection('health') },
      { id: 'society', label: tr('Society'), render: () => statSection('social') },
      { id: 'planet', label: tr('Climate & tech'), render: () => statSection('infra') },
    ], route.query.tab));

  function statSection(key) {
    const SA = DB.standards[a] || {}, SB = DB.standards[b] || {};
    const g = STAT_GROUPS[key];
    const rows = statRows(a, b, g.inds);
    const out = [];
    if (key === 'work') { const wa = workYear(a, A.name), wb = workYear(b, B.name); if (wa && wb) out.push(h('div.card-flat.wy-cmp', h('h4', tr('A year at work (statutory minimums)')), wa, wb)); }
    out.push(h('div.pair-list', rows.map((r) => pairRow(r, A, B))));
    if (key === 'work' && SA.holidays && SB.holidays) out.push(h('div.card-flat.holidays-cmp', h('h4', tr('Nationwide public holidays in 2026')),
      h('div.hcmp', h('span.hl.o', `${A.name} · ${SA.holidays.length}`), h('div', { html: holidayStrip(SA.holidays, O) })),
      h('div.hcmp', h('span.hl.d', `${B.name} · ${SB.holidays.length}`), h('div', { html: holidayStrip(SB.holidays, D) }))));
    if (key === 'social') out.push(societyFacts(a, b));
    if (key === 'infra') {
      if (SA.climate && SB.climate) out.push(h('div.card-flat.climate-cmp', h('h4', tr('Average monthly temperature')), climateChart([{ months: SA.climate.months, color: O }, { months: SB.climate.months, color: D }]), h('div.legend', h('span', h('i.swatch-o'), convert(0, '°C').changed ? `${A.name} · ${measure(val('temp_mean', a)?.v, '°C', 1)}` : tr('{name} · {temp} °C on average', { name: A.name, temp: number(val('temp_mean', a)?.v, 1) })), h('span', h('i.swatch-d'), `${B.name} · ${measure(val('temp_mean', b)?.v, '°C', 1)}`))));
      const ma = mixBar(a), mb = mixBar(b);
      if (ma && mb) out.push(h('div.card-flat', h('h4', tr('Where electricity comes from')), h('div.mix-cmp', h('span.hl.o', A.name), ma), h('div.mix-cmp', h('span.hl.d', B.name), mb)));
    }
    return out;
  }
}

/** Overview: a checklist to tick off, the entry rule, and every practical change as a card. */
function overview(a, b, items) {
  const A = DB.byId[a], B = DB.byId[b];
  const SA = DB.standards[a] || {}, SB = DB.standards[b] || {};
  const changed = items.filter((i) => i.changed);
  const same = items.filter((i) => !i.changed);
  const v = visa(a, b), fm = DB.extras.freeMove?.[a]?.[b];
  // checklist: things to act on before or on arrival
  const todo = [];
  if (fm) todo.push(['passport', tr('No visa or work permit needed'), tr('Free movement applies between the two countries.')]);
  else if (v) todo.push(['passport', v.code === 'N' ? (v.stay ? tr('No visa needed for up to {stay}', { stay: stayText(v.stay) }) : tr('No visa needed')) : v.code === 'A' ? tr('Get the visa on arrival') : v.code === 'E' ? tr('Apply online before you fly') : v.code === 'R' ? tr('Apply for a visa in advance') : tr('Entry is currently refused'), tr('For tourism. Check official sources for work, study or long stays.')]);
  for (const i of changed) {
    if (i.key === 'plugs' && !i.common.length) todo.push(['plug', tr('Pack a plug adapter'), tr('Sockets are type {theirs}; yours are type {yours}.', { theirs: i.b.join(', '), yours: i.a.join(', ') })]);
    if (i.key === 'voltage') todo.push(['plug', tr('Check your chargers for {volts} V', { volts: i.b.join('/') }), tr('Most phone and laptop chargers say “100–240 V” and work anywhere.')]);
    if (i.key === 'driving') todo.push(['car', tr('Traffic drives on the {side}', { side: i.b === 'left' ? tr('left') : tr('right') }), tr('Look {side} first when you cross the road.', { side: i.b === 'left' ? tr('right') : tr('left') })]);
    if (i.key === 'currency') todo.push(['coins', tr('Get some {name}', { name: currencyLabel(i.b[0].code, i.b[0].name) }), tr('Prices look like {code}.', { code: i.b[0].example || i.b[0].code })]);
    if (i.key === 'emergency') todo.push(['phone', tr('Emergency: {numbers}', { numbers: mainEmergency(i.b).slice(0, 2).join(tr(' or ')) }), tr('Save it in your phone (at home: {numbers}).', { numbers: mainEmergency(i.a).slice(0, 2).join(', ') })]);
    if (i.key === 'timezone' && i.jan !== 0) todo.push(['clock', (i.jan > 0 ? tr('Set your watch forward {time}', { time: hoursText(Math.abs(i.jan)) }) : tr('Set your watch back {time}', { time: hoursText(Math.abs(i.jan)) })), i.jan !== i.jul ? tr('{jul} in July.', { jul: hoursText(Math.abs(i.jul)) }) : tr('All year round.')]);
    if (i.key === 'date' && i.level === 'act') todo.push(['calendar', tr('Dates are written {order}', { order: i.b.order.split('').join('/') }), tr('25 March 2026 is {short}.', { short: i.b.short })]);
    if (i.key === 'weekend') todo.push(['calendar', tr('The weekend is {a}', { a: weekendText(i.b) }), tr('Shops and offices follow it.')]);
  }
  const key = `check:${a}:${b}`;
  const done = new Set(store.pref(key) || []);
  const progress = h('span.s2-progress');
  const setProgress = () => { progress.textContent = tr('{done} of {todo} done', { done: done.size, todo: todo.length }); };
  setProgress();
  const checklist = h('section.s2-card.s2-check',
    h('div.s2-card-h', h('h2', tr('Before you go')), progress),
    h('ul', todo.map(([ic, title, text], n) => {
      const id = `${n}`;
      const box = h('input', { type: 'checkbox', checked: done.has(id) || undefined, onchange: (e) => { if (e.target.checked) done.add(id); else done.delete(id); store.pref(key, [...done]); setProgress(); li.classList.toggle('done', e.target.checked); } });
      const li = h(`li${done.has(id) ? '.done' : ''}`, h('label', box, h('span.s2-check-ic', { html: icon(ic) }), h('span', h('b', title), h('span.muted', text))));
      return li;
    })));

  const entry = h('section.s2-card.s2-entry', h('div.s2-card-h', h('h2', tr('Entry'))), visaBlock(a, b), advisoryBlock(b));

  return [
    h('div.s2-top', checklist, entry),
    h('section.s2-section', h('h2', tr('What changes ({changed})', { changed: changed.length })),
      h('div.s2-changes', changed.map((i) => changeCard(i, a, b)))),
    same.length ? h('section.s2-section', h('h2', tr('Stays the same ({same})', { same: same.length })),
      h('ul.s2-same', same.map((i) => h('li', h('span.muted', i.title), h('b', sameValue(i)))))) : null,
  ];
}

const stat = (label, value, sub) => h('div.ss-stat', h('div.ss-l', label), h('div.ss-v', value), sub ? h('div.ss-s', sub) : null);

function side(label, cls, ...content) { return h(`div.cc-side.${cls}`, h('div.cc-who', label), content); }

function changeCard(i, a, b) {
  const A = DB.byId[a], B = DB.byId[b];
  const SA = DB.standards[a], SB = DB.standards[b];
  let body;
  switch (i.key) {
    case 'driving':
      body = [side(A.name, 'o', h('div', { html: road(i.a, O) }), h('b', tr('Drive on the {a}', { a: td(i.a) }))), side(B.name, 'd', h('div', { html: road(i.b, D) }), h('b', tr('Drive on the {a}', { a: td(i.b) })))];
      break;
    case 'plugs':
      body = [side(A.name, 'o', h('div.sockets', i.a.map((p) => h('div.sock', { html: socket(p, i.common.includes(p)) + `<span>${p}</span>` })))), side(B.name, 'd', h('div.sockets', i.b.map((p) => h('div.sock', { html: socket(p, i.common.includes(p)) + `<span>${p}</span>` }))))];
      break;
    case 'clock':
      body = [side(A.name, 'o', h('b', clockText(i.a))), side(B.name, 'd', h('b', clockText(i.b)))];
      break;
    case 'week': case 'weekend':
      body = [side(A.name, 'o', h('div', { html: week(SA.firstDay, SA.weekend, O) }), h('span.small', tr('Starts {firstDay} · weekend {weekend}', { firstDay: WEEKDAYS[SA.firstDay], weekend: weekendText(SA.weekend) }))), side(B.name, 'd', h('div', { html: week(SB.firstDay, SB.weekend, D) }), h('span.small', tr('Starts {firstDay} · weekend {weekend}', { firstDay: WEEKDAYS[SB.firstDay], weekend: weekendText(SB.weekend) })))];
      break;
    case 'date':
      body = [side(A.name, 'o', h('div.date-ex', { html: dateParts(i.a.short, i.a.order) }), h('span.small', i.a.order.split('').join(' / '))), side(B.name, 'd', h('div.date-ex', { html: dateParts(i.b.short, i.b.order) }), h('span.small', i.b.order.split('').join(' / ')))];
      break;
    case 'paper':
      body = [side(A.name, 'o', h('div', { html: paper(i.a, O) }), h('b', i.a)), side(B.name, 'd', h('div', { html: paper(i.b, D) }), h('b', i.b))];
      break;
    case 'temperature':
      body = [side(A.name, 'o', h('div', { html: thermometer(i.a, O) })), side(B.name, 'd', h('div', { html: thermometer(i.b, D) }))];
      break;
    case 'speed':
      body = [side(A.name, 'o', h('div', { html: speedo(i.a, O) })), side(B.name, 'd', h('div', { html: speedo(i.b, D) }))];
      break;
    case 'address':
      body = [side(A.name, 'o', h('div', { html: addressCard(i.a) })), side(B.name, 'd', h('div', { html: addressCard(i.b) }))];
      break;
    case 'phone':
      body = [side(A.name, 'o', h('div', { html: phoneDial(i.a) })), side(B.name, 'd', h('div', { html: phoneDial(i.b) }))];
      break;
    case 'emergency':
      body = [side(A.name, 'o', h('div.emerg', mainEmergency(i.a).slice(0, 3).map((n) => h('span.emerg-n', n)))), side(B.name, 'd', h('div.emerg', mainEmergency(i.b).slice(0, 3).map((n) => h('span.emerg-n', n))), h('span.small', i.b.filter((e) => e.roles.length).slice(0, 3).map((e) => `${e.n} ${td(e.roles[0])}`).join(' · ')))];
      break;
    case 'timezone':
      body = [side(A.name, 'o', h('b.big', minutesToOffset(i.a.jan)), h('span.small', i.a.jul !== i.a.jan ? tr('{jul} in July', { jul: minutesToOffset(i.a.jul) }) : tr('no daylight saving'))), side(B.name, 'd', h('b.big', minutesToOffset(i.b.jan)), h('span.small', i.b.jul !== i.b.jan ? tr('{jul} in July', { jul: minutesToOffset(i.b.jul) }) : tr('no daylight saving')))];
      break;
    case 'currency':
      body = [side(A.name, 'o', h('b.big', i.a[0].example || i.a[0].code), h('span.small', currencyLabel(i.a[0].code, i.a[0].name))), side(B.name, 'd', h('b.big', i.b[0].example || i.b[0].code), h('span.small', currencyLabel(i.b[0].code, i.b[0].name)))];
      break;
    case 'number':
      body = [side(A.name, 'o', h('b.big.mono', i.a.example)), side(B.name, 'd', h('b.big.mono', i.b.example))];
      break;
    case 'calendar':
      body = [side(A.name, 'o', h('b', CAL_NAMES[i.a[0]] || i.a[0])), side(B.name, 'd', h('b', CAL_NAMES[i.b[0]] || i.b[0]), i.b.length > 1 ? h('span.small', tr('Also: {list}', { list: i.b.slice(1).map((c) => CAL_NAMES[c] || c).join(', ') })) : null)];
      break;
    case 'measurement':
      body = [side(A.name, 'o', h('b', MEASURE_NAMES[i.a])), side(B.name, 'd', h('b', MEASURE_NAMES[i.b]))];
      break;
    case 'languages':
      body = [side(A.name, 'o', h('b', list(i.a))), side(B.name, 'd', h('b', list(i.b)), i.common.length ? h('span.small', tr('Shared: {list}', { list: list(i.common) })) : null)];
      break;
    case 'voltage':
      body = [side(A.name, 'o', h('b.big', i.a.join(' / ') + ' V')), side(B.name, 'd', h('b.big', i.b.join(' / ') + ' V'))];
      break;
    case 'frequency':
      body = [side(A.name, 'o', h('b.big', i.a.join(' / ') + ' Hz')), side(B.name, 'd', h('b.big', i.b.join(' / ') + ' Hz'))];
      break;
    case 'direction':
      body = [side(A.name, 'o', h('b', i.a === 'rtl' ? tr('Right to left') : tr('Left to right'))), side(B.name, 'd', h('b', i.b === 'rtl' ? tr('Right to left') : tr('Left to right')))];
      break;
    default:
      body = [side(A.name, 'o', h('b', UNIT_NAMES[i.a] || String(i.a))), side(B.name, 'd', h('b', UNIT_NAMES[i.b] || String(i.b)))];
  }
  const wide = ['driving', 'address'].includes(i.key);
  return h(`article.change${wide ? '.wide' : ''}${i.key === 'number' ? '.stack' : ''}${i.level === 'act' ? '.act' : ''}`,
    h('h4', i.title),
    h('div.cc-body', body),
    i.note ? h('p.cc-note', i.note) : null,
    i.key === 'timezone' ? h('p.cc-note', tr('When it is 12:00 in {from}, it is {time} in {to} (January).', { from: DB.standards[a].capitals?.[0]?.name || A.name, time: clockAdd(12 * 60, i.jan), to: DB.standards[b].capitals?.[0]?.name || B.name })) : null);
}

function clockAdd(base, delta) {
  let m = base + delta;
  const dayShift = Math.floor(m / 1440);
  m = ((m % 1440) + 1440) % 1440;
  const t = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return dayShift > 0 ? tr('{a} the next day', { a: t }) : dayShift < 0 ? tr('{a} the previous day', { a: t }) : t;
}

function sameValue(i) {
  switch (i.key) {
    case 'driving': return tr('Drive on the {a}', { a: td(i.a) });
    case 'plugs': return i.a.map((p) => tr('Type {type}', { type: p })).join(', ');
    case 'voltage': return tr('{from} V → {to} V (compatible)', { from: i.a.join('/'), to: i.b.join('/') });
    case 'frequency': return i.a.length === 1 && i.b.length === 1 ? tr('{n} Hz', { n: i.a[0] }) : tr('{common} Hz in both ({from} → {to})', { common: i.common.join('/'), from: i.a.join('/'), to: i.b.join('/') });
    case 'timezone': return tr('Same time zone');
    case 'clock': return clockText(i.a);
    case 'date': return i.a.short;
    case 'week': return tr('Starts {WEEKDAYS}', { WEEKDAYS: WEEKDAYS[i.a] });
    case 'weekend': return weekendText(i.a);
    case 'calendar': return CAL_NAMES[i.a[0]];
    case 'currency': return `${currencyLabel(i.a[0].code, i.a[0].name)} (${i.a[0].code})`;
    case 'number': return i.a.example;
    case 'measurement': return MEASURE_NAMES[i.a];
    case 'phone': return `+${i.a.cc}`;
    case 'emergency': return mainEmergency(i.a).join(', ');
    case 'address': return tr('Same field order');
    case 'direction': return i.a === 'rtl' ? tr('Right to left') : tr('Left to right');
    case 'languages': return list(i.a);
    default: return UNIT_NAMES[i.a] || String(i.a);
  }
}

function pairRow(r, A, B) {
  const d = r.both ? diff(r.ind, r.a.v, r.b.v) : null;
  const max = Math.max(Math.abs(r.a?.v || 0), Math.abs(r.b?.v || 0)) || 1;
  const bar = (p, cls) => h(`span.pb.${cls}`, { style: { width: p ? Math.max(1, (Math.abs(p.v) / max) * 100) + '%' : '0' } });
  return h('div.pair',
    h('div.pair-label', h('span', r.ind.label), infoButton(r.ind)),
    h('div.pair-vals',
      h('div.pv.o', r.a ? [fmt(r.ind, r.a.v, { short: true }), r.ind.static ? null : h('span.year', ' ' + r.a.y)] : h('span.na', tr('n/a'))),
      h('div.pv.d', r.b ? [fmt(r.ind, r.b.v, { short: true }), r.ind.static ? null : h('span.year', ' ' + r.b.y)] : h('span.na', tr('n/a')))),
    h('div.pair-bars', bar(r.a, 'o'), bar(r.b, 'd')),
    h('div.pair-diff', d ? d.text : h('span.muted', tr('no data for {name}', { name: (r.a ? B : A).name }))));
}

function moneySection(a, b) {
  const A = DB.byId[a], B = DB.byId[b];
  const sec = h('div', h('p.tab-intro', tr('How expensive the same basket of goods is in {name} compared with {name2}, at market exchange rates (World Bank ICP 2021).', { name: B.name, name2: A.name })));
  const pl = ['pli_hh', 'pli_food', 'pli_housing', 'pli_transport', 'pli_restaurants', 'pli_communication', 'pli_health', 'pli_clothing'];
  const pr = pl.map((k) => ({ ind: DB.ind[k], a: val(k, a), b: val(k, b) })).filter((r) => r.a && r.b);
  const chart = priceChart(a, b);
  if (chart) sec.appendChild(chart);
  const pp = purchasingPower(a, b);
  if (pp && pp.currencies[0] && pp.currencies[1]) {
    const [ca, cb] = pp.currencies;
    const fmtC = (v, c) => new Intl.NumberFormat(LOCALE === 'en' ? 'en-US' : LOCALE, { style: 'currency', currency: c.code, maximumFractionDigits: c.digits === 0 || v >= 1000 ? 0 : 2 }).format(v);
    const out = h('div.pp-out');
    const input = h('input.input.pp-in', { type: 'number', min: '0', step: 'any', value: '1000', inputmode: 'decimal', 'aria-label': tr('Amount in {name}', { name: ca.name }) });
    const draw = () => {
      clear(out);
      const amt = Number(input.value);
      if (!(amt >= 0)) return;
      out.appendChild(h('div.pp-row', h('div.pp-l', tr('At market exchange rates')), h('div.pp-v', `${fmtC(amt, ca)} ≈ ${fmtC(pp.fx(amt), cb)}`), h('div.pp-s', tr('annual average rate, {fx}', { fx: pp.years.fx[1] }))));
      out.appendChild(h('div.pp-row.pp-main', h('div.pp-l', tr('Same purchasing power')), h('div.pp-v', tr('{ca} in {name} buys about as much as {cb} in {name2}', { ca: fmtC(amt, ca), name: A.name, cb: fmtC(pp.ppp(amt), cb), name2: B.name })), h('div.pp-s', tr('household-consumption PPP, {ppp}', { ppp: pp.years.ppp[1] }))));
    };
    input.addEventListener('input', draw);
    draw();
    sec.appendChild(h('div.card.pp',
      h('h3', tr('Purchasing power converter')),
      h('div.pp-input', h('label.field', tr('Amount in {name} ({code})', { name: A.name, code: ca.code }), input)),
      out,
      h('p.tiny.muted', `${tr('Converting at the exchange rate gives the same amount of money; converting with PPP gives the same amount of goods and services on average. They differ because prices differ. These are national averages; rents and city prices vary a lot. ')}${pp.ratio > 1.05 ? tr('On average, money goes further in {name} than the exchange rate suggests.', { name: B.name }) : pp.ratio < 0.95 ? tr('On average, money goes less far in {name} than the exchange rate suggests.', { name: B.name }) : ''}`)));
  }
  const rows = statRows(a, b, ['gdp_pc_ppp', 'median_earn_ppp', 'min_wage_ppp', 'inflation', 'unemployment', 'gini', 'tax_rev']);
  if (rows.length) sec.appendChild(h('div.pair-list', { style: { marginTop: '16px' } }, rows.map((r) => pairRow(r, A, B))));
  return sec;
}

function societyFacts(a, b) {
  const A = DB.byId[a], B = DB.byId[b];
  const fa = DB.standards[a]?.factbook || {}, fb = DB.standards[b]?.factbook || {};
  const rows = [[tr('Government type'), 'government'], [tr('Voting'), 'suffrage'], [tr('Legal system'), 'legal'], [tr('National holiday'), 'nationalHoliday'], [tr('Religious affiliation'), 'religions']];
  const present = rows.filter(([, k]) => fa[k] || fb[k]);
  if (!present.length) return null;
  return h('div.table-wrap', { style: { marginTop: '14px' } }, h('table.data.fact-cmp',
    h('thead', h('tr', h('th', ''), h('th.o', A.name), h('th.d', B.name))),
    h('tbody', present.map(([l, k]) => h('tr', h('th', { scope: 'row' }, l), h('td', fa[k] || tr('n/a')), h('td', fb[k] || tr('n/a'))))),
    h('caption.tiny.muted', tr('Source: CIA World Factbook (public domain).'))));
}

function short(i, k) {
  const v = i[k];
  switch (i.key) {
    case 'plugs': return v.join('/');
    case 'voltage': return v.join('/') + ' V';
    case 'frequency': return v.join('/') + ' Hz';
    case 'timezone': return minutesToOffset(v.jan);
    case 'clock': return clockShort(v);
    case 'date': return v.short;
    case 'week': return WEEKDAYS[v];
    case 'weekend': return weekendText(v);
    case 'calendar': return CAL_NAMES[v[0]];
    case 'currency': return v[0].code;
    case 'number': return v.example;
    case 'measurement': return MEASURE_NAMES[v];
    case 'phone': return '+' + v.cc;
    case 'emergency': return mainEmergency(v).slice(0, 2).join('/');
    case 'address': return tr('different layout');
    case 'direction': return v === 'rtl' ? 'right-to-left' : 'left-to-right';
    case 'languages': return v.slice(0, 2).join(', ');
    default: return UNIT_NAMES[v] || String(v);
  }
}
