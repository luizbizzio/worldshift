// Photographs of the World Heritage sites, high dams, large stadiums, skyscrapers and nuclear accidents of the world map, from
// Wikimedia Commons, only under free licences (public domain, CC0, CC BY, CC BY-SA), with author and
// licence kept for the credit shown beside each photo.
//  1. the places are the Wikidata items of data/raw/places (heritage, dams, stadiums);
//  2. Wikidata's image (P18) of each, at its best rank; those of the accidents are named one by one in
//     data/curated/nuclear-accidents.json;
//  3. Commons gives each file's licence, author and a thumbnail 500 px wide (one of the sizes it serves);
//  4. photos with a restriction (personality, trademark…) or without a free licence are left out.
// Thumbnails go to data/raw/place-photos/, meta.json keeps the credits.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, RAW, readJSON, writeJSON, log, stripTags } from './lib/util.mjs';
import { FREE_LICENCE } from './fetch-passport-photos.mjs';

const UA = { 'User-Agent': 'WorldShiftBuild/1.0 (open data pipeline; https://worldshift.org)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function request(url, init = {}, as = 'json') {
  let status;
  for (let i = 0; i < 6; i++) {
    try {
      const r = await fetch(url, { ...init, headers: { ...UA, ...init.headers } });
      status = r.status;
      if (r.ok) return as === 'json' ? r.json() : Buffer.from(await r.arrayBuffer());
      if (r.status === 404) return null;
    } catch (e) { status = e.message; }
    await sleep(4000 * (i + 1));
  }
  throw new Error(`HTTP ${status} for ${url}`);
}

/** The Wikidata items of the three maps. */
function places() {
  const out = new Set();
  for (const [file, key] of [['heritage', 'site'], ['stadiums', 's'], ['dams', 'd'], ['skyscrapers', 's']]) {
    const f = path.join(RAW, 'places', `${file}.json`);
    if (!fs.existsSync(f)) continue;
    for (const b of readJSON(f).results.bindings) out.add(b[key].value.split('/').pop());
  }
  return [...out].filter((q) => /^Q\d+$/.test(q));
}

export async function fetchPlacePhotos({ force = false } = {}) {
  const dir = path.join(RAW, 'place-photos');
  fs.mkdirSync(dir, { recursive: true });
  const metaFile = path.join(dir, 'meta.json');
  const meta = fs.existsSync(metaFile) && !force ? readJSON(metaFile) : {};
  const chosen = readJSON(path.join(ROOT, 'data', 'curated', 'nuclear-accidents.json')).photos;
  const wanted = [...places(), ...Object.keys(chosen)].filter((q) => !(q in meta));
  if (!wanted.length) { if (!fs.existsSync(metaFile)) fs.writeFileSync(metaFile, '{}\n'); log(`place photos: nothing new (${Object.values(meta).filter(Boolean).length} kept)`); return; }

  // 2. the image of each item
  const image = Object.fromEntries(Object.entries(chosen).filter(([id]) => wanted.includes(id))), items = wanted.filter((q) => !(q in chosen));
  for (let i = 0; i < items.length; i += 250) {
    const values = items.slice(i, i + 250).map((q) => `wd:${q}`).join(' ');
    const query = `SELECT ?x ?img WHERE { VALUES ?x { ${values} } ?x wdt:P18 ?img }`;
    const j = await request('https://query.wikidata.org/sparql', { method: 'POST', headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ query }).toString() });
    for (const b of j.results.bindings) {
      const q = b.x.value.split('/').pop();
      const name = decodeURIComponent(b.img.value.split('Special:FilePath/').pop());
      if (!image[q]) image[q] = name;
    }
    await sleep(1500);
  }
  log(`place photos: ${Object.keys(image).length} of ${wanted.length} places have an image`);

  // 3. licence, author and thumbnail of each file
  const found = {};
  const qs = Object.keys(image);
  for (let i = 0; i < qs.length; i += 50) {
    const batch = qs.slice(i, i + 50);
    const titles = batch.map((q) => `File:${image[q].replace(/_/g, ' ')}`);
    const j = await request(`https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(titles.join('|'))}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=500&iiextmetadatafilter=LicenseShortName|Artist|LicenseUrl|Restrictions|NonFree&format=json&formatversion=2`);
    const back = Object.fromEntries((j?.query?.normalized || []).map((n) => [n.to, n.from]));
    const byTitle = Object.fromEntries((j?.query?.pages || []).filter((p) => p.imageinfo).map((p) => [back[p.title] || p.title, p]));
    for (const q of batch) {
      const p = byTitle[`File:${image[q].replace(/_/g, ' ')}`] || (j?.query?.pages || []).find((x) => x.imageinfo && x.title.replace(/ /g, '_') === `File:${image[q]}`.replace(/ /g, '_'));
      if (!p) continue;
      const info = p.imageinfo[0], m = info.extmetadata || {};
      const licence = (m.LicenseShortName?.value || '').trim();
      if (!FREE_LICENCE.test(licence) || m.NonFree?.value === 'true' || (m.Restrictions?.value || '').trim() || !/^image\/(jpeg|png|webp)$/.test(info.mime || '') || !info.thumburl) continue;
      found[q] = {
        file: p.title, page: info.descriptionurl, thumb: info.thumburl, licence, licenceUrl: m.LicenseUrl?.value || '',
        author: stripTags(m.Artist?.value || '').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 110).replace('Unknown authorUnknown author', 'Unknown author').replace(/ \(talk\)$/, '') || 'Unknown author',
      };
    }
    await sleep(500);
  }
  log(`place photos: ${Object.keys(found).length} with a free licence`);

  // 4. the thumbnails, a few at a time and not too fast
  let n = 0, failed = 0;
  const todo = Object.entries(found);
  const worker = async () => {
    while (todo.length) {
      const [q, f] = todo.shift();
      try {
        const buf = await request(f.thumb, {}, 'buffer');
        if (!buf) throw new Error('not found');
        const ext = (f.thumb.match(/\.(jpe?g|png|webp)(?:$|\?)/i)?.[1] || 'jpg').toLowerCase().replace('jpeg', 'jpg');
        fs.writeFileSync(path.join(dir, `${q}.${ext}`), buf);
        meta[q] = { ...f, ext, retrieved: new Date().toISOString().slice(0, 10) };
        delete meta[q].thumb;
        if (++n % 50 === 0) { writeJSON(metaFile, meta); log(`place photos: ${n} downloaded`); }
      } catch (e) { failed++; log(`place photo ${q}: ${e.message}`); }
      await sleep(350);
    }
  };
  await Promise.all([worker(), worker()]);
  for (const q of wanted) if (!(q in meta) && !found[q] && !(q in image && failed)) meta[q] = null; // looked at, nothing usable
  writeJSON(metaFile, meta);
  log(`place photos: ${Object.values(meta).filter(Boolean).length} photos kept${failed ? `, ${failed} could not be downloaded (asked for again next time)` : ''}`);
}
