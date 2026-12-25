// Country guide and Shift guide: practical information written as short paragraphs, with a
// drawing only where it helps, plus cultural notes from Wikivoyage.
import { DB, val, guide, visa, visaPassports } from '../data.js';
import { h, esc, icon } from '../ui.js';
import { fmt, number, minutesToOffset, hoursText, WEEKDAYS, MONTHS, list, clockText, stayText, dateLang } from '../format.js';
import { road, socket, week, dateParts, addressCard } from '../illustrations.js';
import { climateChart, holidayStrip } from '../charts.js';
import { routeMap, clockPair, worldStrips, religionBar, urbanPictogram, climateFigure } from '../infographics.js';
import { landNature, climateZones, airportsMap, powerMap, countryLayers, sunAndWind, healthFigures } from './countrynature.js';
import { outlineOf, outlinePoint, kmPerUnit, niceKm } from '../geo.js';
import { clear } from '../ui.js';
import { setQuery, route } from '../router.js';
import { CAL_NAMES, UNIT_NAMES, MEASURE_NAMES, mainEmergency, MOBILE_ONLY } from '../engine/shift.js';
import { citing } from '../cited.js';
import { tr, trn, td, source, languageLabel, currencyLabel } from '../i18n.js';

const S = (id) => DB.standards[id] || {};
const name = (id) => DB.byId[id].name;
const O = 'var(--origin)', D = 'var(--dest)';

export function weekendText(w) {
  if (!w) return tr('n/a');
  return w[0] === w[1] ? WEEKDAYS[w[0]] : tr('{first} and {second}', { first: WEEKDAYS[w[0]], second: WEEKDAYS[w[1]] });
}

const typeList = (plugs) => list(plugs.map((p) => p));
const volts = (s) => (s.voltage ? `${s.voltage.join(' or ')} V` : null);
const hz = (s) => (s.frequency ? `${s.frequency.join(' or ')} Hz` : null);

function emergencyText(s) {
  if (!s.emergency?.length) return null;
  const mobile = s.emergency.filter(MOBILE_ONLY);
  const rest = s.emergency.filter((e) => !MOBILE_ONLY(e));
  const general = rest.filter((e) => !e.roles.length || e.roles.some((r) => /^emergency$/i.test(r)));
  const specific = rest.filter((e) => e.roles.length && !e.roles.some((r) => /^emergency$/i.test(r)));
  // the three usual services have a sentence of their own, so that a language can inflect them; the others use the Wikidata word
  const FOR = { police: (n) => tr('{number} for the police', { number: n }), 'emergency medical services': (n) => tr('{number} for the ambulance', { number: n }), 'fire department': (n) => tr('{number} for the fire brigade', { number: n }) };
  const parts = specific.slice(0, 4).map((e) => (FOR[e.roles[0]] ? FOR[e.roles[0]](e.n) : tr('{number} for the {role}', { number: e.n, role: td(e.roles[0]) })));
  if (general.length) parts.push(tr('{numbers} for any emergency', { numbers: list(general.map((e) => e.n)) }));
  if (mobile.length) parts.push(tr('{numbers} from mobile phones only', { numbers: list(mobile.map((e) => e.n)) }));
  return tr('Dial {parts}.', { parts: list(parts) });
}

/** "left" or "right" in the language, from the English word the data uses. */
const sideOf = (d) => (d === 'left' ? tr('left') : tr('right'));

function climateText(s, id) {
  if (!s.climate) return null;
  const m = s.climate.months;
  const hi = m.indexOf(Math.max(...m)), lo = m.indexOf(Math.min(...m));
  const full = [tr('January'), tr('February'), tr('March'), tr('April'), tr('May'), tr('June'), tr('July'), tr('August'), tr('September'), tr('October'), tr('November'), tr('December')];
  const range = m[hi] - m[lo];
  const mean = val('temp_mean', id)?.v;
  let t = range < 4
    ? tr('Temperatures hardly change through the year: around {mean} °C on average.', { mean: number(mean, 0) })
    : tr('Average temperatures go from about {lo} °C in {lo2} to {hi} °C in {hi2}.', { lo: number(m[lo], 0), lo2: full[lo], hi: number(m[hi], 0), hi2: full[hi] });
  const p = val('precip', id)?.v;
  if (p != null) t += p < 250 ? tr(' It is very dry.') : p > 2000 ? tr(' It rains a lot.') : '';
  return t + tr(' These are national averages; it can be very different from one region to another.');
}

/** Wikivoyage excerpt block with attribution. `parts` = { parts:[{title,text}], cut } */
function wv(g, key, heading, { open = 2 } = {}) {
  const x = g?.[key];
  if (!x) return null;
  const render = (p) => [p.title ? h('h4.wv-sub', p.title) : null, p.text.split('\n').map((t) => h('p', t))];
  const first = x.parts.slice(0, open), rest = x.parts.slice(open);
  return h('div.wv',
    heading ? h('h3.wv-h', heading) : null,
    first.map(render),
    rest.length ? h('details.wv-more', h('summary', tr('Read more')), rest.map(render)) : null);
}

function wvCredit(g) {
  if (!g) return null;
  return h('p.wv-credit', tr('Adapted from '), h('a', { href: `${g.url}${g.revid ? `?oldid=${g.revid}` : ''}`, target: '_blank', rel: 'noopener noreferrer' }, tr('Wikivoyage “{title}”', { title: g.title })), tr(' by its contributors, '), h('a', { href: 'https://creativecommons.org/licenses/by-sa/4.0/', target: '_blank', rel: 'noopener noreferrer' }, 'CC BY-SA 4.0'), '.', g.translated ? tr(' Translated from English by an AI; check the original before you rely on it.') : null);
}

const SECTION_ICONS = {
  'Getting around': 'car', 'Plugs and power': 'plug', 'Dates and time': 'clock', 'Time and dates': 'clock', Money: 'coins',
  'Phones and emergencies': 'phone', Climate: 'sun', Weather: 'thermo', 'People and customs': 'people', 'Language and units': 'language',
  'Food and drink': 'food', 'Safety and health': 'shield', 'Work and holidays': 'employment', 'Internet and mobile': 'wifi', 'Land and nature': 'map', 'Entry and visas': 'passport', 'Visa and entry': 'passport',
};

