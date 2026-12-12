// Shared helpers for the WorldShift data pipeline.
// Zero runtime dependencies: only Node.js built-ins.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const RAW = path.join(ROOT, 'data', 'raw');
export const PROCESSED = path.join(ROOT, 'data', 'processed');
export const USER_AGENT = 'WorldShift-data-pipeline/1.0 (open-source; https://github.com/worldshift)';

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function readJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Writes JSON deterministically (stable key order is the caller's job; we keep insertion order). */
export function writeJSON(file, data, pretty = true) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(data, null, pretty ? 1 : 0) + '\n');
}

export function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function log(...args) {
  console.log('[worldshift]', ...args);
}

/** Sorts object keys recursively so that output files are byte-stable. */
export function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = sortKeys(value[k]);
    return out;
  }
  return value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Downloads a URL into a file with retries. Returns { bytes, sha256 }.
 * `init` is passed to fetch (method, body, headers).
 */
export async function download(url, dest, init = {}, retries = 4) {
  ensureDir(path.dirname(dest));
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        headers: { 'User-Agent': USER_AGENT, ...(init.headers || {}) },
        redirect: 'follow',
      });
      if (!res.ok) {
        const e = new Error(`HTTP ${res.status} for ${url}`);
        if (res.status >= 400 && res.status < 500 && res.status !== 429) { e.fatal = true; throw e; }
        throw e;
      }
      // written as it arrives (some files are gigabytes), under another name until it is whole
      const part = `${dest}.part`;
      const hash = crypto.createHash('sha256');
      let bytes = 0;
      await pipeline(res.body, async function* count(source) {
        for await (const chunk of source) { hash.update(chunk); bytes += chunk.length; yield chunk; }
      }, fs.createWriteStream(part));
      fs.renameSync(part, dest);
      return { bytes, sha256: hash.digest('hex') };
    } catch (err) {
      lastErr = err;
      if (err.fatal) break;
      const wait = 1500 * (attempt + 1) ** 2;
      if (attempt < retries) {
        log(`retry ${attempt + 1}/${retries} in ${wait} ms: ${err.message}`);
        await sleep(wait);
      }
    }
  }
  throw lastErr;
}

/**
 * RFC 4180 CSV parser. Handles quoted fields, escaped quotes, CRLF and embedded newlines.
 * Returns an array of rows (arrays of strings).
 */
export function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let i = 0;
  let inQuotes = false;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { inQuotes = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** Parses CSV text into objects keyed by header names. */
export function parseCSVObjects(text) {
  const rows = parseCSV(text);
  const header = rows.shift() || [];
  return rows.filter((r) => r.length > 1 || r[0] !== '').map((r) => {
    const o = {};
    header.forEach((h, idx) => { o[h] = r[idx] ?? ''; });
    return o;
  });
}

/** Parses a single CSV line (no embedded newlines). Faster for huge line-oriented files. */
export function parseCSVLine(line) {
  const out = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"') {
        if (line[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { out.push(field); field = ''; }
    else if (c !== '\r') field += c;
  }
  out.push(field);
  return out;
}

/** Converts a string to a finite number or null. Never converts empty strings to 0. */
export function num(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  if (s === '' || s === '..' || s.toLowerCase() === 'nan') return null;
  const x = Number(s);
  return Number.isFinite(x) ? x : null;
}

/** Rounds to a number of significant digits (used to keep embedded data compact). */
export function sig(x, digits = 4) {
  if (x === null || x === undefined || !Number.isFinite(x)) return null;
  if (x === 0) return 0;
  const p = digits - Math.ceil(Math.log10(Math.abs(x)));
  const f = 10 ** p;
  const r = Math.round(x * f) / f;
  // Avoid floating artefacts such as 0.30000000000000004
  return Number(r.toPrecision(digits));
}

// The three functions below take markup out of text by reading it from left to right, not with a
// pattern: a pattern applied once can leave the very thing it removes (the text "<scr<b>ipt>" after
// taking out "<b>"), and this way what remains is always whole.

/** The text without its `<…>` tags; `replacement` takes the place of each one. */
export function stripTags(s, replacement = '') {
  s = String(s ?? '');
  let out = '', i = 0;
  for (;;) {
    const a = s.indexOf('<', i);
    if (a < 0) break;
    const b = s.indexOf('>', a + 1);
    if (b < 0) break;
    if (b === a + 1) { out += s.slice(i, a + 1); i = a + 1; continue; } // "<>" is not a tag
    out += s.slice(i, a) + replacement;
    i = b + 1;
  }
  return out + s.slice(i);
}

/** The text without its `<!-- … -->` comments (a comment may also end with `--!>`). */
export function stripComments(s) {
  s = String(s ?? '');
  for (let again = true; again;) {
    again = false;
    let out = '', i = 0;
    for (;;) {
      const a = s.indexOf('<!--', i);
      if (a < 0) break;
      const ends = [s.indexOf('-->', a + 4), s.indexOf('--!>', a + 4)].filter((x) => x >= 0);
      if (!ends.length) break;
      const e = Math.min(...ends);
      out += s.slice(i, a);
      i = e + (s.startsWith('--!>', e) ? 4 : 3);
      again = true;
    }
    s = out + s.slice(i);
  }
  return s;
}

/** The wikitext without its `<ref …/>` and `<ref …> … </ref>` references. */
export function stripRefs(s) {
  s = String(s ?? '');
  let out = '', i = 0;
  for (;;) {
    const a = s.indexOf('<ref', i);
    if (a < 0) break;
    const gt = s.indexOf('>', a);
    if (gt < 0) break;
    if (s[gt - 1] === '/') { out += s.slice(i, a); i = gt + 1; continue; }
    const end = s.indexOf('</ref>', gt + 1);
    if (end < 0) { out += s.slice(i, gt + 1); i = gt + 1; continue; }
    out += s.slice(i, a);
    i = end + 6;
  }
  return out + s.slice(i);
}

export function stripHTML(s) {
  return stripTags(String(s || '').replace(/<br\s*\/?>/gi, '; '))
    .replace(/&([a-z])(acute|grave|circ|tilde|uml|cedil|ring);/gi, (m, c, k) => (c + ({ acute: '́', grave: '̀', circ: '̂', tilde: '̃', uml: '̈', cedil: '̧', ring: '̊' }[k.toLowerCase()])).normalize('NFC'))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&') // last, so that "&amp;lt;" stays the text "&lt;"
    .replace(/\s+/g, ' ')
    .replace(/(;\s*)+$/, '')
    .trim();
}
