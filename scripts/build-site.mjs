// Website pages for search engines (worldshift.org). Every page is the full app
// (shared /assets files) with its own title, description, canonical URL, Open Graph tags,
// structured data and a prerendered summary that is shown when JavaScript is off:
//   /                        home              /countries          all countries
//   /countries/<slug>        one country       /passports          passport ranking
//   /passports/<slug>        one passport      /shift, /map, ...   the other sections
// Files are written as <path>.html, which Cloudflare Pages and GitHub Pages serve at <path>
// without a trailing slash. Any other path falls back to index.html on Cloudflare Pages (no
// 404.html), and the app renders it. Also writes sitemap.xml, robots.txt, the web manifest,
// favicon.svg and og.png.
import { MAPS } from '../src/js/maplayers.js';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, PROCESSED, readJSON } from './lib/util.mjs';
import { SITE, HOME_META, headTags, FAVICON } from './lib/site-meta.mjs';
import { slug } from '../src/js/slug.js';
import { INDEXED, prefixOf } from '../src/js/i18n.js';
import { PAGES, REPO, inline } from '../src/js/sitepages.js';

export { SITE, slug };
const OUT = path.join(ROOT, 'dist');
const P = (f) => readJSON(path.join(PROCESSED, f));

const meta = P('meta.json');
const entities = P('entities.json');
const values = P('values.json');
const standards = P('standards.json');
const extras = P('extras.json');
const visas = P('visas.json');
const guides = P('guides.json');
const flags = P('flags.json');
const byId = Object.fromEntries(entities.map((e) => [e.id, e]));

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = new Intl.NumberFormat('en-US');
const num = (v, d = 0) => new Intl.NumberFormat('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }).format(v);
const big = (v) => (v >= 1e9 ? `${num(v / 1e9, 2)} billion` : v >= 1e6 ? `${num(v / 1e6, 1)} million` : nf.format(Math.round(v)));
const listText = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const v = (ind, id) => values[ind]?.[id];
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const offset = (m) => `UTC${m < 0 ? '−' : '+'}${Math.floor(Math.abs(m) / 60)}${Math.abs(m) % 60 ? ':' + String(Math.abs(m) % 60).padStart(2, '0') : ''}`;
const flagSVG = (id) => flags[id] || '';
const cUrl = (id) => `/countries/${slug(byId[id].name)}`;
const pUrl = (id) => `/passports/${slug(byId[id].name)}`;
const crumbs = (items) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + url })) });
const crumbLine = (items) => `<p class="crumbs">${items.map(([n, u], i) => (i < items.length - 1 ? `<a href="${u}">${esc(n)}</a>` : esc(n))).join(' / ')}</p>`;

let page;
const urls = [];
function write(urlPath, { title, description, jsonld = [], content, type }) {
  const file = urlPath === '/' ? 'index.html' : `${urlPath.slice(1)}.html`;
  const f = path.join(OUT, file);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, page({ head: headTags({ title, description, path: urlPath, jsonld, type }), content }));
  urls.push(urlPath);
}

