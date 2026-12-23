// Quiz questions generated from validated data. Every question carries its explanation and
// source. Comparisons are only asked when values differ clearly (no near-ties).
import { DB, val, isSovereign } from '../data.js';
import { fmt, amount } from '../format.js';
import { imperial } from '../units.js';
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
export function shuffle(r, arr) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const S = (id) => DB.standards[id] || {};
const name = (id) => DB.byId[id].name;
const pool = () => DB.entities.filter((e) => isSovereign(e.id)).map((e) => e.id);

export function distractors(r, answer, n = 3, filter = () => true) {
  const e = DB.byId[answer];
  const near = pool().filter((id) => id !== answer && DB.byId[id].continent === e.continent && filter(id));
  const far = pool().filter((id) => id !== answer && filter(id));
  const out = shuffle(r, near).slice(0, n);
  for (const id of shuffle(r, far)) { if (out.length >= n) break; if (!out.includes(id)) out.push(id); }
  return out;
}

// ── Places: the capitals, the large cities and the photographs of the World Heritage sites ──
const km = (a, b) => { const k = Math.PI / 180; return 12742 * Math.asin(Math.sqrt(Math.sin(((b.lat - a.lat) * k) / 2) ** 2 + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin(((b.lon - a.lon) * k) / 2) ** 2)); };
// which city is the capital is itself in dispute
const DISPUTED = ['IL', 'PS'];
/** Kilometres, or miles for those who use them, rounded as one says them. */
export function distance(d) {
  const miles = imperial('dist'), v = miles ? d / 1.609344 : d;
  return amount(v < 1000 ? Math.round(v / 5) * 5 : Math.round(v / 10) * 10, miles ? 'mile' : 'kilometer', 0, 'short');
}
let cityName = {};
let photos = new Map();
/** What the page loads for the quiz: the rows of the World Heritage list ({ name, year, photo }) and the names of the cities in the language of the page. */
export function setPlaces(sites = [], names = {}) {
  cityName = names;
  const home = new Map();
  for (const [id, list] of Object.entries(DB.extras.unesco || {})) for (const n of list) home.set(n, home.has(n) ? null : id); // null: a site of several countries
  photos = new Map();
  for (const s of sites) {
    const id = s.photo && home.get(s.name);
    if (id) (photos.get(id) || photos.set(id, []).get(id)).push(s);
  }
}
export const photoCountries = () => [...photos.keys()].sort();
export const photoOf = (r, id) => (photos.has(id) ? pick(r, photos.get(id)) : null);

/** The capital of a country among its other large cities, and capitals of the countries near it where it has too few. */
export function capitalChoices(r, id) {
  const caps = S(id).capitals || [];
  if (!caps.length || caps[0].lat == null || DISPUTED.includes(id)) return null;
  const chosen = [];
  for (const c of DB.extras.cities?.[id] || []) {
    // the same city under another spelling, or a part of one already chosen
    if (chosen.length < 3 && !c.capital && [...caps, ...chosen].every((x) => km(x, c) > 40)) chosen.push(c);
  }
  const options = chosen.map((c) => ({ id: c.name, label: cityName[c.name] || c.name }));
  for (const o of distractors(r, id, 6, (x) => S(x).capitals?.length)) if (options.length < 3) options.push({ id: S(o).capitals[0].name, label: S(o).capitals[0].name });
  return { answer: 'capital', options: shuffle(r, [{ id: 'capital', label: caps[0].name }, ...options]) };
}

/** Which of four capitals is the closest to that of a country; the right one is clearly closer than the others. */
export function nearestCapital(r, id) {
  const from = S(id).capitals?.[0];
  if (from?.lat == null) return null;
  const far = pool().filter((x) => x !== id && S(x).capitals?.[0]?.lat != null).map((x) => [x, km(from, S(x).capitals[0])]).sort((a, b) => a[1] - b[1]);
  const best = far[Math.floor(r() * 4)];
  const others = shuffle(r, far.filter(([, d]) => d > Math.max(best[1] * 1.3, best[1] + 150)).slice(0, 14)).slice(0, 3);
  return { answer: best[0], options: shuffle(r, [best, ...others]).map(([x]) => ({ id: x, label: S(x).capitals[0].name })), far: Object.fromEntries([best, ...others]) };
}

const COMPARE_INDS = ['pop', 'area', 'gdp_pc_ppp', 'life_exp', 'median_age', 'internet', 'urban', 'forest', 'co2_pc', 'renewables_elec', 'temp_mean', 'public_holidays', 'hours_week', 'density', 'fertility', 'highest_point'];

