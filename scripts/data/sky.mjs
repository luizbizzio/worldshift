// Constellations: figures (lines between stars), names and the stars visible to the naked eye.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, readJSON, log } from '../lib/util.mjs';

const read = (f) => readJSON(path.join(RAW, 'sky', f));
// names that differ from those of the source: the usual ones, and the official Latin ones
const ENGLISH = { UMa: 'Great Bear', UMi: 'Little Bear', Cru: 'Southern Cross', Cir: 'Compasses', Nor: 'Set Square', Hyi: 'Water Snake' };
const LATIN = { CrA: 'Corona Australis', Ser: 'Serpens' };
const r1 = (v) => Math.round(v * 10) / 10;

export function buildSky() {
  const names = read('constellations.json').features;
  const lines = {}; // Serpens comes in two parts
  for (const f of read('constellations.lines.json').features) (lines[f.id] ||= []).push(...f.geometry.coordinates);
  const list = names.filter((f, i) => names.findIndex((g) => g.id === f.id) === i && lines[f.id]).map((f) => {
    const p = f.properties;
    const name = LATIN[f.id] || p.name, en = ENGLISH[f.id] || p.en;
    return { id: f.id, name, en: en && en !== name ? en : null, at: f.geometry.coordinates.map(r1), lines: lines[f.id].map((l) => l.map((c) => c.map(r1))) };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const named = read('starnames.json');
  const stars = read('stars.6.json').features.filter((s) => s.properties.mag <= 5)
    .map((s) => [...s.geometry.coordinates.map(r1), r1(s.properties.mag), named[s.id]?.c || '', s.properties.mag <= 2.6 ? named[s.id]?.name || '' : '']);
  log(`sky: ${list.length} constellations, ${stars.length} stars`);
  return { list, stars };
}
