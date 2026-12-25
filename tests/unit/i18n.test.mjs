// Translations: the English in the code is the key (src/js/i18n.js), the language files are checked (scripts/i18n.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tr, trc, trn, td, tx, source, setLocale, listText, regionName, detectLanguage, wantedLanguage, LANGUAGES, READY } from '../../src/js/i18n.js';
import { lex, extract, checkLocale, localeCodes, localeFiles, share } from '../../scripts/i18n.mjs';
import { ROOT } from '../../scripts/lib/util.mjs';

test('English is shown as written, with its placeholders filled', () => {
  setLocale('en');
  assert.equal(tr('Countries'), 'Countries');
  assert.equal(tr('{n} of {total} countries', { n: 3, total: 9 }), '3 of 9 countries');
  assert.equal(tr('Keep {this}', {}), 'Keep {this}', 'a placeholder without a value stays');
  assert.equal(trn(1, '{n} station', '{n} stations'), '1 station');
  assert.equal(trn(1234, '{n} station', '{n} stations'), '1,234 stations');
  assert.equal(listText(['a', 'b', 'c']), 'a, b and c');
  assert.equal(regionName('DE', 'Germany'), 'Germany');
});

test('a translation replaces the English, and the English shows where it is missing', () => {
  setLocale('pt-BR', {
    Countries: 'Países',
    '{n} of {total} countries': '{total} países, {n} aqui',
    Untranslated: '',
    'menu|Map': 'Mapa (menu)',
    '{n} station': { one: '{n} estação', other: '{n} estações' },
  });
  try {
    assert.equal(tr('Countries'), 'Países');
    assert.equal(tr('{n} of {total} countries', { n: 3, total: 9 }), '9 países, 3 aqui', 'the word order may change');
    assert.equal(tr('Untranslated'), 'Untranslated', '"" is not translated yet');
    assert.equal(tr('Never seen'), 'Never seen');
    assert.equal(trc('menu', 'Map'), 'Mapa (menu)');
    assert.equal(tr('Map'), 'Map', 'the context keeps the two apart');
    assert.equal(trn(1, '{n} station', '{n} stations'), '1 estação');
    assert.equal(trn(1234, '{n} station', '{n} stations'), '1.234 estações', 'the number in the language');
    assert.equal(trn(2, '{n} park', '{n} parks'), '2 parks', 'a count not translated stays English');
    assert.equal(listText(['a', 'b', 'c']), 'a, b e c');
    assert.equal(regionName('DE', 'Germany'), 'Alemanha', 'names of countries from the browser');
    assert.equal(regionName('XX', 'Nowhere'), 'Nowhere', 'or the English one');
  } finally { setLocale('en'); }
});

test('the language of a visitor: the one chosen, else the browser\'s, else English', () => {
  assert.equal(detectLanguage(['pt-BR']), 'pt-BR');
  assert.equal(detectLanguage(['pt']), 'pt-BR');
  assert.equal(detectLanguage(['pt-PT']), 'pt-BR');
  assert.equal(detectLanguage(['zh-TW']), 'zh-Hans');
  assert.equal(detectLanguage(['zh-CN']), 'zh-Hans');
  assert.equal(detectLanguage(['es-MX']), 'es');
  assert.equal(detectLanguage(['no']), 'nb');
  assert.equal(detectLanguage(['xx-YY', 'fr-CA']), 'fr');
  assert.equal(detectLanguage(['xx']), 'en');
  assert.equal(wantedLanguage('de'), 'de');
  assert.ok(LANGUAGES.every(([c]) => detectLanguage([c]) === c), 'every language of the menu is found by its own code');
});

test('the lexer finds strings and templates, and is not misled by regular expressions or comments', () => {
  const toks = lex("const r = /'[a/]'/g; // tr('No')\n/* 'Nor this' */ x = tr(`Shown ${a ? 'In' : 'Out'} here`, 'Two') / 2;");
  const strs = toks.filter((t) => t.type === 'str').map((t) => t.value);
  assert.deepEqual(strs, ['In', 'Out', 'Two']);
  const tpl = toks.find((t) => t.type === 'tpl');
  assert.deepEqual(tpl.parts, ['Shown ', ' here']);
  assert.equal(tpl.line, 2);
});

test('every text of the app is found, and every language file is right', () => {
  const { messages, dynamic } = extract();
  assert.deepEqual(dynamic, [], 'every tr() has its English written in it (or is marked // i18n-data)');
  assert.ok(messages.has('Compare') && messages.has('Europe') && messages.has('Geography'), 'texts of the code and of the data');
  for (const code of localeCodes()) {
    assert.ok(LANGUAGES.some(([c]) => c === code), `${code} is a language of the menu`);
    const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'locales', `${code}.json`), 'utf8'));
    assert.deepEqual(checkLocale(code, dict, messages).errors, [], code);
  }
  const files = localeFiles(messages);
  assert.ok(files.every((f) => /^[A-Za-z-]+\.[0-9a-f]{10}\.json$/.test(f.file)), 'published under a content hash');
});