function clearlyDifferent(ind, a, b) {
  if (ind.cmp === 'pp') return Math.abs(a - b) >= 6;
  if (ind.cmp === 'diff') return Math.abs(a - b) >= Math.max(1, 0.12 * Math.max(Math.abs(a), Math.abs(b)));
  return Math.max(a, b) / Math.max(1e-9, Math.min(a, b)) >= 1.25;
}

const explainVals = (ind, ids) => ids.map((id) => { const p = val(ind.id, id); return `${name(id)}: ${fmt(ind, p.v)} (${p.y})`; }).join(' · ');

/** Borders that depend on whom you ask (Western Sahara, Hans Island): never offered as a wrong answer. */
const UNSURE = ['MA,MR', 'CA,DK'];

export const QUESTION_TYPES = {
  photo: {
    label: tr('Photo'),
    make(r) {
      const answer = photos.size ? pick(r, photoCountries().filter(isSovereign)) : null;
      if (!answer) return null;
      const site = photoOf(r, answer);
      return { type: 'photo', prompt: tr('In which country was this photo taken?'), photo: site.photo, options: shuffle(r, [answer, ...distractors(r, answer)]).map((id) => ({ id, label: name(id) })), answer, explain: tr('{site}, in {country}, on the World Heritage List since {year}.', { site: td(site.name), country: name(answer), year: String(site.year) }), src: 'unesco' };
    },
  },
  capital: {
    label: tr('Capital'),
    make(r) {
      for (let tries = 0; tries < 40; tries++) {
        const id = pick(r, pool());
        const q = capitalChoices(r, id);
        if (q) return { type: 'capital', prompt: tr('What is the capital of {country}?', { country: name(id) }), country: id, ...q, explain: tr('The capital of {country} is {capital}.', { country: name(id), capital: S(id).capitals[0].name }), src: 'wikidata' };
      }
      return null;
    },
  },
  border: {
    label: tr('Land neighbours'),
    make(r) {
      for (let tries = 0; tries < 40; tries++) {
        const id = pick(r, pool());
        const all = DB.byId[id].neighbors, beside = all.filter(isSovereign);
        const from = S(id).capitals?.[0];
        if (!beside.length || from?.lat == null) continue;
        // countries near it that do not touch it
        const near = pool().filter((x) => x !== id && !all.includes(x) && !UNSURE.includes([id, x].sort().join()) && S(x).capitals?.[0]?.lat != null).sort((a, b) => km(from, S(a).capitals[0]) - km(from, S(b).capitals[0])).slice(0, 9);
        const answer = pick(r, beside);
        return { type: 'border', prompt: tr('Which of these countries has a land border with {country}?', { country: name(id) }), country: id, options: shuffle(r, [answer, ...shuffle(r, near).slice(0, 3)]).map((x) => ({ id: x, label: name(x) })), answer, explain: tr('Land neighbours of {country}: {list}.', { country: name(id), list: beside.map(name).join(', ') }), src: 'naturalearth' };
      }
      return null;
    },
  },
  nearest: {
    label: tr('Distance'),
    make(r) {
      for (let tries = 0; tries < 40; tries++) {
        const id = pick(r, pool());
        const q = nearestCapital(r, id);
        if (q) return { type: 'nearest', prompt: tr('Which of these capitals is the closest to {capital}, {country}?', { capital: S(id).capitals[0].name, country: name(id) }), country: id, options: q.options, answer: q.answer, explain: `${q.options.map((o) => [o, q.far[o.id]]).sort((a, b) => a[1] - b[1]).map(([o, d]) => `${o.label}: ${distance(d)}`).join(' · ')}.`, src: 'wikidata' };
      }
      return null;
    },
  },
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
      const kinds = ['driving', 'plug'];
      for (let tries = 0; tries < 60; tries++) {
        const id = pick(r, pool());
        const s = S(id);
        const kind = pick(r, kinds);
        if (kind === 'driving' && s.driving) {
          return { type: 'standard', kind, prompt: tr('On which side of the road do people drive in {country}?', { country: name(id) }), country: id, options: [{ id: 'left', label: tr('Left') }, { id: 'right', label: tr('Right') }], answer: s.driving, explain: tr('Traffic in {country} keeps to the {driving}.', { country: name(id), driving: td(s.driving) }), src: 'wikidata' };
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
        return { type: 'map', prompt: tr('Which country has this shape?'), country: id, options: shuffle(r, [id, ...others]).map((x) => ({ id: x, label: name(x) })), answer: id, explain: tr('This is the outline of {country} ({subregion}).', { country: name(id), subregion: td(DB.byId[id].subregion) }), src: 'naturalearth' };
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
