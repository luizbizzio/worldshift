// /map/speakers: the languages the CIA World Factbook names for each country, with its percentages.
//   /map/speakers                  the most widely spoken language of every country
//   /map/speakers?lang=spanish     where one language is spoken, by share where a figure is given
import { DB, val } from '../data.js';
import { h, clear, flagHTML, esc } from '../ui.js';
import { createMap } from '../map.js';
import { setQuery } from '../router.js';
import { loadLayer } from '../maplayers.js';
import { number, compact } from '../format.js';
import { countryFocus } from './countrycard.js';
import { metaLine, layerTip } from './layermap.js';
import { tr, trn, LOCALE, languageLabel } from '../i18n.js';

// the leading languages with the most people behind them get a colour of their own
const COLORS = ['#4d9bff', '#e9d36a', '#4fc2a2', '#f2a65a', '#d593e0', '#e46f86', '#8fd18b', '#4fc2e0', '#c98f5e', '#a99bf5', '#c9cf6a', '#ff8a7a'];
/** A quieter colour of its own for a language outside the leading ones. */
const quiet = (name) => { const n = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7); return `hsl(${n} 32% 52%)`; };
const NAMED = '#8d6fb0'; // the chosen language is named, without a percentage
const QUICK = ['English', 'Mandarin Chinese', 'Spanish', 'Hindi', 'Arabic', 'French', 'Portuguese', 'Russian']; // i18n-ignore (the names of the data, shown with lname)
// names of the data the browser has no name for, the commonest ones
const OWN = {
  'Chinese (variety not stated)': tr('Chinese (variety not stated)'), 'Mandarin Chinese': tr('Mandarin Chinese'), Cantonese: tr('Cantonese'), Creole: tr('Creole'), 'French patois': tr('French patois'),
  'Serbo-Croatian': tr('Serbo-Croatian'), Greenlandic: tr('Greenlandic'), Amazigh: tr('Amazigh'), 'Cape Verdean Creole': tr('Cape Verdean Creole'), 'Jamaican patois': tr('Jamaican patois'),
};
/** A language of the data (named in English) in the language of the page: our own translation, else the browser's (which writes it in lower case in some languages). */
const lname = (n) => { const t = OWN[n] || languageLabel(n); return t === n ? n : t.charAt(0).toLocaleUpperCase(LOCALE) + t.slice(1); };
const LOW = [31, 49, 74], HIGH = [122, 206, 255];
const shade = (pct) => { const t = Math.sqrt(Math.min(100, pct) / 100); return `rgb(${LOW.map((c, i) => Math.round(c + (HIGH[i] - c) * t)).join(',')})`; };
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const percent = (p) => `${number(p, p % 1 ? 1 : 0)}%`;
/** [name, percentage or null, official, under 1%] → what is known about the share. */
const known = (x) => (x[1] !== null ? percent(x[1]) : x[3] ? tr('under 1%') : tr('no percentage'));