test('the check catches a placeholder lost in translation', () => {
  const messages = new Map([['{n} countries', { text: '{n} countries' }], ['{n} map', { text: '{n} map', one: '{n} map', other: '{n} maps' }]]);
  assert.equal(checkLocale('pt-BR', { '{n} countries': 'países' }, messages).errors.length, 1);
  assert.equal(checkLocale('pt-BR', { '{n} countries': '{n} países' }, messages).errors.length, 0);
  assert.equal(checkLocale('pt-BR', { '{n} map': '{n} mapas' }, messages).errors.length, 1, 'a count needs its forms');
  assert.equal(checkLocale('pt-BR', { '{n} map': { one: '{n} mapa', other: '{n} mapas' } }, messages).errors.length, 0);
  assert.equal(checkLocale('xx', {}, messages).errors.length, 1, 'only languages of the menu');
});

test('a translated text can be traced back to its English, and data values are translated like the texts of the code', () => {
  setLocale('pt-BR', { Fold: 'Dobra', 'Customs in {country}': 'Costumes em {country}' });
  try {
    assert.equal(tr('Fold'), 'Dobra');
    assert.equal(td('Fold'), 'Dobra', 'a value of the data has the same translation as the legend that names it');
    assert.equal(td('Unknown kind'), 'Unknown kind');
    assert.equal(td(null), null);
    assert.equal(tx('Fold'), 'Fold', 'tx only marks the text');
    assert.equal(source(tr('Fold')), 'Fold');
    assert.equal(source(tr('Customs in {country}', { country: 'Portugal' })), 'Customs in Portugal', 'with its placeholders filled');
    assert.equal(source('Something else'), 'Something else');
  } finally { setLocale('en'); }
  assert.equal(source(tr('Fold')), 'Fold', 'English needs no lookup');
});

test('no English is left outside tr(), and Brazilian Portuguese is complete', () => {
  const { messages, todo, dynamic, problems } = extract();
  assert.deepEqual(todo.map((t) => `${t.where} ${t.text}`).slice(0, 10), [], 'wrap interface text in tr(), or mark the line // i18n-ignore');
  assert.deepEqual(dynamic, []);
  assert.deepEqual(problems, [], 'the placeholders of a text and the values given to it differ');
  const ptBR = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'locales', 'pt-BR.json'), 'utf8'));
  assert.ok(share(ptBR, messages) >= READY, 'pt-BR is translated enough to be offered');
});

test('every language of the menu has the flag it is meant to have, and that flag exists', () => {
  // reviewed by hand: a language is not a country, so each one names the flag of the place its speakers are mostly in
  // A new language needs a line here.
  const FLAGS = 'en:GB es:ES pt-BR:BR fr:FR de:DE it:IT nl:NL pl:PL cs:CZ sk:SK sl:SI hu:HU ro:RO bg:BG hr:HR sr:RS bs:BA sq:AL el:GR uk:UA ru:RU lt:LT lv:LV et:EE fi:FI sv:SE nb:NO da:DK tr:TR ar:SA he:IL fa:IR hi:IN bn:BD ur:PK zh-Hans:CN ja:JP ko:KR vi:VN th:TH id:ID sw:TZ'.split(' ');
  const expected = Object.fromEntries(FLAGS.map((x) => x.split(':')));
  assert.deepEqual(Object.fromEntries(LANGUAGES.map(([code, , flag]) => [code, flag])), expected);
  const flags = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'processed', 'flags.json'), 'utf8'));
  for (const [code, , flag] of LANGUAGES) assert.ok(flag.startsWith('@') || flags[flag]?.startsWith('<svg'), `${code}: no flag ${flag}`);
  assert.equal(new Set(LANGUAGES.map((l) => l[0])).size, LANGUAGES.length, 'no language twice');
});

