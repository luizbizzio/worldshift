// /map/history: the states and civilizations of any year since 3400 BCE, with their borders.
//   ?y=117 (negative years are BCE)   ?s=Roman Empire   ?flags=1
import { mapData } from '../data.js';
import { h, icon, clear, esc } from '../ui.js';
import { createMap, project, unproject } from '../map.js';
import { setQuery } from '../router.js';
import { loadLayer, assetURL } from '../maplayers.js';
import { number, compact } from '../format.js';
import { metaLine } from './layermap.js';
import { jumpSelect } from './livekit.js';
import { stepYears, yearText, spanText, flagFor, holds } from '../engine/history.js';
import { tr } from '../i18n.js';

const YEARS = stepYears(2024);
const JUMPS = [-2000, -500, 117, 800, 1279, 1500, 1914, 2024];
const colour = (name) => { const n = [...name].reduce((a, c) => (a * 131 + c.charCodeAt(0)) % 3600, 11) / 10; return `hsl(${n} 52% 52%)`; };

export function historyMap(page, route, m) {
  const md = mapData(), W = md.width, H = md.height;
  const asked = Number(route.query.y);
  let index = asked && asked >= YEARS[0] && asked <= 2024 ? nearestStep(asked) : nearestStep(1500);
  let year = asked && asked >= YEARS[0] && asked <= 2024 ? asked : YEARS[index];
  let picked = route.query.s || '';
  let flagsOn = route.query.flags === '1';
  let info = null, shown = [], gone = false, timer = 0, zoom = 1, waiting = 0;
  const eras = new Map();

  function nearestStep(y) { let best = 0; YEARS.forEach((v, i) => { if (Math.abs(v - y) < Math.abs(YEARS[best] - y)) best = i; }); return best; }

  const label = h('output.mv-year.hist-year');
  const range = h('input.mv-range', { type: 'range', min: '0', max: String(YEARS.length - 1), step: '1', value: String(index), 'aria-label': tr('Year'), oninput: () => { stop(); index = Number(range.value); show(YEARS[index]); }, onchange: () => save() });
  const playBtn = h('button.btn.btn-icon.btn-sm.mv-play', { type: 'button', 'aria-label': tr('Play through the years'), 'aria-pressed': 'false', html: icon('play'), onclick: () => (timer ? (stop(), save()) : play()) });
  const typed = h('input.input.hist-type', { type: 'number', min: String(YEARS[0]), max: '2024', placeholder: tr('Year'), 'aria-label': tr('Go to a year; negative for BCE'), title: tr('Negative numbers are years BCE'), onchange: () => { const y = Math.round(Number(typed.value)); if (y && y >= YEARS[0] && y <= 2024) { stop(); index = nearestStep(y); show(y); save(); } } });
  const box = h('div.map-wrap.map-layer.map-hist');
  const card = h('aside.mx-card.hist-card', { hidden: true, 'aria-live': 'polite' });
  const showFlags = h('label.check', h('input', { type: 'checkbox', checked: flagsOn || undefined, onchange: (e) => { flagsOn = e.target.checked; setQuery({ flags: flagsOn ? 1 : '' }); schedule(); } }), h('span', tr('Flags on the map')));
  const status = h('p.ml-state', { role: 'status' }, tr('Loading the borders…'));
  const after = h('div');
  page.append(h('p.ml-desc', m.desc),
    h('div.ml-controls', typed, showFlags),
    h('div.ml-timeline', h('div.mv-years.ml-months', playBtn, range, label),
      h('div.ml-jumps', jumpSelect(tr('Jump to…'), JUMPS.map((y) => [y, yearText(y)]), (y) => { stop(); index = nearestStep(y); show(y); save(); }))),
    box, status,
    metaLine(m), after);

  const map = createMap(box, { globe: true, exportable: true, details: false,
    fill: () => '#2b3543',
    overlay: () => '<g class="hist-areas"></g><g class="hist-names"></g>',
    probe: (x, y) => {
      const s = at(x, y);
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
    if (!info) return Promise.resolve();
    let k = 0;
    while (k + 1 < info.eras.length && info.eras[k + 1] <= y) k++;
    return load(k).then((rows) => {
      if (gone || y !== year) return;

      shown = rows.filter((r) => r.from <= y && y <= r.to).sort((a, b) => b.km2 - a.km2);
      for (const s of shown) s.flag = flagFor(s.flags, y);
      status.textContent = tr('{shown} states and peoples drawn for {b}.', { shown: number(shown.length), b: yearText(y) });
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
  const save = () => setQuery({ y: String(year) });
  function stop() { clearTimeout(timer); timer = 0; playBtn.setAttribute('aria-pressed', 'false'); playBtn.innerHTML = icon('play'); }
  function play() {
    playBtn.setAttribute('aria-pressed', 'true');
    playBtn.innerHTML = icon('pause');
    if (index >= YEARS.length - 1) index = 0;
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
  return () => { gone = true; stop(); cancelAnimationFrame(waiting); };
}