/** One topic: sentences and blocks, an optional picture beside them and `below` across the width. */
function section(title, body, aside, cls = '', below = null) {
  // consecutive sentences are joined into one paragraph
  const paras = [];
  for (const p of [].concat(body).filter(Boolean)) {
    if (typeof p === 'string' && typeof paras[paras.length - 1] === 'string') paras[paras.length - 1] += ' ' + p;
    else paras.push(p);
  }
  const under = [].concat(below).filter(Boolean);
  if (!paras.length && !aside && !under.length) return null;
  const key = source(title); // the English title is the identity of the topic: its address, its icon
  return h(`section.gsec${cls ? '.' + cls : ''}`, { id: 'g-' + key.toLowerCase().replace(/[^a-z]+/g, '-'), dataset: { title, key } },
    h('h2.gsec-h', h('span.gsec-ic', { html: icon(SECTION_ICONS[key] || (key.startsWith('Customs') ? 'people' : key.startsWith('Food') ? 'food' : key.startsWith('Safety') ? 'shield' : 'info')) }), title),
    h(`div.gsec-body${aside ? '.with-aside' : ''}`,
      h('div.gsec-text', paras.map((p) => (typeof p === 'string' ? h('p', p) : p))),
      aside ? h('div.gsec-aside', aside) : null),
    under);
}

const html = (s) => h('div', { html: s });

/** Day length (hours) at the June and December solstices for a latitude. */
export function daylight(lat) {
  const f = (decl) => {
    const x = -Math.tan((lat * Math.PI) / 180) * Math.tan((decl * Math.PI) / 180);
    if (x <= -1) return 24;
    if (x >= 1) return 0;
    return (24 / Math.PI) * Math.acos(x);
  };
  return { june: f(23.44), december: f(-23.44) };
}
const hm = (hrs) => `${Math.floor(hrs)} h ${String(Math.round((hrs % 1) * 60)).padStart(2, '0')}`;

/** Day length on the 15th of each month. */
export function daylightMonths(lat) {
  return Array.from({ length: 12 }, (_, m) => {
    const n = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349][m];
    const decl = 23.44 * Math.sin((2 * Math.PI * (284 + n)) / 365);
    const x = -Math.tan((lat * Math.PI) / 180) * Math.tan((decl * Math.PI) / 180);
    return x <= -1 ? 24 : x >= 1 ? 0 : (24 / Math.PI) * Math.acos(x);
  });
}

/** Twelve bars: hours of daylight per month (a sun marks the longest day). */
function daylightYear(lat, color = 'var(--brass)') {
  const v = daylightMonths(lat);
  const W = 384, H = 120, bw = 24, gap = 8, base = 96;
  const mx = Math.max(...v);
  let s = `<svg class="illu daylight-year" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(tr('Hours of daylight per month'))}">`;
  s += `<line x1="0" x2="${W}" y1="${base}" y2="${base}" class="dl-axis"/>`;
  v.forEach((hrs, i) => {
    const x = i * (bw + gap) + 4, hgt = (hrs / 24) * 84;
    s += `<rect x="${x}" y="${base - hgt}" width="${bw}" height="${hgt}" rx="3" style="fill:${color};opacity:${0.45 + 0.55 * (hrs / 24)}"><title>${tr('{month}: {time} of daylight', { month: MONTHS[i], time: hm(hrs) })}</title></rect>`;
    s += `<text x="${x + bw / 2}" y="${base + 14}" class="dl-m">${MONTHS[i][0]}</text>`;
    if (hrs === mx) s += `<g transform="translate(${x + bw / 2} ${base - hgt - 12})"><circle r="5" class="dl-sun"/></g>`;
  });
  return s + '</svg>';
}

export const VISA = {
  F: [tr('Free movement'), tr('No visa needed: citizens can live and work there.'), 'ok'],
  N: [tr('No visa needed'), tr('You can enter without a visa.'), 'ok'],
  A: [tr('Visa on arrival'), tr('You get the visa at the border or airport.'), 'mid'],
  E: [tr('Apply online first'), tr('You need an electronic visa or travel authorisation before you fly.'), 'mid'],
  R: [tr('Visa required'), tr('You need to apply for a visa before travelling.'), 'no'],
  S: [tr('Entry restricted'), tr('Entry is limited or follows special rules for this passport. Read the article before planning anything.'), 'no'],
  X: [tr('Entry refused'), tr('Holders of this passport are currently not admitted.'), 'no'],
};