export function speakerMap(page, route, m) {
  let data = null, gone = false, map = null, focus = null;
  let lang = ''; // the chosen language's name, '' for the most widely spoken
  const bySlug = {};

  const select = h('select.select.sp-select', { 'aria-label': tr('Language'), disabled: true, onchange: (e) => pick(e.target.value) });
  const quick = h('div.sp-quick', { role: 'group', 'aria-label': tr('Common languages') });
  const box = h('div.map-wrap.map-layer.map-speakers');
  const legend = h('div.ml-legend', tr('Loading the data…'));
  const after = h('div');
  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', h('span.ml-label', tr('Show')), select, quick), box, legend, metaLine(m), after);

  const entry = (id) => data?.by[id] || null;
  const found = (id, name) => entry(id)?.l.find((x) => x[0] === name) || null;
  let main = {}; // language → colour, for the "most widely spoken" view

  const fill = (id) => {
    const e = entry(id);
    if (!e) return null;
    if (!lang) return e.top ? main[e.top] || quiet(e.top) : null;
    const x = found(id, lang);
    if (!x) return null;
    return x[1] !== null ? shade(x[1]) : x[3] ? shade(0.5) : NAMED;
  };
  const lines = (id) => {
    const e = entry(id);
    if (!e) return [tr('No language entry in the source')];
    if (lang) {
      const x = found(id, lang);
      return [x ? `${lname(lang)}: ${known(x)}${x[1] !== null && e.y ? ` (${e.y})` : ''}` : tr('{lang} is not named', { lang: lname(lang) })];
    }
    return [tr('Most widely spoken: {language}{estimate}', { language: lname(e.top), estimate: e.b ? tr(' (estimate)') : '' }),
      e.l.slice(0, 4).map((x) => (x[1] !== null ? `${lname(x[0])} ${percent(x[1])}` : lname(x[0]))).join(', ')];
  };
  map = createMap(box, { globe: true, exportable: true,
    fill,
    tip: (id) => (DB.byId[id] && data ? layerTip({ id, lines: lines(id) }) : null),
    onSelect: (id) => focus.select(id),
  });
  focus = countryFocus(box, map, (id) => {
    if (!data) return null;
    const e = entry(id);
    if (!e) return { rows: [], note: tr('The source has no language entry for this place.') };
    return {
      rows: [[tr('Most widely spoken'), lname(e.top)], e.y ? [tr('Year of the figures'), String(e.y)] : null],
      list: e.l.slice(0, 12).map((x) => `${lname(x[0])}${x[1] !== null ? `: ${percent(x[1])}` : x[3] ? `: ${tr('under 1%')}` : ''}${x[2] ? tr(', official') : ''}`),
      note: [e.b ? tr('No figure settles this. {why}', { why: e.why }) : null, e.m ? `${e.m[0].toUpperCase()}${e.m.slice(1)}.` : null, e.t ? tr('The Factbook’s own words: “{a}”', { a: e.t }) : null].filter(Boolean).join(' '),
    };
  }, route.query.country);

  function pick(name) {
    lang = name;
    setQuery({ lang: name ? slug(name) : '' });
    draw();
  }

  const key = (color, label, extra) => h('span.mv-nodata', h('i.ml-sw', { style: { background: color, width: '12px', height: '12px' } }), label, extra);

  function draw() {
    select.value = lang;
    for (const b of quick.children) b.setAttribute('aria-pressed', String(b.dataset.v === lang));
    map.update({ fill });
    focus.refresh();
    clear(legend);
    clear(after);
    const ids = Object.keys(data.by).filter((id) => DB.byId[id]);
    if (!lang) {
      const counts = {};
      for (const id of ids) { const t = data.by[id].top; if (t) counts[t] = (counts[t] || 0) + 1; }
      legend.append(h('span.ml-label', tr('Most widely spoken')),
        ...Object.keys(main).map((c) => h('button.ml-key', { type: 'button', title: tr('Show where {a} is spoken', { a: lname(c) }), onclick: () => pick(c) },
          h('i.ml-sw', { style: { background: main[c], width: '12px', height: '12px' } }), h('span', lname(c)), h('span.muted', String(counts[c])))),
        h('span.ml-hint', tr('Quieter colours are other languages: point at a country for the name')));
      return;
    }
    const named = ids.map((id) => ({ id, x: found(id, lang) })).filter((r) => r.x);
    const figured = named.filter((r) => r.x[1] !== null)
      .map((r) => ({ ...r, y: data.by[r.id].y, n: (r.x[1] / 100) * (val('pop', r.id)?.v || 0) }))
      .sort((a, b) => b.n - a.n);
    const rest = named.filter((r) => r.x[1] === null).sort((a, b) => (val('pop', b.id)?.v || 0) - (val('pop', a.id)?.v || 0));
    legend.append(h('div.mv-legend.ml-scale', h('span.mv-end', '0%'),
      h('div.mv-bar-wrap', h('div.mv-bar', { style: { background: `linear-gradient(90deg, ${[0, 6.25, 25, 56.25, 100].map(shade).join(', ')})` } })),
      h('span.mv-end', tr('100% of the people')), key(NAMED, tr('Named, no percentage')), h('span.mv-nodata', h('i.hatch-sw'), tr('Not named'))));
    const link = (id) => h('a', { href: `#/explore/${id}`, html: `${flagHTML(id)} <span>${esc(DB.byId[id].name)}</span>` });
    const section = h('section.ml-top', h('h2', tr('Where {lang} is spoken', { lang: lname(lang) })));
    if (figured.length) {
      const total = figured.reduce((s, r) => s + r.n, 0);
      section.append(
        h('p.muted.small', tr('About {people} people in the {places} with a percentage: WorldShift’s sum of each share × the latest population. The shares come from different years and measure different things (first language, language at home, or everyone who speaks it), so read the total as a rough guide.', { people: compact(total), places: trn(figured.length, '{n} place', '{n} places') })),
        h('div.table-wrap', h('table.data',
          h('thead', h('tr', h('th', '#'), h('th', tr('Country')), h('th.v', tr('People')), h('th.v', tr('Share')), h('th.v', tr('Year')))),
          h('tbody', figured.slice(0, 20).map((r, i) => h('tr', h('td.muted', String(i + 1)), h('td', link(r.id)), h('td.v', r.n ? compact(r.n) : tr('n/a')), h('td.v', percent(r.x[1])), h('td.v.muted', r.y ? String(r.y) : tr('not stated'))))))));
    } else section.append(h('p.muted.small', tr('The source gives no percentage for this language anywhere.')));
    if (rest.length) section.append(h('h3', tr('Named without a percentage ({rest})', { rest: rest.length })), h('div.chips', rest.map((r) => h('a.chip', { href: `#/explore/${r.id}`, html: `${flagHTML(r.id)}<span>${esc(DB.byId[r.id].name)}</span>` }))));
    after.appendChild(section);
  }

  loadLayer(m.id).then((d) => {
    if (gone) return;
    data = d;
    const places = {}, lead = {};
    for (const [id, e] of Object.entries(data.by)) {
      for (const [name] of e.l) places[name] = (places[name] || 0) + 1;
      if (e.top) lead[e.top] = (lead[e.top] || 0) + (val('pop', id)?.v || 0); // people living where it leads
    }
    for (const name of Object.keys(places)) bySlug[slug(name)] = name;
    main = Object.fromEntries(Object.keys(lead).sort((a, b) => lead[b] - lead[a]).slice(0, COLORS.length).map((c, i) => [c, COLORS[i]]));
    const options = (list) => list.sort((a, b) => lname(a).localeCompare(lname(b))).map((c) => h('option', { value: c }, lname(c)));
    select.append(h('option', { value: '' }, tr('The most widely spoken language')),
      h('optgroup', { label: tr('Named in several places') }, options(Object.keys(places).filter((c) => places[c] > 1))),
      h('optgroup', { label: tr('Named in one place') }, options(Object.keys(places).filter((c) => places[c] === 1))));
    select.disabled = false;
    quick.append(...QUICK.filter((c) => places[c]).map((c) => h('button.btn.btn-sm', { type: 'button', dataset: { v: c }, onclick: () => pick(lang === c ? '' : c) }, LOCALE === 'en' ? c.replace(' Chinese', '') : lname(c))));
    lang = bySlug[route.query.lang] || '';
    draw();
  }).catch(() => { if (!gone) legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });

  return () => { gone = true; };
}
