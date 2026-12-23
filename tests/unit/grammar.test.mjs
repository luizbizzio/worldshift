import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withArticles, setCountryNames } from '../../src/js/grammar.js';

const join = (locale, text, name, id) => {
  setCountryNames([[name, id]]);
  return withArticles(locale, text, { name }).replace('{name}', name);
};

test('the name of a country takes its article after a preposition', () => {
  const rows = [
    ['pt-BR', 'Passaporte de {name}', 'Brasil', 'BR', 'Passaporte do Brasil'],
    ['pt-BR', 'Preços em {name}', 'Estados Unidos', 'US', 'Preços nos Estados Unidos'],
    ['pt-BR', 'Preços em {name}', 'Portugal', 'PT', 'Preços em Portugal'],
    ['fr', 'plus qu’en {name}', 'Brésil', 'BR', 'plus qu’au Brésil'],
    ['fr', 'Drapeau de {name}', 'Israël', 'IL', 'Drapeau d’Israël'],
    ['fr', 'Prix en {name}', 'Cuba', 'CU', 'Prix à Cuba'],
    ['it', 'rispetto a {name}', 'Italia', 'IT', 'rispetto all’Italia'],
    ['it', 'Prezzi in {name}', 'Cuba', 'CU', 'Prezzi a Cuba'],
    ['de', 'Preise in {name}', 'Vereinigtes Königreich', 'GB', 'Preise im Vereinigten Königreich'],
    ['de', 'keine Daten für {name}', 'Schweiz', 'CH', 'keine Daten für die Schweiz'],
    ['es', 'Pasaporte de {name}', 'Brasil', 'BR', 'Pasaporte de Brasil'],
  ];
  for (const [locale, text, name, id, wanted] of rows) assert.equal(join(locale, text, name, id), wanted);
});

test('a value that is not the name of a country is left alone', () => {
  setCountryNames([['Brasil', 'BR']]);
  assert.equal(withArticles('pt-BR', 'Mapa de {name}', { name: 'Kopi Luwak' }), 'Mapa de {name}');
});
