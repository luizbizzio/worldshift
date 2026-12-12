// Languages spoken in each country, read from the "Languages" entry of the CIA World Factbook
// (public domain). The entries are short sentences written by people, so the rules here are
// deliberately cautious: a percentage is kept only where the sentence gives one for a named
// language, and a language is called the most widely spoken only when the entry says so, gives
// the largest percentage, or names no other language of the whole country.
// Entries whose figures need adding up are listed by hand in data/curated/languages.json.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, ROOT, readJSON, log, stripTags } from '../lib/util.mjs';

/** Spellings of one language in the Factbook → the name used on the map. */
const SAME = {
  Spanish: ['Castilian', 'Castilian Spanish', 'Spanish only', 'Spanish or Spanish Creole'],
  French: ['French or French Creole'],
  English: ['English only'],
  German: ['German or Swiss German', 'German (or Swiss German)'],
  Persian: ['Persian Farsi', 'Farsi', 'Afghan Persian or Dari'],
  'Mandarin Chinese': ['Mandarin', 'Standard Chinese or Mandarin', 'Putonghua', 'Northern Chinese'],
  Cantonese: ['Yue', 'Yue (Cantonese)'],
  'Chinese (variety not stated)': ['Chinese', 'Chinese languages', 'Chinese dialects'],
  Bengali: ['Bangla'],
  Indonesian: ['Bahasa Indonesia'],
  Malay: ['Bahasa Malaysia'],
  Swahili: ['Kiswahili', 'Kiswahili or Swahili', 'Swahili/Kiswahili', 'Kingwana'],
  Fula: ['Pular', 'Fulfulde', 'Fulani', 'Peuhl/Foulfoulbe/Fulani', 'Pulaar', 'Bariba and Fulfulde'],
  Azerbaijani: ['Azeri'],
  Uzbek: ['Uzbeki'],
  Turkmen: ['Turkmani'],
  Punjabi: ['Panjabi'],
  Maithili: ['Maithali'],
  Tigrinya: ['Tigrigna', 'Tigrigna (Tigrinya)'],
  Zulu: ['isiZulu or Zulu'],
  Xhosa: ['isiXhosa or Xhosa'],
  'Northern Sotho': ['Sepedi or Pedi'],
  Tswana: ['Setswana or Tswana', 'Setswana'],
  Sotho: ['Sesotho or Sotho', 'Sesotho'],
  Tsonga: ['Xitsonga or Tsonga'],
  Swati: ['siSwati or Swati', 'siSwati'],
  Venda: ['Tshivenda or Venda'],
  Ndebele: ['isiNdebele or Ndebele'],
  Norwegian: ['Bokmal Norwegian', 'Nynorsk Norwegian'],
  Slovenian: ['Slovene'],
  Romanian: ['Moldovan/Romanian'],
  Filipino: ['Tagalog'],
  Cebuano: ['Bisaya/Binisaya'],
  Hiligaynon: ['Hiligaynon/Ilonggo'],
  Bikol: ['Bikol/Bicol'],
  Pangasinan: ['Pangasinan/Panggalato'],
  Dhivehi: ['Divehi'],
  Samoan: ['Samoan (Polynesian)'],
  Mongolian: ['Mongolian'],
  Amazigh: ['Tamazight', 'Tamazight languages'],
  Gilbertese: ['Kiribati'],
  Balochi: ['Baluchi'],
  Senufo: ['Senoufo'],
  Tamashek: ['Tamacheq'],
  Soninke: ['Maraka/Soninke'],
  'Serbo-Croatian': ['Serbo-Croat'],
  'Min Nan': ['Minnan'],
  Mandinka: ['Mandingo'],
};
const CANON = Object.fromEntries(Object.entries(SAME).flatMap(([name, list]) => list.map((x) => [x.toLowerCase(), name])));

/** Pieces of a sentence that are not one language: remainders, groups and head counts. */
const NOT_A_LANGUAGE = /^(and |\d|other\b|unspecified|unknown|undeclared|no (response|answer)|none$|not stated|multilingual|two |more than|persons|many |numerous|various|over \d|local |tribal|indigenous|amerindian|indian (languages|dialects)|asian |african |european |foreign|minority|declining|mountain|nordic|philippine languages|maya languages|ethnic|dialects?$|turkic$|samoan\/english|tongan (and|not)|thai and|spanish and indigenous|only )|(languages|dialects|vernaculars)( exist)?$/i;
const GROUPS_KEPT = /^(oshiwambo|kavango|zambezi|herero|chinese) languages$/i;
/** An unnamed set of a country's own languages, such as "60 native dialects". */
const LOCAL_GROUP = /(languages|dialects|vernaculars|language groups)\b/i;
/** Words that mark a language of part of a country, or one mostly learned as a second one. */
const PARTIAL = /locally|minorit|\bsmall\b|\bsome\b|\bin (the )?[A-Z]|parts? of|second language|understood|foreign language|among|regional|predominantly|commerce|government officials|educated/;
const SAYS_MOST = /most widely spoken language|the language generally used|\(dominant\)|official, most widely spoken\)/i;

