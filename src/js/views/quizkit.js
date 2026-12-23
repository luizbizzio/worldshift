// Pieces shared by the quizzes: the places they ask about, the stopwatch and the "type a country" box.
import { DB, normalize, isSovereign } from '../data.js';
import { h, clear, flag, icon } from '../ui.js';
import { tr, td } from '../i18n.js';
import { loadPoints, assetURL } from '../maplayers.js';
import { cityNames } from '../moving/tale.js';
import { setPlaces } from '../engine/quiz.js';

let places = null;
/** The World Heritage sites and the names of cities that some questions are made of; without them the quiz asks the others. */
export function loadPlaces() {
  return (places ||= Promise.all([loadPoints('heritage').catch(() => { places = null; return []; }), cityNames()]).then(([sites, names]) => setPlaces(sites, names)));
}
/** A photograph of a place, named only by its file: the text for screen readers must not give the answer. */
export const placePhoto = (photo) => h('img.qz-photo', { src: assetURL(`photos/${photo[0]}.webp`), alt: tr('Photo'), decoding: 'async' });
/** Who took it and the licence, while the question is open: "CC BY-SA 3.0 ro" would say Romania, so the country of the licence waits, with the link, for the answer. */
export const openCredit = (photo) => `${photo[1]}, ${td(photo[2]).replace(/(\d) [a-z]{2}$/i, '$1')}`;

/** 83400 → "1:23" (or "1:23.4" with tenths); hours appear only when needed. */
export function clockText(ms, tenths = false) {
  const t = Math.floor(Math.max(0, ms) / 100);
  const s = Math.floor(t / 10);
  const two = (n) => String(n).padStart(2, '0');
  const text = s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
  return tenths ? `${text}.${t % 10}` : text;
}

/** A running stopwatch: `el` shows the time; stop() freezes it and returns the milliseconds. */
export function stopwatch(offset = 0) {
  const value = h('b', clockText(offset));
  const el = h('span.qz-clock', { role: 'timer', 'aria-label': tr('Time'), title: tr('Time') }, h('span', { html: icon('clock') }), value);
  let from = performance.now() - offset, end = null, tick = 0;
  const ms = () => (end ?? performance.now()) - from;
  const paint = () => { value.textContent = clockText(ms()); };
  const halt = () => { clearInterval(tick); tick = 0; };
  const run = () => { halt(); tick = setInterval(paint, 200); };
  run();
  return {
    el,
    ms,
    stop() { if (end === null) end = performance.now(); halt(); value.textContent = clockText(ms(), true); return ms(); },
    reset() { from = performance.now(); end = null; paint(); run(); },
    /** Stops updating without freezing the text (the page is being left). */
    destroy: halt,
  };
}

/** Names a player may type for a country: its name and aliases, normalised. */
export function answersFor(id) {
  const e = DB.byId[id];
  return new Set([normalize(e.name), ...(e.aliases || []).map(normalize), normalize(e.name.replace(/^the\s+/i, ''))]);
}

/**
 * Text box with suggestions. onGuess(id) receives the chosen country.
 * target(): the country being asked (wins when a typed name fits several).
 * flags: show flags in the suggestions (never in the flag quiz).
 */
export function countryInput({ onGuess, target, flags = false }) {
  const input = h('input.input.qz-type-in', { type: 'text', placeholder: tr('Type the country name'), autocomplete: 'off', spellcheck: 'false', 'aria-label': tr('Country name'), 'aria-autocomplete': 'list' });
  const list = h('ul.qz-sugg', { role: 'listbox' });
  const el = h('div.qz-type-wrap', input, list);
  let items = [], active = 0;
  const countries = () => DB.entities.filter((e) => isSovereign(e.id));
  const mark = () => [...list.children].forEach((li, i) => li.classList.toggle('on', i === active));
  const empty = () => { items = []; active = 0; clear(list); };
  const pick = (id) => { empty(); onGuess(id); };
  const suggest = () => {
    empty();
    const n = normalize(input.value.trim());
    if (!n || input.disabled) return;
    const rank = (e) => { const a = [...answersFor(e.id)]; return a.includes(n) ? 0 : normalize(e.name).startsWith(n) ? 1 : a.some((x) => x.startsWith(n) || x.includes(' ' + n)) ? 2 : 3; };
    items = countries().map((e) => [rank(e), e]).filter(([k]) => k < 3).sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, 7).map(([, e]) => e);
    items.forEach((e, i) => list.appendChild(h(`li${i === 0 ? '.on' : ''}`, { role: 'option', onpointerdown: (ev) => { ev.preventDefault(); pick(e.id); } }, flags ? flag(e.id) : null, h('span', e.name))));
  };
  const submit = () => {
    const n = normalize(input.value.trim());
    const t = target?.();
    const exact = t && answersFor(t).has(n) ? t : countries().find((e) => answersFor(e.id).has(n))?.id;
    // the highlighted suggestion wins once the player has moved through the list
    const id = active > 0 ? items[active]?.id : exact || items[0]?.id;
    if (id) return pick(id);
    input.classList.add('shake');
    setTimeout(() => input.classList.remove('shake'), 400);
  };
  input.addEventListener('input', suggest);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); active = Math.min(items.length - 1, active + 1); mark(); }
    else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); active = Math.max(0, active - 1); mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); submit(); }
    else if (e.key === 'Escape') { input.value = ''; empty(); }
  });
  return {
    el,
    input,
    reset() { input.value = ''; empty(); },
    lock() { input.disabled = true; empty(); },
    focus() { input.focus({ preventScroll: true }); },
  };
}
