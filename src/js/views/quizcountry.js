// The country of the day: its outline, six guesses that say how far, in which direction and how near the answer is, and then
// a few questions about it (engine/countrygame.js). The same country for everyone on a day; the play is kept in this browser.
//   /quiz/country          the country of today
//   /quiz/country/random   any country, as many as wanted      ?seed=N   the same one again (tests)
import { DB } from '../data.js';
import { h, clear, flag, icon, toast } from '../ui.js';
import { store } from '../store.js';
import { number, dateLang } from '../format.js';
import { shapeSVG } from '../geo.js';
import { rng, distance } from '../engine/quiz.js';
import { GUESSES, hint, askable, countryOfDay, bonusRounds } from '../engine/countrygame.js';
import { imageButton } from '../imageframe.js';
import { resultCanvas } from '../cardexport.js';
import { setTitle } from './common.js';
import { countryInput, loadPlaces, placePhoto, openCredit } from './quizkit.js';
import { tr, trc, td } from '../i18n.js';

const MISSES = 3;
const ASK = {
  neighbours: { icon: 'swap', label: tr('Land neighbours'), ask: (n) => tr('Which countries share a land border with {name}?', { name: n }) },
  nearest: { icon: 'pin', label: tr('Distance'), ask: (n) => tr('Which of these capitals is the closest to the capital of {name}?', { name: n }) },
  flag: { icon: 'flagq', label: tr('Flags'), ask: (n) => tr('Which is the flag of {name}?', { name: n }) },
  capital: { icon: 'culture', label: tr('Capital'), ask: (n) => tr('What is the capital of {country}?', { country: n }) },
  population: { icon: 'society', label: tr('Population'), ask: (n) => tr('How many people live in {name}?', { name: n }) },
  photo: { icon: 'image', label: tr('Photo'), ask: (n) => tr('Which photo was taken in {name}?', { name: n }) },
};
const ARROWS = ['⬆️', '↗️', '➡️', '↘️', '⬇️', '↙️', '⬅️', '↖️'];

/** What the play of a day left behind: { date, guesses: [ids], bonus: [true, false] }. */
export const playOf = (date) => { const p = store.pref('country'); return p?.date === date ? p : null; };
export const countryStats = () => store.pref('countryStats') || { played: 0, won: 0, streak: 0, best: 0, last: null };