const decode = (s) => stripTags(s, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&ccedil;/g, 'ç').replace(/&eacute;/g, 'é').replace(/&aacute;/g, 'á').replace(/&iacute;/g, 'í').replace(/&oacute;/g, 'ó').replace(/&uacute;/g, 'ú').replace(/&ntilde;/g, 'ñ').replace(/&atilde;/g, 'ã').replace(/&#39;|&rsquo;/g, '’').replace(/\s+/g, ' ').trim();

/** Splits at commas and semicolons that are not inside brackets. */
function pieces(text) {
  const out = [];
  let depth = 0, from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') depth = Math.max(0, depth - 1);
    else if ((text[i] === ',' || text[i] === ';') && !depth && !/\d/.test(text[i + 1] || '')) { out.push(text.slice(from, i)); from = i + 1; }
  }
  out.push(text.slice(from));
  return out.map((x) => x.trim()).filter(Boolean);
}
const outside = (s) => { let t = s, before; do { before = t; t = t.replace(/\([^()]*\)/g, ' '); } while (t !== before); return t.replace(/\s+/g, ' ').trim(); };

/** One Factbook sentence → { y: year, l: [{ name, pct, official, under, partial, says }] }. */
export function readLanguages(text) {
  const years = [...text.matchAll(/\((\d{4})(?:\s*est\.?)?\)/g)];
  const y = years.length ? Number(years[years.length - 1][1]) : null;
  let body = text.replace(/\(\d{4}(?:\s*est\.?)?\)/g, ' ').split(/;?\s*note\s*[-:]/i)[0];
  body = body.replace(/\bethnic languages include /i, '').replace(/ and 27 indigenous languages/i, ', 27 indigenous languages');
  const l = [];
  let under = false, group = null; // the largest share (or 0) of an unnamed set of local languages
  const split = pieces(body).flatMap((p) => {
    // "Ewe and Mina (in the south)" names two languages
    const two = /^(\p{Lu}[\p{L}'’-]+) and (\p{Lu}[\p{L}'’-]+)$/u.exec(outside(p));
    return two ? [two[1], two[2]].map((x) => `${x} ${(p.match(/\([^()]*\)/g) || []).join(' ')}`.trim()) : [p];
  });
  for (let p of split) {
    const few = /^less than 1%:\s*/i.exec(p);
    if (few) { under = true; p = p.slice(few[0].length); }
    const out = outside(p);
    const m = /(<|less than )?\s*(\d+(?:\.\d+)?)\s*%/.exec(out) || (/^[A-Z][\p{L}’' -]+ \d+\.\d+$/u.test(out) ? /()(\d+\.\d+)$/.exec(out) : null);
    const small = under || !!m?.[1];
    let name = (m ? out.slice(0, m.index) : out).replace(/<.*$/, '').replace(/\b(widely (spoken|understood).*|commonly used.*|spoken.*|\(.*)$/i, '').replace(/\s+/g, ' ').trim();
    if (!m && /\bonly\b/.test(name)) name = name.split(/\s+/).filter((word) => word !== 'only').join(' ');
    name = name.replace(/\s+(only|%)$/i, '').replace(/\.$/, '').trim();
    if (!name) { if (LOCAL_GROUP.test(out) && !/^(other|unspecified)/i.test(out)) group = Math.max(group ?? 0, m ? Number(m[2]) : 0); continue; }
    const known = CANON[name.toLowerCase()];
    if (!known && NOT_A_LANGUAGE.test(name) && !GROUPS_KEPT.test(name)) {
      if (LOCAL_GROUP.test(out) && !/^(other|unspecified)/i.test(name || out)) group = Math.max(group ?? 0, m ? Number(m[2]) : 0);
      continue;
    }
    if (!known && (name.length > 34 || /^[a-z]/.test(name) || / (and|or|is|are) /i.test(name))) continue;
    const final = known || name.replace(/ languages$/i, '');
    const item = {
      name: final,
      pct: m && !small ? Number(m[2]) : null,
      official: /\bofficial\b(?! in\b)/i.test(p) && !/no official/i.test(p),
      under: small,
      partial: PARTIAL.test(p),
      says: SAYS_MOST.test(p),
    };
    const same = l.find((x) => x.name === final);
    if (same) { same.official ||= item.official; if (same.pct === null) same.pct = item.pct; continue; }
    l.push(item);
  }
  return { y, l, group };
}

/** The most widely spoken language of a read entry, or null when the sentence does not settle it. */
export function leading({ l, group = null }) {
  const said = l.find((x) => x.says);
  if (said) return said.name;
  const whole = l.filter((x) => !x.partial && !x.under);
  const figured = l.filter((x) => x.pct !== null);
  if (figured.length) {
    const best = figured.reduce((a, b) => (b.pct > a.pct ? b : a));
    // the language named first has no figure of its own, or a lone small figure: not settled
    if (l[0].pct === null || (figured.length === 1 && best.pct < 50) || best.pct <= (group ?? 0)) return null;
    return best.name;
  }
  return group === null && whole.length === 1 && whole[0] === l[0] ? whole[0].name : null;
}

/** CLDR names a language otherwise than the Factbook does here. */
const CLDR_NAME = { Rundi: 'Kirundi', Kalaallisut: 'Greenlandic', 'Southern Sotho': 'Sotho', Tuvalu: 'Tuvaluan', Chinese: 'Mandarin Chinese' };

/** { language: largest share CLDR gives it in a country }. */
function cldrShares(info, names, id) {
  const out = {};
  for (const [code, v] of Object.entries(info[id]?.languagePopulation || {})) {
    const base = code.split('_')[0];
    const given = /^(ar|arq|ary|aeb|apc|apd|mey)$/.test(base) ? 'Arabic' : names[code] || names[base] || code;
    const name = CLDR_NAME[given] || given;
    out[name] = Math.max(out[name] || 0, Number(v._populationPercent || 0));
  }
  return out;
}

/** speakers.json: { by: { id: { y, m: measure note, t: the Factbook sentence, top, l: [[name, pct|null, official, under]] } } } */
export function buildSpeakers(ids) {
  const wd = readJSON(path.join(RAW, 'wikidata', 'fips.json'));
  const iso = { da: 'DK', nl: 'NL' };
  for (const r of Array.isArray(wd) ? wd : wd.results.bindings) {
    const code = r.code?.value ?? r.code, fips = r.fips?.value ?? r.fips;
    if (code && fips) iso[fips.toLowerCase()] ||= code;
  }
  const curated = readJSON(path.join(ROOT, 'data', 'curated', 'languages.json'));
  const cldr = (f) => readJSON(path.join(RAW, 'cldr', f));
  const territory = cldr('cldr-core__supplemental__territoryInfo.json').supplemental.territoryInfo;
  const names = cldr('cldr-localenames-full__main__en__languages.json').main.en.localeDisplayNames.languages;
  const dir = path.join(RAW, 'factbook', 'json');
  const by = {};
  for (const f of fs.readdirSync(dir).sort()) {
    const id = iso[f.replace('.json', '')];
    if (!ids.includes(id)) continue;
    const field = readJSON(path.join(dir, f))['People and Society']?.Languages;
    const entry = field?.Languages || field;
    if (!entry?.text) continue;
    const text = decode(entry.text);
    const note = decode(entry.note || field.note || '').replace(/^note\s*\d*\s*[:-]\s*/i, '');
    const measure = /(data represent[^;.]*|shares? (?:of \w+ )?sum to more than 100%[^;.]*|percentages? (?:are based on|add up to|sum to)[^;.]*)/i.exec(note)?.[1] || '';
    const read = readLanguages(text);
    let top = leading(read);
    const fix = curated.entries[id];
    if (fix) {
      if (!text.includes(fix.from)) throw new Error(`languages: the Factbook entry of ${id} changed; check data/curated/languages.json`);
      for (const [name, pct] of fix.set) {
        const item = read.l.find((x) => x.name === name);
        if (item) { item.pct = pct; item.under = false; } else read.l.push({ name, pct, official: false, under: false });
      }
      if (fix.top !== undefined) top = fix.top;
    }
    if (!read.l.length) continue;
    // every country gets its most widely spoken language: from the figures, else when the
    // Factbook's first name and CLDR's largest share agree, else by a reviewed entry
    let basis, why;
    const picked = curated.main[id];
    if (picked) {
      const item = read.l.find((x) => x.name === (picked.was || picked.top));
      if (!item) throw new Error(`languages: ${id} no longer names ${picked.was || picked.top}; check data/curated/languages.json`);
      item.name = picked.top;
      [top, basis, why] = [picked.top, 'reviewed', picked.why];
    } else if (!top) {
      const first = read.l[0].name, shares = cldrShares(territory, names, id);
      if (!shares[first] || shares[first] < Math.max(...Object.values(shares))) throw new Error(`languages: ${id} needs an entry under "main" in data/curated/languages.json`);
      [top, basis, why] = [first, 'agree', `The Factbook names ${first} first and Unicode CLDR also gives it the largest share.`];
    }
    const l = [...read.l].sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
    by[id] = { y: read.y, m: [measure, fix?.how].filter(Boolean).join('. '), t: text, top, b: basis, why, l: l.map((x) => [x.name, x.pct, x.official ? 1 : 0, x.under ? 1 : 0]) };
  }
  // a place without an entry in the Factbook
  for (const [id, picked] of Object.entries(curated.main)) {
    if (!by[id] && ids.includes(id)) by[id] = { m: '', t: null, top: picked.top, b: 'reviewed', why: picked.why, l: [[picked.top, null, 0, 0]] };
  }
  const n = Object.values(by);
  log(`languages: ${n.length} entries, ${n.filter((x) => x.l.some((l) => l[1] !== null)).length} with percentages; most widely spoken without a settling figure: ${n.filter((x) => x.b === 'agree').length} agreed by two sources, ${n.filter((x) => x.b === 'reviewed').length} reviewed`);
  return { by };
}
