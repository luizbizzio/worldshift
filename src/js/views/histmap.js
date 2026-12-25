// /map/history: the states and civilizations of any year since 3400 BCE, with their borders; and, since
// 10,000 BCE, where people lived and which land was farmed, with the borders over it.
//   ?y=117 (negative years are BCE)   ?s=Roman Empire   ?flags=1   ?show=people, ?show=fields
import { mapData } from '../data.js';
import { h, icon, clear, esc, yearOut, segmented } from '../ui.js';
import { createMap, project, unproject } from '../map.js';
import { setQuery } from '../router.js';
import { loadLayer, assetURL, pictureURL } from '../maplayers.js';
import { preload } from '../preload.js';
import { levelReader } from './countrystats.js';
import { number, compact } from '../format.js';
import { metaLine, descLine } from './layermap.js';
import { jumpSelect } from './livekit.js';
import { stepYears, deepYears, closest, yearText, spanText, flagFor, holds } from '../engine/history.js';
import { tr } from '../i18n.js';

const YEARS = [...deepYears(), ...stepYears(2024)];
const FIRST = YEARS.indexOf(-3400); // where the borders begin
const JUMPS = [-2000, -500, 117, 800, 1279, 1500, 1914, 2024];
const TURNS = [-10000, -5000, -3000, -1000, 0, 1000, 1500, 1800, 1900, 1960, 2023]; // the years of the table of the world
const plain = (v) => number(v, v >= 1 ? 0 : v >= 0.1 ? 1 : 2);
/** What lies under the borders: the picture, what a class of it says, and the marks of its scale. */
const FIELDS = {
  people: { ticks: [0.1, 1, 10, 100, 1000], unit: tr('people per km²'), none: tr('Almost nobody'),
    says: (a, b) => (b ? tr('{a} to {b} people per km²', { a: plain(a), b: plain(b) }) : tr('More than 1,000 people per km²')),
    world: (n, year) => tr('About {n} people in the world in {year}.', { n: compact(n), year }) },
  fields: { ticks: [1, 10, 30, 60], unit: tr('% of the land under crops'), none: tr('Almost no fields'),
    says: (a, b) => tr('{a} to {b}% of the land under crops', { a: plain(a), b: plain(b || 100) }),
    world: (n, year) => tr('About {km2} km² of fields in the world in {year}.', { km2: compact(n), year }) },
};
const colour = (name) => { const n = [...name].reduce((a, c) => (a * 131 + c.charCodeAt(0)) % 3600, 11) / 10; return `hsl(${n} 52% 52%)`; };

