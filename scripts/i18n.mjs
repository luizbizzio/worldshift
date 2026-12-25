#!/usr/bin/env node
// Translations (src/js/i18n.js, docs/TRANSLATING.md). The texts of the app are its English, written in the code inside
// tr(), trc() and trn(), and the texts that come with the data (DATA_TEXTS). A language is src/locales/<code>.json.
//   npm run i18n                    checks every language file (placeholders, plural forms), says how much of each is
//                                   translated, and counts the English still written outside tr() (not translatable yet)
//   npm run i18n -- --todo [file]   lists that English, by file and line
//   npm run i18n -- --sync <code>   writes src/locales/<code>.json with every text of the app in the order of the code:
//                                   translations stay, new texts come in empty (""), texts the app no longer has move to
//                                   "_unused" (to reuse when an English text was only reworded)
// The build (scripts/build.mjs) uses localeFiles() to publish each language as /assets/locales/<code>.<hash>.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { ROOT, PROCESSED, readJSON } from './lib/util.mjs';
import { DATA_TEXTS, DATA_NAMES, LANGUAGES, READY } from '../src/js/i18n.js';

const SRC = path.join(ROOT, 'src', 'js');
const LOCALES = path.join(ROOT, 'src', 'locales');
// files whose strings are not interface text: the language list (names in their own languages), the articles of the names of countries and the boot
const SKIP = new Set(['i18n.js', 'boot.js', 'grammar.js']);
const rel = (f) => path.relative(ROOT, f).replace(/\\/g, '/');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));

