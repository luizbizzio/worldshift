// What the site-wide searches (top bar and home page) find: countries, indicators and maps.
import { DB, searchEntities, searchIndicators, visaPassports, normalize } from './data.js';
import { go, route as currentRoute } from './router.js';
import { h, icon, flag } from './ui.js';
import { tr } from './i18n.js';
import { shownMaps } from './maplayers.js';

export const searchMark = (name) => h('span', { html: icon(name), style: { width: '18px', display: 'inline-flex', color: 'var(--faint)' } });

export function siteSource(q) {
  const text = normalize(q.trim());
  const countries = searchEntities(q, 8).map((e) => ({ kind: 'c', id: e.id, label: e.name, hint: tr(e.continent), node: flag(e.id) })); // i18n-data
  const inds = searchIndicators(q, 6).map((i) => ({ kind: 'i', id: i.id, label: i.label, hint: DB.categories.find((c) => c.id === i.cat)?.label, node: searchMark('rankings') }));
  const maps = text.length >= 2 ? shownMaps().filter((m) => normalize(tr('{label} map', { label: m.label })).includes(text)).slice(0, 5).map((m) => ({ kind: 'm', id: m.id, label: m.label, hint: tr('Map'), node: searchMark(m.icon) })) : [];
  return [{ label: tr('Countries'), items: countries }, { label: tr('Indicators'), items: inds }, { label: tr('Maps'), items: maps }];
}

export function siteSelect(it) {
  // on the passport pages, a country opens its passport; elsewhere its guide
  if (it.kind === 'c') go(currentRoute()?.view === 'passports' && visaPassports()[it.id] ? 'passports' : 'explore', [it.id]);
  else if (it.kind === 'i') go('rankings', [it.id]);
  else if (it.kind === 'm') go('map', [it.id]);
  else go(it.id);
}