export function historyMap(page, route, m) {
  const md = mapData(), W = md.width, H = md.height;
  const asked = Number(route.query.y);
  let under = Object.hasOwn(FIELDS, route.query.show || '') ? route.query.show : '';
  const first = () => (under ? 0 : FIRST);
  const within = asked && asked >= YEARS[first()] && asked <= 2024;
  let index = closest(YEARS, within ? asked : 1500);
  let year = within ? asked : YEARS[index];
  let picked = route.query.s || '';
  let flagsOn = route.query.flags === '1';
  let info = null, shown = [], gone = false, timer = 0, zoom = 1, waiting = 0;
  const eras = new Map();

  const nearestStep = (y) => Math.max(first(), closest(YEARS, y));

  const label = yearOut('.hist-year', '', YEARS.map(yearText));
  const range = h('input.mv-range', { type: 'range', min: String(first()), max: String(YEARS.length - 1), step: '1', value: String(index), 'aria-label': tr('Year'), oninput: () => { stop(); index = Number(range.value); show(YEARS[index]); }, onchange: () => save() });
  const playBtn = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', 'aria-label': tr('Play through the years'), 'aria-pressed': 'false', html: icon('play'), onclick: () => (timer ? (stop(), save()) : play()) });
  const typed = h('input.input.hist-type', { type: 'number', min: String(YEARS[first()]), max: '2024', placeholder: tr('Year'), 'aria-label': tr('Go to a year; negative for BCE'), title: tr('Negative numbers are years BCE'), onchange: () => { const y = Math.round(Number(typed.value)); if (y && y >= YEARS[0] && y <= 2024) { stop(); index = nearestStep(y); show(y); save(); } } });
  const box = h('div.map-wrap.map-layer.map-hist');
  const card = h('aside.mx-card.hist-card', { hidden: true, 'aria-live': 'polite' });
  const showFlags = h('label.check', h('input', { type: 'checkbox', checked: flagsOn || undefined, onchange: (e) => { flagsOn = e.target.checked; setQuery({ flags: flagsOn ? 1 : '' }); schedule(); } }), h('span', tr('Flags on the map')));
  const status = h('p.ml-state', { role: 'status' }, tr('Loading the borders…'));
  const legendEl = h('div.mv-legend.ml-scale', { hidden: true });
  const after = h('div');
  page.append(descLine(m),
    h('div.ml-controls', segmented([['', tr('States')], ['people', tr('People')], ['fields', tr('Farmland')]], under, look, tr('What to show')), typed, showFlags, jumpSelect(tr('Jump to…'), JUMPS.map((y) => [y, yearText(y)]), (y) => { stop(); index = nearestStep(y); show(y); save(); })),
    h('div.ml-timeline', h('div.mv-years.ml-months', playBtn, range, label)),
    box, status, legendEl,
    metaLine(m), after);

  const map = createMap(box, { globe: true, exportable: true, details: false,
    fill: () => (under ? '#1d2531' : '#2b3543'),
    overlay: () => `<image class="hist-field" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>` + '<g class="hist-areas"></g><g class="hist-names"></g>',
    probe: (x, y) => {
      const s = at(x, y);
      if (under) return fieldTip(x, y, s);
      return s ? tip(s) : null;
    },
    onPoint: (x, y) => { const s = at(x, y); pick(s ? s.name : ''); },
    onView: (k) => { zoom = k; schedule(); },
  });
  box.appendChild(card);
  const el = (c) => box.querySelector(c);
  const at = (x, y) => {
    const [lon, lat] = unproject(x, y, W, H);
    let best = null;
    for (const s of shown) if ((!best || s.km2 < best.km2) && holds(s.rings, lon, lat)) best = s;
    return best;
  };
  const flagImg = (file, cls) => (file ? h(`img.${cls}`, { src: assetURL(file), alt: '', loading: 'lazy' }) : null);
  const tip = (s) => h('div', h('div.tt-title', flagImg(s.flag, 'hist-flag'), s.name), h('div.tt-row', h('b', tr('About {km2} km²', { km2: compact(s.km2) }))), h('div.tt-row', tr('Drawn like this from {from} to {to}', { from: yearText(s.from), to: yearText(s.to) })));

  // ── people and fields, under the borders ──
  let world = null, pixels = null, drawnField = '', stopAhead = () => {};
  const kindOf = () => ({ ...world[under], w: world.w, h: world.h });
  /** Another view of the same year; the borders alone begin later than the rest. */
  function look(v) {
    stop();
    under = v;
    setQuery({ show: v });
    range.min = String(first());
    typed.min = String(YEARS[first()]);
    if (index < first()) { index = first(); save(YEARS[index]); year = YEARS[index]; }
    map.update({});
    field();
    show(year);
  }
  /** The picture closest to the year, its legend, and the pictures of the other years ahead of the slider. */
  function field() {
    box.classList.toggle('hist-over', !!under);
    legendEl.hidden = !under;
    const img = el('.hist-field');
    if (!under) { img.removeAttribute('href'); pixels = null; drawnField = ''; stopAhead(); return; }
    if (!world) {
      loadLayer('humanity').then((d) => { if (gone) return; world = d; field(); show(year); }).catch(() => { if (!gone) status.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
      return;
    }
    const at = closest(world.years, year), src = pictureURL(under, String(world.years[at]));
    if (src === drawnField) return;
    if (!drawnField.includes(`/${under}-`)) {
      scale();
      stopAhead();
      stopAhead = preload([...world.years].sort((a, b) => Math.abs(a - year) - Math.abs(b - year)).map((y) => pictureURL(under, String(y))));
    }
    drawnField = src;
    const i = new Image();
    i.onload = () => {
      if (gone || src !== drawnField) return; // the slider has moved on
      img.setAttribute('href', src);
      const c = document.createElement('canvas');
      c.width = world.w; c.height = world.h;
      pixels = c.getContext('2d', { willReadFrequently: true });
      pixels.drawImage(i, 0, 0);
    };
    i.src = src;
  }
  function fieldTip(x, y, s) {
    const land = map.countryAt(x, y);
    if (!pixels || (!s && !land) || x < 0 || y < 0 || x >= W || y >= H) return null;
    const { limits, w, h: tall } = kindOf();
    const i = levelReader(kindOf()).at(pixels.getImageData(Math.floor((x / W) * w), Math.floor((y / H) * tall), 1, 1).data, 0);
    return h('div', s ? h('div.tt-title', flagImg(s.flag, 'hist-flag'), s.name) : null, h('div.tt-row', h('b', i == null ? FIELDS[under].none : FIELDS[under].says(limits[i], limits[i + 1]))));
  }
  function scale() {
    const { limits, colors } = kindOf(), n = limits.length;
    clear(legendEl);
    legendEl.append(h('div.mv-bar-wrap', h('div.mv-bar', { style: { background: `linear-gradient(90deg, ${colors.join(', ')})` } }),
      h('div.mv-ticks.ml-ticks', FIELDS[under].ticks.map((v) => h('span', { style: { left: `${((limits.indexOf(v) / (n - 1)) * 100).toFixed(1)}%` } }, plain(v))))), h('span.mv-unit', FIELDS[under].unit));
  }
  /** The people and the fields of the whole world at the turns of the story. */
  function worldTable() {
    return h('section.ml-top', h('h2', tr('The world through time')), h('div.table-wrap', h('table.data',
      h('thead', h('tr', h('th', tr('Year')), h('th.v', tr('People')), h('th.v', tr('Farmland')), h('th', { 'aria-label': tr('Map') }))),
      h('tbody', TURNS.map((y) => { const i = world.years.indexOf(y); return h('tr', h('td', yearText(y || 1)), h('td.v', compact(world.people.total[i])), h('td.v', `${compact(world.fields.total[i])} km²`),
        h('td.v', h('button.btn.btn-sm', { type: 'button', onclick: () => { stop(); index = nearestStep(y); show(YEARS[index]); save(); box.scrollIntoView({ block: 'nearest' }); } }, tr('Show')))); })))));
  }

  /** The rows of one file, with outlines in degrees and as a path of the map. */
  function prepare(file) {
    return file.rows.map(([n, from, to, km2, mid, steps]) => {
      const [name, wiki, flags, since, until] = file.names[n];
      let d = '';
      const rings = steps.map((s) => {
        const ring = [];
        let x = 0, y = 0;
        for (let i = 0; i < s.length; i += 2) {
          x += s[i]; y += s[i + 1];
          ring.push([x / file.unit, y / file.unit]);
        }
        d += `M${ring.map(([lon, lat]) => project(lon, lat, W, H).map((v) => v.toFixed(1)).join(' ')).join('L')}Z`;
        return ring;
      });
      return { name, wiki, flags, since, until, from, to, km2, mid: project(mid[0], mid[1], W, H), rings, d, colour: colour(name) };
    });
  }
  function load(k) {
    if (!eras.has(k)) eras.set(k, loadLayer(`history-${k}`).then(prepare).catch((e) => { eras.delete(k); throw e; }));
    return eras.get(k);
  }

  function show(y) {
    year = y;
    range.value = String(index);
    label.textContent = yearText(y);
    range.setAttribute('aria-valuetext', label.textContent);
    field();
    if (!info) return Promise.resolve();
    let k = 0;
    while (k + 1 < info.eras.length && info.eras[k + 1] <= y) k++;
    return load(k).then((rows) => {
      if (gone || y !== year) return;

      shown = rows.filter((r) => r.from <= y && y <= r.to).sort((a, b) => b.km2 - a.km2);
      for (const s of shown) s.flag = flagFor(s.flags, y);
      const drawn = shown.length || !under ? tr('{shown} states and peoples drawn for {b}.', { shown: number(shown.length), b: yearText(y) }) : tr('No states yet.');
      const i = under && world ? closest(world.years, y) : -1;
      status.textContent = (i < 0 ? drawn : `${FIELDS[under].world(world[under].total[i], yearText(world.years[i] || 1))} ${drawn}`).replace(/\.\.(?=\s|$)/g, '.'); // years that end in a full stop (a.C.)
      draw();
    }).catch(() => { if (!gone) status.textContent = tr('The borders could not be loaded. Check the connection and try again.'); });
  }

  function draw() {
    el('.hist-areas').innerHTML = shown.map((s) => `<path d="${s.d}" fill="${s.colour}" class="${s.name === picked ? 'on' : ''}"/>`).join('');
    names();
    details();
  }
  /** Names, the largest first and without overlapping; flags above them when asked for. */
  function names() {
    const unit = W / (box.clientWidth || 900) / zoom; // map units per screen pixel
    const taken = [], marks = [];
    const free = (list, b) => !list.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
    let pictures = '', words = '';
    for (const s of shown) {
      const size = Math.sqrt(s.km2) / 111 / 360 * W / unit; // its width in screen pixels, roughly
      const on = s.name === picked;
      if (size < 18 && !on) continue;
      // a flag has room of its own, so that it stays when a long name has to go
      if (flagsOn && s.flag) {
        const f = [s.mid[0] - 12 * unit, s.mid[1] - 16 * unit, s.mid[0] + 12 * unit, s.mid[1]];
        if (on || free(marks, f)) {
          marks.push(f);
          pictures += `<image href="${esc(assetURL(s.flag))}" x="${f[0].toFixed(1)}" y="${f[1].toFixed(1)}" width="${(24 * unit).toFixed(1)}" height="${(16 * unit).toFixed(1)}"/>`;
        }
      }
      if (size < 26 && !on) continue;
      const w = (s.name.length * 6.4 + 6) * unit, y = s.mid[1] + (flagsOn && s.flag ? 12 : 4) * unit;
      const b = [s.mid[0] - w / 2, y - 11 * unit, s.mid[0] + w / 2, y + 3 * unit];
      if (!on && !free(taken, b)) continue;
      taken.push(b);
      words += `<text x="${s.mid[0].toFixed(1)}" y="${y.toFixed(1)}" font-size="${(11.5 * unit).toFixed(2)}" stroke-width="${(3 * unit).toFixed(2)}">${esc(s.name)}</text>`;
    }
    el('.hist-names').innerHTML = pictures + words;
  }
  // declared as a function: the map calls it while it is being made
  function schedule() { waiting ||= requestAnimationFrame(() => { waiting = 0; if (!gone && shown.length) names(); }); }

  /** The card of the state clicked: flag, a short text, when it began and ended. */
  function chosen() {
    const s = shown.find((x) => x.name === picked);
    if (!picked || !info) { card.hidden = true; return; }
    clear(card);
    const close = h('button.icon-btn', { type: 'button', 'aria-label': tr('Close'), title: tr('Close'), html: icon('close'), onclick: () => pick('') });
    card.hidden = false;
    if (!s) {
      card.append(h('div.mx-card-head', h('h2', picked), close), h('p.mx-card-note', tr('Nothing is drawn for it in {year}.', { year: yearText(year) })));
      return;
    }
    // the flag of the year; else every one on record, with its years
    const known = s.flags.map(([file, a, b]) => h('li', flagImg(file, 'hist-flag'), a === null && b === null ? tr('no date recorded') : `${a === null ? 'until' : yearText(a)}${a === null || b === null ? '' : ' to'} ${b === null ? 'onwards' : yearText(b)}`));
    const text = h('p.hist-text');
    card.append(...[h('div.mx-card-head', h('h2', s.name), close),
      s.flag ? h('img.hist-flag-lg', { src: assetURL(s.flag), alt: tr('Flag of {name} in {year}', { name: s.name, year: yearText(year) }) }) : null,
      h('dl', h('div', h('dt', tr('On the map')), h('dd', spanText(s.since, s.until, info.first, info.last))),
        h('div', h('dt', tr('Area in {year}', { year: yearText(year) })), h('dd', `${compact(s.km2)} km²`))),
      text,
      s.flag ? null : known.length ? h('div', h('p.mx-card-note', tr('No flag is known for {year}. On record:', { year: yearText(year) })), h('ul.hist-flags', known.slice(0, 6))) : h('p.mx-card-note', tr('No flag is recorded for it. Most states of the past have none, and many never had one.'))].filter(Boolean));
    about().then((texts) => {
      const t = texts[s.wiki];
      if (!t || !text.isConnected) return;
      clear(text);
      text.append(`${t[1]} `, h('a', { href: `https://en.wikipedia.org/wiki/${encodeURIComponent(t[0].replace(/ /g, '_'))}`, target: '_blank', rel: 'noopener noreferrer' }, tr('Wikipedia')), ', CC BY-SA 4.0.');
    }).catch(() => {});
  }
  let texts = null;
  const about = () => (texts ||= loadLayer('history-about').catch((e) => { texts = null; throw e; }));

  function details() {
    clear(after);
    if (under && world) after.append(worldTable());
    if (shown.length) {
      after.append(h('section.ml-top', h('h2', tr('Largest in {year}', { year: yearText(year) })), h('div.table-wrap', h('table.data',
        h('thead', h('tr', h('th', '#'), h('th', tr('State or people')), h('th.v', tr('Area')))),
        h('tbody', shown.slice(0, 12).map((x, i) => h('tr', h('td.muted', String(i + 1)), h('td', h('button.hist-link', { type: 'button', onclick: () => { pick(x.name); box.scrollIntoView({ block: 'nearest' }); } }, flagImg(x.flag, 'hist-flag'), x.name)), h('td.v', `${compact(x.km2)} km²`))))))));
    }
    chosen();
  }
  function pick(name) {
    picked = name;
    setQuery({ s: name });
    if (shown.length) draw();
    else chosen();
  }
  const save = (y = year) => setQuery({ y: String(y) });
  function stop() { clearTimeout(timer); timer = 0; playBtn.setAttribute('aria-pressed', 'false'); playBtn.innerHTML = icon('play'); }
  function play() {
    playBtn.setAttribute('aria-pressed', 'true');
    playBtn.innerHTML = icon('pause');
    if (index >= YEARS.length - 1) index = first();
    const next = () => {
      index += 1;
      show(YEARS[index]).then(() => {
        if (!timer || gone) return;
        if (index >= YEARS.length - 1) { stop(); save(); return; }
        timer = setTimeout(next, 260);
      });
    };
    timer = setTimeout(next, 10);
  }

  show(year);
  // the borders of the other periods are fetched one after the other, so the time line does not wait
  const lookAhead = (n, k = 0) => {
    if (gone || k >= n) return;
    setTimeout(() => { if (!gone) loadLayer(`history-${k}`).catch(() => {}).then(() => lookAhead(n, k + 1)); }, 250);
  };
  loadLayer('history').then((d) => { if (gone) return; info = d; show(year).then(() => lookAhead(d.eras.length)); }).catch(() => { if (!gone) status.textContent = tr('The borders could not be loaded. Check the connection and try again.'); });
  return () => { gone = true; stop(); stopAhead(); cancelAnimationFrame(waiting); };
}