// ── Country pages ────────────────────────────────────────────────────────
function countryPage(e) {
  const s = standards[e.id] || {};
  const g = guides[e.id];
  const c = s.currencies?.[0];
  const pop = v('pop', e.id), gdp = v('gdp_pc_ppp', e.id), life = v('life_exp', e.id), temp = v('temp_mean', e.id);
  const laws = extras.laws?.[e.id] || {};
  const fm = extras.freeMove?.[e.id];
  const visaFree = visas[e.id] ? Object.values(visas[e.id].d).filter(([k]) => k === 'F' || k === 'N').length : null;
  const inbound = Object.entries(visas).filter(([pid, p]) => pid !== e.id && p.d[e.id] && ['F', 'N'].includes(p.d[e.id][0])).length;
  const em = (s.emergency || []).map((x) => x.n + (x.roles[0] ? ` (${x.roles[0]})` : '')).slice(0, 5);
  const facts = [
    ['Capital', s.capitals?.map((x) => x.name).join(', ')],
    ['Population', pop && `${big(pop[0])} (${pop[1]})`],
    ['Official languages', s.languages?.official.map((l) => l.name).join(', ')],
    ['Currency', c && `${c.name} (${c.code}), written ${c.example}`],
    ['Driving side', s.driving && s.driving[0].toUpperCase() + s.driving.slice(1)],
    ['Plugs and voltage', s.plugs && `Type ${s.plugs.join(', ')}${s.voltage ? `, ${s.voltage.join('/')} V` : ''}${s.frequency ? ` ${s.frequency.join('/')} Hz` : ''}`],
    ['Emergency numbers', em.join(', ')],
    ['Calling code', s.phone && `+${s.phone.cc}`],
    ['Time zone', s.timezones && s.timezones.offsets.map(offset).join(', ')],
    ['Date format', s.date && `${s.date.short} (${s.date.order.split('').join('/')})`],
    ['Week starts on', s.firstDay != null && WD[s.firstDay]],
    ['Weekend', s.weekend && (s.weekend[0] === s.weekend[1] ? WD[s.weekend[0]] : `${WD[s.weekend[0]]} and ${WD[s.weekend[1]]}`)],
    ['Measurement', s.measurement && `${s.measurement === 'metric' ? 'Metric' : s.measurement === 'US' ? 'US customary' : 'Imperial and metric'}, ${s.temperature === 'fahrenheit' ? '°F' : '°C'}`],
    ['Paper size', s.paper],
    ['Minimum paid leave', laws.leave && `${laws.leave.days}${laws.leave.later ? ` to ${laws.leave.later}` : ''} working days${laws.leave.holidays ? ` plus ${laws.leave.holidays} public holidays` : ''}`],
    ['GDP per person (PPP)', gdp && `$${nf.format(Math.round(gdp[0]))} (${gdp[1]})`],
    ['Life expectancy', life && `${num(life[0], 1)} years (${life[1]})`],
    ['Average temperature', temp && `${num(temp[0], 1)} °C`],
    ['Passport', visaFree != null && `Visa-free to ${visaFree} destinations`],
    ['Freedom of movement', fm && `${Object.keys(fm).length} other countries`],
  ].filter(([, x]) => x !== undefined && x !== null && x !== '' && x !== false);

  const desc = `Practical guide to ${e.name}: ${[s.driving && `drives on the ${s.driving}`, s.plugs && `type ${s.plugs.join('/')} plugs`, c && `${c.name}`, em[0] && `emergency ${em[0].split(' ')[0]}`, visaFree != null && `passport visa-free to ${visaFree} countries`].filter(Boolean).join(', ')}, plus customs, climate and key figures.`;
  const air = extras.airports?.[e.id]?.slice(0, 3).map((a) => `${a.city.replace(/\s*\(.*$/, '').replace(/,.*$/, '')} (${a.iata})`);
  const respect = g?.respect?.parts?.slice(0, 2).map((p) => `${p.title ? `<h3>${esc(p.title)}</h3>` : ''}${p.text.split('\n').map((t) => `<p>${esc(t)}</p>`).join('')}`).join('') || '';
  const neighbours = (e.neighbors || []).filter((n) => byId[n]).slice(0, 8);

  const content = `
${crumbLine([['WorldShift', '/'], ['Countries', '/countries'], [e.name]])}
<div class="seo-head"><span class="seo-flag">${flagSVG(e.id)}</span><div><h1>${esc(e.name)}</h1><p>${esc([e.subregion, e.continent].filter(Boolean).join(', '))}</p></div></div>
${g?.intro ? `<p class="seo-lead">${esc(g.intro.split('\n')[0])}</p>` : ''}
<h2>Key facts</h2>
<table><tbody>${facts.map(([k, x]) => `<tr><th>${esc(k)}</th><td>${esc(x)}</td></tr>`).join('')}</tbody></table>
<h2>Arriving and getting around</h2>
<p>${[inbound ? `Citizens of ${inbound} countries can visit ${esc(e.name)} without a visa.` : '', fm ? `Its citizens have freedom of movement in ${Object.keys(fm).length} other countries.` : '', air?.length ? `Main airports: ${esc(listText(air))}.` : '', s.driving ? `Traffic drives on the ${s.driving}.` : '', laws.roadConventions ? `${esc(e.name)} is a party to the ${laws.roadConventions.join(' and ')} UN Convention on Road Traffic.` : ''].filter(Boolean).join(' ')}</p>
${respect ? `<h2>Customs and etiquette</h2>${respect}<p class="seo-note">Excerpt from <a href="${esc(g.url)}?oldid=${g.revid}">Wikivoyage, “${esc(g.title)}”</a>, by Wikivoyage contributors, CC BY-SA 4.0 (shortened).</p>` : ''}
${neighbours.length ? `<h2>Compare with neighbouring countries</h2><ul>${neighbours.map((n) => `<li><a href="/shift/${e.id}/${n}">${esc(e.name)} to ${esc(byId[n].name)}</a></li>`).join('')}</ul>` : ''}
<p><a href="${pUrl(e.id)}">Passport of ${esc(e.name)}</a> · <a href="/compare/${e.id}">Compare with other countries</a></p>`;

  write(cUrl(e.id), {
    title: `${e.name}: practical guide, customs, plugs, money and visas | WorldShift`,
    description: desc,
    content,
    jsonld: [crumbs([['WorldShift', '/'], ['Countries', '/countries'], [e.name, cUrl(e.id)]]),
      { '@context': 'https://schema.org', '@type': 'Country', name: e.name, identifier: e.id, ...(s.capitals?.[0] ? { containsPlace: { '@type': 'City', name: s.capitals[0].name } } : {}) }],
  });
}

