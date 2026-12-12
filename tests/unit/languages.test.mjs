import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readLanguages, leading } from '../../scripts/data/languages.mjs';

const read = (t) => readLanguages(t);
const share = (r, name) => r.l.find((x) => x.name === name)?.pct;

test('Factbook languages: names, shares and year are read as written', () => {
  const r = read('Portuguese 71.2% (official), Umbundu 23%, Bangla 4%, other 1.8% (2014 est.)');
  assert.equal(r.y, 2014);
  assert.equal(share(r, 'Portuguese'), 71.2);
  assert.equal(share(r, 'Bengali'), 4);
  assert.ok(!r.l.some((x) => /other/i.test(x.name)));
  assert.equal(leading(r), 'Portuguese');
});

test('Factbook languages: nothing is guessed when the sentence does not settle it', () => {
  // several languages and no figure
  assert.equal(leading(read('Korean, English')), null);
  // the language named first has no figure of its own
  assert.equal(leading(read('Bambara (official), French 17.2%, Dogon 7.2% (2009 est.)')), null);
  // an unnamed group of local languages may be larger than anything named
  assert.equal(leading(read('French (official), 60 native dialects of which Dioula is the most widely spoken')), null);
  assert.equal(leading(read('indigenous languages (more than 100) 82.6%, Bislama (official; creole) 14.5% (2020 est.)')), null);
  assert.equal(share(read('German (official) less than 1%'), 'German'), null);
});

test('Factbook languages: a single language, or one the entry calls the most spoken, leads', () => {
  assert.equal(leading(read('Japanese')), 'Japanese');
  assert.equal(leading(read('Portuguese (official and most widely spoken language); less common languages include Spanish (border areas and schools)')), 'Portuguese');
  assert.deepEqual(read('French (official), Ewe and Mina (in the south)').l.map((x) => x.name), ['French', 'Ewe', 'Mina']);
});
