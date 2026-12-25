// Passports: how freely each passport travels (visa rules from Wikipedia, CC BY-SA 4.0).
//   /passports                   ranking and world map
//   /passports/brazil            one passport: map of destinations, lists by entry rule
//   /passports/brazil?plus=PT,IT several passports combined (dual or multiple citizenship)
//   /passports/brazil/portugal   two passports compared
import { DB, visaPassports, normalize } from '../data.js';
import { h, clear, flag, icon, countryPicker, whenVisible, esc, flagHTML, segmented } from '../ui.js';
import { go, setQuery } from '../router.js';
import { createMap } from '../map.js';
import { classScale } from '../engine/scale.js';
import { setTitle, sectionHead } from './common.js';
import { tr, td } from '../i18n.js';
import { citing } from '../cited.js';
import { stayText, number } from '../format.js';
import { imageButton } from '../imageframe.js';
import { readPage } from '../mapexport.js';
import { tableCanvas, mapCanvas, flagImage } from '../cardexport.js';

export const STATUS = {
  fom: { label: tr('Freedom of movement'), short: tr('Free movement'), color: '#4d9bff', icon: 'people' },
  free: { label: tr('Visa-free'), short: tr('Visa-free'), color: '#4fc2a2', codes: ['F', 'N'], icon: 'check' },
  easy: { label: tr('Visa on arrival or online'), short: tr('On arrival / online'), color: '#e9c46a', codes: ['A', 'E'], icon: 'clock' },
  req: { label: tr('Visa required'), short: tr('Visa required'), color: '#ef7d6d', codes: ['R'], icon: 'sources' },
  no: { label: tr('Refused or restricted'), short: tr('Restricted'), color: '#9b3d3d', codes: ['S', 'X'], icon: 'close' },
};
const CODE_LABEL = { F: tr('Visa-free (free movement area)'), N: tr('Visa-free'), A: tr('Visa on arrival'), E: tr('eVisa or electronic travel authorisation'), R: tr('Visa required'), S: tr('Entry restricted or under special rules'), X: tr('Not admitted') };
const CODE_ORDER = ['F', 'N', 'A', 'E', 'R', 'S', 'X'];
const HOME = '#e9ecf0', UNLISTED = '#2b323c';
const groupOf = (code) => ['free', 'easy', 'req', 'no'].find((k) => STATUS[k].codes.includes(code));
const fomOf = (id) => DB.extras.freeMove?.[id] || {};
const byName = (x, y) => DB.byId[x].name.localeCompare(DB.byId[y].name);
const ic = (name, color) => h('span.pp-ic', { html: icon(name), style: color ? { color } : null, 'aria-hidden': 'true' });

// The three ways to order the passports. `keys` are compared in turn, higher first; passports
// equal on all of them share a rank. The weights of the second are WorldShift's own choice, and
// the page prints them.
export const MODES = {
  free: { label: tr('Visa-free'), keys: (r) => [r.free, r.fom, r.easy], note: tr('Most visa-free destinations (free movement ones are among them). Ties go to freedom of movement, then to visa on arrival or online.') },
  weighted: { label: tr('Free movement'), keys: (r) => [r.points, r.fom, r.free], note: tr('Points for each destination: freedom of movement 2, visa-free 1, visa on arrival 0.7, online visa or authorisation 0.5, visa needed 0. These weights are chosen by WorldShift.') },
  open: { label: tr('Fewest visas'), keys: (r) => [r.free + r.easy, -(r.req + r.no), r.free], note: tr('Most destinations with no visa to arrange through a consulate first: visa-free, on arrival or online all count the same, so the fewer in red, the higher.') },
};
const ahead = (x, y, mode) => { const a = MODES[mode].keys(x), b = MODES[mode].keys(y); const i = a.findIndex((v, k) => v !== b[k]); return i < 0 ? 0 : a[i] - b[i]; };