test('an address can start with its language, and the site serves it the same page', async () => {
  const { pathLanguage, stripLanguage, prefixOf } = await import('../../src/js/i18n.js');
  assert.equal(pathLanguage('/pt/maps/life_exp'), 'pt-BR');
  assert.equal(pathLanguage('/zh'), 'zh-Hans');
  assert.equal(pathLanguage('/en/countries/brazil'), 'en');
  assert.equal(pathLanguage('/maps/life_exp'), null);
  assert.equal(pathLanguage('/'), null);
  assert.equal(stripLanguage('/de/countries/brazil'), '/countries/brazil');
  assert.equal(stripLanguage('/pt'), '/');
  assert.equal(stripLanguage('/maps'), '/maps');
  // one prefix per language, and none of them is the first part of an address of the site
  const prefixes = LANGUAGES.map(([c]) => prefixOf(c));
  assert.equal(new Set(prefixes).size, LANGUAGES.length);
  const sections = ['shift', 'countries', 'passports', 'maps', 'compare', 'rankings', 'timeline', 'twin', 'quiz', 'sources', 'data', 'about', 'governance', 'changes', 'contact', 'privacy', 'terms', 'accessibility', 'more', 'api', 'assets', 'icons'];
  for (const s of sections) assert.equal(pathLanguage(`/${s}`), null, `/${s} is not a language`);
  const { redirectsFile } = await import('../../scripts/build.mjs');
  const rules = redirectsFile().split('\n').filter((l) => l && !l.startsWith('#'));
  assert.ok(rules.includes('/pt / 200') && rules.includes('/pt/* /:splat 200'));
  assert.ok(rules.every((r) => / 200$/.test(r)), 'rewrites only: the address keeps its language');
  assert.ok(rules.filter((r) => r.includes('*')).length <= 100, 'within the dynamic rules Cloudflare Pages allows');
});

test('a text of a language with its own script is written in that script', () => {
  // A new language with its own script needs a line here.
  const SCRIPTS = {
    ar: 'Arabic', fa: 'Arabic', ur: 'Arabic', he: 'Hebrew', hi: 'Devanagari', bn: 'Bengali', th: 'Thai', el: 'Greek',
    ru: 'Cyrillic', uk: 'Cyrillic', bg: 'Cyrillic', sr: 'Cyrillic', ko: 'Hangul', ja: 'Han Hiragana Katakana', 'zh-Hans': 'Han',
  };
  // What may stay in Latin letters: names of the site and of others, names of places on the Moon and Mars, units and codes.
  const NAMES = ['WorldShift', 'Shift', 'Wikipedia', 'Wikivoyage', 'Wikimedia Commons', 'Global Solar Atlas', 'Global Wind Atlas', 'Starlink', 'Amazon', 'Microsoft', 'Google', 'Meta', 'Equinix', 'Digital Realty', 'NTT', 'Eircode', 'US Letter',
    'Statio Tranquillitatis', 'Mare Imbrium', 'Tycho', 'Copernicus', 'Mare Crisium', 'Oceanus Procellarum', 'Olympus Mons', 'Valles Marineris', 'Hellas Planitia', 'Jezero', 'Gale', 'Elysium Mons', 'Arsia Mons', 'Argyre Planitia', 'Utopia Planitia', 'Syrtis Major Planum'];
  const CODES = ['km', 'm', 'mm', 'cm', 'kg', 'g', 't', 'ms', 's', 'min', 'h', 'in', 'MW', 'GPa', 'Hz', 'Mbit', 'kWh', 'µg', 'CO', 'C', 'V', 'PPP', 'GDP', 'UTC', 'VEI', 'PM', 'US', 'USA', 'CC', 'BY', 'SA', 'BWh', 'BWk', 'BSh', 'BSk'];
  const names = new RegExp(`(?<!\\p{L})(?:${NAMES.join('|')})(?!\\p{L})`, 'gu');
  const codes = new RegExp(`(?<!\\p{L})(?:${CODES.join('|')}|A[fmsw]|[CD][fsw][abcd]|E[TF])(?!\\p{L})`, 'gu');
  const foreign = (text, own) => {
    const t = text.replace(/\{\w+\}/g, ' ');
    return !own.test(t) && /\p{L}/u.test(t.replace(names, ' ').replace(codes, ' '));
  };
  // an animal with no name in a language goes by its scientific name
  const latin = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'processed', 'layers', 'journeys.json'), 'utf8')).species.map((s) => s.latin));
  const greek = /\p{Script=Greek}/u;
  assert.ok(foreign('Close', greek) && foreign('Fermer', greek) && foreign('{n} дней', greek));
  assert.ok(!foreign('Κλείσιμο', greek) && !foreign('{n} km', greek) && !foreign('{a} · WorldShift', greek) && !foreign('{n}', greek));
  for (const [code, scripts] of Object.entries(SCRIPTS)) {
    const own = new RegExp(`[${scripts.split(' ').map((s) => `\\p{Script=${s}}`).join('')}]`, 'u');
    const file = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'locales', `${code}.json`), 'utf8'));
    const wrong = Object.entries(file).filter(([key]) => key !== '_unused')
      .flatMap(([key, value]) => (typeof value === 'string' ? [value] : Object.values(value)).filter((v) => !latin.has(v) && foreign(v, own)).map((v) => `${key} -> ${v}`));
    assert.deepEqual(wrong, [], `${code}: texts in another language`);
  }
});