// ── a small JavaScript lexer: strings, templates (with their ${…} parts), regular expressions, comments ──
const KEYWORDS = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);
function unescape(raw) {
  return raw.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r?\n|.)/g, (m, e) => {
    if (e[0] === 'u') return String.fromCodePoint(parseInt(e[1] === '{' ? e.slice(2, -1) : e.slice(1), 16));
    if (e[0] === 'x') return String.fromCharCode(parseInt(e.slice(1), 16));
    if (e === '\n' || e === '\r\n') return '';
    return { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' }[e] ?? e;
  });
}
export function lex(src) {
  const out = [];
  let i = 0, line = 1, prev = null;
  const push = (t) => { out.push(t); prev = t; return t; };
  const regexCan = () => !prev || (prev.type === 'punct' && !')]}'.includes(prev.value)) || (prev.type === 'ident' && KEYWORDS.has(prev.value));
  function quoted(q) {
    const at = line, begin = i, start = ++i;
    while (i < src.length && src[i] !== q && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1;
    const raw = src.slice(start, i);
    i++;
    push({ type: 'str', value: unescape(raw), line: at, begin, end: i });
  }
  function template() {
    const tok = push({ type: 'tpl', parts: [], spans: [], exprs: 0, line, begin: i });
    i++;
    let cur = '';
    while (i < src.length) {
      const c = src[i];
      if (c === '\\') { cur += src.slice(i, i + 2); if (src[i + 1] === '\n') line++; i += 2; continue; }
      if (c === '`') { i++; tok.end = i; break; }
      if (c === '$' && src[i + 1] === '{') { tok.parts.push(unescape(cur)); cur = ''; tok.exprs++; i += 2; const from = i; code(true); tok.spans.push([from, i - 1]); continue; }
      if (c === '\n') line++;
      cur += c; i++;
    }
    tok.parts.push(unescape(cur));
    prev = tok;
  }
  function code(stopAtBrace) {
    let depth = 0;
    while (i < src.length) {
      const c = src[i];
      if (c === '\n') { line++; i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? src.length : e + 2; for (let k = i; k < end; k++) if (src[k] === '\n') line++; i = end; continue; }
      if (c === '"' || c === "'") { quoted(c); continue; }
      if (c === '`') { template(); continue; }
      if (c === '/' && regexCan()) {
        let k = i + 1, cls = false, ok = false;
        for (; k < src.length && src[k] !== '\n'; k++) {
          if (src[k] === '\\') { k++; continue; }
          if (src[k] === '[') cls = true; else if (src[k] === ']') cls = false; else if (src[k] === '/' && !cls) { ok = true; break; }
        }
        if (ok) { k++; while (/[a-z]/i.test(src[k] || '')) k++; push({ type: 'regex', line }); i = k; continue; }
      }
      if (/[A-Za-z_$]/.test(c)) { const m = /^[\w$]+/.exec(src.slice(i, i + 80)); push({ type: 'ident', value: m[0], line }); i += m[0].length; continue; }
      if (/[0-9]/.test(c)) { const m = /^[\w.]+/.exec(src.slice(i, i + 40)); push({ type: 'num', line }); i += m[0].length; continue; }
      if (c === '{') depth++;
      if (c === '}') { if (stopAtBrace && depth === 0) { i++; return; } depth--; }
      push({ type: 'punct', value: c, line });
      i++;
    }
  }
  code(false);
  return out;
}

// ── the texts of the app ──
const holes = (s) => [...new Set(String(s).match(/\{\w+\}/g) || [])].sort().join(' ');

/**
 * Every text of the app: Map key → { text, one?, other? (plurals), where: ['src/js/x.js:12'] }, in the order of the code.
 * Also the calls whose text is not written in them (`dynamic`) and the English left outside tr() (`todo`).
 */
export function extract() {
  const messages = new Map(), dynamic = [], todo = [], problems = [];
  const add = (key, rec, where) => { if (!messages.has(key)) messages.set(key, { ...rec, where: [] }); messages.get(key).where.push(where); };
  for (const file of walk(SRC)) {
    if (SKIP.has(path.basename(file))) continue;
    const src = fs.readFileSync(file, 'utf8');
    const ignored = new Set(src.split('\n').map((l, n) => (/i18n-ignore/.test(l) ? n + 1 : 0)).filter(Boolean));
    // tr(value) of a text of the data (DATA_TEXTS, DATA_NAMES), whose texts are found in the data: marked // i18n-data
    const ofData = new Set(src.split('\n').map((l, n) => (/i18n-data/.test(l) ? n + 1 : 0)).filter(Boolean));
    const toks = lex(src);
    const used = new Set();
    const lit = (t) => (t?.type === 'str' ? t.value : t?.type === 'tpl' && !t.exprs ? t.parts[0] : null);
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k];
      if (t.type !== 'ident' || !['tr', 'tx', 'trc', 'trn'].includes(t.value) || toks[k + 1]?.value !== '(' || toks[k - 1]?.value === '.' || toks[k - 1]?.value === 'function') continue;
      const where = `${rel(file)}:${t.line}`;
      if (ofData.has(t.line)) continue;
      // the arguments, split at the commas of this call
      const args = [[]];
      let depth = 0, j = k + 2;
      for (; j < toks.length; j++) {
        const v = toks[j].type === 'punct' ? toks[j].value : null;
        if (v === '(' || v === '[' || v === '{') depth++;
        if (v === ')' || v === ']' || v === '}') { if (depth === 0) break; depth--; }
        if (v === ',' && depth === 0) { args.push([]); continue; }
        args[args.length - 1].push(toks[j]);
      }
      const one = (a) => (a && a.length === 1 ? lit(a[0]) : null);
      const mark = (a) => a?.forEach((x) => used.add(x));
      // the names a call gives its placeholders: tr('{a}', { a, b: 1 }) -> a, b (null when the values are not written there)
      const given = (a) => {
        if (!a || a[0]?.value !== '{') return null; // no values given: the text is shown as it is
        const keys = [];
        let d = 0;
        a.forEach((tk, q) => {
          const pv = tk.type === 'punct' ? tk.value : null;
          if (pv === '{' || pv === '(' || pv === '[') d++;
          else if (pv === '}' || pv === ')' || pv === ']') d--;
          else if (d === 1 && (tk.type === 'ident' || tk.type === 'str') && ['{', ','].includes(a[q - 1]?.value) && [':', ',', '}'].includes(a[q + 1]?.value)) keys.push(tk.value);
        });
        return keys;
      };
      const check = (texts, keys, auto = []) => {
        if (keys === null) return;
        const want = [...new Set(texts.flatMap((x) => x.match(/\{\w+\}/g) || []).map((x) => x.slice(1, -1)))].filter((x) => !auto.includes(x)).sort().join(' ');
        if (want !== [...new Set(keys)].sort().join(' ')) problems.push(`${where}  placeholders {${want.split(' ').join('} {')}} but the values given are: ${keys.join(', ') || 'none'}`);
      };
      if (t.value === 'tr' || t.value === 'tx') {
        const s = one(args[0]);
        if (s === null) dynamic.push(where); else { add(s, { text: s }, where); mark(args[0]); if (t.value === 'tr') check([s], given(args[1])); }
      } else if (t.value === 'trc') {
        const c = one(args[0]), s = one(args[1]);
        if (c === null || s === null) dynamic.push(where); else { add(`${c}|${s}`, { text: s, context: c }, where); mark(args[0]); mark(args[1]); check([s], given(args[2])); }
      } else {
        const a = one(args[1]), b = one(args[2]);
        if (a === null || b === null) dynamic.push(where); else { add(a, { text: a, one: a, other: b }, where); mark(args[1]); mark(args[2]); check([a, b], given(args[3]), ['n']); }
      }
    }
    // English left outside tr(): sentences, and labels of one capitalised word
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k];
      if ((t.type !== 'str' && t.type !== 'tpl') || used.has(t) || ignored.has(t.line)) continue;
      const text = t.type === 'str' ? t.value : t.parts.join('{…}');
      if (!(t.type === 'tpl' && t.exprs ? looksEnglishTemplate(t.parts) : looksEnglish(text))) continue;
      const before = toks.slice(Math.max(0, k - 6), k).map((x) => x.value).join(' ');
      if (/\b(console|Error|import|from|require)\b/.test(before)) continue; // messages for developers, module paths
      const p1 = toks[k - 1]?.value, p2 = toks[k - 2]?.value;
      if (p1 === '=' && (p2 === '=' || p2 === '!')) continue; // compared with, not shown
      if (toks[k - 1]?.value === 'case') continue;
      if (p1 === '(' && KEY_CALLS.has(p2)) continue; // a key or something to look for
      if (toks[k + 1]?.value === ':' && ['{', ','].includes(p1)) continue; // an object key
      todo.push({ file, begin: t.begin, end: t.end, type: t.type, exprs: t.exprs || 0, tparts: t.parts, spans: t.spans, concat: toks[k - 1]?.value === '+' || toks[k + 1]?.value === '+', where: `${rel(file)}:${t.line}`, text: text.length > 90 ? `${text.slice(0, 87)}...` : text, parts: t.type === 'tpl' ? t.exprs : 0 });
    }
  }
  // texts of the data, translated when the data is loaded (src/js/data.js) or where they are shown
  for (const [block, fields] of [...Object.entries(DATA_TEXTS), ...Object.entries(DATA_NAMES)]) {
    for (const row of readJSON(path.join(PROCESSED, `${block}.json`))) {
      for (const f of fields) if (typeof row[f] === 'string' && row[f].trim() && /[A-Za-z]/.test(row[f])) add(row[f], { text: row[f] }, `data/processed/${block}.json ${row.id}.${f}`);
    }
  }
  // texts of the extras and of the standards, translated when the data is loaded (src/js/data.js)
  const extras = readJSON(path.join(PROCESSED, 'extras.json'));
  const dataText = (t, where) => { if (typeof t === 'string' && t.trim() && /[A-Za-z]/.test(t)) add(t, { text: t }, `data/processed/${where}`); };
  for (const [code, t] of Object.entries(extras.koppen || {})) dataText(t, `extras.json koppen.${code}`);
  for (const g of extras.freeMoveAgreements || []) for (const f of ['name', 'rights', 'note']) dataText(g[f], `extras.json freeMove.${g.id}.${f}`);
  for (const a of Object.values(extras.advisories || {})) dataText(a.label, 'extras.json advisories.label');
  for (const [id, st] of Object.entries(readJSON(path.join(PROCESSED, 'standards.json')))) for (const f of st.governmentForms || []) dataText(f, `standards.json ${id}.governmentForms`);
  for (const a of readJSON(path.join(PROCESSED, 'layers', 'journeys.json')).species) dataText(a.name, `layers/journeys.json ${a.latin}`);
  for (const [id, t] of Object.entries(readJSON(path.join(ROOT, 'data', 'curated', 'nuclear-accidents.json')).stories)) dataText(t, `layers/nuclearaccidents.json ${id}`);
  return { messages, dynamic, todo, problems };
}