function scores(mode = 'free') {
  const all = visaPassports();
  const rows = Object.entries(all).map(([id, p]) => {
    const c = { free: 0, easy: 0, req: 0, no: 0 };
    let arrive = 0;
    for (const [code] of Object.values(p.d)) { c[groupOf(code)]++; if (code === 'A') arrive++; }
    const fomIds = Object.keys(fomOf(id));
    // free-movement destinations are also visa-free: the bar shows them once, in blue
    const fomFree = fomIds.filter((d) => p.d[d] && groupOf(p.d[d][0]) === 'free').length;
    // counted in tenths so that equal scores compare as equal
    const points = (10 * (c.free + fomFree) + 7 * arrive + 5 * (c.easy - arrive)) / 10;
    return { id, ...c, fom: fomIds.length, fomFree, points, total: Object.keys(p.d).length };
  }).filter((r) => DB.byId[r.id]);
  rows.sort((a, b) => ahead(b, a, mode) || byName(a.id, b.id));
  rows.forEach((r, i) => { r.rank = i && !ahead(r, rows[i - 1], mode) ? rows[i - 1].rank : i + 1; });
  return rows;
}
const rankFor = (rows, row, mode = 'free') => 1 + rows.filter((r) => ahead(r, row, mode) > 0).length;

/** Best entry rule for each destination across several passports, and which passport gives it. */
function combine(ids) {
  const all = visaPassports();
  const best = {};
  for (const id of ids) {
    for (const [dest, [code, stay]] of Object.entries(all[id].d)) {
      if (!DB.byId[dest] || ids.includes(dest)) continue;
      const cur = best[dest];
      if (!cur || CODE_ORDER.indexOf(code) < CODE_ORDER.indexOf(cur.code)) best[dest] = { code, stay, via: id };
    }
  }
  const fom = {};
  for (const id of ids) for (const [d, ags] of Object.entries(fomOf(id))) if (!ids.includes(d)) fom[d] ||= { ags, via: id };
  const c = { free: 0, easy: 0, req: 0, no: 0 };
  for (const x of Object.values(best)) c[groupOf(x.code)]++;
  return { best, fom, ...c };
}

const credit = () => h('p.pp-credit', tr('Visa rules: '), h('a', { href: '#/sources?s=visarules' }, tr('governments of {n} destinations', { n: Object.keys(DB.extras.visaRules.pages).length })), '; ', tr('others: '), h('a', { href: 'https://en.wikipedia.org/wiki/Category:Visa_requirements_by_nationality', target: '_blank', rel: 'noopener noreferrer' }, citing('visas')), ', ', h('a', { href: 'https://creativecommons.org/licenses/by-sa/4.0/', target: '_blank', rel: 'noopener noreferrer' }, 'CC BY-SA 4.0'), tr('. Confirm with official sources before travelling.'));

