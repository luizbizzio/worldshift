// Quiz questions generated from validated data. Every question carries its explanation and
// source. Comparisons are only asked when values differ clearly (no near-ties).
import { DB, val, isSovereign } from '../data.js';
import { fmt, WEEKDAYS } from '../format.js';
import { mainEmergency } from './shift.js';
import { tr, trn, td } from '../i18n.js';

export function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
function shuffle(r, arr) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const S = (id) => DB.standards[id] || {};
const name = (id) => DB.byId[id].name;
const pool = () => DB.entities.filter((e) => isSovereign(e.id)).map((e) => e.id);

function distractors(r, answer, n = 3, filter = () => true) {
  const e = DB.byId[answer];
  const near = pool().filter((id) => id !== answer && DB.byId[id].continent === e.continent && filter(id));
  const far = pool().filter((id) => id !== answer && filter(id));
  const out = shuffle(r, near).slice(0, n);
  for (const id of shuffle(r, far)) { if (out.length >= n) break; if (!out.includes(id)) out.push(id); }
  return out;
}

const COMPARE_INDS = ['pop', 'area', 'gdp_pc_ppp', 'life_exp', 'median_age', 'internet', 'urban', 'forest', 'co2_pc', 'renewables_elec', 'temp_mean', 'public_holidays', 'hours_week', 'density', 'fertility', 'highest_point'];

function clearlyDifferent(ind, a, b) {
  if (ind.cmp === 'pp') return Math.abs(a - b) >= 6;
  if (ind.cmp === 'diff') return Math.abs(a - b) >= Math.max(1, 0.12 * Math.max(Math.abs(a), Math.abs(b)));
  return Math.max(a, b) / Math.max(1e-9, Math.min(a, b)) >= 1.25;
}

const explainVals = (ind, ids) => ids.map((id) => { const p = val(ind.id, id); return `${name(id)}: ${fmt(ind, p.v)} (${p.y})`; }).join(' · ');

