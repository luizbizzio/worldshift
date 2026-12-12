// "On the map": fill in the whole world or one continent, country by country, against the
// clock. A country is marked; type its name. Any unfilled country can be clicked to answer
// it next. Three misses (or "Show it") reveal the answer.
//   /quiz/map            whole world     /quiz/map?r=Europe   one continent     ?seed=N
import { DB, isSovereign, continents, mapData } from '../data.js';
import { h, clear, flag, icon } from '../ui.js';
import { createMap, mapTip, project } from '../map.js';
import { store } from '../store.js';
import { rng } from '../engine/quiz.js';
import { setQuery } from '../router.js';
import { setTitle } from './common.js';
import { stopwatch, clockText, countryInput } from './quizkit.js';
import { tr, trn, td } from '../i18n.js';
import { imageButton } from '../imageframe.js';
import { mapCanvas } from '../cardexport.js';

const MISSES = 3;
const COLOR = { first: '#3fae74', retry: '#d9a63f', shown: '#c4524e', current: '#4d9bff', open: '#33465f', other: '#1b222c' };
/** Frame of each continent: [west, south, east, north]. Longitudes past 180 reach across the Pacific. */
const FRAMES = { Africa: [-26, -36, 64, 38], Americas: [-128, -56, -34, 66], Asia: [26, -11, 148, 56], Europe: [-24, 35, 46, 68], Oceania: [111, -47, 207, 16] };
const WRAP = { Oceania: 30 };