// calls whose first argument is a key, a selector or a value to look for, never text to show
const KEY_CALLS = new Set(['includes', 'startsWith', 'endsWith', 'indexOf', 'lastIndexOf', 'split', 'join', 'replace', 'replaceAll', 'match', 'test', 'get', 'set', 'has', 'add', 'delete', 'getAttribute', 'setAttribute', 'removeAttribute', 'hasAttribute', 'querySelector', 'querySelectorAll', 'matches', 'closest', 'createElement', 'createElementNS', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'getItem', 'setItem', 'removeItem', 'pref', 'td', 'localeCompare', 'getElementById', 'toggle', 'contains', 'remove', 'getPropertyValue', 'setProperty', 'padStart', 'padEnd', 'from', 'resolve', 'matchMedia']);
const NOT_TEXT = new Set(['Escape', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Backspace', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'Tab', 'Space', 'Meta', 'Control', 'Alt', 'GET', 'POST', 'WorldShift', 'noopener noreferrer', 'xMidYMid meet']);
/** A string an English reader would read: words, not a class name, an address, a key or code. */
function looksEnglish(s) {
  const t = s.trim();
  if (!/[a-z]{2}/.test(t) || NOT_TEXT.has(t)) return false;
  if (/^(https?:|mailto:|data:|\/|#|\.|[a-z]+[.#[][\w-])/.test(t) || /^[\w-]+(\.[\w-]+)+$/.test(t)) return false; // addresses, h() selectors, file names
  if (/^<|[{};]\s*$|=>|\b(var|const|function)\b|^[\w-]+:\s|\bpx\b|^M[\d.\s-]/.test(t)) return false; // markup, CSS, code, SVG paths
  if (/\s/.test(t)) return /[A-Za-z]{2,}\s+[A-Za-z(]/.test(t) || /^[A-Z][a-z]+( [a-z]+)* \d/.test(t) || /\d\s+(to|or|and)\s+\d|\d\s+(or|and)\s+[a-z]{3,}/.test(t); // a phrase, also "Since 1950", "3 to 10 million"
  return /^[A-Z][a-z]{2,}$/.test(t); // a capitalised word: a label
}

/** A template with ${…} parts that has English words of its own (a sentence with numbers or names in it). */
function looksEnglishTemplate(parts) {
  const letters = parts.join(' ').replace(/&\w+;/g, ' ').replace(/\b(km|mm|cm|min|ms|kg|GW|MW|MB|px|em|rem|deg|vh|vw|ha|Mt|bn|CO2|UTC|BCE|CE|hPa|Pa|GPa|kWh|Hz)\b/g, ' ');
  if (!/[A-Za-z]{3,}/.test(letters)) return false;
  const t = parts.join('…').trim();
  if (!/\s/.test(t)) return false; // no space at all: an address, a path, a value, not a sentence
  if (/^</.test(t) || /<[a-z/]|=>|\b(var|const|function|return)\b|[;{}]\s*$|\bpx\b|\b(rgb|rgba|hsl|translate|rotate|scale|matrix|calc|url|var)\(|-gradient\(|\.(webp|png|svg|json|jpg)\b|^M[\d.\s-]|^[\w-]+:\s/.test(t)) return false; // markup, CSS, SVG paths, file names
  return !(/^(https?:|mailto:|data:|\/|#|\.)/.test(t) || /^[\w./-]*…[\w./?=&-]*$/.test(t)); // addresses, file names
}

// ── the language files ──
const keyOrder = (m) => [...m.keys()];
const categories = (code) => { try { return new Intl.PluralRules(code).resolvedOptions().pluralCategories; } catch { return ['one', 'other']; } };
const ORDER = ['zero', 'one', 'two', 'few', 'many', 'other'];
const translated = (v) => (typeof v === 'string' ? !!v.trim() : !!(v && typeof v === 'object' && String(v.other || '').trim()));

function readLocale(code) {
  const f = path.join(LOCALES, `${code}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
}
export function localeCodes() {
  return fs.existsSync(LOCALES) ? fs.readdirSync(LOCALES).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort() : [];
}

/** Problems of one language file: placeholders that differ from the English, plural forms missing, unknown entries. */
export function checkLocale(code, dict, messages) {
  const errors = [], warnings = [];
  if (!LANGUAGES.some(([c]) => c === code)) errors.push(`${code}: not a language of the menu (src/js/i18n.js LANGUAGES)`);
  for (const [key, v] of Object.entries(dict)) {
    if (key === '_unused') continue;
    const m = messages.get(key);
    if (!m) { warnings.push(`no longer in the app: ${JSON.stringify(key).slice(0, 80)} (npm run i18n -- --sync ${code})`); continue; }
    if (!translated(v)) continue;
    if (m.one) {
      if (typeof v !== 'object') { errors.push(`${JSON.stringify(key)}: a count needs its plural forms, { "one": …, "other": … }`); continue; }
      const want = holes(`${m.one} ${m.other}`);
      for (const [form, s] of Object.entries(v)) if (s && holes(s) !== want && holes(s) !== holes(want.replace('{n}', ''))) errors.push(`${JSON.stringify(key)} (${form}): placeholders ${holes(s) || 'none'}, English has ${want}`);
      const missing = categories(code).filter((c) => !String(v[c] ?? '').trim());
      if (missing.length) warnings.push(`${JSON.stringify(key)}: plural forms ${missing.join(', ')} not written (the "other" form is used)`);
    } else if (typeof v !== 'string') errors.push(`${JSON.stringify(key)}: should be a text`);
    else if (holes(v) !== holes(m.text)) errors.push(`${JSON.stringify(key)}: placeholders ${holes(v) || 'none'}, English has ${holes(m.text) || 'none'}`);
  }
  return { errors, warnings };
}

/** Share of the app's texts a language translates (0 to 1). */
export function share(dict, messages) {
  let n = 0;
  for (const key of messages.keys()) if (translated(dict[key])) n++;
  return messages.size ? n / messages.size : 0;
}

/** The published language files: [{ code, file, text, share }] (only the texts the app has, translated ones only). */
export function localeFiles(messages = extract().messages) {
  return localeCodes().map((code) => {
    const dict = readLocale(code);
    const out = {};
    for (const key of messages.keys()) if (translated(dict[key])) out[key] = dict[key];
    const text = JSON.stringify(out);
    return { code, file: `${code}.${crypto.createHash('sha256').update(text).digest('hex').slice(0, 10)}.json`, text, share: share(dict, messages) };
  });
}

/** Rewrites a language file with every text of the app (see the top of this file). */
export function syncLocale(code, messages) {
  const old = readLocale(code);
  const out = {};
  for (const key of keyOrder(messages)) {
    const m = messages.get(key);
    if (translated(old[key])) out[key] = old[key];
    else if (m.one) out[key] = Object.fromEntries(ORDER.filter((c) => categories(code).includes(c)).map((c) => [c, '']));
    else out[key] = '';
  }
  const unused = { ...(old._unused || {}) };
  for (const [k, v] of Object.entries(old)) if (k !== '_unused' && !messages.has(k) && translated(v)) unused[k] = v;
  for (const k of Object.keys(unused)) if (messages.has(k)) delete unused[k];
  if (Object.keys(unused).length) out._unused = unused;
  fs.mkdirSync(LOCALES, { recursive: true });
  fs.writeFileSync(path.join(LOCALES, `${code}.json`), `${JSON.stringify(out, null, 2)}\n`);
  return { total: messages.size, translated: Object.keys(out).filter((k) => k !== '_unused' && translated(out[k])).length, unused: Object.keys(unused).length };
}

function main(argv) {
  const { messages, dynamic, todo, problems } = extract();
  const flag = (f) => argv.indexOf(f);
  if (flag('--sync') >= 0) {
    const code = argv[flag('--sync') + 1];
    if (!code || !LANGUAGES.some(([c]) => c === code)) { console.error(`--sync needs a language code of the menu, e.g. pt-BR (src/js/i18n.js LANGUAGES)`); return 1; }
    const r = syncLocale(code, messages);
    console.log(`[worldshift] i18n: src/locales/${code}.json, ${r.translated} of ${r.total} texts translated${r.unused ? `, ${r.unused} unused kept under "_unused"` : ''}`);
    return 0;
  }
  if (flag('--todo') >= 0) {
    const only = argv[flag('--todo') + 1];
    for (const t of todo.filter((x) => !only || x.where.includes(only))) console.log(`${t.where}  ${JSON.stringify(t.text)}${t.parts ? `  (${t.parts} part${t.parts > 1 ? 's' : ''} to make placeholders)` : ''}`);
    return 0;
  }
  let errors = 0;
  const code = messages.size - [...messages.values()].filter((m) => m.where[0].startsWith('data/')).length;
  console.log(`[worldshift] i18n: ${messages.size} texts (${code} in the code, ${messages.size - code} with the data)`);
  for (const c of localeCodes()) {
    const dict = readLocale(c);
    const r = checkLocale(c, dict, messages);
    const s = share(dict, messages);
    console.log(`  ${c.padEnd(8)} ${(s * 100).toFixed(1).padStart(5)}% translated${s >= READY ? ', offered in the menu' : ''}${r.warnings.length ? `, ${r.warnings.length} warnings` : ''}`);
    for (const e of r.errors) console.log(`    error: ${e}`);
    for (const w of r.warnings.slice(0, 5)) console.log(`    ${w}`);
    errors += r.errors.length;
  }
  for (const p of problems) { console.log(`  error: ${p}`); errors++; }
  if (dynamic.length) console.log(`  tr() without its text written in the call (cannot be found): ${dynamic.slice(0, 8).join(', ')}${dynamic.length > 8 ? ' …' : ''}`);
  const files = {};
  for (const t of todo) { const f = t.where.split(':')[0]; files[f] = (files[f] || 0) + 1; }
  console.log(`  English outside tr() (not translatable yet): ${todo.length} in ${Object.keys(files).length} files${todo.length ? ' (npm run i18n -- --todo)' : ''}`);
  for (const [f, n] of Object.entries(files).sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`    ${String(n).padStart(4)}  ${f}`);
  return errors ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exit(main(process.argv.slice(2)));
