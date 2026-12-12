// Passport cover photos from Wikimedia Commons, only under free licences (public domain, CC0,
// CC BY, CC BY-SA), with author and licence kept for attribution.
//  1. the main image of each "<Demonym> passport" Wikipedia article, when it is free;
//  2. otherwise the best Commons search result that looks like a current front cover
//     (portrait shape, "cover/front/biometric" in the name; data pages, stamps, visas,
//     historical and diplomatic passports are excluded).
// data/curated/passport-photos.json lists manual corrections after review: files to exclude
// and files to use instead. Thumbnails (260 px wide) go to data/raw/passport-photos/.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, ROOT, readJSON, writeJSON, log } from './lib/util.mjs';

const UA = { 'User-Agent': 'WorldShiftBuild/1.0 (open data pipeline; https://worldshift.org)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJSON(u) {
  let st;
  for (let i = 0; i < 5; i++) {
    try { const r = await fetch(u, { headers: UA }); st = r.status; if (r.ok) return r.json(); } catch (e) { st = e.message; }
    await sleep(3000 * (i + 1));
  }
  throw new Error(`HTTP ${st} for ${u}`);
}

export const FREE_LICENCE = /^(pd\b|public domain|cc0|cc[- ]by(-sa)?[- ]?\d|cc by(-sa)? \d)/i;
const BAD = /data[ _-]?page|bio[ _-]?page|stamp|visa\b|inside|page[ _]?\d|diplomat|official|service|emergency|temporary|refugee|laissez|seaman|\b1[89]\d\d\b|old|vintage|historic|empire|ussr|soviet|yugoslav|czechoslov|mock|fake|holder|signature|office|entry|exit|cards?\b|id[ _-]card|licen[cs]e|queue|counter|vending/i;
const GOOD = /cover|front|biometric|e-?passport|epassport|20[12]\d|ordinary|new/i;
const WORD = /passport|pasaporte|passeport|passaporte|reisepass|paspoort|pasaport|паспорт|jawaz|paso[sš]|passaporto|paszport/i;

