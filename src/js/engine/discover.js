// Rare traits: verified, data-derived facts about how countries differ, listed under "What
// stands out" in each country profile. Each is computed from the dataset and names its source.
import { DB, isSovereign } from '../data.js';
import { CAL_NAMES } from './shift.js';
import { tr } from '../i18n.js';

const S = (id) => DB.standards[id] || {};
const all = () => DB.entities.map((e) => e.id);
const by = (fn) => all().filter((id) => { try { return fn(S(id), id); } catch { return false; } });
const nonWhole = (s) => (s.timezones?.offsets || []).some((o) => o % 60 !== 0);

export const DISCOVERIES = [
  { id: 'left', title: tr('Countries that drive on the left'), src: 'wikidata', map: true, ids: () => by((s) => s.driving === 'left'),
    text: (n) => tr('{n} of the {entities} countries and territories covered keep to the left ({entities2}%); the rest drive on the right.', { n, entities: DB.entities.length, entities2: Math.round((100 * n) / DB.entities.length) }) },
  { id: 'dualfreq', title: tr('Both 50 Hz and 60 Hz in one country'), src: 'wikitables', ids: () => by((s) => s.frequency?.includes(50) && s.frequency?.includes(60)),
    text: () => tr('Both mains frequencies are in use within these countries. In Japan, for example, eastern and western grids run at different frequencies.') },
  { id: 'hv60', title: '230 V at 60 Hz', src: 'wikitables', ids: () => by((s) => s.frequency?.length === 1 && s.frequency[0] === 60 && s.voltage?.every((v) => v >= 200)),
    text: () => tr('High voltage usually goes with 50 Hz and 110–127 V with 60 Hz. These countries combine 220–240 V with 60 Hz.') },
  { id: 'lowv', title: '100–127 V mains', src: 'wikitables', map: true, ids: () => by((s) => s.voltage?.length && s.voltage.every((v) => v <= 130)),
    text: (n) => tr('{n} countries supply 100–127 V only. Most of the world uses 220–240 V.', { n }) },
  { id: 'mdy', title: tr('Month before day'), src: 'cldr', ids: () => by((s) => s.date?.order === 'MDY'),
    text: () => tr('Only a few locales write the month first in short dates (3/25/26). Elsewhere the same digits would be read as a day.') },
  { id: 'ymd', title: tr('Year first'), src: 'cldr', map: true, ids: () => by((s) => s.date?.order === 'YMD'),
    text: () => tr('Writing dates from largest to smallest unit (2026-03-25) is the default in much of East Asia and in a few other locales.') },
  { id: 'letter', title: tr('US Letter instead of A4'), src: 'cldr', map: true, ids: () => by((s) => s.paper === 'US-Letter'),
    text: (n) => tr('{n} countries default to US Letter (8.5 × 11 in). Everywhere else, the ISO 216 A4 sheet is standard.', { n }) },
  { id: 'halfhour', title: tr('Time zones off the whole hour'), src: 'tz', ids: () => by((s) => nonWhole(s)),
    text: () => tr('Most clocks are a whole number of hours from UTC. These countries use at least one offset of 30 or 45 minutes, such as Nepal (UTC+5:45).') },
  { id: 'manyzones', title: tr('The most time zones'), src: 'tz', ranked: (id) => S(id).timezones?.count || 0, ids: () => all().filter((id) => (S(id).timezones?.count || 0) >= 3).sort((a, b) => S(b).timezones.count - S(a).timezones.count),
    text: () => tr('Distinct UTC offsets observed on the country\'s own territory in January 2026 (overseas territories with their own country code are listed separately).') },
  { id: 'weekend', title: tr('Weekends not on Saturday and Sunday'), src: 'cldr', map: true, ids: () => by((s) => s.weekend && !(s.weekend[0] === 6 && s.weekend[1] === 0)),
    text: () => tr('Friday and Saturday weekends are common in the Middle East and North Africa; some countries have a single weekend day.') },
  { id: 'saturday', title: tr('Weeks that start on Saturday'), src: 'cldr', ids: () => by((s) => s.firstDay === 6),
    text: () => tr('Calendars in these countries show Saturday in the first column.') },
  { id: 'sunday', title: tr('Weeks that start on Sunday'), src: 'cldr', map: true, ids: () => by((s) => s.firstDay === 0),
    text: (n) => tr('{n} countries put Sunday first on calendars; most of the rest start on Monday (ISO 8601).', { n }) },
  { id: 'calendar', title: tr('A non-Gregorian primary calendar'), src: 'cldr', ids: () => by((s) => s.calendars && s.calendars[0] !== 'gregorian'),
    text: () => tr('In these locales the default calendar is not Gregorian, for example the Solar Hijri calendar in Iran and Afghanistan or the Buddhist era in Thailand.'), detail: (id) => CAL_NAMES[S(id).calendars[0]] },
  { id: 'clock24', title: tr('Only the 24-hour clock'), src: 'cldr', map: true, ids: () => by((s) => s.time?.uses === '24'),
    text: (n) => tr('Almost everywhere both clocks are in use: the 24-hour clock in timetables and official writing, the 12-hour clock in speech. According to CLDR, only {n} places use the 24-hour clock alone.', { n }) },
  { id: 'comma', title: tr('A comma as decimal separator'), src: 'cldr', map: true, ids: () => by((s) => s.number?.decimal === ','),
    text: (n) => tr('In {n} locales, 3,5 means three and a half. Elsewhere a dot is used, and a comma separates thousands.', { n }) },
  { id: 'lakh', title: tr('Lakh and crore digit grouping'), src: 'cldr', ids: () => by((s) => s.number?.grouping === 'indian'),
    text: () => tr('Large numbers are grouped in twos after the first thousand: 12,34,567 instead of 1,234,567.') },
  { id: 'digits', title: tr('Non-Latin digits by default'), src: 'cldr', ids: () => by((s) => s.number?.system && s.number.system !== 'latn'),
    text: () => tr('The default locale writes numbers with another set of digits, such as Arabic-Indic (١٢٣) or Devanagari (१२३). Latin digits are often used alongside.'), detail: (id) => S(id).number.system },
  { id: 'rtl', title: tr('Right-to-left writing'), src: 'cldr', ids: () => by((s) => s.direction === 'rtl'),
    text: () => tr('The main official language is written from right to left (Arabic, Hebrew, Persian, Urdu, Dhivehi…).') },
  { id: 'multilang', title: tr('Three or more official languages'), src: 'factbook', ids: () => by((s) => (s.languages?.official?.length || 0) >= 3).sort((a, b) => S(b).languages.official.length - S(a).languages.official.length),
    text: () => tr('Languages with national official or de facto official status in CLDR territory data (regional official languages are not counted).'), detail: (id) => tr('{official} languages', { official: S(id).languages.official.length }) },
  { id: 'fahrenheit', title: tr('Weather in Fahrenheit'), src: 'cldr', ids: () => by((s) => s.temperature === 'fahrenheit'),
    text: () => tr('Weather forecasts default to degrees Fahrenheit in only a handful of places.') },
  { id: 'mph', title: tr('Speed limits in miles per hour'), src: 'osm', ids: () => by((s) => s.speed === 'mile-per-hour'),
    text: () => tr('These countries and territories give road speeds in miles per hour; almost everywhere else uses km/h.') },
  { id: 'sharedcur', title: tr('Currencies shared by many countries'), src: 'cldr', groups: () => {
      const g = {};
      for (const id of all()) { const c = S(id).currencies?.[0]?.code; if (c) (g[c] ||= []).push(id); }
      return Object.entries(g).filter(([, ids]) => ids.length >= 4).sort((a, b) => b[1].length - a[1].length).map(([code, ids]) => ({ label: `${code}, ${S(ids[0]).currencies[0].name}`, ids }));
    },
    text: () => tr('Main legal tender (CLDR currency data). The euro, the US dollar and the two CFA francs are used far beyond a single country.') },
  { id: 'capitals', title: tr('More than one capital'), src: 'wikidata', ids: () => by((s) => (s.capitals?.length || 0) > 1),
    text: () => tr('Some countries divide the functions of a capital between several cities.'), detail: (id) => S(id).capitals.map((c) => c.name).join(', ') },
  { id: 'neighbors', title: tr('The most land neighbours'), src: 'naturalearth', ids: () => DB.entities.filter((e) => e.neighbors.length >= 8).sort((a, b) => b.neighbors.length - a.neighbors.length).map((e) => e.id),
    text: () => tr('Countries sharing a land border, derived from Natural Earth boundaries (including borders of overseas territories, such as France–Brazil).'), detail: (id) => tr('{neighbors} neighbours', { neighbors: DB.byId[id].neighbors.length }) },
  { id: 'enclave', title: tr('Completely surrounded by one country'), src: 'naturalearth', ids: () => DB.entities.filter((e) => e.neighbors.length === 1 && ['LS', 'SM', 'VA'].includes(e.id)).map((e) => e.id),
    text: () => tr('Lesotho, San Marino and Vatican City are enclaves: their only land neighbour surrounds them entirely.') },
  { id: '112', title: tr('112 works as an emergency number'), src: 'libphonenumber', map: true, ids: () => by((s) => s.emergency?.some((e) => e.n === '112')),
    text: (n) => tr('112 reaches emergency services in {n} countries and territories, on every continent.', { n }) },
  { id: 'dst', title: tr('Daylight saving time'), src: 'tz', map: true, ids: () => by((s) => s.timezones?.dst),
    text: (n) => tr('{n} countries and territories change their clocks for part of the year in at least one zone (2026 rules).', { n }) },
];

export function evaluate(d) {
  if (d.groups) return { groups: d.groups(), count: d.groups().reduce((a, g) => a + g.ids.length, 0) };
  const ids = d.ids();
  return { ids, count: ids.length, sovereign: ids.filter(isSovereign).length };
}