export function mapQuiz(main, route) {
  setTitle(tr('Quiz: {mode}', { mode: tr('On the map') }));
  let region = FRAMES[route.query.r] ? route.query.r : '';
  let r = rng(Number(route.query.seed) || (Date.now() % 2147483647));
  const md = mapData();

  let queue = [], status = {}, misses = {}, total = 0, over = false, clock = null, map = null;
  const bar = h('div.qzm-bar');
  const feedback = h('div.qzm-feedback', { 'aria-live': 'polite' });
  const meter = h('div.qzm-meter', { 'aria-hidden': 'true' });
  const stats = h('div.qzm-stats');
  const mapBox = h('div.qz-mapbox.qzm-map');
  let field = null;

  const current = () => (over ? null : queue[0]);
  const inPool = (id) => isSovereign(id) && (!region || DB.byId[id].continent === region);
  const count = (k) => Object.values(status).filter((s) => s === k).length;
  const found = () => count('first') + count('retry');

  const frame = () => {
    if (!region) return [0, 0, md.width, md.height];
    const [w, s, e, n] = FRAMES[region];
    const a = project(w, n, md.width, md.height), b = project(e, s, md.width, md.height);
    return [a[0], a[1], b[0], b[1]];
  };
  /** Keeps the marked country on screen without moving a view that already shows it. */
  function show(id) {
    const c = map.centerOf(id);
    if (!c || map.sees(c)) return;
    const f = frame();
    const home = c[0] >= f[0] && c[0] <= f[2] && c[1] >= f[1] && c[1] <= f[3];
    // a country outside the continent's frame (e.g. a far island) gets a frame of its own
    map.zoomTo(home ? f : [c[0] - 320, c[1] - 190, c[0] + 320, c[1] + 190], false, 0.02);
  }

  const fill = (id) => (!inPool(id) ? COLOR.other : id === current() ? COLOR.current : COLOR[status[id]] || COLOR.open);
  const tip = (id) => (status[id] ? mapTip(id, status[id] === 'shown' ? tr('Shown') : status[id] === 'retry' ? tr('Found after a miss') : tr('Found')) : null);
  const paint = () => { map.update({ fill, selected: current(), tip }); map.locate(current()); };

  function drawStats() {
    const done = total - queue.length;
    clear(stats);
    stats.append(h('span', h('b', `${done}`), ` / ${total}`), h('span', h('b', String(found())), ' ', tr('found')), clock.el);
    clear(meter);
    for (const k of ['first', 'retry', 'shown']) meter.appendChild(h(`span.${k}`, { style: { width: `${(100 * count(k)) / total}%` } }));
  }

  function say(ok, ...content) {
    clear(feedback);
    feedback.appendChild(h(`div.qzm-msg${ok ? '.ok' : '.bad'}`, h('span.qzm-msg-ic', { html: icon(ok ? 'check' : 'close') }), ...content));
  }
  const named = (id) => h('span.qzm-country', flag(id, 'md'), h('b', DB.byId[id].name));

  function resolve(id, result) {
    status[id] = result;
    queue = queue.filter((x) => x !== id);
    store.recordQuiz('onmap', result === 'first');
  }

  function guess(g) {
    const id = current();
    if (!id) return;
    field.reset();
    if (g === id) {
      resolve(id, misses[id] ? 'retry' : 'first');
      say(true, h('span', tr('Correct:')), named(id));
    } else {
      misses[id] = (misses[id] || 0) + 1;
      const left = MISSES - misses[id];
      if (left > 0) { say(false, h('span', tr('Not')), named(g), h('span', tr('Try again ({tries} left).', { tries: trn(left, '{n} try', '{n} tries') }))); return; }
      resolve(id, 'shown');
      say(false, h('span', tr('It was')), named(id));
    }
    next();
  }

  function reveal() {
    const id = current();
    if (!id) return;
    field.reset();
    resolve(id, 'shown');
    say(false, h('span', tr('It was')), named(id));
    next();
  }

  function skip() {
    if (queue.length < 2) return;
    queue.push(queue.shift());
    field.reset();
    clear(feedback);
    next();
  }

  /** A click on the map picks which unfilled country to answer now. */
  function choose(id) {
    if (over) return;
    if (queue.includes(id) && id !== current()) {
      queue = [id, ...queue.filter((x) => x !== id)];
      field.reset();
      clear(feedback);
      next();
    }
    field.focus();
  }

  function next() {
    drawStats();
    if (!queue.length) return finish();
    paint();
    show(current());
    field.focus();
  }

  function finish() {
    if (over) return;
    over = true;
    const ms = clock.stop();
    for (const id of queue) status[id] = 'shown';
    queue = [];
    paint();
    drawStats();
    map.zoomTo(frame(), false, 0.02);
    const key = `best:map:${region || 'world'}`;
    const old = store.pref(key);
    const score = found(), first = count('first');
    const better = !old || score > old.score || (score === old.score && ms < old.ms);
    const best = better ? store.pref(key, { score, total, ms: Math.round(ms) }) : old;
    clear(bar);
    bar.appendChild(h('div.qzm-done',
      h('div.qzm-done-time', h('span', tr('Your time')), h('b', clockText(ms, true))),
      h('div.qzm-done-txt',
        h('h2', score === total ? tr('All {total} countries found', { total }) : tr('{score} of {total} found', { score, total })),
        h('p', tr('{first} on the first try. Best for {region}: {score} of {total} in {time}.', { first, region: region || tr('the whole world'), score: best.score, total: best.total, time: clockText(best.ms, true) }))),
      h('div.qzm-done-actions',
        h('button.btn.btn-primary', { type: 'button', onclick: () => { r = rng(Date.now() % 2147483647); start(); } }, tr('Play again')),
        // the map as it ends: what was found at once, after a miss, and what had to be shown
        imageButton(icon('image'), async () => ({
          name: `worldshift-quiz-map${region ? `-${region.toLowerCase()}` : ''}.png`,
          canvas: await mapCanvas({
            title: tr('Quiz: {mode}', { mode: tr('On the map') }),
            subtitle: [region ? td(region) : tr('Whole world'), tr('{score} of {total} found', { score, total }), clockText(ms, true)].join(' · '),
            credit: tr('Questions are made from open data; each one names its source.'), path: `/quiz/map${region ? `?r=${encodeURIComponent(region)}` : ''}`,
            svg: mapBox.querySelector('.map-svg'),
            info: { label: '', scale: null, keys: [['first', tr('First try')], ['retry', tr('After a miss')], ['shown', tr('Shown')]].map(([k, label]) => ({ color: COLOR[k], label, count: String(count(k)) })) },
          }),
        })),
        h('a.btn', { href: '#/quiz' }, tr('Other quizzes')))));
    bar.querySelector('.btn')?.focus({ preventScroll: true });
  }

  function start() {
    const ids = DB.entities.map((e) => e.id).filter(inPool);
    queue = [];
    while (ids.length) queue.push(ids.splice(Math.floor(r() * ids.length), 1)[0]);
    total = queue.length;
    status = {}; misses = {}; over = false;
    clock?.destroy();
    clock = stopwatch();
    field = countryInput({ onGuess: guess, target: current, flags: true });
    clear(bar); clear(feedback);
    bar.append(h('h2.qzm-q', tr('Which country is marked?')), field.el,
      h('div.qzm-actions',
        h('button.btn.btn-sm', { type: 'button', onclick: skip, title: tr('Come back to it later') }, tr('Skip')),
        h('button.btn.btn-sm', { type: 'button', onclick: reveal }, tr('Show it')),
        h('button.btn.btn-sm', { type: 'button', onclick: finish, title: tr('Stop and show every answer') }, tr('Give up'))),
      stats);
    drawStats();
    clear(mapBox);
    map = createMap(mapBox, { fill: () => COLOR.open, onSelect: choose, wrap: WRAP[region], marker: 14 });
    paint();
    map.zoomTo(frame(), true, 0.02);
    show(current());
    setTimeout(() => field.focus(), 30);
  }

  const regionSel = h('select.select', { 'aria-label': tr('Region'), onchange: (e) => { region = e.target.value; setQuery({ r: region }); start(); } },
    h('option', { value: '' }, tr('Whole world')), continents().filter((c) => FRAMES[c]).map((c) => h('option', { value: c, selected: c === region }, td(c))));
  const key = (cls, text) => h('span', h(`i.${cls}`), text);
  main.appendChild(h('div.page.page-wide.qz.qzm',
    h('div.qz-top', h('p.crumbs', h('a', { href: '#/quiz' }, tr('Quiz')), ' / ', tr('On the map')),
      h('div.qz-top-actions', regionSel, h('button.btn.btn-sm', { type: 'button', onclick: () => { r = rng(Date.now() % 2147483647); start(); } }, h('span', { html: icon('reset') }), tr('Restart')))),
    h('div.qzm-card', bar, meter,
      // the last answer and the colour key float over the map, so the map gets the height
      h('div.qzm-view', mapBox, feedback,
        h('p.qzm-legend', key('current', tr('Marked now')), key('first', tr('First try')), key('retry', tr('After a miss')), key('shown', tr('Shown'))),
        h('p.qzm-hint', tr('Click any empty country to answer it next. Scroll or pinch to zoom.'))))));
  start();
  return () => clock?.destroy();
}
