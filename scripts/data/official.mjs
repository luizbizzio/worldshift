// Official languages: the languages the CIA World Factbook marks official, Wikidata where it
// marks none, and the reviewed entries of data/curated/official-languages.json.
import path from 'node:path';
import { RAW, ROOT, readJSON, log } from '../lib/util.mjs';

/** Wikidata labels written another way on the site, or left out (null). */
const LABEL = { 'Modern Greek': 'Greek', Slovene: 'Slovenian', 'Standard Chinese': 'Mandarin Chinese', 'North Korean standard language': null };

export function buildOfficial(ids, speakers) {
  const curated = readJSON(path.join(ROOT, 'data', 'curated', 'official-languages.json')).entries;
  const wd = {};
  for (const b of readJSON(path.join(RAW, 'wikidata', 'languages.json')).results.bindings) {
    const rank = b.rank.value.split('#')[1];
    if (b.part || b.end || rank === 'DeprecatedRank' || /sign language|auslan/i.test(b.lLabel.value) || /^Q\d+$/.test(b.lLabel.value)) continue;
    const name = b.lLabel.value in LABEL ? LABEL[b.lLabel.value] : b.lLabel.value;
    if (name) (wd[b.code.value] ||= []).push({ name, best: rank === 'PreferredRank' });
  }
  for (const id of Object.keys(curated)) if (!ids.includes(id)) throw new Error(`official languages: unknown code ${id}`);
  const out = {};
  for (const id of ids) {
    const c = curated[id];
    if (c) {
      out[id] = { official: c.set.map((name) => ({ name, deFacto: c.deFacto })), working: c.working, regional: c.regional, src: c.src };
      continue;
    }
    const fb = (speakers[id]?.l || []).filter((x) => x[2]).map((x) => (x[0] === 'Shikomoro' ? 'Comorian' : x[0]));
    if (fb.length) { out[id] = { official: fb.map((name) => ({ name })), src: 'factbook' }; continue; }
    const list = wd[id] || [], best = list.filter((l) => l.best);
    const names = [...new Set((best.length ? best : list).map((l) => l.name))].sort();
    if (names.length) out[id] = { official: names.map((name) => ({ name })), src: 'wikidata' };
  }
  log(`official languages: ${Object.keys(out).length} countries, ${Object.values(out).filter((o) => o.src === 'factbook').length} from the Factbook`);
  return out;
}