// ── Passport pages ───────────────────────────────────────────────────────
const GROUPS = [['free', 'Visa-free', ['F', 'N']], ['easy', 'Visa on arrival or online', ['A', 'E']], ['req', 'Visa required before travel', ['R']], ['no', 'Refused or restricted', ['S', 'X']]];
function passportScores() {
  const rows = Object.entries(visas).filter(([id]) => byId[id]).map(([id, p]) => {
    const c = { free: 0, easy: 0, req: 0, no: 0 };
    for (const [k] of Object.values(p.d)) for (const [g, , codes] of GROUPS) if (codes.includes(k)) c[g]++;
    return { id, ...c, fom: Object.keys(extras.freeMove?.[id] || {}).length };
  });
  rows.sort((a, b) => b.free - a.free || b.fom - a.fom || b.easy - a.easy || byId[a.id].name.localeCompare(byId[b.id].name)); // same order as the app
  let last = null, rank = 0;
  rows.forEach((r, i) => { const k = `${r.free}|${r.fom}|${r.easy}`; if (k !== last) { rank = i + 1; last = k; } r.rank = rank; });
  return rows;
}

function passportPage(r, total) {
  const e = byId[r.id];
  const p = visas[r.id];
  const lists = GROUPS.map(([, label, codes]) => [label, Object.entries(p.d).filter(([d, x]) => byId[d] && codes.includes(x[0])).sort((a, b) => byId[a[0]].name.localeCompare(byId[b[0]].name))]).filter(([, l]) => l.length);
  const fm = extras.freeMove?.[r.id];
  const agName = Object.fromEntries((extras.freeMoveAgreements || []).map((a) => [a.id, a.name]));
  const content = `
${crumbLine([['WorldShift', '/'], ['Passports', '/passports'], [e.name]])}
<div class="seo-head"><span class="seo-flag">${flagSVG(r.id)}</span><div><h1>Passport of ${esc(e.name)}</h1><p>Ranked ${r.rank} of ${total} by visa-free access</p></div></div>
<p class="seo-lead">Holders of an ordinary passport from ${esc(e.name)} can visit ${r.free} destinations without a visa and ${r.easy} more with a visa on arrival or an online visa. ${r.req} destinations require a visa in advance.${fm ? ` Citizens also have freedom of movement (the right to live and work) in ${Object.keys(fm).length} other countries (${esc(listText([...new Set(Object.values(fm).flat())].map((a) => agName[a] || a)))}).` : ''}</p>
${lists.map(([label, l]) => `<h2>${esc(label)} (${l.length})</h2><ul class="seo-cols">${l.map(([d, x]) => `<li><a href="${cUrl(d)}">${esc(byId[d].name)}</a>${x[1] ? ` <span>${esc(x[1])}</span>` : ''}</li>`).join('')}</ul>`).join('\n')}
<p class="seo-note">Visa rules from <a href="https://en.wikipedia.org/w/index.php?oldid=${p.rev}">Wikipedia, “${esc(p.title)}”</a> (CC BY-SA 4.0), mostly citing Timatic, for short visits with an ordinary passport. Rules change often: confirm with official sources before travelling.</p>
<p><a href="${cUrl(r.id)}">Guide to ${esc(e.name)}</a> · <a href="/passports">All passports</a></p>`;
  write(pUrl(r.id), {
    title: `Passport of ${e.name}: ${r.free} visa-free countries, ranked ${r.rank} of ${total} | WorldShift`,
    description: `Where can you travel with a passport from ${e.name}? Visa-free to ${r.free} destinations, ${r.easy} more with a visa on arrival or eVisa. Full list, map and ranking.`,
    content,
    jsonld: [crumbs([['WorldShift', '/'], ['Passports', '/passports'], [e.name, pUrl(r.id)]])],
  });
}

