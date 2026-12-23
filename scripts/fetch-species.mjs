// The species that the search of the species map answers at once: the most recorded ones of each group in GBIF, with
// their common names by language, from the GBIF Backbone Taxonomy and Wikidata. Anything else the search asks GBIF for, live.
// Run by scripts/fetch.mjs (gbif); every answer is kept in data/raw/gbif/cache. The build copies what it writes:
// species.json: { groups, rows: [[key, scientific name, kingdom, records], …] }, most recorded first
// species-<language>.json: the names of each row in that language ("Puma|Cougar"), '' for none
import fs from 'node:fs';
import path from 'node:path';
import { ensureDir } from './lib/util.mjs';

const API = 'https://api.gbif.org/v1/';
const LICENCES = 'license=CC0_1_0&license=CC_BY_4_0&license=CC_BY_NC_4_0'; // as the map itself asks (src/js/live.js)
// [group in the backbone, its rank, kingdom, how many]
const GROUPS = [
  ['Mammalia', 'CLASS', 'Animalia', 1000], ['Aves', 'CLASS', 'Animalia', 1200], ['Squamata', 'CLASS', 'Animalia', 350], ['Testudines', 'CLASS', 'Animalia', 90], ['Crocodylia', 'CLASS', 'Animalia', 25],
  ['Amphibia', 'CLASS', 'Animalia', 250], ['Elasmobranchii', 'CLASS', 'Animalia', 150], ['Teleostei', 'CLASS', 'Animalia', 0], ['Perciformes', 'ORDER', 'Animalia', 300], ['Cypriniformes', 'ORDER', 'Animalia', 100],
  ['Salmoniformes', 'ORDER', 'Animalia', 40], ['Gadiformes', 'ORDER', 'Animalia', 40], ['Siluriformes', 'ORDER', 'Animalia', 60], ['Clupeiformes', 'ORDER', 'Animalia', 30], ['Anguilliformes', 'ORDER', 'Animalia', 30], ['Tetraodontiformes', 'ORDER', 'Animalia', 50], ['Characiformes', 'ORDER', 'Animalia', 50], ['Syngnathiformes', 'ORDER', 'Animalia', 30],
  ['Insecta', 'CLASS', 'Animalia', 700], ['Arachnida', 'CLASS', 'Animalia', 100], ['Mollusca', 'PHYLUM', 'Animalia', 200], ['Malacostraca', 'CLASS', 'Animalia', 100], ['Cnidaria', 'PHYLUM', 'Animalia', 60], ['Echinodermata', 'PHYLUM', 'Animalia', 40],
  ['Magnoliopsida', 'CLASS', 'Plantae', 1000], ['Liliopsida', 'CLASS', 'Plantae', 400], ['Pinopsida', 'CLASS', 'Plantae', 100], ['Polypodiopsida', 'CLASS', 'Plantae', 50], ['Fungi', 'KINGDOM', 'Fungi', 300],
].filter(([, , , n]) => n);
// species that people look for and that few records would leave out
const ALWAYS = ['Panthera tigris', 'Panthera leo', 'Panthera onca', 'Panthera uncia', 'Ailuropoda melanoleuca', 'Ornithorhynchus anatinus', 'Gorilla gorilla', 'Gorilla beringei', 'Pongo pygmaeus', 'Pongo abelii', 'Pan troglodytes', 'Rhinoceros unicornis', 'Dugong dugon', 'Varanus komodoensis', 'Latimeria chalumnae', 'Rhincodon typus', 'Carcharodon carcharias', 'Architeuthis dux', 'Coffea arabica', 'Theobroma cacao', 'Oryza sativa', 'Triticum aestivum', 'Zea mays', 'Musa acuminata', 'Adansonia digitata', 'Sequoiadendron giganteum', 'Sequoia sempervirens', 'Araucaria angustifolia', 'Paubrasilia echinata', 'Bertholletia excelsa', 'Hevea brasiliensis', 'Vitis vinifera', 'Camellia sinensis', 'Mangifera indica', 'Tuber melanosporum', 'Latrodectus mactans', 'Aptenodytes forsteri', 'Struthio camelus', 'Harpia harpyja', 'Anodorhynchus hyacinthinus', 'Strigops habroptilus', 'Ursus maritimus', 'Elephas maximus', 'Loxodonta africana', 'Giraffa camelopardalis', 'Phascolarctos cinereus', 'Sarcophilus harrisii', 'Myrmecophaga tridactyla', 'Hydrochoerus hydrochaeris', 'Lama glama', 'Vicugna pacos', 'Camelus dromedarius', 'Camelus bactrianus', 'Eunectes murinus', 'Ophiophagus hannah', 'Pygocentrus nattereri', 'Arapaima gigas'];
// the languages of the site, as GBIF writes them
const LANGS = { en: ['eng'], ar: ['ara'], bg: ['bul'], bn: ['ben'], bs: ['bos'], cs: ['ces', 'cze'], da: ['dan'], de: ['deu', 'ger'], el: ['ell'], es: ['spa'], et: ['est'], fa: ['fas', 'per'], fi: ['fin'], fr: ['fra', 'fre'], he: ['heb'], hi: ['hin'], hr: ['hrv'], hu: ['hun'], id: ['ind'], it: ['ita'], ja: ['jpn'], ko: ['kor'], lt: ['lit'], lv: ['lav'], nb: ['nob', 'nor'], nl: ['nld', 'dut'], pl: ['pol'], 'pt-BR': ['por'], ro: ['ron', 'rum'], ru: ['rus'], sk: ['slk', 'slo'], sl: ['slv'], sq: ['sqi'], sr: ['srp'], sv: ['swe'], sw: ['swa'], th: ['tha'], tr: ['tur'], uk: ['ukr'], ur: ['urd'], vi: ['vie'], 'zh-Hans': ['zho', 'chi'] };
// the same languages as Wikidata writes them, where they differ
const WIKIDATA = { 'pt-BR': ['pt-br', 'pt'], nb: ['nb', 'no'], 'zh-Hans': ['zh-hans', 'zh-cn', 'zh'], sr: ['sr-ec', 'sr'] };
const LEAST = 150; // a language with fewer names than this gets no file: the search falls back on English

