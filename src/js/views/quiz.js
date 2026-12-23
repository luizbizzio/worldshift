// Quiz: a daily round (the same ten questions for everyone on a given day) and an unlimited
// mode with a streak. Questions come from validated data and always show their source.
//   /quiz            choose a mode        /quiz/daily      today's ten questions
//   /quiz/unlimited  endless questions    ?seed=N          reproducible questions (tests)
//   /quiz/country    the country of the day (quizcountry.js)
//   /quiz/flags, /quiz/shapes: type the country's name (rounds of 20)
//   /quiz/map: fill in the whole map or a continent (quizmap.js)
// Every quiz runs a stopwatch.
import { DB, isSovereign, continents } from '../data.js';
import { h, clear, flag, icon, toast } from '../ui.js';
import { store } from '../store.js';
import { number, dateLang } from '../format.js';
import { QUESTION_TYPES, makeQuestion, rng } from '../engine/quiz.js';
import { socket } from '../illustrations.js';
import { outlineOf, shapeSVG } from '../geo.js';
import { setQuery } from '../router.js';
import { setTitle, sectionHead } from './common.js';
import { imageButton } from '../imageframe.js';
import { resultCanvas } from '../cardexport.js';
import { stopwatch, clockText, countryInput, loadPlaces, placePhoto, openCredit } from './quizkit.js';
import { countryQuiz, playOf, countryStats } from './quizcountry.js';
import { GUESSES } from '../engine/countrygame.js';
import { mapQuiz } from './quizmap.js';
import { tr, trc, td } from '../i18n.js';

const DAILY_N = 10;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const seedOf = (s) => { let x = 2166136261; for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return x >>> 0; };
const hasShape = (id) => { const o = outlineOf(id); return !!o && o.d.length > 120; };
const KIND_ICON = { driving: 'car', plug: 'plug' };
const TYPE_ICON = { photo: 'image', capital: 'culture', border: 'swap', nearest: 'pin', flag: 'flagq', higher: 'compare', standard: 'plug', clues: 'search', most: 'rankings', map: 'map' };

export function render(main, route) {
  const mode = route.args[0] === 'daily' ? 'daily' : route.args[0] === 'unlimited' || route.query.seed ? 'unlimited' : null;
  if (route.args[0] === 'country') return countryQuiz(main, route, today());
  if (route.args[0] === 'map') return mapQuiz(main, route);
  if (TYPING[route.args[0]]) return typing(main, route.args[0], route);
  if (mode) {
    // some questions are made of files of their own, asked for before the first one
    let end = null, left = false;
    loadPlaces().then(() => { if (!left) end = mode === 'daily' ? daily(main) : unlimited(main, route); });
    return () => { left = true; end?.(); };
  }
  return landing(main);
}

function dailyDots(results, n = DAILY_N) {
  return h('div.qz-dots', { 'aria-hidden': 'true' }, Array.from({ length: n }, (_, i) => h(`span${results[i] === true ? '.ok' : results[i] === false ? '.bad' : ''}`)));
}