// Other sections of the app: title, description and a short summary for each
const SECTIONS = [
  ['shift', 'Shift: what changes when you move to another country', 'Pick where you live and where you are going: WorldShift shows what changes in money, prices, work, driving, plugs, dates, climate, customs and visas.'],
  ['compare', 'Compare countries side by side', 'Compare up to five countries on more than 180 indicators: income, prices, health, education, work, environment, safety and everyday standards.'],
  ['maps', 'World map of everyday life', 'Interactive world map of more than 180 indicators and everyday standards, plus maps of earthquakes, volcanoes, climate, night lights, languages and more, and the true size of countries.'],
  ['rankings', 'Country rankings', 'Rank every country on more than 180 indicators from open data, with sources and years for every value.'],
  ['timeline', 'How countries changed over time', 'Charts of how countries changed over decades: income, life expectancy, emissions, population and more, from open data.'],
  ['twin', 'Country twins: which countries are most alike', 'Find the countries most similar to any country across income, health, education, climate and everyday life.'],
  ['quiz', 'Country quiz: daily and unlimited', 'A country to find every day by its shape, a daily round and an unlimited mode with photos, flags, shapes, capitals and real data.'],
  ['data', 'Data and API: download country data as CSV or JSON', 'Download any indicator for any country as CSV or JSON, or use the free static API at /api/v1/: population, income, prices, health, education, environment and more.'],
  ['sources', 'Sources and method', 'Every source WorldShift uses, with licences, retrieval dates and how the data is processed.'],
];

