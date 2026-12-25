// The sign languages of each country (data/curated/sign-languages.json), the family of each one from
// Glottolog, and the years of the laws that recognise them (data/curated/sign-language-laws.json).
import path from 'node:path';
import fs from 'node:fs';
import { ROOT, RAW, readJSON, parseCSVObjects } from '../lib/util.mjs';

// the families as Glottolog names them, and the names shown; the others are smaller
const FAMILIES = { LSFic: 'French', BSLic: 'British', 'Arab Sign': 'Arab', RSLic: 'Russian', 'Spanish Sign': 'Spanish', DGSic: 'German', JSLic: 'Japanese', 'Swedish Sign': 'Swedish', 'Indo-Pakistani-Nepalese Sign': 'South Asian' };

const csv = (f) => parseCSVObjects(fs.readFileSync(path.join(RAW, 'glottolog', f), 'utf8'));

export function buildSigns(ids) {
  const all = csv('languages.csv');
  const name = Object.fromEntries(all.map((l) => [l.ID, l.Name]));
  const line = {}, family = {};
  for (const v of csv('values.csv')) if (v.Parameter_ID === 'classification') line[v.Language_ID] = v.Value;
  for (const l of all) {
    const [top, , sub] = (line[l.ID] || '').split('/').map((id) => name[id]);
    if (l.Level === 'language' && top === 'Sign Language') family[l.Name.replace(/ Sign Language$/, '')] = FAMILIES[sub] || '';
  }
  const { countries, names } = readJSON(path.join(ROOT, 'data', 'curated', 'sign-languages.json'));
  const laws = readJSON(path.join(ROOT, 'data', 'curated', 'sign-language-laws.json')).countries;
  for (const id of [...Object.keys(countries), ...Object.keys(laws)]) if (!ids.includes(id)) throw new Error(`sign languages: unknown country ${id}`);
  for (const id of Object.keys(laws)) if (!countries[id]) throw new Error(`sign languages: ${id} has a law and no language`);
  const by = {};
  for (const [id, list] of Object.entries(countries)) {
    by[id] = { l: list.map((x) => {
      const [called, as = called] = x.split('=');
      if (as && !(as in family)) throw new Error(`sign languages: ${as} is not in Glottolog`);
      return [names[called] || `${called} Sign Language`, family[as] || ''];
    }), ...(laws[id] ? { y: laws[id] } : {}) };
  }
  return { by };
}