function landing(main) {
  setTitle(tr('Quiz'));
  const d = today();
  const res = store.daily(d);
  const q = store.quiz;
  const hist = Object.values(store.dailyHistory);
  main.appendChild(h('div.page.qz-landing',
    sectionHead('quiz', tr('Quiz'), tr('A country to find every day, photos, flags, shapes, capitals and real data.')),
    h('div.qz-modes',
      countryCard(d),
      h('a.qz-mode', { href: '#/quiz/daily' },
        h('span.qz-mode-ic', { html: icon('calendar') }),
        h('h2', tr('Daily')),
        h('p', tr('{DAILY_N} questions, the same for everyone today.', { DAILY_N })),
        res ? dailyDots(res) : null,
        res && res.length >= DAILY_N && store.dailyTime(d) != null ? h('span.qz-mode-meta', tr('Time: {time}', { time: clockText(store.dailyTime(d), true) })) : null,
        h('span.qz-mode-meta', res ? (res.length >= DAILY_N ? tr('Done: {done}/{DAILY_N}', { done: res.filter(Boolean).length, DAILY_N }) : tr('In progress: {res}/{DAILY_N}', { res: res.length, DAILY_N })) : new Date().toLocaleDateString(dateLang(), { weekday: 'long', day: 'numeric', month: 'long' })),
        h('span.btn.btn-primary', res && res.length >= DAILY_N ? tr('See today’s result') : res ? tr('Continue') : tr('Play today'))),
      h('a.qz-mode', { href: '#/quiz/unlimited' },
        h('span.qz-mode-ic', { html: icon('reset') }),
        h('h2', tr('Unlimited')),
        h('p', tr('Endless questions. Choose the topics, build a streak.')),
        h('div.qz-mini-stats', h('div', h('b', number(q.answered)), h('span', tr('answered'))), h('div', h('b', q.answered ? `${number((100 * q.correct) / q.answered, 0)}%` : '·'), h('span', tr('correct'))), h('div', h('b', number(q.best)), h('span', tr('best streak')))),
        h('span.btn', trc('game', 'Play')))),
    h('h2.qz-sub', tr('Name it')),
    h('div.qz-modes.qz-modes-3', Object.entries(NAMED).map(([k, m]) => {
      const best = store.pref(`best:${k}:world`);
      return h('a.qz-mode.qz-mode-sm', { href: `#/quiz/${k}` },
        h('span.qz-mode-ic', { html: icon(m.icon) }), h('h2', m.title), h('p', m.desc),
        best ? h('span.qz-mode-meta', tr('Best: {score}/{total} in {time}', { score: best.score, total: best.total, time: clockText(best.ms, true) })) : null);
    })),
    hist.length ? h('p.small.muted.qz-hist', tr('Daily rounds played: {n}. Results are kept only in this browser.', { n: hist.filter((r) => r.length >= DAILY_N).length })) : null));
}

/** The country of the day, first on the page. */
function countryCard(d) {
  const p = playOf(d), s = countryStats();
  const over = p && s.last === d;
  return h('a.qz-mode.qz-mode-daily', { href: '#/quiz/country' },
    h('span.qz-mode-ic', { html: icon('shape') }),
    h('h2', tr('Country of the day')),
    h('p', tr('Find it by its shape in {n} guesses: each one says how far you are and in which direction. Then the questions about it.', { n: String(GUESSES) })),
    h('div.qz-mini-stats', h('div', h('b', number(s.played)), h('span', trc('quiz', 'played'))), h('div', h('b', number(s.streak)), h('span', tr('days in a row')))),
    h('span.btn.btn-primary', over ? tr('See today’s result') : p?.guesses.length ? tr('Continue') : tr('Play today')));
}

