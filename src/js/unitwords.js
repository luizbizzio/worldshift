// Metric measures written inside sentences ("within 300 km") rewritten in imperial. Pure: no page, no preferences.
const UNITS = {
  'km²': ['area', 'mi²', (v) => v * 0.386102],
  'km2': ['area', 'mi²', (v) => v * 0.386102],
  'km/h': ['speed', 'mph', (v) => v * 0.621371],
  km: ['dist', 'mi', (v) => v * 0.621371],
  m: ['dist', 'ft', (v) => v * 3.28084],
  '°C': ['temp', '°F', (v) => v * 1.8 + 32],
  kg: ['weight', 'lb', (v) => v * 2.204623],
};
// a temperature that is a change, not a reading: 1 °C more is 1.8 °F more
const CHANGE = /warm|cool|hotter|colder|rise|rose|anomal|differen|mais quente|mais frio|aquec|más cálid|más frí|réchauff|plus chaud/i;

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cache = new Map();

function build(locale) {
  if (cache.has(locale)) return cache.get(locale);
  const nf = new Intl.NumberFormat(locale);
  const parts = nf.formatToParts(12345.6);
  const group = parts.find((p) => p.type === 'group')?.value || ',';
  const decimal = parts.find((p) => p.type === 'decimal')?.value || '.';
  // languages that group with a space may write it as any of the three spaces
  const g = /\s/.test(group) ? '[ \\u00a0\\u202f]' : escape(group);
  const num = `\\d{1,3}(?:${g}\\d{3})+(?:${escape(decimal)}\\d+)?|\\d+(?:${escape(decimal)}\\d+)?`;
  const signed = `[+−-]?(?:${num})`;
  const words = '(?: (?:thousand|million|billion|mil|milhão|milhões|bilhão|bilhões|millón|millones|millions?|milliards?))?';
  const re = new RegExp(
    `(?<![\\p{L}\\d.,/])(?:(${signed})(\\s?(?:–|-)\\s?| to | a | até | à ))?(${signed})(${words})([ \\u00a0\\u202f]?)(km²|km2|km/h|km|m|°C|kg)(?![\\p{L}\\d²³/])`, 'gu');
  const read = (s) => Number(s.split(new RegExp(g, 'u')).join('').replace(decimal, '.').replace('−', '-'));
  const built = { re, read };
  cache.set(locale, built);
  return built;
}

/** Digits worth keeping: a converted measure is no more exact than the one it came from. */
function round(v, from) {
  const digits = from.replace(/\D/g, '').replace(/^0+/, '').replace(/0+$/, '').length || 1;
  const keep = Math.max(2, digits);
  if (v === 0) return 0;
  const step = 10 ** (Math.floor(Math.log10(Math.abs(v))) - keep + 1);
  return Math.round(v / step) * step;
}

/** `wants(kind)` says whether that kind of measure is read in imperial. */
export function imperialText(text, locale, wants) {
  if (!/\d/.test(text)) return text;
  const { re, read } = build(locale);
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  return text.replace(re, (all, first, link, second, word, space, unit) => {
    const [kind, to, f] = UNITS[unit];
    if (!wants(kind)) return all;
    const change = kind === 'temp' && (second.startsWith('+') || CHANGE.test(text));
    const one = (s) => {
      const v = read(s);
      // with "million" after it, the number keeps its size
      const out = kind === 'temp' ? Math.round(change ? v * 1.8 : f(v)) : round(f(v), s);
      return `${s.startsWith('+') ? '+' : ''}${nf.format(out)}`;
    };
    return `${first ? one(first) + link : ''}${one(second)}${word}${space}${to}`;
  });
}