/** The names of the items of Wikidata with these GBIF keys (P846), where they are not the scientific one: Map key → { language: name }. */
async function labels(keys, scientific, cache) {
  const all = new Map(), codes = Object.keys(LANGS).flatMap((c) => WIKIDATA[c] || [c]);
  for (let i = 0; i < keys.length; i += 350) {
    const at = path.join(cache, `wikidata-${i}.json`);
    if (!fs.existsSync(at)) {
      const query = `SELECT ?k ?name WHERE { VALUES ?k { ${keys.slice(i, i + 350).map((k) => `"${k}"`).join(' ')} } ?item wdt:P846 ?k ; rdfs:label ?name . FILTER(LANG(?name) IN (${codes.map((c) => `"${c}"`).join(', ')})) }`;
      for (let n = 1; ; n++) {
        const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', body: new URLSearchParams({ query }), headers: { 'User-Agent': 'WorldShift-data-pipeline/1.0', Accept: 'application/sparql-results+json' } }).catch(() => null);
        if (r?.ok) { fs.writeFileSync(at, JSON.stringify((await r.json()).results.bindings.map((b) => [Number(b.k.value), b.name['xml:lang'], b.name.value]))); break; }
        if (n > 6) throw new Error(`Wikidata: ${r?.status || 'no answer'}`);
        await wait(10000 * n);
      }
    }
    for (const [key, code, name] of JSON.parse(fs.readFileSync(at, 'utf8'))) {
      if (name.toLowerCase() === scientific(key).toLowerCase()) continue;
      if (!all.has(key)) all.set(key, {});
      all.get(key)[code] = name;
    }
  }
  return all;
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** An answer of GBIF, kept on disk; asked again, more slowly, when it is busy. */
async function answer(url, at) {
  if (fs.existsSync(at)) return JSON.parse(fs.readFileSync(at, 'utf8'));
  for (let i = 1; ; i++) {
    const r = await fetch(API + url).catch(() => null);
    if (r?.ok) { const data = await r.json(); fs.writeFileSync(at, JSON.stringify(data)); return data; }
    if (r && r.status !== 429 && r.status < 500) throw new Error(`${url}: ${r.status}`);
    if (i > 8) throw new Error(`${url}: no answer`);
    await wait(1500 * i);
  }
}
async function pool(items, size, run) {
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (next < items.length) { const i = next++; await run(items[i], i); } }));
}

