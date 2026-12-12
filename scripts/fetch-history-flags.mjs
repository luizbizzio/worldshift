// Flags of the states of the history map: what Wikidata dates (property P41), as small pictures
// from Wikimedia Commons. Only files in the public domain are kept.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, ensureDir, log, writeJSON, sha256 } from './lib/util.mjs';
import { openZip } from './lib/zip.mjs';

const AGENT = { 'User-Agent': 'WorldShift-data-pipeline/1.0' };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function ask(url, init = {}) {
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(url, { ...init, headers: { ...AGENT, ...init.headers }, signal: AbortSignal.timeout(120000) }).catch((e) => e);
    if (r.ok) return r;
    if (attempt >= 6 || r.status === 404) throw new Error(`${url.slice(0, 90)}: ${r.status || r.message}`);
    await wait(Number(r.headers?.get('retry-after') || attempt * 10) * 1000);
  }
}
const year = (v) => { const m = /^(-?)0*(\d+)-/.exec(v || ''); return m ? (m[1] ? -Number(m[2]) : Number(m[2])) : null; };

export async function fetchHistoryFlags(dir) {
  const png = path.join(dir, 'png');
  ensureDir(png);
  const zip = openZip(path.join(RAW, 'cliopatria', 'cliopatria.geojson.zip'));
  const props = JSON.parse(zip.read('cliopatria.geojson').toString('utf8')).features.map((f) => f.properties);
  const items = [...new Set(props.map((p) => p.Wikidata).filter((q) => /^Q\d+$/.test(q)))].sort();
  const statements = [];
  for (let i = 0; i < items.length; i += 200) {
    const query = `SELECT ?item ?flag ?start ?end WHERE { VALUES ?item { ${items.slice(i, i + 200).map((q) => `wd:${q}`).join(' ')} }
      ?item p:P41 ?s . ?s ps:P41 ?flag ; wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)
      OPTIONAL { ?s pq:P580 ?start } OPTIONAL { ?s pq:P582 ?end } }`;
    const r = await ask('https://query.wikidata.org/sparql', { method: 'POST', headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ query }).toString() });
    for (const b of (await r.json()).results.bindings) statements.push({ item: b.item.value.split('/').pop(), file: decodeURIComponent(b.flag.value.split('/').pop()), start: year(b.start?.value), end: year(b.end?.value) });
    await wait(1500);
  }
  // a flag without any date says nothing about a year, except a state's only flag in modern times
  const count = {};
  for (const s of statements) count[s.item] = (count[s.item] || 0) + 1;
  const dated = statements.filter((s) => s.start !== null || s.end !== null || count[s.item] === 1);
  const files = [...new Set(dated.map((s) => s.file))].sort();
  log(`history flags: ${statements.length} statements, ${files.length} files to look at`);
  const info = {};
  for (let i = 0; i < files.length; i += 40) {
    const r = await ask('https://commons.wikimedia.org/w/api.php', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '60', titles: files.slice(i, i + 40).map((f) => `File:${f}`).join('|') }).toString() });
    const q = (await r.json()).query;
    const asked = Object.fromEntries((q.normalized || []).map((n) => [n.to, n.from]));
    for (const p of q.pages) {
      const ii = p.imageinfo?.[0];
      const licence = ii?.extmetadata?.LicenseShortName?.value || '';
      if (ii?.thumburl && /^(public domain|pd|cc0)/i.test(licence)) info[(asked[p.title] || p.title).replace(/^File:/, '')] = ii.thumburl;
    }
    await wait(500);
  }
  const names = {};
  let n = 0;
  for (const [file, url] of Object.entries(info)) {
    const name = `flag-${sha256(Buffer.from(file)).slice(0, 10)}.png`;
    const dest = path.join(png, name);
    if (!fs.existsSync(dest)) {
      try { fs.writeFileSync(dest, Buffer.from(await (await ask(url)).arrayBuffer())); } catch (e) { log(`history flags: ${e.message}`); continue; }
      await wait(250);
    }
    names[file] = name;
    if (++n % 200 === 0) log(`history flags: ${n} pictures`);
  }
  const out = {};
  for (const s of dated) if (names[s.file]) (out[s.item] ||= []).push([names[s.file], s.start, s.end]);
  for (const list of Object.values(out)) list.sort((a, b) => (a[1] ?? -1e9) - (b[1] ?? -1e9) || a[0].localeCompare(b[0]));
  writeJSON(path.join(dir, 'flags.json'), out, false);
  log(`history flags: ${n} pictures for ${Object.keys(out).length} states`);
}

/** The first sentences of a text, about as many as fit a card. */
export function opening(text, room = 360) {
  const para = String(text || '').split('\n').map((s) => s.trim()).find(Boolean) || '';
  // pronunciations and foreign spellings leave empty or half-empty brackets in plain text
  const clean = para.replace(/\s*\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '').replace(/\s+([,.;])/g, '$1').replace(/\s{2,}/g, ' ');
  let out = '';
  for (const s of clean.split(/(?<=[.!?])\s+(?=\p{Lu})/u)) {
    if (out && out.length + s.length > room) break;
    out += (out ? ' ' : '') + s;
    if (out.length > room * 0.6 && /[.!?]$/.test(out)) break;
  }
  return out.length > room * 1.6 ? `${out.slice(0, room * 1.5).replace(/\s+\S*$/, '')}…` : out;
}

/** A short text on each state: the opening of its English Wikipedia article (CC BY-SA 4.0). */
export async function fetchHistoryTexts(dir) {
  ensureDir(dir);
  const zip = openZip(path.join(RAW, 'cliopatria', 'cliopatria.geojson.zip'));
  const titles = [...new Set(JSON.parse(zip.read('cliopatria.geojson').toString('utf8')).features.map((f) => f.properties.Wikipedia).filter(Boolean))].sort();
  const out = {};
  for (let i = 0; i < titles.length; i += 20) {
    const batch = titles.slice(i, i + 20);
    const params = { action: 'query', format: 'json', formatversion: '2', prop: 'extracts', exintro: '1', explaintext: '1', exlimit: '20', redirects: '1', titles: batch.join('|') };
    const r = await ask('https://en.wikipedia.org/w/api.php', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
    const q = (await r.json()).query;
    const next = Object.fromEntries([...(q.normalized || []), ...(q.redirects || [])].map((n) => [n.from, n.to]));
    const pages = Object.fromEntries(q.pages.map((p) => [p.title, opening(p.extract)]));
    for (const t of batch) {
      let at = t;
      for (let k = 0; k < 4 && next[at]; k++) at = next[at];
      if (pages[at]) out[t] = [at, pages[at]];
    }
    await wait(1000);
  }
  writeJSON(path.join(dir, 'texts.json'), out, false);
  log(`history texts: ${Object.keys(out).length} of ${titles.length} articles`);
}
