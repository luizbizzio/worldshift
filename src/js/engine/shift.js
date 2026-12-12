// Shift engine: what changes when moving from country A to country B.
// Pure function of the dataset; no scores and no judgement of which country is "better".
import { DB, val } from '../data.js';
import { tr } from '../i18n.js';

const R = Math.PI / 180;
export function haversine(a, b) {
  const s = Math.sin(((b.lat - a.lat) * R) / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin(((b.lon - a.lon) * R) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(s));
}

const intersect = (a = [], b = []) => a.filter((x) => b.includes(x));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export const CAL_NAMES = { gregorian: tr('Gregorian'), persian: tr('Persian (Solar Hijri)'), buddhist: tr('Thai Buddhist'), islamic: tr('Islamic (Hijri)'), hebrew: tr('Hebrew'), chinese: tr('Chinese lunisolar'), japanese: tr('Japanese era'), indian: tr('Indian national'), coptic: tr('Coptic'), ethiopic: tr('Ethiopian'), dangi: tr('Korean lunisolar'), roc: tr('Minguo (Republic of China)') };
export const UNIT_NAMES = { celsius: tr('Celsius'), fahrenheit: tr('Fahrenheit'), 'kilometer-per-hour': 'km/h', 'mile-per-hour': 'mph', kilometer: tr('kilometres'), mile: tr('miles'), liter: tr('litres'), gallon: tr('US gallons'), 'gallon-imperial': tr('imperial gallons') };
export const MEASURE_NAMES = { metric: tr('Metric'), US: tr('US customary'), UK: tr('Imperial / metric mix (UK)') };

/** Field order of an address template, ignoring literal text: "%N%n%A%n%Z %C" → "NAZC" */
export const addressOrder = (fmt) => (fmt || '').replace(/%n/g, '').match(/%[NADCSZ]/g)?.map((x) => x[1]).join('') || '';

function voltageCompatible(a = [], b = []) {
  return a.some((x) => b.some((y) => Math.abs(x - y) <= 15));
}

/** Main emergency number(s) for display: prefer general ones (112/911/999/000), else all. */
export const MOBILE_ONLY = (e) => e.roles.some((r) => /^mobile phones only$/.test(r));
export function mainEmergency(all = []) {
  // a number that only mobile phones reach (112 in Brazil, forwarded to 190) is not the one to dial first
  const list = all.some((e) => !MOBILE_ONLY(e)) ? all.filter((e) => !MOBILE_ONLY(e)) : all;
  const general = list.filter((e) => ['112', '911', '999', '000', '111', '119'].includes(e.n) && (!e.roles.length || e.roles.some((r) => /emergency|police/.test(r))));
  return (general.length ? general : list).map((e) => e.n);
}

/**
 * Practical (non-statistical) differences.
 * Each item: { key, group, title, a, b, changed, level?, note? } where level is
 *   'act' (you need to do something: adapter, transformer…) or 'info'.
 */
export function practical(a, b) {
  const A = DB.standards[a] || {}, B = DB.standards[b] || {};
  const items = [];
  const add = (o) => items.push(o);

  if (A.driving && B.driving) add({ key: 'driving', group: 'road', title: tr('Driving side'), a: A.driving, b: B.driving, changed: A.driving !== B.driving, level: A.driving !== B.driving ? 'act' : 'info' });
  if (A.speed && B.speed) add({ key: 'speed', group: 'road', title: tr('Road speed unit'), a: A.speed, b: B.speed, changed: A.speed !== B.speed });
  if (A.plugs && B.plugs) {
    const common = intersect(A.plugs, B.plugs);
    add({ key: 'plugs', group: 'power', title: tr('Plug and socket types'), a: A.plugs, b: B.plugs, common, changed: !same(A.plugs, B.plugs), level: common.length ? 'info' : 'act', note: common.length ? (same(A.plugs, B.plugs) ? null : tr('Type {types} sockets are found in both countries; other plugs need an adapter.', { types: common.join(', ') })) : tr('No socket type in common: bring a plug adapter.') });
  }
  if (A.voltage && B.voltage) {
    const ok = voltageCompatible(A.voltage, B.voltage);
    add({ key: 'voltage', group: 'power', title: tr('Mains voltage'), a: A.voltage, b: B.voltage, changed: !ok, level: ok ? 'info' : 'act', note: ok ? null : tr('Check that your devices accept the local voltage (look for “100–240 V” on chargers). Single-voltage appliances need a transformer.') });
  }
  if (A.frequency && B.frequency) {
    const common = intersect(A.frequency, B.frequency);
    add({ key: 'frequency', group: 'power', title: tr('Mains frequency'), a: A.frequency, b: B.frequency, common, changed: !common.length, note: !common.length ? tr('Most electronics do not care; some motors and older clocks run at a different speed.') : (A.frequency.length > 1 || B.frequency.length > 1 ? tr('Both 50 Hz and 60 Hz are in use in parts of the country.') : null) });
  }
  if (A.capitalZone && B.capitalZone) {
    const dj = B.capitalZone.jan - A.capitalZone.jan, dl = B.capitalZone.jul - A.capitalZone.jul;
    add({ key: 'timezone', group: 'time', title: tr('Time difference (capitals)'), a: A.capitalZone, b: B.capitalZone, jan: dj, jul: dl, changed: dj !== 0 || dl !== 0 });
  }
  if (A.time && B.time) add({ key: 'clock', group: 'time', title: tr('Clock format'), a: A.time, b: B.time, changed: (A.time.uses || A.time.cycle) !== (B.time.uses || B.time.cycle) || A.time.pref !== B.time.pref });
  if (A.date && B.date) add({ key: 'date', group: 'time', title: tr('Short date format'), a: A.date, b: B.date, changed: A.date.order !== B.date.order || A.date.sep !== B.date.sep, level: A.date.order !== B.date.order && A.date.order !== 'YMD' && B.date.order !== 'YMD' ? 'act' : 'info', note: (A.date.order === 'DMY' && B.date.order === 'MDY') || (A.date.order === 'MDY' && B.date.order === 'DMY') ? tr('Day and month swap places: 04/05 means 4 May in one country and April 5 in the other.') : null });
  if (A.firstDay != null && B.firstDay != null) add({ key: 'week', group: 'time', title: tr('First day of the week'), a: A.firstDay, b: B.firstDay, changed: A.firstDay !== B.firstDay });
  if (A.weekend && B.weekend) add({ key: 'weekend', group: 'time', title: tr('Weekend'), a: A.weekend, b: B.weekend, changed: !same(A.weekend, B.weekend), level: !same(A.weekend, B.weekend) ? 'act' : 'info' });
  if (A.calendars && B.calendars) add({ key: 'calendar', group: 'time', title: tr('Primary calendar'), a: A.calendars, b: B.calendars, changed: A.calendars[0] !== B.calendars[0] });

  const ca = A.currencies?.[0], cb = B.currencies?.[0];
  if (ca && cb) add({ key: 'currency', group: 'money', title: tr('Currency'), a: A.currencies, b: B.currencies, changed: ca.code !== cb.code });
  if (A.number && B.number) add({ key: 'number', group: 'money', title: tr('Number format'), a: A.number, b: B.number, changed: A.number.decimal !== B.number.decimal || A.number.group !== B.number.group || A.number.grouping !== B.number.grouping || A.number.system !== B.number.system, note: A.number.decimal !== B.number.decimal ? tr('The decimal separator changes from “{decimal}” to “{decimal2}”.', { decimal: A.number.decimal, decimal2: B.number.decimal }) : null });

  if (A.measurement && B.measurement) add({ key: 'measurement', group: 'units', title: tr('Measurement system'), a: A.measurement, b: B.measurement, changed: A.measurement !== B.measurement });
  if (A.temperature && B.temperature) add({ key: 'temperature', group: 'units', title: tr('Temperature'), a: A.temperature, b: B.temperature, changed: A.temperature !== B.temperature });
  if (A.distance && B.distance) add({ key: 'distance', group: 'units', title: tr('Road distances'), a: A.distance, b: B.distance, changed: A.distance !== B.distance });
  if (A.fuel && B.fuel) add({ key: 'fuel', group: 'units', title: tr('Fuel sold in'), a: A.fuel, b: B.fuel, changed: A.fuel !== B.fuel });
  if (A.paper && B.paper) add({ key: 'paper', group: 'units', title: tr('Paper size'), a: A.paper, b: B.paper, changed: A.paper !== B.paper });

  if (A.phone && B.phone) add({ key: 'phone', group: 'comms', title: tr('Phone numbers'), a: A.phone, b: B.phone, changed: A.phone.cc !== B.phone.cc || A.phone.intlPrefix !== B.phone.intlPrefix });
  if (A.emergency && B.emergency) {
    const ea = mainEmergency(A.emergency), eb = mainEmergency(B.emergency);
    add({ key: 'emergency', group: 'comms', title: tr('Emergency numbers'), a: A.emergency, b: B.emergency, changed: !same([...ea].sort(), [...eb].sort()), level: !same([...ea].sort(), [...eb].sort()) ? 'act' : 'info' });
  }
  if (A.address && B.address) add({ key: 'address', group: 'comms', title: tr('Postal address layout'), a: A.address, b: B.address, changed: addressOrder(A.address.fmt) !== addressOrder(B.address.fmt) });

  if (A.direction && B.direction) add({ key: 'direction', group: 'language', title: tr('Writing direction'), a: A.direction, b: B.direction, changed: A.direction !== B.direction });
  if (A.languages && B.languages) {
    const la = A.languages.official.map((l) => l.name), lb = B.languages.official.map((l) => l.name);
    const common = intersect(la, lb);
    add({ key: 'languages', group: 'language', title: tr('Official languages'), a: la, b: lb, common, changed: !common.length || !same([...la].sort(), [...lb].sort()) });
  }
  return items;
}

export const STAT_GROUPS = {
  econ: { title: tr('Money and prices'), inds: ['gdp_pc_ppp', 'pli_hh', 'pli_food', 'pli_housing', 'pli_transport', 'pli_restaurants', 'pli_communication', 'median_earn_ppp', 'min_wage_ppp', 'inflation', 'unemployment', 'gini'] },
  work: { title: tr('Work and time off'), inds: ['hours_week', 'public_holidays', 'maternity_days', 'paternity_days', 'retire_men', 'retire_women', 'emp_ratio', 'lfp_f', 'vuln_emp'] },
  health: { title: tr('Health and education'), inds: ['life_exp', 'health_spend_pc', 'health_oop_share', 'physicians', 'hospital_beds', 'uhc', 'compulsory_years', 'primary_age', 'enrol_tertiary'] },
  social: { title: tr('People and society'), inds: ['pop', 'density', 'urban', 'median_age', 'fertility', 'pop_65', 'migrant_share', 'women_parliament', 'homicide'] },
  infra: { title: tr('Infrastructure, technology and environment'), inds: ['internet', 'broadband', 'digital_payments', 'electricity_access', 'water_safe', 'renewables_elec', 'co2_pc', 'pm25', 'road_deaths', 'temp_mean', 'precip'] },
};

/** Statistical comparison rows for both countries (only when both have values). */
export function statRows(a, b, ids) {
  return ids.map((id) => {
    const ind = DB.ind[id];
    const va = val(id, a), vb = val(id, b);
    return { ind, a: va, b: vb, both: !!(va && vb) };
  }).filter((r) => r.ind && (r.a || r.b));
}

/**
 * Purchasing-power conversion between local currencies.
 *   ppp:  amount / PPP(A) × PPP(B)   (household-consumption PPP, LCU per international $)
 *   fx:   amount / XR(A)  × XR(B)    (annual average official exchange rate, LCU per US$)
 * The conversion is shown only when each country's PPP and exchange rate are consistent with
 * its published price level (same currency unit), so redenominations cannot slip through.
 */
export function purchasingPower(a, b) {
  const pa = val('ppp_hh', a), pb = val('ppp_hh', b), xa = val('exchange_rate', a), xb = val('exchange_rate', b);
  if (!pa || !pb || !xa || !xb) return null;
  const consistent = (p, x, id) => {
    const pli = val('pli_hh', id);
    if (!pli || pli.y !== p.y || x.y !== p.y) return p.y === x.y; // same year at least
    const implied = (p.v / x.v) * 100;
    return Math.abs(implied - pli.v) / pli.v < 0.12;
  };
  if (!consistent(pa, xa, a) || !consistent(pb, xb, b)) return null;
  const ca = DB.standards[a]?.currencies?.[0], cb = DB.standards[b]?.currencies?.[0];
  return {
    ppp: (amount) => (amount / pa.v) * pb.v,
    fx: (amount) => (amount / xa.v) * xb.v,
    years: { ppp: [pa.y, pb.y], fx: [xa.y, xb.y] },
    currencies: [ca, cb],
    ratio: (pb.v / pa.v) / (xb.v / xa.v), // >1: B is cheaper than A relative to market exchange rates
  };
}

export function summary(a, b) {
  const A = DB.standards[a] || {}, B = DB.standards[b] || {};
  const ca = A.capitals?.[0], cb = B.capitals?.[0];
  const dist = ca?.lat != null && cb?.lat != null ? haversine(ca, cb) : null;
  const items = practical(a, b);
  return { distance: dist, capitals: [ca, cb], changes: items.filter((i) => i.changed).length, same: items.filter((i) => !i.changed).length, total: items.length, actions: items.filter((i) => i.changed && i.level === 'act').length };
}