export function visaBlock(a, b) {
  const fm = DB.extras.freeMove?.[a]?.[b];
  if (fm) {
    const ag = (DB.extras.freeMoveAgreements || []).find((x) => x.id === fm[0]);
    return h('div.visa.visa-ok',
      h('span.visa-ic', { html: icon('passport') }),
      h('div', h('b', tr('Free movement: you can live and work there')),
        h('p', `${ag?.name || tr('Free movement agreement')}: ${ag?.rights || ''}`)));
  }
  const v = visa(a, b);
  if (!v) return null;
  const [title, text, tone] = VISA[v.code];
  return h(`div.visa.visa-${tone}`,
    h('span.visa-ic', { html: icon('passport') }),
    h('div',
      h('b', title, v.stay ? ` · ${tr('up to {stay}', { stay: stayText(v.stay) })}` : ''),
      h('p', text),
      v.rule ? h('p.visa-src', h('a', { href: v.rule, target: '_blank', rel: 'noopener noreferrer' }, tr('Official rule of this destination')), tr(', read on {date}. Rules change: confirm before you travel.', { date: new Date(`${DB.extras.visaRules.checked}T00:00:00Z`).toLocaleDateString(dateLang(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) }))
        : h('p.visa-src', h('a', { href: `https://en.wikipedia.org/w/index.php?oldid=${v.rev}`, target: '_blank', rel: 'noopener noreferrer' }, citing('visas')), tr(', CC BY-SA 4.0. Check official sources before you travel.'))));
}

export function advisoryBlock(id) {
  const a = DB.extras.advisories?.[id];
  if (!a) return null;
  return h(`div.advisory.adv-${a.level}`,
    h('span.adv-level', String(a.level)),
    h('div', h('b', tr('U.S. travel advisory: Level {level}, {label}', { level: a.level, label: a.label })),
      h('p', h('a', { href: a.url, target: '_blank', rel: 'noopener noreferrer' }, tr('Read the advisory')), a.updated ? tr(' · updated {updated}', { updated: a.updated }) : '')));
}

/** Ends a Factbook note as a sentence; its empty list items and cut-off marks stay tidy. */
const sentence = (t) => { const x = t.replace(/(\s*;){2,}/g, ';').replace(/\s+;/g, ';'); return /[.…]$/.test(x) ? x : `${x}.`; };

function landSection(id) {
  const s = S(id);
  const fb = s.factbook || {};
  const sites = DB.extras.unesco?.[id] || [];
  const paras = [
    fb.areaComparative && tr('Size: {text}', { text: sentence(fb.areaComparative.replace(/^(about|slightly|almost)/i, (m) => m.toLowerCase())) }),
    fb.terrain && tr('Landscape: {text}', { text: sentence(fb.terrain) }),
    sites.length && tr('{sites}, including {list}.', { sites: trn(sites.length, '{n} UNESCO World Heritage Site', '{n} UNESCO World Heritage Sites'), list: list(sites.slice(0, 4).map((x) => td(x))) }),
    ...landNature(id),
  ];
  return section(tr('Land and nature'), paras);
}

/** Quick facts with symbols, readable at a glance. */
export function glance(id) {
  const s = S(id);
  const c = s.currencies?.[0];
  const items = [
    s.driving && ['car', tr('Driving side'), sideOf(s.driving)[0].toUpperCase() + sideOf(s.driving).slice(1)],
    s.plugs && ['plug', tr('Sockets'), tr('Type {types}', { types: s.plugs.join(', ') })],
    s.voltage && ['bolt', tr('Voltage'), `${s.voltage.join('/')} V`],
    c && ['coins', tr('Currency'), `${c.symbol || c.code} ${c.code}`],
    s.emergency && ['phone', tr('Emergency'), mainEmergency(s.emergency).slice(0, 2).join(' / ')],
    s.capitalZone && ['clock', tr('Time zone'), minutesToOffset(Math.min(s.capitalZone.jan, s.capitalZone.jul))],
    s.languages?.official.length && ['language', tr('Language'), s.languages.official.slice(0, 2).map((l) => languageLabel(l.name)).join(', ') + (s.languages.official.length > 2 ? ` +${number(s.languages.official.length - 2)}` : '')],
    DB.extras.climate?.[id] ? ['sun', tr('Climate'), DB.extras.koppen?.[DB.extras.climate[id].k] || DB.extras.climate[id].k] : val('temp_mean', id) && ['thermo', tr('Avg. temperature'), `${number(val('temp_mean', id).v, 0)} °C`],
  ].filter(Boolean);
  return h('div.glance', items.map(([ic, l, v]) => h('div.gl', h('span.gl-ic', { html: icon(ic) }), h('span.gl-l', l), h(((typeof v === 'string' ? v : v?.textContent) || '').length > 16 ? 'span.gl-v.gl-long' : 'span.gl-v', v))));
}

// ── Country guide ────────────────────────────────────────────────────────
export function countryGuide(id) {
  const s = S(id);
  const g = guide(id);
  const c = s.currencies?.[0];
  const fb = s.factbook || {};
  const out = [];

  if (g?.intro) out.push(h('div.g-intro', g.intro.split('\n').map((t) => h('p', t))));

  out.push(section(tr('Compared with the world'), [worldStrips(id)]));
  out.push(landSection(id));

  out.push(section(tr('Getting around'), [
    s.driving && `${tr('Traffic drives on the {side}.', { side: sideOf(s.driving) })} ${s.speed ? tr('Speed limits are in {speed}, distances in {distance} and fuel is sold in {fuel}.', { speed: UNIT_NAMES[s.speed] || s.speed, distance: UNIT_NAMES[s.distance] || s.distance, fuel: UNIT_NAMES[s.fuel] || s.fuel }) : tr('Distances are in {distance} and fuel is sold in {fuel}.', { distance: UNIT_NAMES[s.distance] || s.distance, fuel: UNIT_NAMES[s.fuel] || s.fuel })}`,
    LAWS(id).roadConventions ? tr('{country} is a party to the {conventions} Convention on Road Traffic, which covers International Driving Permits.', { country: name(id), conventions: list(LAWS(id).roadConventions.map((c) => (c === 1949 ? tr('1949 Geneva') : tr('1968 Vienna')))) }) : null,
    airportsText(id),
    g?.around && wv(g, 'around', null, { open: 1 }),
  ], s.driving ? html(road(s.driving)) : null, '', airportsMap(id)));

  {
    const lv = LAWS(id).leave, hw = val('hours_week', id);
    const cur = s.currencies?.[0]?.code || '';
    const recent = (k) => { const x = val(k, id); return x && x.y >= 2015 ? x : null; };
    const money = (k) => { const x = recent(k); return x ? `${number(x.v, 0)} ${cur}` : null; };
    const pay = [
      ['coins', money('min_wage_lcu'), recent('min_wage_ppp') && tr('Minimum wage a month · {value} ({year})', { value: fmt(DB.ind.min_wage_ppp, recent('min_wage_ppp').v), year: recent('min_wage_ppp').y })],
      ['employment', money('median_earn_lcu'), recent('median_earn_ppp') && tr('Median earnings a month · {value} ({year})', { value: fmt(DB.ind.median_earn_ppp, recent('median_earn_ppp').v), year: recent('median_earn_ppp').y })],
      ['clock', hw && `${number(hw.v, 0)} h`, hw && tr('Worked a week on average ({hw})', { hw: hw.y })],
      ['calendar', lv && (lv.later ? tr('{from} to {to} days', { from: lv.days, to: lv.later }) : lv.days ? tr('{days} days', { days: lv.days }) : tr('None')), lv && tr('Minimum paid leave a year')],
    ].filter((t) => t[1] && t[2]);
    out.push(section(tr('Work and holidays'), [
      pay.length ? h('div.cf-tiles', pay.map(([ic, v, l]) => h('div.cf-tile', h('span.cf-ic', { html: icon(ic) }), h('b', v), h('span', l)))) : null,
      !pay.length && lv && (lv.days ? tr('By law, employees get at least {days} days of paid leave a year{extra}.', { days: lv.days, extra: lv.holidays ? tr(' plus {holidays} paid public holidays', { holidays: lv.holidays }) : '' }) : tr('There is no statutory minimum of paid annual leave{extra}.', { extra: lv.holidays ? tr(', but {holidays} public holidays are paid', { holidays: lv.holidays }) : '' })),
      !pay.length && hw && tr('People in work put in about {hw} hours a week on average ({hw2}).', { hw: number(hw.v, 0), hw2: hw.y }),
      workYear(id),
      lv?.days ? h('p.cn-note', tr('Paid leave is in working days, for one year and for ten years in the job (World Bank, law of 2019). In some countries Saturday counts as a working day.')) : null,
    ]));
  }

  out.push(section(tr('Plugs and power'), [
    s.plugs && tr('Sockets are type {types}{electricity}.', { types: typeList(s.plugs), electricity: s.voltage ? tr(', with {volts}{frequency}', { volts: volts(s), frequency: s.frequency ? tr(' at {hz}', { hz: hz(s) }) : '' }) : '' }),
    s.voltage?.length > 1 && tr('More than one voltage is in use, so check before plugging in single-voltage appliances.'),
    s.powerSrc === 'wikitables' && h('p.cn-note', h('a', { href: '#/sources?s=wikitables' }, citing('wikitables')), ' (CC BY-SA 4.0)'),
  ], s.plugs ? h('div.sockets', s.plugs.map((p) => h('div.sock', { html: socket(p) + `<span>${esc(tr('Type {type}', { type: p }))}</span>` }))) : null, '', [powerMap(id), sunAndWind(id)]));

  out.push(section(tr('Money'), [
    c && tr('The currency is the {name} ({code}). Prices are written like {example}, with “{decimal}” before the cents.', { name: currencyLabel(c.code, c.name), code: c.code, example: c.example, decimal: s.number?.decimal }),
    val('pli_hh', id) && tr('Overall price level for households: {level} (United States = 100, {year}).', { level: number(val('pli_hh', id).v, 0), year: val('pli_hh', id).y }),
    g?.tipping && wv(g, 'tipping', tr('Tipping'), { open: 1 }),
  ]));

  out.push(section(tr('Dates and time'), [
    s.date && tr('Dates are written {order}: 25 March 2026 is {example}. Clock: {clock}.', { order: orderWords(s.date.order), example: s.date.short, clock: clockText(s.time).replace(/^./, (c) => c.toLowerCase()) }),
    s.firstDay != null && `${tr('Calendars start the week on {day}; the weekend is {weekend}.', { day: WEEKDAYS[s.firstDay], weekend: weekendText(s.weekend) })}${s.calendars?.[0] && s.calendars[0] !== 'gregorian' ? tr(' The {calendars} calendar is also in everyday use.', { calendars: CAL_NAMES[s.calendars[0]] }) : ''}`,
    s.timezones && (s.timezones.count > 1 ? tr('The country spans {n} time zones ({offsets}).', { n: s.timezones.count, offsets: s.timezones.offsets.map(minutesToOffset).join(', ') }) : tr('Local time is {offset}{dst}.', { offset: minutesToOffset(s.timezones.offsets[0]), dst: s.timezones.dst ? tr(', with daylight saving time in summer') : tr(', with no daylight saving time') })),
    g?.hours && wv(g, 'hours', tr('Opening and working hours'), { open: 1 }),
  ], s.date ? h('div.date-ex', { html: dateParts(s.date.short, s.date.order) }) : null));

  out.push(section(tr('Phones and emergencies'), [
    emergencyText(s),
    s.phone && tr('The country code is +{cc}; a mobile number looks like {example}.', { cc: s.phone.cc, example: s.phone.mobile?.national }),
    s.address && tr('Postal addresses follow this layout{zipex}:', { zipex: s.address.zipex ? tr(', with postal codes like {zipex}', { zipex: s.address.zipex }) : '' }),
    s.address && html(addressCard(s.address)),
  ]));

  out.push(section(tr('Internet and mobile'), [g?.connect && wv(g, 'connect', null, { open: 1 })]));

  const lat = s.capitals?.[0]?.lat;
  out.push(section(tr('Climate'), [climateFigure(id), !DB.extras.climate?.[id] && climateText(s, id),
    climateZones(id),
    lat != null && tr('In {name}, the day lasts about {june} in June and {december} in December.', { name: s.capitals[0].name, june: hm(daylight(lat).june), december: hm(daylight(lat).december) }),
    lat != null && html(daylightYear(lat)),
    g?.climate && wv(g, 'climate', null, { open: 1 })],
    s.climate && !DB.extras.climate?.[id] ? climateChart([{ months: s.climate.months, color: 'var(--brass)' }]) : null));

  const food = [['food', 'calories', tr('kcal a day')], ['food', 'meat_kg', tr('kg of meat a year')], ['food', 'fruit_kg', tr('kg of fruit a year')], ['food', 'veg_kg', tr('kg of vegetables a year')]]
    .map(([ic, k, l]) => { const x = val(k, id); return x ? [ic, number(x.v, 0), l, x.y] : null; }).filter(Boolean);
  out.push(section(tr('Food and drink'), [
    food.length ? h('div.cf-tiles', food.map(([ic, v, l]) => h('div.cf-tile', h('span.cf-ic', { html: icon(ic) }), h('b', v), h('span', l)))) : null,
    food.length ? h('p.cn-note', tr('Food supply per person.')) : null,
    g?.eat && wv(g, 'eat', null, { open: 1 }), g?.drink && wv(g, 'drink', tr('Drinks'), { open: 1 })]));
  out.push(section(tr('Safety and health'), [g?.safety && wv(g, 'safety', tr('Staying safe'), { open: 1 }), g?.health && wv(g, 'health', tr('Staying healthy'), { open: 1 }), healthFigures(id)]));

  const langs = s.languages?.official.map((l) => languageLabel(l.name)) || [];
  out.push(section(tr('People and customs'), [
    langs.length && (langs.length > 1 ? tr('Official languages: {list}.{rtl}', { list: list(langs), rtl: s.direction === 'rtl' ? tr(' The main script is written right to left.') : '' }) : tr('Official language: {list}.{rtl}', { list: list(langs), rtl: s.direction === 'rtl' ? tr(' The main script is written right to left.') : '' })),
    urbanPictogram(id),
    fb.religions && (religionBar(fb.religions) ? h('div', h('p', `${tr('Religion')}${fb.religionsYear ? tr(' ({religionsYear} estimate)', { religionsYear: fb.religionsYear }) : ''}:`), religionBar(fb.religions)) : tr('Religion: {religions}', { religions: fb.religions })),
    g?.respect && wv(g, 'respect', tr('Etiquette and customs')),
    s.holidays?.length && h('div.g-hol', h('p', tr('{n} nationwide public holidays in 2026{national}.', { n: s.holidays.length, national: fb.nationalHoliday ? tr('; the national day is {day}', { day: fb.nationalHoliday.replace(/\s*\(\d{4}\)$/, '') }) : '' })), html(holidayStrip(s.holidays))),
  ], null, 'g-culture'));

  if (g) out.push(wvCredit(g));
  return out.filter(Boolean);
}

const orderWords = (o) => ({ DMY: tr('day first, then month and year'), MDY: tr('month first, then day and year'), YMD: tr('year first, then month and day') }[o]);

// ── Shift guide (A → B) ──────────────────────────────────────────────────
export function shiftGuide(a, b, afterEntry = []) {
  const A = S(a), B = S(b);
  const nA = name(a), nB = name(b);
  const g = guide(b);
  const out = [];
  const entry = [visaBlock(a, b), advisoryBlock(b)].filter(Boolean);
  if (entry.length) out.push(section(tr('Visa and entry'), entry));
  {
    const ca = A.capitals?.[0], cb = B.capitals?.[0];
    const km = ca?.lat != null && cb?.lat != null ? (() => { const r = Math.PI / 180; const s2 = Math.sin(((cb.lat - ca.lat) * r) / 2) ** 2 + Math.cos(ca.lat * r) * Math.cos(cb.lat * r) * Math.sin(((cb.lon - ca.lon) * r) / 2) ** 2; return 6371 * 2 * Math.asin(Math.sqrt(s2)); })() : null;
    out.push(section(tr('Getting there'), [
      km && tr('{name} and {name2} are about {km} km apart in a straight line.', { name: ca.name, name2: cb.name, km: number(Math.round(km / 10) * 10) }),
      airportsText(b),
      routeMap(a, b),
    ], clockPair(a, b), 'g-journey'));
  }
  out.push(...afterEntry);
  const both = (side, ia, ib) => h('div.pair-ill', h('div', h('span.who.o', nA), ia), h('div', h('span.who.d', nB), ib));

  // Getting around
  if (A.driving && B.driving) {
    const same = A.driving === B.driving;
    out.push(section(tr('Getting around'), [
      same ? tr('Traffic keeps to the {driving}, as in {nA}.', { driving: td(B.driving), nA }) : tr('Traffic drives on the {side}, not the {other}. Look {look} first when crossing the road.', { side: sideOf(B.driving), other: sideOf(A.driving), look: B.driving === 'left' ? tr('right') : tr('left') }),
      !A.speed || !B.speed ? null : A.speed !== B.speed ? tr('Speed limits are in {speed} instead of {speed2}.', { speed: UNIT_NAMES[B.speed], speed2: UNIT_NAMES[A.speed] }) : tr('Speeds are in {speed}, the same as at home.', { speed: UNIT_NAMES[B.speed] }),
      A.fuel !== B.fuel && tr('Fuel is sold in {fuel}.', { fuel: UNIT_NAMES[B.fuel] }),
      licenceText(a, b),
    ], same ? null : both(null, html(road(A.driving, O)), html(road(B.driving, D)))));
  }

  // Plugs
  if (A.plugs && B.plugs) {
    const common = A.plugs.filter((p) => B.plugs.includes(p));
    const vSame = A.voltage && B.voltage && A.voltage.some((x) => B.voltage.some((y) => Math.abs(x - y) <= 15));
    out.push(section(tr('Plugs and power'), [
      common.length === A.plugs.length && common.length === B.plugs.length
        ? tr('Same sockets as at home (type {plugs}).', { plugs: typeList(B.plugs) })
        : common.length
          ? tr('Sockets are type {theirs}. Your type {fits} plugs fit; for type {adapter} you need an adapter.', { theirs: typeList(B.plugs), fits: typeList(common), adapter: typeList(A.plugs.filter((p) => !common.includes(p))) })
          : tr("Sockets are type {plugs}, none of which match {nA}'s type {plugs2}. Bring an adapter.", { plugs: typeList(B.plugs), nA, plugs2: typeList(A.plugs) }),
      A.voltage && B.voltage && (vSame ? tr('Voltage is compatible ({volts}{frequency}).', { volts: volts(B), frequency: hz(B) ? tr(' at {hz}', { hz: hz(B) }) : '' }) : tr('Voltage is {B} instead of {A}. Check that chargers say “100–240 V” before plugging in.', { B: volts(B), A: volts(A) })),
      A.frequency && B.frequency && !A.frequency.some((f) => B.frequency.includes(f)) && tr("Mains frequency is {B} instead of {A}; most electronics don't mind.", { B: hz(B), A: hz(A) }),
    ], h('div.sockets', B.plugs.map((p) => h('div.sock', { html: socket(p, common.includes(p)) + `<span>${esc(tr('Type {type}', { type: p }))}</span>` })))));
  }

  // Time
  const tzA = A.capitalZone, tzB = B.capitalZone;
  const timeParas = [];
  if (tzA && tzB) {
    const d = tzB.jan - tzA.jan;
    timeParas.push(d === 0 ? tr('Same time as in {name}{winter}.', { name: nA, winter: tzB.jul !== tzA.jul ? tr(' in winter (but not in summer)') : '' }) : d > 0 ? tr('{country} is {time} ahead of {name} (capitals, January).', { country: nB, time: hoursText(Math.abs(d)), name: nA }) : tr('{country} is {time} behind {name} (capitals, January).', { country: nB, time: hoursText(Math.abs(d)), name: nA }));
  }
  if (A.date && B.date) timeParas.push(A.date.order === B.date.order ? tr('Dates are written in the same order as at home ({short}).', { short: B.date.short }) : tr('Dates are written {order}: 25 March 2026 is {short} (at home: {short2}).', { order: orderWords(B.date.order), short: B.date.short, short2: A.date.short }));
  if (A.time && B.time && (A.time.uses !== B.time.uses || A.time.pref !== B.time.pref)) timeParas.push(tr('Clock: {clock} (at home: {home}).', { clock: clockText(B.time).replace(/^./, (c) => c.toLowerCase()), home: clockText(A.time).replace(/^./, (c) => c.toLowerCase()) }));
  if (A.weekend && B.weekend && (A.weekend.join() !== B.weekend.join() || A.firstDay !== B.firstDay)) timeParas.push(tr('The weekend is {weekend}{not} and calendars start on {day}.', { weekend: weekendText(B.weekend), not: A.weekend.join() !== B.weekend.join() ? tr(' (not {weekend})', { weekend: weekendText(A.weekend) }) : '', day: WEEKDAYS[B.firstDay] }));
  const timeAside = A.weekend && B.weekend && A.weekend.join() !== B.weekend.join() ? both(null, html(week(A.firstDay, A.weekend, O)), html(week(B.firstDay, B.weekend, D)))
    : A.date && B.date && A.date.order !== B.date.order ? both(null, h('div.date-ex', { html: dateParts(A.date.short, A.date.order) }), h('div.date-ex', { html: dateParts(B.date.short, B.date.order) })) : null;
  out.push(section(tr('Time and dates'), timeParas, timeAside));

  // Money
  const ca = A.currencies?.[0], cb = B.currencies?.[0];
  if (ca && cb) {
    const pa = val('pli_hh', a), pb = val('pli_hh', b);
    let price = null;
    if (pa && pb) {
      const r = (pb.v / pa.v - 1) * 100;
      price = Math.abs(r) < 5 ? tr('Overall, everyday prices are about the same level as at home.') : (r > 0 ? tr('Overall, everyday goods and services cost about {pct}% more than in {name} at market exchange rates. The Money tab has details by category.', { pct: number(Math.abs(r), 0), name: nA }) : tr('Overall, everyday goods and services cost about {pct}% less than in {name} at market exchange rates. The Money tab has details by category.', { pct: number(Math.abs(r), 0), name: nA }));
    }
    out.push(section(tr('Money'), [
      ca.code === cb.code ? tr('Same currency: {name}. Prices are written like {example}.', { name: cb.name, example: cb.example }) : tr("You'll pay in {name} ({code}) instead of {name2}. Prices look like {example}.", { name: cb.name, code: cb.code, name2: ca.name, example: cb.example }),
      A.number && B.number && A.number.decimal !== B.number.decimal && tr("Careful with decimals: “{decimal}” separates the cents, so {example} is a number you'd write {example2} at home.", { decimal: B.number.decimal, example: B.number.example, example2: A.number.example }),
      price,
      g?.tipping && wv(g, 'tipping', tr('Tipping in {country}', { country: nB }), { open: 1 }),
    ]));
  }

  // Phones
  out.push(section(tr('Phones and emergencies'), [
    emergencyText(B) && `${emergencyText(B)}${A.emergency ? tr(' (At home: {numbers}.)', { numbers: mainEmergency(A.emergency).slice(0, 3).join(', ') }) : ''}`,
    A.phone && B.phone && tr('The country code is +{cc}; mobile numbers look like {example}.', { cc: B.phone.cc, example: B.phone.mobile?.national }),
  ]));

  // Units and language
  const unitDiff = [];
  if (A.measurement !== B.measurement) unitDiff.push(tr('{measurement} units', { measurement: MEASURE_NAMES[B.measurement] }));
  if (A.temperature !== B.temperature) unitDiff.push(tr('temperatures in {temperature}', { temperature: UNIT_NAMES[B.temperature] }));
  if (A.paper !== B.paper) unitDiff.push(tr('{size} paper', { size: B.paper === 'A4' ? 'A4' : tr('US Letter') }));
  const la = A.languages?.official.map((l) => l.name) || [], lb = B.languages?.official.map((l) => l.name) || [];
  out.push(section(tr('Language and units'), [
    lb.length && (la.some((l) => lb.includes(l)) ? (lb.length > 1 ? tr('{list} are official, so {common} will get you far.', { list: list(lb.map(languageLabel)), common: list(la.filter((l) => lb.includes(l)).map(languageLabel)) }) : tr('{list} is official, so {common} will get you far.', { list: list(lb.map(languageLabel)), common: list(la.filter((l) => lb.includes(l)).map(languageLabel)) })) : (lb.length > 1 ? tr('The official languages are {list}.', { list: list(lb.map(languageLabel)) }) : tr('The official language is {list}.', { list: list(lb.map(languageLabel)) }))),
    A.direction !== B.direction && tr('The main script is written {direction}.', { direction: B.direction === 'rtl' ? tr('right to left') : tr('left to right') }),
    unitDiff.length ? tr('Expect {unitDiff}.', { unitDiff: list(unitDiff) }) : tr('Same measurement units, temperature scale and paper size as at home.'),
  ]));

  // Climate: warmer / colder
  const ta = val('temp_mean', a), tb = val('temp_mean', b);
  if (ta && tb && A.climate && B.climate) {
    const d = tb.v - ta.v;
    out.push(section(tr('Weather'), [
      Math.abs(d) < 1 ? tr('On average about as warm as {nA} ({tb} °C).', { nA, tb: number(tb.v, 0) }) : (d > 0 ? tr('On average {diff} °C warmer than {name} ({b} °C vs {a} °C).', { diff: number(Math.abs(d), 1), name: nA, b: number(tb.v, 1), a: number(ta.v, 1) }) : tr('On average {diff} °C colder than {name} ({b} °C vs {a} °C).', { diff: number(Math.abs(d), 1), name: nA, b: number(tb.v, 1), a: number(ta.v, 1) })),
      (() => {
        // climate type and rainfall at both capitals (ERA5), when available
        const ca = DB.extras.climate?.[a], cb = DB.extras.climate?.[b];
        if (!ca || !cb) return null;
        const k = (x) => DB.extras.koppen?.[x.k] || x.k;
        const ra = val('cap_rain', a)?.v, rb = val('cap_rain', b)?.v;
        return [tr('{city} has a {cb} climate ({city2}: {ca}).', { city: cb.city, cb: k(cb).toLowerCase(), city2: ca.city, ca: k(ca).toLowerCase() }),
          rb != null && ra != null ? tr('About {rb} mm of rain a year, against {ra} mm in {city}.', { rb: number(rb), ra: number(ra), city: ca.city }) : ''].filter(Boolean).join(' ');
      })(),
      climateFigure(b),
      climateText(B, b),
      A.capitals?.[0]?.lat != null && B.capitals?.[0]?.lat != null && (() => {
        const da = daylight(A.capitals[0].lat), db = daylight(B.capitals[0].lat);
        return tr('Daylight in {name}: {june} in June and {december} in December ({name2}: {june2} and {december2}).', { name: B.capitals[0].name, june: hm(db.june), december: hm(db.december), name2: A.capitals[0].name, june2: hm(da.june), december2: hm(da.december) });
      })(),
    ], h('div', climateChart([{ months: A.climate.months, color: O }, { months: B.climate.months, color: D }]), h('div.legend', h('span', h('i.swatch-o'), nA), h('span', h('i.swatch-d'), nB)))));
  }

  if (g?.eat || g?.drink) out.push(section(tr('Food and drink in {country}', { country: nB }), [g.eat && wv(g, 'eat', null, { open: 1 }), g.drink && wv(g, 'drink', tr('Drinks'), { open: 1 })]));
  if (g?.safety || g?.health) out.push(section(tr('Safety and health in {country}', { country: nB }), [g.safety && wv(g, 'safety', tr('Staying safe'), { open: 1 }), g.health && wv(g, 'health', tr('Staying healthy'), { open: 1 })]));

  // Culture
  if (g?.respect || g?.hours) {
    out.push(section(tr('Customs in {country}', { country: nB }), [wv(g, 'respect', null), g.hours && wv(g, 'hours', tr('Opening and working hours'), { open: 1 })], null, 'g-culture'));
  }
  if (g) out.push(wvCredit(g));
  return out.filter(Boolean);
}


/** Wikipedia-style fact box for the country guide sidebar. */
/** The country's real shape (not cut out of a world map), its capital and a scale bar. */
export function countryFigure(id) {
  const o = outlineOf(id);
  if (!o) return null;
  const pad = 40;
  const cap = S(id).capitals?.[0];
  const cp = cap?.lat != null ? outlinePoint(id, cap.lon, cap.lat) : null;
  const kmU = kmPerUnit(id);
  const bar = niceKm(o.w * kmU);
  const barU = bar / kmU;
  const vbW = o.w + pad * 2, vbH = o.h + pad * 2 + 50;
  const fs = Math.max(vbW, vbH) / 22;
  const svg = `<svg class="ib-shape-svg" viewBox="${-pad} ${-pad} ${vbW} ${vbH}" role="img" aria-label="${esc(tr('Shape of {name}', { name: DB.byId[id].name }))}">
    <defs><clipPath id="ibclip-${id}"><path d="${o.d}" clip-rule="evenodd"/></clipPath></defs>
    <path class="ib-shape-land" d="${o.d}" fill-rule="evenodd"/>
    <g clip-path="url(#ibclip-${id})">${o.pv ? `<path class="ib-pv" d="${o.pv}"/>` : ''}${o.lk ? `<path class="ib-lk" d="${o.lk}"/>` : ''}${o.rv ? `<path class="ib-rv" d="${o.rv}"/>` : ''}</g>
    ${cp && cp[0] >= -pad && cp[0] <= o.w + pad && cp[1] >= -pad && cp[1] <= o.h + pad ? `<circle class="ib-cap" cx="${cp[0].toFixed(0)}" cy="${cp[1].toFixed(0)}" r="${(fs * 0.32).toFixed(1)}"/><text class="ib-cap-t" x="${(cp[0] > o.w * 0.62 ? cp[0] - fs * 0.6 : cp[0] + fs * 0.6).toFixed(0)}" y="${(cp[1] + fs * 0.35).toFixed(0)}" font-size="${fs.toFixed(0)}" text-anchor="${cp[0] > o.w * 0.62 ? 'end' : 'start'}">${esc(cap.name)}</text>` : ''}
    <g class="ib-scale" transform="translate(0 ${o.h + 30})"><path d="M0 0h${barU.toFixed(1)}M0 -${(fs * 0.3).toFixed(0)}v${(fs * 0.6).toFixed(0)}M${barU.toFixed(1)} -${(fs * 0.3).toFixed(0)}v${(fs * 0.6).toFixed(0)}"/><text x="${(barU + fs * 0.4).toFixed(0)}" y="${(fs * 0.35).toFixed(0)}" font-size="${(fs * 0.85).toFixed(0)}">${number(bar)} km</text></g>
  </svg>`;
  return h('figure.ib-shape', { html: svg });
}

export function infobox(id) {
  const s = S(id);
  const e = DB.byId[id];
  const v = (k) => val(k, id);
  const row = (ic, label, value) => (value ? [h('dt', h('span.ib-ic', { html: icon(ic) }), label), h('dd', value)] : null);
  const cities = DB.extras.cities?.[id] || [];
  const adv = DB.extras.advisories?.[id];
  return h('aside.infobox', { 'aria-label': tr('{name} at a glance', { name: e.name }) },
    countryLayers(id, countryFigure(id)),
    h('dl',
      row('home', tr('Capital'), s.capitals?.map((x) => x.name).join(', ')),
      row('people', tr('Population'), v('pop') && fmt(DB.ind.pop, v('pop').v)),
      row('ruler', tr('Area'), v('area') && fmt(DB.ind.area, v('area').v)),
      row('phone', tr('Calling code'), s.phone && `+${s.phone.cc}`),
      row('plane', tr('Main airport'), DB.extras.airports?.[id]?.[0] && `${cityName(DB.extras.airports[id][0].city)} (${DB.extras.airports[id][0].iata})`),
      row('music', tr('Anthem'), s.anthem && td(s.anthem)),
      row('passport', tr('Free movement'), DB.extras.freeMove?.[id] && tr('{freeMove} countries', { freeMove: Object.keys(DB.extras.freeMove[id]).length })),
    ),
    adv ? h('div.ib-block', h('h3', tr('Travel advisory')), advisoryBlock(id)) : null,
    passportSummary(id),
    cities.length ? h('div.ib-block', h('h3', tr('Largest cities')), h('ol.ib-cities', cities.map((x) => h('li', h('span', x.name), h('span.ib-pop', h('span', popShort(x.pop)), x.urban ? h('span.ib-urban', { 'data-tip': tr('Population of the whole urban area (UN World Urbanization Prospects 2025)') }, `(${popShort(x.urban)})`) : null)))),
      cities.some((x) => x.urban) ? h('p.ib-note', tr('City proper (whole urban area)')) : null) : null);
}

const popShort = (n) => (n >= 1e6 ? `${number(n / 1e6, 1)} M` : `${number(n / 1e3, 0)} k`);

function passportSummary(id) {
  const mine = visaPassports()[id];
  if (!mine) return null;
  let free = 0, easy = 0, req = 0;
  for (const [c] of Object.values(mine.d)) { if (c === 'F' || c === 'N') free++; else if (c === 'A' || c === 'E') easy++; else req++; }
  return h('div.ib-block', h('h3', tr('Passport')),
    h('p.small', tr('Visa-free to {free} countries, {easy} more on arrival or online.', { free, easy })),
    h('div.pass-bar', [['free', free], ['easy', easy], ['req', req]].map(([k, n]) => h(`span.pb-${k}`, { style: { flex: String(n || 0.0001) } }))));
}

/** Guide tab: in-page index + sections on the left, fact box on the right. */
/**
 * The country guide, one topic at a time: a sidebar of topics (with icons), the selected topic,
 * and the "at a glance" box. The first topic, Essentials, is a short overview.
 */
export function guideLayout(id) {
  const sections = countryGuide(id);
  const intro = sections.find((n) => n?.classList?.contains('g-intro'));
  const credit = sections.find((n) => n?.classList?.contains('wv-credit'));
  const titled = sections.filter((n) => n?.dataset?.title);
  const world = titled.find((n) => n.dataset.key === 'Compared with the world');
  // Essentials: the key facts as tiles, the first paragraph of the introduction, the world strips
  const paras = intro ? [...intro.querySelectorAll('p')] : [];
  const essentials = h('section.gsec.g-essentials', { dataset: { title: tr('Essentials'), key: 'Essentials' } }, // i18n-ignore // i18n-ignore
    h('h2.gsec-h', h('span.gsec-ic', { html: icon('star') }), tr('Essentials')),
    glance(id),
    paras.length ? h('div.g-intro', paras[0], paras.length > 1 ? h('details.wv-more', h('summary', tr('Read more')), paras.slice(1)) : null) : null,
    world ? h('div.g-world', h('h3', tr('Compared with the world')), [...world.querySelector('.gsec-text').childNodes]) : null);
  return topicNav([essentials, ...titled.filter((n) => n !== world)], { aside: infobox(id), credit });
}

/** Topic-by-topic reader: a sidebar of topics with icons, one topic shown, previous/next. */
export function topicNav(topics, { aside = null, credit = null, initial = null } = {}) {
  topics = topics.filter(Boolean);
  const slugOf = (n) => n.dataset.key.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '');
  const iconOf = (n) => n.querySelector('.gsec-ic')?.innerHTML || icon('info');
  const stage = h('div.g-stage');
  const nav = h('nav.g-topics', { 'aria-label': tr('Topics') });
  let current = 0;
  const show = (i, push = true) => {
    current = Math.max(0, Math.min(topics.length - 1, i));
    for (const [k, a] of [...nav.querySelectorAll('a')].entries()) a.toggleAttribute('aria-current', k === current);
    clear(stage);
    stage.append(topics[current]);
    if (credit && topics[current].querySelector('.wv')) stage.append(credit.cloneNode(true));
    if (push) {
      setQuery({ topic: current ? slugOf(topics[current]) : '' });
      const top = stage.getBoundingClientRect().top + scrollY - 140;
      if (scrollY > top) scrollTo({ top, behavior: 'smooth' });
    }
  };
  topics.forEach((n, i) => nav.appendChild(h('a', { href: '#', onclick: (e) => { e.preventDefault(); show(i); } }, h('span', { html: iconOf(n) }), n.dataset.title)));
  // "Land and cities" became "Land and nature": old links still open it
  const want = route()?.query?.topic?.replace(/^land-and-cities$/, 'land-and-nature');
  show(initial ?? Math.max(0, topics.findIndex((n) => slugOf(n) === want)), false);
  return h(`div.guide-layout.g3${aside ? '' : '.no-aside'}`, nav, stage, aside);
}