/** Renders one question into `stage`; calls onAnswer(ok) and offers `nextLabel`. */
function questionCard(stage, q, { onAnswer, onNext, nextLabel, head }) {
  clear(stage);
  const visual = h('div.qz-visual');
  if (q.photo) visual.append(h('figure.qz-photo-box', placePhoto(q.photo), h('figcaption', tr('Photo: '), openCredit(q.photo))));
  else if (q.flag) visual.appendChild(h('div.qz-flag', flag(q.flag, 'lg')));
  else if (q.type === 'map') visual.appendChild(h('div.qz-shape', { html: shapeSVG(q.country, { cls: 'qz-shape-svg', pad: 30 }) }));
  else if (q.clues) visual.appendChild(h('ul.qz-clues', q.clues.map((c) => h('li', c))));
  else if (q.showSockets) visual.appendChild(h('div.qz-big-ic', { html: icon('plug') }));
  else if (q.type === 'higher' || q.type === 'most') visual.appendChild(h('div.qz-ind', h('span.qz-ind-ic', { html: icon(DB.ind[q.ind]?.cat || 'rankings') }), h('b', DB.ind[q.ind]?.label), h('span', q.type === 'most' ? tr('Which country has the highest value?') : tr('Which is higher?'))));
  else visual.appendChild(h('div.qz-big-ic', { html: icon(KIND_ICON[q.kind] || TYPE_ICON[q.type] || 'quiz') }));

  const opts = h(`div.qz-opts${q.options.length === 2 ? '.two' : ''}`);
  const explain = h('div.quiz-explain', { 'aria-live': 'polite' });
  q.options.forEach((o, i) => {
    const isCountry = q.type !== 'flag' && !!DB.byId[o.id];
    const btn = h(`button.quiz-opt${isCountry ? '.qz-has-flag' : ''}`, { type: 'button', onclick: () => answer(o.id, btn) },
      h('kbd', String(i + 1)),
      isCountry ? flag(o.id, 'md') : null,
      q.showSockets ? h('span', { html: socket(o.id) }) : null,
      h('span', o.label));
    opts.appendChild(btn);
  });
  const card = h('div.qz-card',
    head,
    h('div.qz-body', visual,
      h('div.qz-side',
        h('p.qz-type', { html: `${icon(TYPE_ICON[q.type] || 'quiz')}<span>${QUESTION_TYPES[q.type].label}</span>` }),
        h('h2.qz-q', q.prompt),
        opts)));
  // the answer goes under the card, so the card keeps its size
  stage.append(card, explain);
  const keys = (e) => {
    const n = Number(e.key);
    if (n >= 1 && n <= q.options.length && !opts.querySelector('button').disabled) { e.preventDefault(); opts.children[n - 1].click(); }
  };
  document.addEventListener('keydown', keys);
  stage._off?.(); stage._off = () => document.removeEventListener('keydown', keys);

  function answer(id, btn) {
    const ok = id === q.answer;
    for (const b of opts.querySelectorAll('button')) {
      b.disabled = true;
      const oid = q.options[[...opts.children].indexOf(b)].id;
      if (oid === q.answer) b.classList.add('right');
      else if (b === btn) b.classList.add('wrong');
    }
    explain.appendChild(h(`div.callout${ok ? '' : '.callout-warn'}`, { html: icon(ok ? 'check' : 'close') }, h('div', h('b', ok ? tr('Correct. ') : tr('Not quite. ')), q.explain, h('div.tiny.muted', { style: { marginTop: '4px' } }, tr('Source: '), h('a', { href: `#/sources?s=${q.src}` }, td(DB.sources[q.src]?.name || q.src)), q.photo ? [' · ', tr('Photo: '), h('a', { href: q.photo[4], target: '_blank', rel: 'noopener noreferrer' }, `${q.photo[1]}, Wikimedia Commons`), ` (${td(q.photo[2])})`] : null)))); // i18n-ignore: proper name
    onAnswer(ok);
    const nextBtn = h('button.btn.btn-primary', { type: 'button', onclick: () => { stage._off?.(); onNext(); } }, nextLabel(), h('span', { html: icon('right') }));
    explain.appendChild(h('div.qz-next', nextBtn, h('span.tiny.muted', tr('or press Enter'))));
    nextBtn.focus({ preventScroll: true });
    explain.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

function daily(main) {
  const d = today();
  setTitle(tr('Daily quiz, {a}', { a: d }));
  const r = rng(seedOf('worldshift-daily-' + d));
  const types = Object.keys(QUESTION_TYPES);
  const questions = [];
  for (let i = 0; i < DAILY_N; i++) questions.push(makeQuestion(r, [types[i % types.length]], hasShape) || makeQuestion(r, types, hasShape));
  let results = store.daily(d) || [];
  const stage = h('div.qz-stage');
  const done = () => results.length >= DAILY_N;
  const clock = stopwatch(store.dailyTime(d) || 0);
  const keepTime = () => { if (!done()) store.dailyTime(d, clock.ms()); };
  const head = () => h('div.qz-progress', h('span.qz-progress-t', h('b', tr('Daily {a}', { a: d })), tr(' · question {DAILY_N} of {DAILY_N2}', { DAILY_N: Math.min(results.length + 1, DAILY_N), DAILY_N2: DAILY_N })), dailyDots(results), clock.el);

  const show = () => {
    if (results.length >= DAILY_N) return finish();
    const q = questions[results.length];
    questionCard(stage, q, {
      head: head(),
      onAnswer: (ok) => {
        store.recordQuiz(q.type, ok); results = [...results, ok]; store.daily(d, results);
        store.dailyTime(d, done() ? clock.stop() : clock.ms());
        stage.querySelector('.qz-dots')?.replaceWith(dailyDots(results));
      },
      onNext: show,
      nextLabel: () => (results.length >= DAILY_N ? tr('See result') : tr('Next question')),
    });
  };
  const finish = () => {
    stage._off?.();
    clear(stage);
    const score = results.filter(Boolean).length;
    const ms = store.dailyTime(d);
    clock.destroy();
    const share = `WorldShift daily ${d}: ${score}/${DAILY_N}${ms != null ? ` in ${clockText(ms, true)}` : ''}\n${results.map((x) => (x ? '🟦' : '⬛')).join('')}\nworldshift.org/quiz/daily`; // i18n-ignore
    const wait = new Date(new Date().setHours(24, 0, 0, 0)) - new Date();
    const verdict = score === DAILY_N ? tr('A perfect round.') : score >= 7 ? tr('Very good.') : score >= 4 ? tr('Not bad.') : tr('Tomorrow is another round.');
    stage.appendChild(h('div.qz-card.qz-result',
      h('span.qz-result-ic', { html: icon(score >= 7 ? 'star' : 'quiz') }),
      h('h2', tr('{score} of {total}', { score, total: DAILY_N })),
      ms != null ? timeLine(ms) : null,
      h('p.muted', verdict),
      dailyDots(results),
      h('div.row.row-wrap.qz-result-actions',
        h('button.btn.btn-primary', { type: 'button', onclick: () => navigator.clipboard?.writeText(share).then(() => toast(tr('Result copied')), () => toast(tr('Could not copy'))) }, h('span', { html: icon('share') }), tr('Copy result')),
        imageButton(icon('image'), async () => ({ name: `worldshift-quiz-${d}.png`, canvas: resultCanvas({ title: tr('Daily quiz'), subtitle: d, score, total: DAILY_N, results, time: ms != null ? clockText(ms, true) : '', line: verdict, path: '/quiz/daily' }) })),
        h('a.btn', { href: '#/quiz/unlimited' }, tr('Keep playing (unlimited)'))),
      h('p.small.muted', tr('Next daily quiz in {wait} h {wait2} min.', { wait: Math.floor(wait / 3600000), wait2: Math.floor((wait % 3600000) / 60000) }))));
  };

  main.appendChild(h('div.page.page-wide.qz',
    h('p.crumbs', h('a', { href: '#/quiz' }, tr('Quiz')), ' / ', tr('Daily')),
    stage));
  show();
  addEventListener('pagehide', keepTime);
  return () => { keepTime(); removeEventListener('pagehide', keepTime); clock.destroy(); stage._off?.(); };
}

const timeLine = (ms) => h('p.qz-time', h('span', { html: icon('clock') }), h('span', tr('Your time')), h('b', clockText(ms, true)));

function unlimited(main, route) {
  setTitle(tr('Quiz'));
  const types = Object.keys(QUESTION_TYPES);
  let active = (route.query.t ? route.query.t.split(',') : types).filter((t) => QUESTION_TYPES[t]);
  if (!active.length) active = types;
  const r = rng(Number(route.query.seed) || (Date.now() % 2147483647));
  const stage = h('div.qz-stage');
  const clock = stopwatch();
  const stats = () => {
    const q = store.quiz;
    return h('div.qz-progress', h('span.qz-progress-t', h('b', tr('Unlimited')), q.answered ? tr(' · {answered} answered · {answered2}% correct', { answered: number(q.answered), answered2: number((100 * q.correct) / q.answered, 0) }) : ''),
      h('span.qz-streak', { title: tr('Current streak (best)') }, h('span', { html: icon('star') }), `${number(q.streak)}`, h('span.muted', tr(' best {best}', { best: number(q.best) }))),
      clock.el);
  };
  const next = () => {
    const q = makeQuestion(r, active, hasShape);
    if (!q) { clear(stage); stage.appendChild(h('div.empty', tr('Could not generate a question for this selection.'))); return; }
    questionCard(stage, q, {
      head: stats(),
      onAnswer: (ok) => { store.recordQuiz(q.type, ok); stage.querySelector('.qz-progress')?.replaceWith(stats()); },
      onNext: next,
      nextLabel: () => tr('Next question'),
    });
  };
  const typeBoxes = h('div.quiz-types', types.map((t) => h('label.check', h('input', { type: 'checkbox', checked: active.includes(t) || undefined, onchange: (e) => {
    active = e.target.checked ? [...new Set([...active, t])] : active.filter((x) => x !== t);
    if (!active.length) { active = [t]; e.target.checked = true; }
    setQuery({ t: active.length === types.length ? '' : active.join(',') });
    next();
  } }), h('span', { html: icon(TYPE_ICON[t] || 'quiz') }), QUESTION_TYPES[t].label)));
  main.appendChild(h('div.page.page-wide.qz',
    h('div.qz-top', h('p.crumbs', h('a', { href: '#/quiz' }, tr('Quiz')), ' / ', tr('Unlimited')),
      h('div.qz-top-actions',
        h('details.qz-settings', h('summary.btn.btn-sm', h('span', { html: icon('more') }), tr('Topics')), typeBoxes),
        h('button.btn.btn-sm', { type: 'button', onclick: () => { store.resetQuiz(); clock.reset(); stage.querySelector('.qz-progress')?.replaceWith(stats()); } }, h('span', { html: icon('reset') }), tr('Reset score')))),
    stage));
  next();
  return () => { clock.destroy(); stage._off?.(); };
}

// Enter moves on after an answer
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !document.querySelector('.qz-next')) return;
  const t = document.activeElement;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
  if (t?.closest?.('.qz-next')) return; // the focused button handles it
  e.preventDefault();
  document.querySelector('.qz-next .btn')?.click();
});