export const QUESTION_TYPES = {
  flag: {
    label: tr('Guess the country from its flag'),
    make(r) {
      const answer = pick(r, pool());
      const opts = shuffle(r, [answer, ...distractors(r, answer)]);
      return { type: 'flag', prompt: tr('Which country does this flag belong to?'), flag: answer, options: opts.map((id) => ({ id, label: name(id) })), answer, explain: tr('This is the flag of {country}.', { country: name(answer) }), src: 'flags' };
    },
  },
  higher: {
    label: tr('Which country has a higher value?'),
    make(r) {
      for (let tries = 0; tries < 60; tries++) {
        const ind = DB.ind[pick(r, COMPARE_INDS)];
        const a = pick(r, pool()), b = pick(r, pool());
        const va = val(ind.id, a), vb = val(ind.id, b);
        if (a === b || !va || !vb || !clearlyDifferent(ind, va.v, vb.v)) continue;
        const answer = va.v > vb.v ? a : b;
        return { type: 'higher', prompt: tr('Which country has the higher {label}?', { label: ind.label.toLowerCase() }), ind: ind.id, options: [a, b].map((id) => ({ id, label: name(id) })), answer, explain: explainVals(ind, [a, b]), src: ind.src };
      }
      return null;
    },
  },
  standard: {
    label: tr('Identify the local standard'),
    make(r) {
      const kinds = ['driving', 'date', 'emergency', 'week', 'decimal', 'clock', 'calling', 'plug'];
      for (let tries = 0; tries < 60; tries++) {
        const id = pick(r, pool());
        const s = S(id);
        const kind = pick(r, kinds);
        if (kind === 'driving' && s.driving) {
          return { type: 'standard', kind, prompt: tr('On which side of the road do people drive in {country}?', { country: name(id) }), country: id, options: [{ id: 'left', label: tr('Left') }, { id: 'right', label: tr('Right') }], answer: s.driving, explain: tr('Traffic in {country} keeps to the {driving}.', { country: name(id), driving: td(s.driving) }), src: 'wikidata' };
        }
        if (kind === 'date' && s.date) {
          const labels = { DMY: 'Day / month / year', MDY: 'Month / day / year', YMD: 'Year / month / day' };
          return { type: 'standard', kind, prompt: tr('How is a short date usually written in {country}?', { country: name(id) }), country: id, options: Object.entries(labels).map(([k, l]) => ({ id: k, label: l })), answer: s.date.order, explain: tr('25 March 2026 is written “{short}” in the {locale} locale.', { short: s.date.short, locale: s.locale }), src: 'cldr' };
        }
        if (kind === 'emergency' && s.emergency?.length) {
          const ans = mainEmergency(s.emergency)[0];
          const others = shuffle(r, ['112', '911', '999', '000', '119', '110', '100', '190', '17', '10111', '123', '991', '193', '102', '15']).filter((n) => !s.emergency.some((e) => e.n === n)).slice(0, 3);
          return { type: 'standard', kind, prompt: tr('Which number reaches emergency services in {country}?', { country: name(id) }), country: id, options: shuffle(r, [ans, ...others]).map((n) => ({ id: n, label: n })), answer: ans, explain: tr('Emergency numbers in {country}: {numbers}.', { country: name(id), numbers: s.emergency.map((e) => e.n + (e.roles.length ? ` (${e.roles.join(', ')})` : '')).join(', ') }), src: 'libphonenumber' };
        }
        if (kind === 'week' && s.firstDay != null) {
          return { type: 'standard', kind, prompt: tr('On which day does the week start on calendars in {country}?', { country: name(id) }), country: id, options: [6, 0, 1].map((d) => ({ id: String(d), label: WEEKDAYS[d] })), answer: String(s.firstDay), explain: tr('Calendars in {country} start the week on {firstDay}.', { country: name(id), firstDay: WEEKDAYS[s.firstDay] }), src: 'cldr' };
        }
        if (kind === 'decimal' && s.number && s.number.system === 'latn' && [',', '.'].includes(s.number.decimal)) {
          return { type: 'standard', kind, prompt: tr('How would “three and a half” be written in {country}?', { country: name(id) }), country: id, options: [{ id: '.', label: '3.5' }, { id: ',', label: '3,5' }], answer: s.number.decimal, explain: tr('In the {locale} locale, 1234567.891 is written {example}.', { locale: s.locale, example: s.number.example }), src: 'cldr' };
        }
        if (kind === 'clock' && s.time) {
          continue; // both clocks are in use almost everywhere: no fair two-option question
        }
        if (kind === 'calling' && s.phone) {
          const others = distractors(r, id, 3, (o) => S(o).phone && S(o).phone.cc !== s.phone.cc).map((o) => S(o).phone.cc);
          if (new Set(others).size < 3) continue;
          return { type: 'standard', kind, prompt: tr('What is the international calling code of {country}?', { country: name(id) }), country: id, options: shuffle(r, [s.phone.cc, ...others]).map((c) => ({ id: c, label: '+' + c })), answer: s.phone.cc, explain: tr('{country} uses +{code}; an example mobile number is {example}.', { country: name(id), code: s.phone.cc, example: s.phone.mobile?.international }), src: 'libphonenumber' };
        }
        if (kind === 'plug' && s.plugs?.length === 1) {
          const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'I', 'J', 'K', 'L', 'N'].filter((x) => x !== s.plugs[0]);
          return { type: 'standard', kind, prompt: tr('Which socket type is used in {country}?', { country: name(id) }), country: id, options: shuffle(r, [s.plugs[0], ...shuffle(r, letters).slice(0, 3)]).map((x) => ({ id: x, label: tr('Type {a}', { a: x }) })), answer: s.plugs[0], showSockets: true, explain: tr('{country} uses type {plugs} sockets.', { country: name(id), plugs: s.plugs[0] }), src: s.powerSrc };
        }
      }
      return null;
    },
  },
  clues: {
    label: tr('Guess the country from its characteristics'),
    make(r) {
      for (let tries = 0; tries < 40; tries++) {
        const id = pick(r, pool());
        const s = S(id), e = DB.byId[id];
        // clues that narrow it down without naming it (no currency, language or calling code,
        // which usually give the answer away)
        const clues = [];
        if (e.subregion) clues.push(tr('Located in {subregion}', { subregion: td(e.subregion) }));
        const pop = val('pop', id), area = val('area', id);
        if (pop) clues.push(tr('About {pop} people', { pop: fmt(DB.ind.pop, pop.v) }));
        if (area) clues.push(tr('Area: {area}', { area: fmt(DB.ind.area, area.v) }));
        if (s.driving) clues.push(tr('Traffic drives on the {driving}', { driving: td(s.driving) }));
        const nb = e.neighbors.length;
        clues.push(nb ? trn(nb, '{n} land neighbour', '{n} land neighbours') : tr('No land borders'));
        const k = DB.extras.climate?.[id]?.k;
        if (k && DB.extras.koppen?.[k]) clues.push(tr('Climate in the capital: {koppen}', { koppen: DB.extras.koppen[k].toLowerCase() }));
        const le = val('life_exp', id);
        if (le) clues.push(tr('Life expectancy: {le}', { le: fmt(DB.ind.life_exp, le.v) }));
        const nm = DB.byId[id].name.toLowerCase();
        for (let c = clues.length - 1; c >= 0; c--) if (clues[c].toLowerCase().includes(nm)) clues.splice(c, 1);
        if (clues.length < 4) continue;
        const opts = shuffle(r, [id, ...distractors(r, id)]);
        return { type: 'clues', prompt: tr('Which country matches these characteristics?'), clues: shuffle(r, clues).slice(0, 4), options: opts.map((x) => ({ id: x, label: name(x) })), answer: id, explain: s.capitals?.[0] ? tr('The answer is {country}, capital {capital}.', { country: name(id), capital: s.capitals[0].name }) : tr('The answer is {country}.', { country: name(id) }), src: 'cldr' };
      }
      return null;
    },
  },
  most: {
    label: tr('Compare four countries'),
    make(r) {
      for (let tries = 0; tries < 60; tries++) {
        const ind = DB.ind[pick(r, COMPARE_INDS)];
        const ids = shuffle(r, pool()).slice(0, 4);
        const vals = ids.map((id) => val(ind.id, id));
        if (vals.some((v) => !v)) continue;
        const sorted = [...vals].sort((a, b) => b.v - a.v);
        if (!clearlyDifferent(ind, sorted[0].v, sorted[1].v)) continue;
        const answer = ids[vals.indexOf(sorted[0])];
        return { type: 'most', prompt: tr('Which of these countries has the highest {label}?', { label: ind.label.toLowerCase() }), ind: ind.id, options: ids.map((id) => ({ id, label: name(id) })), answer, explain: explainVals(ind, ids), src: ind.src };
      }
      return null;
    },
  },
  map: {
    label: tr('Recognise the country by its shape'),
    make(r, hasShape) {
      for (let tries = 0; tries < 40; tries++) {
        const id = pick(r, pool());
        if (!hasShape(id)) continue;
        const nb = DB.byId[id].neighbors.filter((n) => isSovereign(n));
        const others = shuffle(r, nb).slice(0, 3);
        for (const d of distractors(r, id)) if (others.length < 3 && !others.includes(d)) others.push(d);
        return { type: 'map', prompt: tr('Which country has this shape?'), country: id, options: shuffle(r, [id, ...others]).map((x) => ({ id: x, label: name(x) })), answer: id, explain: tr('This is the outline of {country} ({subregion}).', { country: name(id), subregion: DB.byId[id].subregion }), src: 'naturalearth' };
      }
      return null;
    },
  },
};

export function makeQuestion(r, types, hasShape = () => true) {
  for (let i = 0; i < 20; i++) {
    const t = pick(r, types);
    const q = QUESTION_TYPES[t].make(r, hasShape);
    if (q && new Set(q.options.map((o) => o.id)).size === q.options.length && q.options.some((o) => o.id === q.answer)) return q;
  }
  return null;
}