export async function fetchPassportPhotos({ force = false } = {}) {
  const dir = path.join(RAW, 'passport-photos');
  fs.mkdirSync(dir, { recursive: true });
  const metaFile = path.join(dir, 'meta.json');
  const meta = fs.existsSync(metaFile) && !force ? readJSON(metaFile) : {};
  const curatedFile = path.join(ROOT, 'data', 'curated', 'passport-photos.json');
  const curated = fs.existsSync(curatedFile) ? readJSON(curatedFile) : { exclude: {}, use: {} };
  const ents = Object.fromEntries(readJSON(path.join(ROOT, 'data', 'processed', 'entities.json')).map((e) => [e.id, e]));
  const visas = readJSON(path.join(ROOT, 'data', 'processed', 'visas.json'));

  // 1. Wikipedia passport articles → country (Wikidata P17 → ISO 3166-1) and free main image
  const cat = await getJSON('https://en.wikipedia.org/w/api.php?action=query&generator=categorymembers&gcmtitle=Category:Passports_by_country&gcmlimit=500&gcmtype=page&prop=pageprops&ppprop=wikibase_item&format=json&formatversion=2');
  const pages = cat.query.pages;
  // page images are returned for at most 50 pages per request: ask for them in batches
  for (let i = 0; i < pages.length; i += 50) {
    const batch = pages.slice(i, i + 50);
    const pi = await getJSON(`https://en.wikipedia.org/w/api.php?action=query&pageids=${batch.map((p) => p.pageid).join('|')}&prop=pageimages&piprop=name&pilicense=free&pilimit=50&format=json&formatversion=2`);
    const img = Object.fromEntries((pi.query?.pages || []).map((p) => [p.pageid, p.pageimage]));
    for (const p of batch) if (img[p.pageid]) p.pageimage = img[p.pageid];
    await sleep(300);
  }
  const qids = pages.map((p) => p.pageprops?.wikibase_item).filter(Boolean);
  const countryOf = {};
  for (let i = 0; i < qids.length; i += 50) {
    const j = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qids.slice(i, i + 50).join('|')}&props=claims&format=json`);
    for (const [q, e] of Object.entries(j.entities)) countryOf[q] = (e.claims?.P17 || []).map((c) => c.mainsnak.datavalue?.value?.id).filter(Boolean);
  }
  const cq = [...new Set(Object.values(countryOf).flat())];
  const iso = {};
  for (let i = 0; i < cq.length; i += 50) {
    const j = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${cq.slice(i, i + 50).join('|')}&props=claims&format=json`);
    for (const [q, e] of Object.entries(j.entities)) { const v = e.claims?.P297?.[0]?.mainsnak.datavalue?.value; if (v) iso[q] = v; }
  }
  const article = {};
  for (const p of pages) {
    const c = (countryOf[p.pageprops?.wikibase_item] || []).map((q) => iso[q]).filter(Boolean);
    if (c.length === 1 && !article[c[0]]) article[c[0]] = { title: p.title, image: p.pageimage || null };
  }

  // 2. per passport: candidates, scored
  let n = 0;
  for (const id of Object.keys(visas)) {
    if (id in meta && !force) continue; // null = searched, nothing usable
    try {
      let titles;
      const pinned = curated.use?.[id] || curated.approved?.[id];
      if (pinned) titles = [pinned];
      else {
        const q = article[id]?.title || `${ents[id]?.name} passport`;
        const s = await getJSON(`https://commons.wikimedia.org/w/api.php?action=query&list=search&srnamespace=6&srlimit=25&srsearch=${encodeURIComponent(q)}&format=json&formatversion=2`);
        titles = s.query.search.map((x) => x.title).filter((t) => WORD.test(t) && /\.(jpe?g|png|webp)$/i.test(t) && !BAD.test(t));
        if (article[id]?.image) titles.unshift('File:' + article[id].image.replace(/_/g, ' '));
        titles = [...new Set(titles)].filter((t) => !(curated.exclude?.[id] || []).includes(t));
      }
      if (!titles.length) { meta[id] = null; continue; }
      await sleep(300);
      const ii = await getJSON(`https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(titles.slice(0, 20).join('|'))}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=260&iiextmetadatafilter=LicenseShortName|Artist|LicenseUrl|Credit&format=json&formatversion=2`);
      const cands = (ii.query?.pages || []).filter((p) => p.imageinfo).map((p) => {
        const i = p.imageinfo[0], m = i.extmetadata || {};
        const ratio = i.height / i.width;
        let score = 0;
        if (pinned === p.title) score += 100;
        if (article[id]?.image && p.title.replace(/ /g, '_') === 'File:' + article[id].image) score += 6;
        if (GOOD.test(p.title)) score += 3;
        if (ents[id] && new RegExp(ents[id].name.split(' ')[0], 'i').test(p.title)) score += 2;
        if (ratio < 1.1 || ratio > 1.7) score -= 6;
        return {
          file: p.title, page: i.descriptionurl, thumb: i.thumburl, ratio: +ratio.toFixed(2), score,
          licence: (m.LicenseShortName?.value || '').trim(), licenceUrl: m.LicenseUrl?.value || '',
          author: (m.Artist?.value || '').replace(/<[^>]+>/g, '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Unknown author',
        };
      }).filter((c) => FREE_LICENCE.test(c.licence) && c.score > -1).sort((a, b) => b.score - a.score);
      const best = cands[0];
      if (!best) { meta[id] = null; continue; }
      const ext = (best.thumb.match(/\.(jpe?g|png|webp)(?:$|\?)/i)?.[1] || 'jpg').toLowerCase().replace('jpeg', 'jpg');
      const r = await fetch(best.thumb, { headers: UA });
      if (!r.ok) throw new Error(`thumbnail HTTP ${r.status}`);
      fs.writeFileSync(path.join(dir, `${id}.${ext}`), Buffer.from(await r.arrayBuffer()));
      meta[id] = { ...best, ext, retrieved: new Date().toISOString().slice(0, 10) };
      if (++n % 10 === 0) { writeJSON(metaFile, meta); log(`passport photos: ${n}`); }
      await sleep(300);
    } catch (e) { log(`passport photo ${id}: ${e.message}`); }
  }
  writeJSON(metaFile, meta);
  log(`passport photos: ${Object.values(meta).filter(Boolean).length} of ${Object.keys(visas).length} passports`);
}