export function countryQuiz(main, route, date) {
  const random = route.args[1] === 'random';
  setTitle(random ? tr('Guess the country') : tr('Country of the day'));
  const seeds = rng(Number(route.query.seed) || (Date.now() % 2147483647));
  const stage = h('div.qz-stage');
  let id, seed, play, rounds, left = false;

  const begin = () => {
    if (random) {
      seed = Math.floor(seeds() * 2147483647);
      const ids = askable();
      id = ids[Math.floor(rng(seed)() * ids.length)];
      play = { guesses: [], bonus: [] };
    } else {
      id = countryOfDay(date);
      seed = Number(date.replaceAll('-', ''));
      play = playOf(date) || { date, guesses: [], bonus: [] };
    }
    rounds = bonusRounds(id, seed);
    show();
  };
  const save = () => { if (!random) store.pref('country', play); };
  const won = () => play.guesses.includes(id);
  const over = () => won() || play.guesses.length >= GUESSES;
  const name = () => DB.byId[id].name;

  const head = () => h('div.qz-progress',
    h('span.qz-progress-t', h('b', random ? tr('Guess the country') : tr('Country of the day')), random ? null : ` · ${new Date(`${date}T12:00:00`).toLocaleDateString(dateLang(), { day: 'numeric', month: 'long' })}`),
    h('ol.qc-steps', [{ icon: 'shape', label: tr('Country') }, ...rounds.map((q) => ASK[q.kind])].map((s, i) => {
      const done = i === 0 ? (over() ? won() : null) : play.bonus[i - 1] ?? null;
      const now = i === (over() ? play.bonus.length + 1 : 0);
      return h(`li${done === true ? '.ok' : done === false ? '.bad' : now ? '.now' : ''}`, { title: s.label, 'aria-label': s.label, html: icon(done === true ? 'check' : done === false ? 'close' : s.icon) });
    })));
  const outline = () => h('div.qz-visual.qc-visual',
    h('div.qz-shape', { html: shapeSVG(id, { cls: 'qz-shape-svg', pad: 30 }) }),
    over() ? h('p.qc-name', rounds.findIndex((q) => q.kind === 'flag') < play.bonus.length ? flag(id, 'md') : null, h('b', name())) : null);

  function frame(side) {
    clear(stage);
    stage.appendChild(h('div.qz-card', head(), h('div.qz-body.qc-body', outline(), h('div.qz-side', side))));
  }
  const nextRow = (label, go) => {
    const button = h('button.btn.btn-primary', { type: 'button', onclick: go }, label, h('span', { html: icon('right') }));
    return h('div.qz-next.qc-next', button, h('span.tiny.muted', tr('or press Enter')));
  };
  const focusNext = (row) => { row.querySelector('.btn').focus({ preventScroll: true }); row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };

  const guessRow = (g) => {
    if (!g) return h('li.qc-guess.empty', { 'aria-hidden': 'true' });
    const x = hint(g, id), right = g === id;
    return h(`li.qc-guess${right ? '.right' : ''}`, { style: { '--near': `${x.near}%` } },
      h('span.qc-who', flag(g), h('span', DB.byId[g].name)),
      h('span.qc-km', right ? '' : distance(x.km)),
      h('span.qc-arrow', right ? { html: icon('check') } : { html: icon('compassarrow'), style: { transform: `rotate(${Math.round(x.turn)}deg)` } }),
      h('b.qc-near', `${number(x.near)}%`));
  };

  function show() {
    if (!over()) return guessing();
    if (play.bonus.length < rounds.length) return play.bonus.length || play.asked ? bonus() : revealed();
    return finish();
  }

  function guessing(note = '') {
    const list = h('ol.qc-guesses', { 'aria-live': 'polite' }, Array.from({ length: GUESSES }, (_, i) => guessRow(play.guesses[i])));
    const said = h('p.small.muted.qc-note', note || tr('Guesses left: {n}', { n: String(GUESSES - play.guesses.length) }));
    const field = countryInput({ flags: true, onGuess: (g) => {
      if (play.guesses.includes(g)) { field.reset(); said.textContent = tr('You already tried {name}.', { name: DB.byId[g].name }); return; }
      play.guesses.push(g);
      save();
      if (!over()) return guessing();
      store.recordQuiz('country', won());
      if (!random) {
        const s = countryStats();
        const yesterday = new Date(Date.parse(`${date}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
        const streak = won() ? (s.last === yesterday ? s.streak : 0) + 1 : 0;
        store.pref('countryStats', { played: s.played + 1, won: s.won + (won() ? 1 : 0), streak, best: Math.max(s.best, streak), last: date });
      }
      show();
    } });
    frame([
      h('h2.qz-q', tr('Which country has this shape?')),
      field.el, said, list,
      h('p.tiny.muted.qc-help', tr('Each guess says how far the middle of the country is, in which direction, and how near you are.')),
    ]);
    setTimeout(() => { if (!left) field.focus(); }, 30);
  }

  function revealed() {
    const go = nextRow(tr('Questions about it'), () => { play.asked = true; save(); bonus(); });
    frame([
      h('h2.qz-q', won() ? tr('Found! Guesses used: {n}', { n: String(play.guesses.length) }) : tr('It was {name}', { name: name() })),
      h('ol.qc-guesses', play.guesses.map(guessRow)),
      go,
    ]);
    focusNext(go);
  }

  function bonus() {
    const q = rounds[play.bonus.length], A = ASK[q.kind];
    const side = h('div.qc-round');
    const done = (ok) => {
      play.bonus.push(ok);
      save();
      stage.querySelector('.qz-progress').replaceWith(head());
      if (q.kind === 'flag') stage.querySelector('.qc-visual').replaceWith(outline());
      const row = nextRow(play.bonus.length < rounds.length ? tr('Next question') : tr('See result'), show);
      side.appendChild(row);
      focusNext(row);
    };
    frame([h('p.qz-type', { html: `${icon(A.icon)}<span>${A.label}</span>` }), h('h2.qz-q', A.ask(name())), side]);
    if (q.kind === 'neighbours') neighbours(side, q, done); else choices(side, q, done);
  }

  function choices(side, q, done) {
    const pictures = q.kind === 'flag' || q.kind === 'photo';
    const credit = h('p.tiny.muted.qc-credit', tr('Photo: '), q.kind === 'photo' ? q.options.map((o) => openCredit(o.photo.photo)).join(' · ') : null);
    const opts = h(`div.qz-opts${pictures ? `.qc-pictures.qc-${q.kind}s` : ''}`);
    q.options.forEach((o, i) => {
      const what = q.kind === 'flag' ? flag(o.id, 'lg') : q.kind === 'photo' ? placePhoto(o.photo.photo) : h('span', o.label);
      const button = h(`button.quiz-opt${q.kind === 'nearest' ? '.qz-has-flag' : ''}`, { type: 'button', 'aria-label': pictures ? String(i + 1) : undefined, onclick: () => {
        const ok = o.id === q.answer;
        [...opts.querySelectorAll('button')].forEach((b, k) => {
          b.disabled = true;
          if (q.options[k].id === q.answer) b.classList.add('right'); else if (b === button) b.classList.add('wrong');
          // the pictures say what they are once the answer is given
          const said = q.kind === 'flag' ? DB.byId[q.options[k].id].name : q.kind === 'photo' ? `${td(q.options[k].photo.name)}, ${DB.byId[q.options[k].id].name}` : '';
          if (said) b.append(h('span.qc-cap', said));
        });
        if (q.kind === 'photo') credit.replaceChildren(tr('Photo: '), ...q.options.flatMap((o, k) => [k ? ' · ' : '', h('a', { href: o.photo.photo[4], target: '_blank', rel: 'noopener noreferrer' }, o.photo.photo[1]), ` (${td(o.photo.photo[2])})`]), ', Wikimedia Commons'); // i18n-ignore: proper name
        done(ok);
      } }, pictures ? null : h('kbd', String(i + 1)), q.kind === 'nearest' ? flag(o.id, 'md') : null, what);
      opts.appendChild(button);
    });
    side.appendChild(opts);
    if (q.kind === 'photo') side.appendChild(credit);
  }

  function neighbours(side, q, done) {
    const found = new Set();
    let misses = 0;
    const chips = h('div.qc-chips', { 'aria-live': 'polite' });
    const said = h('p.small.muted.qc-note');
    const chip = (x, cls = '') => h(`span.qc-chip${cls}`, flag(x), DB.byId[x].name);
    const count = (text = '') => { said.textContent = [tr('{n} of {total} found', { n: String(found.size), total: String(q.answers.length) }), tr('Misses left: {n}', { n: String(MISSES - misses) }), text].filter(Boolean).join(' · '); };
    const end = () => {
      field.lock();
      field.el.remove(); actions.remove();
      for (const x of q.answers) if (!found.has(x)) chips.appendChild(chip(x, '.missed'));
      said.textContent = tr('{n} of {total} found', { n: String(found.size), total: String(q.answers.length) });
      done(found.size === q.answers.length);
    };
    const field = countryInput({ flags: true, onGuess: (g) => {
      field.reset();
      if (found.has(g)) return count(tr('{name} is already there', { name: DB.byId[g].name }));
      if (!q.answers.includes(g)) { misses++; if (misses >= MISSES) return end(); return count(tr('{name} does not touch it', { name: DB.byId[g].name })); }
      found.add(g);
      chips.appendChild(chip(g));
      if (found.size === q.answers.length) return end();
      count();
    } });
    const actions = h('div.qz-type-actions', h('button.btn.btn-sm', { type: 'button', onclick: end }, tr('Show it')));
    count();
    side.append(field.el, said, chips, actions);
    setTimeout(() => { if (!left) field.focus(); }, 30);
  }

  function finish() {
    const right = play.bonus.filter(Boolean).length, score = right + (won() ? 1 : 0), total = rounds.length + 1;
    const s = countryStats();
    const line = won() ? tr('Found! Guesses used: {n}', { n: String(play.guesses.length) }) : tr('It was {name}', { name: name() });
    const squares = play.guesses.map((g) => { const x = hint(g, id), full = Math.floor(x.near / 20); return '🟩'.repeat(full) + (full < 5 ? (x.near % 20 >= 10 ? '🟨' : '⬛') + '⬛'.repeat(4 - full) : '') + (g === id ? '🎯' : ARROWS[Math.round(x.turn / 45) % 8]); }).join('\n');
    const share = `WorldShift country of the day ${date}: ${won() ? play.guesses.length : 'X'}/${GUESSES}\n${squares}\n${'⭐'.repeat(right)}${'▪️'.repeat(rounds.length - right)}\nworldshift.org/quiz/country`; // i18n-ignore
    const results = [won(), ...play.bonus];
    clear(stage);
    const again = random ? h('button.btn.btn-primary', { type: 'button', onclick: begin }, tr('Another country')) : h('a.btn', { href: '#/quiz/country/random' }, tr('Another country'));
    stage.appendChild(h('div.qz-card.qz-result', head(),
      h('div.qc-end', h('div.qz-shape', { html: shapeSVG(id, { cls: 'qz-shape-svg', pad: 30 }) }), h('p.qc-name', flag(id, 'md'), h('a', { href: `#/explore/${id}` }, name()))),
      h('h2', tr('{score} of {total}', { score, total })),
      h('p.muted', line),
      random ? null : h('div.qz-mini-stats.qc-stats', [[number(s.played), trc('quiz', 'played')], [s.played ? `${number((100 * s.won) / s.played, 0)}%` : '·', tr('found')], [number(s.streak), tr('days in a row')], [number(s.best), tr('best streak')]].map(([v, t]) => h('div', h('b', v), h('span', t)))),
      h('div.row.row-wrap.qz-result-actions',
        random ? again : h('button.btn.btn-primary', { type: 'button', onclick: () => navigator.clipboard?.writeText(share).then(() => toast(tr('Result copied')), () => toast(tr('Could not copy'))) }, h('span', { html: icon('share') }), tr('Copy result')),
        imageButton(icon('image'), async () => ({ name: `worldshift-country-${random ? id.toLowerCase() : date}.png`, canvas: resultCanvas({ title: random ? tr('Guess the country') : tr('Country of the day'), subtitle: random ? name() : date, score, total, results, line, path: '/quiz/country' }) })),
        random ? h('a.btn', { href: '#/quiz' }, tr('Other quizzes')) : again),
      random ? null : h('p.small.muted', tr('A new country every day at midnight.'))));
  }

  // 1 to 4 choose an answer
  const keys = (e) => {
    const n = Number(e.key);
    if (n >= 1 && document.activeElement?.tagName !== 'INPUT') { const b = stage.querySelectorAll('.quiz-opt')[n - 1]; if (b && !b.disabled) { e.preventDefault(); b.click(); } }
  };
  document.addEventListener('keydown', keys);
  main.appendChild(h('div.page.page-wide.qz.qc', h('p.crumbs', h('a', { href: '#/quiz' }, tr('Quiz')), ' / ', random ? tr('Guess the country') : tr('Country of the day')), stage));
  loadPlaces().then(() => { if (!left) begin(); });
  return () => { left = true; document.removeEventListener('keydown', keys); };
}