/** The button that saves the map of a passport page, with the legend written under it on the page. `about()` gives title, subtitle, path and file name. */
function mapImageButton(mapBox, about) {
  return imageButton(icon('image'), async () => {
    const { name, ...text } = about();
    const section = mapBox.parentElement;
    const keys = [...section.querySelectorAll('.legend > span')].map((s) => ({
      color: getComputedStyle(s.querySelector('i')).backgroundColor,
      label: [...s.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim(), count: s.querySelector('b')?.textContent || '',
    }));
    return { name, canvas: await mapCanvas({ ...text, credit: creditText(), svg: mapBox.querySelector('.map-svg'), info: { keys, scale: null, label: '' } }) };
  });
}
const creditText = () => credit().textContent.replace(/\s+/g, ' ').trim();

function stackBar(r, max) {
  const n = { fom: r.fom || 0, free: Math.max(0, r.free - (r.fomFree ?? r.fom ?? 0)), easy: r.easy, req: r.req, no: r.no };
  return h('div.pp-stack', { 'aria-hidden': 'true' }, ['fom', 'free', 'easy', 'req', 'no'].map((k) => n[k] ? h('span', { style: { width: (n[k] / max) * 100 + '%', background: STATUS[k].color } }) : null));
}
const legendItem = (color, label, n) => h('span', { html: `<i style="background:${color}"></i>${esc(label)}${n != null ? ` <b>${n}</b>` : ''}` });

function stat(k, n, label) {
  return h(`div.pp-stat.pp-stat-${k}`, ic(STATUS[k].icon, STATUS[k].color), h('b', String(n)), h('span', label || STATUS[k].label));
}

export function render(main, route) {
  const all = visaPassports();
  if (route.args[0] === 'combine') return combinePage(main, route);
  const a = route.args[0]?.toUpperCase(), b = route.args[1]?.toUpperCase();
  if (a && b && all[a] && all[b]) return comparePage(main, a, b);
  if (a && all[a]) {
    const plus = (route.query.plus || '').split(',').map((x) => x.trim().toUpperCase()).filter((x) => all[x] && x !== a);
    return passportPage(main, [a, ...new Set(plus)].slice(0, MOST));
  }
  return indexPage(main, route);
}

const passportOnly = () => new Set(Object.keys(visaPassports()));
// cover photos are files in /assets/passports; passports without one get a drawn cover

// ePassport symbol (the chip logo printed on biometric passports)
const CHIP = '<svg viewBox="0 0 40 26" aria-hidden="true"><rect x="1" y="1" width="38" height="24" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="20" cy="13" r="5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M1 13h14M25 13h14" stroke="currentColor" stroke-width="2"/></svg>';
/** Credit line for a cover photo (author, licence, link to the Commons file). */
export function photoCredit(id) {
  const ph = DB.extras.passportPhotos?.[id];
  if (!ph) return null;
  return h('p.pp-photo-credit', tr('Photo: '), h('a', { href: ph.page, target: '_blank', rel: 'noopener noreferrer' }, ph.author), ', ', ph.licenceUrl ? h('a', { href: ph.licenceUrl, target: '_blank', rel: 'noopener noreferrer' }, td(ph.licence)) : td(ph.licence), tr(', Wikimedia Commons'));
}

const MOST = 5; // passports that can be combined

/** A drawn passport cover: country name, emblem (the flag), title and the chip symbol. */
export function cover(id, attrs = {}, top = false) {
  const ph = DB.extras.passportPhotos?.[id];
  // at the top of a page (drawn again when a passport is added) the photo shows at once: no blank frame
  if (ph) return h('div.pp-cover.pp-photo', attrs, h('img', { src: `/assets/passports/${id}.${ph.ext}`, alt: tr('Cover of the passport of {name}', { name: DB.byId[id].name }), loading: top ? 'eager' : 'lazy', decoding: top ? 'sync' : 'async' }));
  return h('div.pp-cover', attrs,
    h('span.pp-cover-c', DB.byId[id].name),
    h('span.pp-emblem', flag(id, 'lg')),
    h('span.pp-cover-t', 'PASSPORT'),
    h('span.pp-chip', { html: CHIP }));
}

// ── Index: ranking + map ─────────────────────────────────────────────────
function indexPage(main, route) {
  setTitle(tr('Passport ranking'));
  let mode = Object.hasOwn(MODES, route.query.by || '') ? route.query.by : 'free';
  let rows = scores(mode);
  let view = route.query.v === 'map' ? 'map' : 'list';
  let q = route.query.q || '';
  let sort = { k: 'rank', dir: 1 };
  const body = h('div');
  const max = Math.max(...rows.map((r) => r.total));
  const matches = (id) => { const n = normalize(q); return !n || DB.byId[id].searchKey.includes(n); };
  let map = null;
  const MAP_TEXT = { free: [tr('Visa-free to'), tr('destinations'), tr('More visa-free destinations')], weighted: ['', tr('points'), tr('More points')], open: [tr('No consulate visa for'), tr('destinations'), tr('Fewer visas needed')] };
  let vals, sc;
  const measure = () => {
    vals = Object.fromEntries(rows.map((r) => [r.id, MODES[mode].keys(r)[0]]));
    sc = classScale(Object.values(vals), { log: false, good: 'high' });
  };
  measure();
  const note = h('p.pp-how', MODES[mode].note);

  // how many passports go on the picture of the ranking (the map has no such choice)
  const topSel = h('select.select.sel-sm', { 'aria-label': tr('Passports in the image') },
    [10, 25, 50, 100].map((n) => h('option', { value: n, selected: n === 25 || undefined }, tr('Top {n}', { n }))), h('option', { value: 0 }, tr('All passports')));
  const draw = () => {
    topSel.hidden = view === 'map';
    if (view === 'map') {
      if (map) { map.update({ dim: (id) => q && !matches(id) }); return; }
      clear(body);
      const box = h('div.pp-map.pp-map-lg');
      body.appendChild(box);
      map = createMap(box, {
        fill: (id) => (vals[id] != null ? sc.color(vals[id]) : null),
        dim: (id) => q && !matches(id),
        tip: (id) => h('div', h('div.tt-title', { html: `${flagHTML(id)}<span>${esc(DB.byId[id].name)}</span>` }), h('div.tt-row', vals[id] != null ? `${MAP_TEXT[mode][0]} ${vals[id]} ${MAP_TEXT[mode][1]} · ${tr('rank {rank}', { rank: rows.find((r) => r.id === id).rank })}`.trim() : tr('No passport of its own'))),
        onSelect: (id) => vals[id] != null && go('passports', [id]),
      });
      body.appendChild(h('div.mv-legend', h('span.mv-end', tr('Fewer')), h('div.mv-bar-wrap.mv-classes', h('div.mv-bar', { style: { background: sc.gradient } }), h('div.mv-ticks', sc.ticks.map(([x, v]) => h('span', { style: { left: `${x * 100}%` } }, String(Math.round(v)))))), h('span.mv-end', MAP_TEXT[mode][2])));
      return;
    }
    map = null;
    clear(body);
    const shown = rows.filter((r) => matches(r.id));
    const val = (r, k) => (k === 'req' ? r.req + r.no : k === 'name' ? DB.byId[r.id].name : k === 'rank' ? r.rank : r[k]);
    if (sort.k !== 'rank') shown.sort((x, y) => { const a = val(x, sort.k), b = val(y, sort.k); return (typeof a === 'string' ? a.localeCompare(b) : a - b) * sort.dir || x.rank - y.rank; });
    else if (sort.dir < 0) shown.reverse();
    const th = (k, label, opts = {}) => h(`button.pp-th-b${sort.k === k ? '.on' : ''}${opts.v ? '.v' : ''}`, { type: 'button', role: 'columnheader', 'aria-sort': sort.k === k ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none', title: opts.title || tr('Sort by {label}', { label: label.toLowerCase() }),
      onclick: () => { sort = sort.k === k ? { k, dir: -sort.dir } : { k, dir: k === 'name' || k === 'rank' || k === 'req' ? 1 : -1 }; draw(); } },
      h('span', label), opts.dot ? h('i.pp-th-dot', { style: { background: opts.dot } }) : null, h('span.pp-th-s', { html: icon('chev') }));
    body.appendChild(h('div.pp-table', { role: 'table', 'aria-label': tr('Passport ranking') },
      h('div.pp-tr.pp-th', { role: 'row' }, th('rank', tr('Rank')), th('name', tr('Passport')),
        ...['fom', 'free', 'easy', 'req'].map((k) => th(k, STATUS[k].short, { v: true, dot: STATUS[k].color, title: tr('Sort by: {label}', { label: STATUS[k].label }) })),
        h('span.pp-th-acc', tr('Access by entry rule'))),
      shown.map((r) => h('a.pp-tr', { href: `#/passports/${r.id}`, role: 'row', dataset: { id: r.id } },
        h('span.pp-rank', String(r.rank)),
        h('span.pp-name', flag(r.id), h('span', DB.byId[r.id].name), mode === 'weighted' ? h('small.pp-pts', tr('{points} pts', { points: number(r.points, 1) })) : null),
        h('span.v.pp-fomv', String(r.fom)),
        h('span.v.pp-free', String(r.free)),
        h('span.v.pp-easy', String(r.easy)),
        h('span.v.pp-req', String(r.req + r.no)),
        stackBar(r, max)))));
    if (!shown.length) body.appendChild(h('div.empty', tr('No passport matches this search.')));
  };

  const search = h('input.input.pp-search', { type: 'search', value: q, placeholder: tr('Find a passport'), 'aria-label': tr('Find a passport'),
    oninput: (e) => { q = e.target.value; setQuery({ q }); draw(); },
    onkeydown: (e) => {
      if (e.key !== 'Enter') return;
      const hit = rows.find((r) => matches(r.id));
      if (hit) go('passports', [hit.id]);
    } });


  const rankBy = segmented(Object.entries(MODES).map(([k, m]) => [k, m.label]), mode, (v) => {
    mode = v;
    rows = scores(mode);
    sort = { k: 'rank', dir: 1 };
    measure();
    map = null; // drawn again with the new colours
    note.textContent = MODES[mode].note;
    setQuery({ by: v === 'free' ? '' : v });
    draw();
  }, tr('Rank by'));

  /** What is on screen as a picture: the map with its scale, or the first rows of the ranking. */
  async function makeImage() {
    const path = `/passports${mode === 'free' ? '' : `?by=${mode}`}`, title = tr('Passport ranking');
    if (view === 'map') {
      return { name: 'worldshift-passports-map.png', canvas: await mapCanvas({ title, subtitle: MODES[mode].label, note: MODES[mode].note, credit: creditText(), path: `${path}${mode === 'free' ? '?' : '&'}v=map`, svg: body.querySelector('.map-svg'), info: readPage(body) }) };
    }
    const top = Number(topSel.value) || Infinity; // 0 = all
    const lines = [...body.querySelectorAll('a.pp-tr')].slice(0, top);
    const flags = await Promise.all(lines.map((a) => flagImage(a.dataset.id)));
    const keys = ['fom', 'free', 'easy', 'req'];
    return {
      name: 'worldshift-passports.png',
      canvas: tableCanvas({
        title, subtitle: [MODES[mode].label, lines.length < rows.length ? tr('Top {n} of {total}', { n: lines.length, total: rows.length }) : ''].filter(Boolean).join(' · '), note: MODES[mode].note, credit: creditText(), path,
        corner: tr('Passport'), first: 520, cols: keys.map((k) => ({ label: STATUS[k].short, color: STATUS[k].color })),
        rows: lines.map((a, i) => ({ label: `${a.querySelector('.pp-rank').textContent}  ${a.querySelector('.pp-name > span:not(.flag)').textContent}`, flag: flags[i], cells: [...a.querySelectorAll('.v')].map((v) => v.textContent) })),
      }),
    };
  }

  main.appendChild(h('div.doc',
    h('div.page.pp-page',
      sectionHead('passports', tr('Passport ranking'), tr('{rows} passports, ranked in three ways.', { rows: rows.length }),
        h('a.pp-combine-card', { href: '#/passports/combine' }, ic('plus', '#4d9bff'), h('div', h('b', tr('Combine passports')), h('span.small.muted', tr('See where several passports take you together.'))), ic('right'))),
      h('div.pp-tools',
        segmented([['list', tr('Ranking')], ['map', tr('Map')]], view, (v) => { view = v; setQuery({ v: v === 'map' ? 'map' : '' }); draw(); }, tr('View')),
        h('div.pp-search-wrap', { html: icon('search') }, search),
        h('div.pp-by', h('span.pp-by-l', tr('Rank by')), rankBy),
        h('div.pp-img', topSel, imageButton(icon('image'), makeImage))),
      body,
      note, // how the chosen order is worked out
      credit())));
  draw();
}

// ── Combine: pick several passports ──────────────────────────────────────
function combinePage(main, route) {
  setTitle(tr('Combine passports'));
  const all = visaPassports();
  let ids = (route.query.p || '').split(',').map((x) => x.toUpperCase()).filter((x) => all[x]);
  const box = h('div.pp-cmb');
  const draw = () => {
    if (ids.length >= 2) { go('passports', [ids[0]], { plus: ids.slice(1).join(',') }); return; }
    clear(box);
    box.append(
      h('div.pp-held', ids.map((x) => h('span.pp-held-chip', flag(x), h('span', DB.byId[x].name), h('button.icon-btn', { type: 'button', 'aria-label': tr('Remove {name}', { name: DB.byId[x].name }), html: icon('close'), onclick: () => { ids = ids.filter((y) => y !== x); setQuery({ p: ids.join(',') }); draw(); } })))),
      countryPicker({ value: '', only: passportOnly(), exclude: ids, placeholder: ids.length ? tr('Add another passport') : tr('Choose a passport'), label: tr('Add a passport'), onChange: (v) => { ids = [...ids, v]; setQuery({ p: ids.join(',') }); draw(); } }),
      h('p.small.muted', ids.length ? tr('Add one more to see the combined result.') : tr('Choose two or more passports.')));
  };
  main.appendChild(h('div.doc',
    h('div.page.pp-page',
      sectionHead('passports', tr('Combine passports'), tr('See where several passports take you together: for each destination, the best entry rule among them.')),
      box, credit())));
  draw();
}

// ── One passport, or several combined ───────────────────────────────────
function passportPage(main, ids) {
  const id = ids[0];
  const multi = ids.length > 1;
  const names = ids.map((x) => DB.byId[x].name);
  setTitle(multi ? tr('{names} passports', { names: names.join(' + ') }) : tr('Passport of {name}', { name: names[0] }));
  const all = visaPassports();
  const rows = scores();
  const C = combine(ids);
  const single = rows.find((r) => r.id === id);
  const fomCount = Object.keys(C.fom).length;
  const rank = multi ? rankFor(rows, { free: C.free, fom: fomCount, easy: C.easy }) : single.rank;
  const groups = { free: [], easy: [], req: [], no: [] };
  for (const [dest, x] of Object.entries(C.best)) groups[groupOf(x.code)].push({ id: dest, ...x });
  for (const g of Object.values(groups)) g.sort((x, y) => byName(x.id, y.id));
  const setPlus = (list) => go('passports', [id], { plus: list.filter((x) => x !== id).join(',') });

  // chips of held passports + picker to add one
  const held = h('div.pp-held',
    ids.map((x, i) => h('span.pp-held-chip', flag(x), h('span', DB.byId[x].name),
      ids.length > 1 ? h('button.icon-btn', { type: 'button', 'aria-label': tr('Remove {name}', { name: DB.byId[x].name }), title: tr('Remove'), html: icon('close'), onclick: () => (i === 0 ? go('passports', [ids[1]], { plus: ids.slice(2).join(',') }) : setPlus(ids.filter((y) => y !== x))) }) : null)),
    ids.length < MOST ? countryPicker({ value: '', only: passportOnly(), exclude: ids, placeholder: tr('Add a passport'), label: tr('Add another passport'), onChange: (v) => setPlus([...ids.slice(1), v]) }) : null);

  const mapBox = h('div.pp-map.pp-map-lg');
  let filter = '';
  const listsEl = h('div.pp-lists');
  const drawLists = () => {
    clear(listsEl);
    const n = normalize(filter);
    for (const [k, items] of Object.entries(groups)) {
      if (!items.length) continue;
      const shown = items.filter((x) => !n || DB.byId[x.id].searchKey.includes(n));
      listsEl.appendChild(h('section.pp-group',
        h('h3', ic(STATUS[k].icon, STATUS[k].color), STATUS[k].label, h('span.pp-group-n', String(items.length))),
        h('ul', shown.map((x) => h('li', h('a', { href: `#/shift/${x.via}/${x.id}` }, flag(x.id), h('span', DB.byId[x.id].name)),
          h('span.pp-detail', [k === 'easy' ? (x.code === 'A' ? tr('On arrival') : tr('Online')) : '', stayText(x.stay) || ''].filter(Boolean).join(' · '),
            // with several passports, the flag of the one that gives this rule (its name in the tooltip)
            multi ? h('span.pp-via', { title: tr('With the passport of {name}', { name: DB.byId[x.via].name }), 'aria-label': tr('with {name}', { name: DB.byId[x.via].name }) }, flag(x.via)) : null))))));
    }
  };

  main.appendChild(h('div.doc',
    // the header starts where the headers of the other pages do
    h('header.page.pp-page.pp-top',
      h('div.pp-hero',
        h('div.pp-covers-wrap', h('div.pp-covers', ids.slice(0, 4).map((x, i) => cover(x, { style: `--i:${i};z-index:${10 - i}` }, true))), photoCredit(id)),
        h('div.pp-hero-main',
          multi ? h('h1.pp-names', { title: names.join(' + ') }, names.join(' + ')) : h('h1', tr('Passport of {name}', { name: names[0] })),
          h('div.pp-rank-line', h('span.pp-rank-big', `#${rank}`), h('span', multi ? tr('of {rows} if they were one passport', { rows: rows.length }) : tr('of {rows} passports by visa-free destinations', { rows: rows.length }))),
          // the same line for one passport or several, so the page below does not move when one is added
          h('p.pp-how', multi ? h('span', tr('Best of them alone: #{rank}', { rank: Math.min(...ids.map((x) => rows.find((r) => r.id === x).rank)) }))
            : ['weighted', 'open'].map((m) => h('a', { href: `#/passports?by=${m}` }, `${MODES[m].label}: #${rankFor(scores(m), scores(m).find((r) => r.id === id), m)}`))),
          h('div.pp-stats', stat('fom', fomCount), stat('free', C.free), stat('easy', C.easy), stat('req', C.req), C.no ? stat('no', C.no) : null),
          stackBar({ ...C, fom: fomCount, fomFree: Object.keys(C.fom).filter((d) => C.best[d] && groupOf(C.best[d].code) === 'free').length }, Math.max(1, fomCount - Object.keys(C.fom).filter((d) => C.best[d] && groupOf(C.best[d].code) === 'free').length + C.free + C.easy + C.req + C.no)),
          h('div.pp-combine', held)))),
    h('div.page.pp-page',
      h('section.pp-sec', h('h2', tr('Where you can go')), mapBox,
        h('div.legend', legendItem(HOME, multi ? tr('Issuing countries') : names[0]), fomCount ? legendItem(STATUS.fom.color, STATUS.fom.label, fomCount) : null, ['free', 'easy', 'req', 'no'].filter((k) => C[k]).map((k) => legendItem(STATUS[k].color, STATUS[k].label, C[k])), legendItem(UNLISTED, tr('Not listed in the source'))),
        mapImageButton(mapBox, () => ({
          title: multi ? tr('{names} passports', { names: names.join(' + ') }) : tr('Passport of {name}', { name: names[0] }),
          subtitle: `#${rank} ${multi ? tr('of {rows} if they were one passport', { rows: rows.length }) : tr('of {rows} passports by visa-free destinations', { rows: rows.length })}`,
          path: `/passports/${id}${multi ? `?plus=${ids.slice(1).join(',')}` : ''}`, name: `worldshift-passport-${ids.join('-').toLowerCase()}.png`,
        }))),
      h('section.pp-sec',
        h('div.hb-head', h('h2', tr('Destinations by entry rule')), h('div.pp-search-wrap', { html: icon('search') }, h('input.input', { type: 'search', placeholder: tr('Filter destinations'), 'aria-label': tr('Filter destinations'), oninput: (ev) => { filter = ev.target.value; drawLists(); } }))),
        listsEl),
      multi ? null : inboundSection(id, all),
      credit())));
  drawLists();
  const agName = Object.fromEntries((DB.extras.freeMoveAgreements || []).map((g) => [g.id, g.name]));
  whenVisible(mapBox, () => createMap(mapBox, {
    fill: (x) => (ids.includes(x) ? HOME : C.fom[x] ? STATUS.fom.color : C.best[x] ? STATUS[groupOf(C.best[x].code)].color : DB.byId[x] ? UNLISTED : null),
    tip: (x) => {
      const b = C.best[x];
      const via = multi && b ? tr(' · with {name}', { name: DB.byId[b.via].name }) : '';
      const text = ids.includes(x) ? tr('Issuing country') : C.fom[x] ? `${tr('Freedom of movement: live and work ({agreements})', { agreements: C.fom[x].ags.map((g) => agName[g] || g).join(', ') })}${multi ? tr(' · with {name}', { name: DB.byId[C.fom[x].via].name }) : ''}` : b ? `${CODE_LABEL[b.code]}${b.stay ? ' · ' + stayText(b.stay) : ''}${via}` : tr('Not listed in the Wikipedia article');
      return h('div', h('div.tt-title', { html: `${flagHTML(x)}<span>${esc(DB.byId[x].name)}</span>` }), h('div.tt-row', text));
    },
    onSelect: (x) => !ids.includes(x) && go('shift', [C.best[x]?.via || id, x]),
  }));
}

function inboundSection(id, all) {
  const e = DB.byId[id];
  const inbound = Object.entries(all).filter(([pid, x]) => pid !== id && x.d[id] && ['F', 'N'].includes(x.d[id][0])).map(([pid]) => pid).sort(byName);
  return h('section.pp-sec',
    h('h2', ic('passport'), tr('Visitors to {name}', { name: e.name })),
    h('p', h('b', String(inbound.length)), tr(' of {all} passports enter without a visa.', { all: Object.keys(all).length - 1 })),
    h('details', h('summary', tr('Show them')), h('div.chips', inbound.map((x) => h('a.chip', { href: `#/passports/${x}` }, flag(x), DB.byId[x].name)))));
}

// ── Two passports compared ───────────────────────────────────────────────
function comparePage(main, a, b) {
  const all = visaPassports();
  const A = DB.byId[a], B = DB.byId[b];
  setTitle(tr('Passports: {a} and {b}', { a: A.name, b: B.name }));
  const free = (p, d) => p.d[d] && ['F', 'N'].includes(p.d[d][0]);
  const dests = new Set([...Object.keys(all[a].d), ...Object.keys(all[b].d)]);
  const cat = {};
  for (const d of dests) {
    if (!DB.byId[d]) continue;
    const fa = free(all[a], d) || d === a, fb = free(all[b], d) || d === b;
    cat[d] = fa && fb ? 'both' : fa ? 'a' : fb ? 'b' : 'none';
  }
  const C = { both: [tr('Both visa-free'), '#4fc2a2'], a: [tr('Only {name}', { name: A.name }), '#5fa8ff'], b: [tr('Only {name}', { name: B.name }), '#f2a65a'], none: [tr('Neither'), '#3a4452'] };
  const list = (k) => Object.entries(cat).filter(([, v]) => v === k).map(([d]) => d).sort(byName);
  const rows = scores();
  const ra = rows.find((r) => r.id === a), rb = rows.find((r) => r.id === b);
  const mapBox = h('div.pp-map.pp-map-lg');
  main.appendChild(h('div.doc',
    h('header.doc-head', h('div.page',
      h('p.crumbs', h('a', { href: '#/' }, 'WorldShift'), ' / ', h('a', { href: '#/passports' }, tr('Passports')), ' / ', tr('Compare')),
      h('h1', tr('{name} and {name2} passports', { name: A.name, name2: B.name })),
      h('div.pp-vs',
        [[a, ra, 'o'], [b, rb, 'd']].map(([id, r, cls]) => h(`a.pp-vs-card.${cls}`, { href: `#/passports/${id}` }, flag(id, 'md'), h('div', h('b', DB.byId[id].name), h('span', tr('#{rank} · {free} visa-free · {easy} on arrival or online', { rank: r.rank, free: r.free, easy: r.easy })))))),
      h('p', h('a.btn.btn-ghost', { href: `#/passports/${a}?plus=${b}` }, ic('plus'), tr('Hold both? Combine them'))))),
    h('div.page.pp-page',
      h('section.pp-sec', h('h2', tr('Visa-free access compared')), mapBox,
        h('div.legend', Object.entries(C).map(([k, [l, c]]) => legendItem(c, l, list(k).length))),
        mapImageButton(mapBox, () => ({ title: tr('{name} and {name2} passports', { name: A.name, name2: B.name }), subtitle: tr('Visa-free access compared'), path: `/passports/${a}/${b}`, name: `worldshift-passports-${a}-${b}`.toLowerCase() + '.png' }))),
      h('section.pp-sec.pp-two',
        h('div', h('h2', tr('Only with {name}', { name: A.name })), h('div.chips', list('a').map((d) => h('a.chip', { href: `#/explore/${d}` }, flag(d), DB.byId[d].name)))),
        h('div', h('h2', tr('Only with {name}', { name: B.name })), h('div.chips', list('b').map((d) => h('a.chip', { href: `#/explore/${d}` }, flag(d), DB.byId[d].name))))),
      credit())));
  whenVisible(mapBox, () => createMap(mapBox, {
    fill: (x) => (cat[x] ? C[cat[x]][1] : null),
    tip: (x) => h('div', h('div.tt-title', { html: `${flagHTML(x)}<span>${esc(DB.byId[x].name)}</span>` }), h('div.tt-row', cat[x] ? C[cat[x]][0] : tr('Not listed in the source'))),
    onSelect: (x) => go('explore', [x]),
  }));
}