// ── Work year, licences, airports ────────────────────────────────────────
const LAWS = (id) => DB.extras.laws?.[id] || {};
const cityName = (c) => c.replace(/\s*\(.*$/, '').replace(/,.*$/, '').trim();

/** One year as a strip: working days, weekends, public holidays, minimum paid leave. */
export function workYear(id, label) {
  const lv = LAWS(id).leave;
  if (!lv) return null;
  const s = S(id);
  const weekendDays = s.weekend ? (s.weekend[0] === s.weekend[1] ? 1 : 2) * 52 : 104;
  // the calendar's holidays that fall on a working day; the legal minimum of paid ones otherwise
  const off = (d) => (s.weekend || [6, 0]).includes(d);
  const hol = s.holidays?.length ? new Set(s.holidays.map(([date]) => date).filter((date) => !off(new Date(`${date}T00:00:00Z`).getUTCDay()))).size : lv.holidays ?? 0;
  const leave = lv.days;
  // a width only: some laws count Saturday in the leave, so the number of days left would be a few days off
  const work = 365 - weekendDays - hol - leave;
  const parts = [['work', tr('Working days'), work], ['weekend', tr('Weekend days'), weekendDays], ['hol', tr('Public holidays on working days'), hol], ['leave', tr('Minimum paid leave'), leave]];
  return h('figure.work-year',
    label ? h('div.wy-l', label) : null,
    h('div.wy-bar', parts.filter((p) => p[2] > 0).map(([k, l, n]) => h(`span.wy-${k}`, { style: { flex: String(n) }, 'data-tip': k === 'work' ? l : tr('{a}: {n} days', { a: l, n }) }))),
    h('figcaption.legend', parts.map(([k, l, n]) => h('span', h(`i.wy-${k}`), k === 'work' ? l : `${l} ${n}`))));
}

function licenceText(a, b) {
  const ca = LAWS(a).roadConventions || [], cb = LAWS(b).roadConventions || [];
  const common = ca.filter((c) => cb.includes(c));
  if (common.length) return tr('Both countries are parties to the {conventions} Convention on Road Traffic, so an International Driving Permit from {from} is generally recognised in {to}. How long you may drive on a foreign licence depends on local rules.', { conventions: list(common.map((c) => (c === 1949 ? tr('1949 Geneva') : tr('1968 Vienna')))), from: name(a), to: name(b) });
  if (!cb.length) return tr('{country} is not a party to the UN road-traffic conventions: check with the local authorities whether a licence from {country2} is accepted.', { country: name(b), country2: name(a) });
  return tr('{country} and {country2} do not share a UN road-traffic convention, so an International Driving Permit may not be recognised. Check the local rules before driving.', { country: name(a), country2: name(b) });
}

function airportsText(id) {
  const ap = DB.extras.airports?.[id];
  if (!ap?.length) return null;
  return tr('Main airports: {list}.', { list: list(ap.slice(0, 4).map((x) => `${cityName(x.city) || x.name} (${x.iata})`)) });
}
