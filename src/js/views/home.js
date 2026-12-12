import { DB } from '../data.js';
import { h, countryPicker, combobox } from '../ui.js';
import { go } from '../router.js';
import { store } from '../store.js';
import { heroGlobe } from '../infographics.js';
import { setTitle } from './common.js';
import { visitorCountry } from '../here.js';
import { siteSource, siteSelect } from '../sitesearch.js';
import { liveIcon } from '../animicons.js';
import { tr } from '../i18n.js';
import { number } from '../format.js';
import { worldNow } from '../worldnow.js';

// a country and an indicator take their names from the data (translated with it)
const examples = () => [['#/explore/JP', DB.byId.JP.name], ['#/rankings/life_exp', DB.ind.life_exp.label], ['#/map/earthquakes', tr('Earthquakes')], ['#/passports', tr('Passports')]];

export const TOOLS = [
  ['shift', 'shift', tr('Shift'), tr('What changes when you move.')],
  ['explore', 'compass', tr('Countries'), tr('A guide to every country.')],
  ['passports', 'passport', tr('Passports'), tr('Where each passport can travel.')],
  ['compare', 'compare', tr('Compare'), tr('Up to five countries side by side.')],
  ['map', 'map', tr('Maps'), tr('Maps of data, nature, climate and people.')],
  ['rankings', 'rankings', tr('Rankings'), tr('Countries ordered by one indicator.')],
  ['timeline', 'timeline', tr('Timeline'), tr('How countries changed since 1960.')],
  ['twin', 'twin', tr('Country twins'), tr('The most similar and most opposite countries.')],
  ['quiz', 'quiz', tr('Quiz'), tr('Flags, shapes, maps and data.')],
  ['data', 'download', tr('Data and API'), tr('Download any table as CSV or JSON.')],
];

const toolCard = ([route, , title, desc]) => h('a.tool-card.ai-host', { href: `#/${route}`, dataset: { view: route } }, h('span.tc-ic', { html: liveIcon(route) }), h('b', title), h('span', desc));

export function render(main) {
  setTitle('');
  let from = store.pref('origin') || '';
  let to = '';
  let picked = false; // has the visitor chosen a "From" themselves?
  const launch = () => { if (from && to && from !== to) { store.pref('origin', from); go('shift', [from, to]); } };
  const btn = h('button.btn.btn-primary.shift-go', { type: 'button', disabled: true, onclick: launch }, tr('See what changes'));
  const update = () => { btn.disabled = !(from && to && from !== to); };
  const fromP = countryPicker({ value: from, label: tr('From'), onChange: (v) => { from = v; picked = true; update(); }, cls: 'p-origin' });
  const toP = countryPicker({ value: to, label: tr('To'), onChange: (v) => { to = v; update(); if (from && to) btn.focus(); }, cls: 'p-dest' });
  update();
  // start from where the visit comes from, unless a choice was made first
  visitorCountry().then((id) => {
    if (!id || !DB.byId[id] || picked || !fromP.isConnected || fromP.contains(document.activeElement)) return;
    from = id;
    fromP.set(id);
    update();
  });
  const search = combobox({ placeholder: tr('Search countries, maps, data'), ariaLabel: tr('Search the atlas'), keepOpenOnEmpty: false, source: siteSource, onSelect: (it) => siteSelect(it) });
  search.classList.add('home-search');

  main.appendChild(h('div.home',
    h('section.hero', h('div.page.hero-grid',
      h('div.hero-text',
        h('h1', tr('How the world lives')),
        h('p.lede', tr('Compare countries on money, health, work, nature and daily habits: {n} countries and territories, from open sources.', { n: number(DB.entities.length) })),
        search,
        h('p.hero-try', h('span', tr('Try')), examples().map(([href, label]) => h('a', { href }, label))),
        h('div.home-move',
          h('h2', tr('Moving or travelling?')),
          h('div.launch-bar', { role: 'group', 'aria-label': tr('See what changes between two countries') },
            h('div.lb-field', h('span.lb-l', tr('From')), fromP),
            h('div.lb-field', h('span.lb-l', tr('To')), toP),
            btn))),
      h('div.hero-globe', heroGlobe({ routes: [[[-47.9, -15.8], [-9.1, 38.7]], [[-77, 38.9], [139.7, 35.7]], [[77.2, 28.6], [54.4, 24.5]], [[-0.1, 51.5], [149.1, -35.3]]], onPick: (id) => go('explore', [id]), effects: true })))),
    h('div.page.home-rest',
      worldNow(),
      h('section.home-tools',
        h('h2.sub-h', tr('All tools')),
        h('div.tools-grid',
          h('div.tools-main', TOOLS.filter(([route]) => route !== 'data').map(toolCard)),
          // where the numbers come from, and how to take them away: set apart from the tools
          h('div.tools-side',
            h('a.tool-card.tool-sources.ai-host', { href: '#/sources', dataset: { view: 'sources' } }, h('span.tc-ic', { html: liveIcon('sources') }), h('b', tr('Sources')), h('span', tr('Where every number comes from.'))),
            TOOLS.filter(([route]) => route === 'data').map(toolCard)))))));
}