// Every page in English and under the prefix of each language of INDEXED (/pt/..., /de/...). One file: about 25,000
// addresses, within the 50,000 of a sitemap. Which versions go together is said in each page (src/js/router.js).
function sitemap() {
  const entries = urls.flatMap((u) => [u, ...INDEXED.map((code) => `/${prefixOf(code)}${u === '/' ? '' : u}`)]
    .map((href) => `  <url><loc>${SITE}${href}</loc><lastmod>${meta.retrievedTo}</lastmod></url>`));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

export function buildSite(pageFn) {
  page = pageFn;
  urls.length = 0;
  for (const f of ['countries', 'passports', 'map', 'maps']) fs.rmSync(path.join(OUT, f), { recursive: true, force: true });
  for (const f of fs.readdirSync(OUT)) if (f.endsWith('.html')) fs.rmSync(path.join(OUT, f));
  const sorted = [...entities].sort((a, b) => a.name.localeCompare(b.name));
  const rows = passportScores();

  write('/', {
    ...HOME_META,
    content: `<h1>WorldShift: how the world lives</h1>
<p class="seo-lead">${esc(HOME_META.description)}</p>
<ul>${[['/shift', 'Shift: what changes when you move'], ['/countries', 'Country guides'], ['/passports', 'Passport ranking'], ['/compare', 'Compare countries'], ['/maps', 'World map'], ['/rankings', 'Rankings'], ['/quiz', 'Quiz'], ['/sources', 'Sources and method']].map(([u, l]) => `<li><a href="${u}">${l}</a></li>`).join('')}</ul>`,
  });
  for (const [id, title, description] of SECTIONS) write(`/${id}`, { title: `${title} | WorldShift`, description, content: `${crumbLine([['WorldShift', '/'], [title]])}<h1>${esc(title)}</h1><p class="seo-lead">${esc(description)}</p>` });

  // the pages about the site itself
  const rich = (text) => inline(text).map((x) => (typeof x === 'string' ? esc(x) : x.mail ? 'address shown with JavaScript on' : `<a href="${esc(x.href)}">${esc(x.text)}</a>`)).join('');
  for (const [id, p] of Object.entries(PAGES)) {
    const body = p.sections.map(([, title, blocks]) => `<h2>${esc(title)}</h2>${blocks.map((b) => (Array.isArray(b) ? `<ul>${b.map((x) => `<li>${rich(x)}</li>`).join('')}</ul>` : `<p>${rich(b)}</p>`)).join('')}`).join('\n');
    write(`/${id}`, {
      title: `${p.title} | WorldShift`, description: p.description, type: 'website',
      content: `${crumbLine([['WorldShift', '/'], [p.title]])}<h1>${esc(p.title)}</h1><p class="seo-lead">${rich(p.lead)}</p>${p.updated ? `<p>Last changed on ${esc(p.updated)}</p>` : ''}${body}`,
      jsonld: [crumbs([['WorldShift', '/'], [p.title, `/${id}`]])],
    });
  }

  // one page for each special map (/map/earthquakes, /map/truesize, ...)
  for (const m of Object.values(MAPS)) {
    const title = m.kind === 'tool' ? `${m.label}: interactive world map` : m.kind === 'planet' ? `${m.label}: interactive diagram` : m.kind === 'three' ? `${m.label}: interactive 3D globe` : `${m.label} map of the world`;
    const description = m.desc || 'Drag countries across the world map to compare their true size, free of the distortion of the Mercator projection.';
    write(`/maps/${m.id}`, { title: `${title} | WorldShift`, description, content: `${crumbLine([['WorldShift', '/'], ['World map', '/maps'], [m.label]])}<h1>${esc(title)}</h1><p class="seo-lead">${esc(description)}</p>`, jsonld: [crumbs([['WorldShift', '/'], ['World map', '/maps'], [m.label, `/maps/${m.id}`]])] });
  }

  for (const e of sorted) countryPage(e);
  const byCont = {};
  for (const e of sorted) (byCont[e.continent] ||= []).push(e);
  write('/countries', {
    title: `Country guides: everyday life in ${entities.length} countries and territories | WorldShift`,
    description: `Practical guides to ${entities.length} countries and territories: plugs, driving side, money, emergency numbers, visas, customs, climate and key figures from open data.`,
    content: `${crumbLine([['WorldShift', '/'], ['Countries']])}<h1>Country guides</h1><p class="seo-lead">Practical facts and cultural notes for every country, built from open data.</p>${Object.keys(byCont).sort().map((c) => `<h2>${esc(c)}</h2><ul class="seo-cols">${byCont[c].map((e) => `<li><a href="${cUrl(e.id)}">${esc(e.name)}</a></li>`).join('')}</ul>`).join('')}`,
    jsonld: [crumbs([['WorldShift', '/'], ['Countries', '/countries']])],
  });

  for (const r of rows) passportPage(r, rows.length);
  write('/passports', {
    title: `Passport ranking ${meta.datasetVersion.slice(0, 4)}: visa-free access for ${rows.length} passports | WorldShift`,
    description: `All ${rows.length} passports ranked by the number of destinations their holders can visit without a visa, with visa on arrival, eVisa and freedom of movement counts. Combine passports to see dual citizenship access.`,
    content: `${crumbLine([['WorldShift', '/'], ['Passports']])}<h1>Passport ranking</h1><p class="seo-lead">Passports ranked by visa-free access for short visits; ties go to freedom of movement, then to visa on arrival or online. Passports equal on all three share a rank. Visa rules from Wikipedia (CC BY-SA 4.0).</p>
<table><thead><tr><th>Rank</th><th>Passport</th><th>Visa-free</th><th>On arrival or online</th><th>Visa required</th><th>Freedom of movement</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${r.rank}</td><td><a href="${pUrl(r.id)}">${esc(byId[r.id].name)}</a></td><td>${r.free}</td><td>${r.easy}</td><td>${r.req + r.no}</td><td>${r.fom || ''}</td></tr>`).join('')}</tbody></table>`,
    jsonld: [crumbs([['WorldShift', '/'], ['Passports', '/passports']])],
  });

  // assets
  fs.rmSync(path.join(OUT, 'index'), { recursive: true, force: true });
  fs.writeFileSync(path.join(OUT, 'favicon.svg'), FAVICON);
  fs.writeFileSync(path.join(OUT, 'site.webmanifest'), JSON.stringify({ name: 'WorldShift', short_name: 'WorldShift', description: 'How the world lives: countries compared with open data.', start_url: '/', display: 'standalone', background_color: '#0b1220', theme_color: '#0b1220', id: '/', lang: 'en', icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' }, { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] }, null, 1));
  fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /embed/\n\nSitemap: ${SITE}/sitemap.xml\n`);
  fs.writeFileSync(path.join(OUT, 'sitemap.xml'), sitemap());
  // how to report a security problem (RFC 9116); the date moves with every data update
  const expires = new Date(Date.parse(meta.retrievedTo) + 364 * 86400000).toISOString().replace(/\.\d+/, '');
  fs.mkdirSync(path.join(OUT, '.well-known'), { recursive: true });
  fs.writeFileSync(path.join(OUT, '.well-known', 'security.txt'), `Contact: ${REPO}/security/advisories/new\nContact: ${SITE}/contact\nExpires: ${expires}\nPreferred-Languages: en, pt\nPolicy: ${REPO}/blob/main/SECURITY.md\nCanonical: ${SITE}/.well-known/security.txt\n`);
  const og = path.join(ROOT, 'src', 'assets', 'og.png');
  if (fs.existsSync(og)) fs.copyFileSync(og, path.join(OUT, 'og.png'));
  return urls.length;
}