/** Without accents: "Onca" and "Onça" are one name, and the one with its accents is kept. */
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
/** The names of a species in a language, the one most lists agree on first (at most three). */
function namesIn(list, codes, label) {
  const votes = new Map();
  // the name of its item in Wikidata counts as three lists
  for (const v of label ? [...list, { language: codes[0], vernacularName: label, preferred: true }] : list) {
    if (!codes.includes(v.language) || typeof v.vernacularName !== 'string') continue;
    const name = v.vernacularName.normalize('NFC').replace(/\s+/g, ' ').trim();
    if (name.length < 2 || name.length > 48 || /[|<>()[\]{}/;,0-9]/.test(name)) continue;
    const id = plain(name).toLowerCase().replace(/[-\s’']/g, '');
    const e = votes.get(id) || { n: 0, forms: new Map() };
    e.n += v.preferred ? 3 : 1;
    e.forms.set(name, (e.forms.get(name) || 0) + 1);
    votes.set(id, e);
  }
  return [...votes.values()].sort((a, b) => b.n - a.n).slice(0, 3)
    .map((e) => [...e.forms].sort((a, b) => (plain(a[0]) === a[0]) - (plain(b[0]) === b[0]) || b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0])
    .map((n) => n[0].toLocaleUpperCase() + n.slice(1)).join('|');
}
const KINGDOMS = ['Animalia', 'Plantae', 'Fungi'];

export async function fetchSpecies(dir) {
  const cache = path.join(dir, 'cache'), out = path.join(dir, 'out');
  ensureDir(cache);
  ensureDir(out);
  const get = (url, file) => answer(url, path.join(cache, file));
  const found = new Map(); // key → [kingdom, records]
  for (const [name, rank, kingdom, many] of GROUPS) {
    const m = await get(`species/match?strict=true&name=${name}&rank=${rank}&kingdom=${kingdom}`, `group-${name}.json`);
    if (!m.usageKey || m.canonicalName !== name) { console.warn(`[species] ${name}: not in the backbone`); continue; }
    for (let offset = 0; offset < many; offset += 1000) {
      const r = await get(`occurrence/search?limit=0&taxonKey=${m.usageKey}&hasCoordinate=true&${LICENCES}&facet=speciesKey&facetLimit=1000&facetOffset=${offset}`, `top-${name}-${offset}.json`);
      for (const c of (r.facets?.[0]?.counts || []).slice(0, many - offset)) found.set(Number(c.name), [kingdom, c.count]);
    }
  }
  await pool(ALWAYS, 4, async (name) => {
    const m = await get(`species/match?strict=true&name=${encodeURIComponent(name)}`, `always-${name.replace(' ', '-')}.json`);
    const key = m.speciesKey || m.usageKey;
    if (!key) { console.warn(`[species] ${name}: not in the backbone`); return; }
    if (found.has(key)) return;
    const r = await get(`occurrence/search?limit=0&taxonKey=${key}&hasCoordinate=true&${LICENCES}`, `count-${key}.json`);
    found.set(key, [m.kingdom, r.count]);
  });
  const keys = [...found.keys()];
  console.log(`[species] ${keys.length} species`);
  const about = new Map();
  let done = 0;
  await pool(keys, 6, async (key) => {
    const [x, v] = [await get(`species/${key}`, `s-${key}.json`), await get(`species/${key}/vernacularNames?limit=300`, `v-${key}.json`)];
    about.set(key, { name: x.canonicalName, names: v.results || [] });
    if (++done % 500 === 0) console.log(`[species] ${done}`);
  });
  const all = keys.map((key) => ({ key, records: found.get(key)[1], kingdom: KINGDOMS.indexOf(found.get(key)[0]), ...about.get(key) })).filter((s) => s.name && s.kingdom >= 0);
  const wiki = await labels([...keys].sort((a, b) => a - b), (key) => about.get(key)?.name || '', cache);
  const labelOf = (key, code) => (WIKIDATA[code] || [code]).map((c) => wiki.get(key)?.[c]).find(Boolean);
  for (const s of all) s.by = Object.fromEntries(Object.entries(LANGS).map(([code, codes]) => [code, namesIn(s.names, codes, labelOf(s.key, code))]));
  // a species with no common name in any language is found by asking GBIF
  const rows = all.filter((s) => Object.values(s.by).some(Boolean)).sort((a, b) => b.records - a.records || a.key - b.key);
  const languages = Object.keys(LANGS).filter((code) => rows.filter((s) => s.by[code]).length >= LEAST);
  const write = (file, data) => fs.writeFileSync(path.join(out, file), `${JSON.stringify(data)}\n`);
  write('species.json', { languages, kingdoms: KINGDOMS, rows: rows.map((s) => [s.key, s.name, s.kingdom, s.records]) });
  for (const code of languages) write(`species-${code}.json`, rows.map((s) => s.by[code]));
  console.log(`[species] ${rows.length} rows; names: ${Object.keys(LANGS).map((c) => `${c} ${rows.filter((s) => s.by[c]).length}`).join(', ')}`);
}