// ── Name it: see a flag or a shape, type the country's name ──────────────────────────────
const ROUND = 20;
const TYPING = {
  flags: { title: tr('Flags'), icon: 'flagq', desc: tr('See a flag, type the country.'), prompt: tr('Which country has this flag?') },
  shapes: { title: tr('Shapes'), icon: 'shape', desc: tr('See an outline, type the country.'), prompt: tr('Which country has this shape?') },
};
const NAMED = { ...TYPING, map: { title: tr('On the map'), icon: 'map', desc: tr('Fill in the whole world or a continent, against the clock.') } };

function typing(main, kind, route) {
  const M = TYPING[kind];
  setTitle(tr('Quiz: {mode}', { mode: M.title }));
  let region = route.query.r || '';
  const pool = () => DB.entities.filter((e) => isSovereign(e.id) && (!region || e.continent === region) && (kind !== 'shapes' || hasShape(e.id))).map((e) => e.id);
  let r = rng(Number(route.query.seed) || (Date.now() % 2147483647));
  let order = [], idx = 0, score = 0, results = [], clock = null;
  const stage = h('div.qz-stage');
  // flags would give the answer away in the flag quiz, so only the shape quiz shows them
  const withFlags = kind !== 'flags';

  const start = () => {
    const ids = pool();
    order = [];
    const left = [...ids];
    while (order.length < Math.min(ROUND, ids.length)) order.push(left.splice(Math.floor(r() * left.length), 1)[0]);
    idx = 0; score = 0; results = [];
    clock?.destroy();
    clock = stopwatch();
    show();
  };

  function show() {
    if (idx >= order.length) return finish();
    clear(stage);
    const id = order[idx];
    const visual = h('div.qz-visual.qz-visual-type', kind === 'flags'
      ? h('div.qz-flag', flag(id, 'lg'))
      : h('div.qz-shape', { html: shapeSVG(id, { cls: 'qz-shape-svg', pad: 30 }) }));
    const feedback = h('div.qz-feedback', { 'aria-live': 'polite' });
    let done = false;
    const field = countryInput({ flags: withFlags, target: () => id, onGuess: (g) => reveal(g === id, g) });
    const country = (c) => h('span.qzm-country', withFlags ? flag(c, 'md') : null, c === id ? h('a', { href: `#/explore/${c}` }, DB.byId[c].name) : h('b', DB.byId[c].name));
    const answer = (label, c, cls = '') => h(`div.qz-ans${cls}`, h('span.qz-ans-l', label), country(c));
    const reveal = (ok, guess) => {
      if (done) return;
      done = true;
      field.lock();
      results.push(ok);
      if (ok) score++;
      store.recordQuiz(kind, ok);
      const last = idx + 1 >= order.length;
      if (last) clock.stop();
      clear(feedback);
      feedback.append(h(`div.callout${ok ? '' : '.callout-warn'}`, { html: icon(ok ? 'check' : 'close') },
        h('div.qz-answer', ok ? answer(tr('Correct'), id) : [guess ? answer(tr('Your answer'), guess, '.miss') : null, answer(guess ? tr('Correct answer') : tr('The answer was'), id)])),
        h('div.qz-next', h('button.btn.btn-primary', { type: 'button', onclick: () => { idx++; show(); } }, last ? tr('See result') : tr('Next'), h('span', { html: icon('right') })), h('span.tiny.muted', tr('or press Enter'))));
      progress.replaceWith(progress = head());
      feedback.querySelector('.btn')?.focus({ preventScroll: true });
      feedback.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    const head = () => h('div.qz-progress', h('span.qz-progress-t', h('b', M.title), tr(' · {n} of {total}', { n: Math.min(idx + 1, order.length), total: order.length })), h('span', tr('{n} correct', { n: String(score) })), dailyDots(results, order.length), clock.el);
    let progress = head();
    stage.append(h('div.qz-card', progress,
      h('div.qz-body', visual,
        h('div.qz-side',
          h('p.qz-type', { html: `${icon(M.icon)}<span>${M.title}</span>` }),
          h('h2.qz-q', M.prompt),
          field.el,
          h('div.qz-type-actions', h('button.btn.btn-sm', { type: 'button', onclick: () => reveal(false) }, tr('Skip')))))),
      feedback);
    setTimeout(() => field.focus(), 30);
  }

  function finish() {
    clear(stage);
    const ms = clock.stop();
    const key = `best:${kind}:${region || 'world'}`;
    const old = store.pref(key);
    const better = !old || score > old.score || (score === old.score && ms < old.ms);
    const best = better ? store.pref(key, { score, total: order.length, ms: Math.round(ms) }) : old;
    stage.appendChild(h('div.qz-card.qz-result',
      h('span.qz-result-ic', { html: icon(score >= order.length * 0.7 ? 'star' : M.icon) }),
      h('h2', tr('{score} of {total}', { score, total: order.length })),
      timeLine(ms),
      h('p.muted', tr('Best: {score} of {total} in {time}', { score: best.score, total: best.total, time: clockText(best.ms, true) })),
      dailyDots(results, order.length),
      h('div.row.row-wrap.qz-result-actions', h('button.btn.btn-primary', { type: 'button', onclick: () => { r = rng(Date.now() % 2147483647); start(); } }, tr('Play again')),
        imageButton(icon('image'), async () => ({ name: `worldshift-quiz-${kind}.png`, canvas: resultCanvas({ title: M.title, subtitle: region ? td(region) : tr('Whole world'), score, total: order.length, results, time: clockText(ms, true), line: tr('Best: {score} of {total} in {time}', { score: best.score, total: best.total, time: clockText(best.ms, true) }), path: `/quiz/${kind}${region ? `?r=${encodeURIComponent(region)}` : ''}` }) })),
        h('a.btn', { href: '#/quiz' }, tr('Other quizzes')))));
  }

  const regionSel = h('select.select', { 'aria-label': tr('Region'), onchange: (e) => { region = e.target.value; setQuery({ r: region }); start(); } },
    h('option', { value: '' }, tr('Whole world')), continents().map((c) => h('option', { value: c, selected: c === region }, td(c))));
  main.appendChild(h('div.page.page-wide.qz',
    h('div.qz-top', h('p.crumbs', h('a', { href: '#/quiz' }, tr('Quiz')), ` / ${M.title}`), h('div.qz-top-actions', regionSel)),
    stage));
  start();
  return () => clock?.destroy();
}
