#!/usr/bin/env node
// End-to-end tests of the built website (dist/) in a real headless browser, driven through the
// Chrome DevTools Protocol with Node's built-in WebSocket (no extra dependencies). The site is
// served locally the way Cloudflare Pages serves it. Requires Chrome, Chromium or Edge; set
// CHROME_PATH to override.
//
// Checks: every route renders without console errors or exceptions, navigation and the
// back button work, no request leaves the site, mobile layouts do not overflow
// horizontally, and the site keeps working offline after the first visit.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT } from '../../scripts/lib/util.mjs';

/** A value written into the code that the page runs: JSON with the characters that could end a script written as escapes. */
const lit = (v) => JSON.stringify(v).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
import { startSite } from '../../scripts/lib/static.mjs';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
].filter(Boolean);

const browserPath = CANDIDATES.find((p) => fs.existsSync(p));
if (!browserPath) {
  console.error('No Chrome/Chromium/Edge found. Set CHROME_PATH to run the end-to-end tests.');
  process.exit(2);
}
const dist = path.join(ROOT, 'dist');
if (!fs.existsSync(path.join(dist, 'index.html'))) { console.error('dist/ missing: run npm run build'); process.exit(2); }
const site = await startSite(dist);

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'worldshift-e2e-'));
const proc = spawn(browserPath, ['--headless=new', '--disable-gpu', '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsURL = await new Promise((resolve, reject) => {
  let buf = '';
  const t = setTimeout(() => reject(new Error('browser did not start')), 20000);
  proc.stderr.on('data', (d) => {
    buf += d;
    const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
    if (m) { clearTimeout(t); resolve(m[1]); }
  });
});

// ── Minimal CDP client ──────────────────────────────────────────────────────
const ws = new WebSocket(wsURL);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const pending = new Map();
const listeners = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  } else if (msg.method) for (const l of listeners) l(msg);
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params, sessionId }));
});

const results = [];
let failures = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failures++;
  console.log(`${ok ? '  ok ' : 'FAIL '} ${name}${detail ? ' — ' + detail : ''}`);
}

async function newPage({ mobile = false, context } = {}) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', ...(context ? { browserContextId: context, newWindow: true } : {}) });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  const errors = [];
  const requests = [];
  listeners.push((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(msg.params.entry.text);
    if (msg.method === 'Network.requestWillBeSent') requests.push(msg.params.request.url);
  });
  await S('Runtime.enable'); await S('Log.enable'); await S('Network.enable'); await S('Page.enable');
  // metric units whatever the language of the machine running the tests (US English would get imperial ones)
  await S('Page.addScriptToEvaluateOnNewDocument', { source: "try { if (!localStorage.getItem('worldshift:v1')) localStorage.setItem('worldshift:v1', JSON.stringify({ prefs: { units: { sys: 'metric' } } })); } catch {}" });
  if (mobile) await S('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
  else await S('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const evaluate = async (expr) => {
    const r = await S('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const waitFor = async (expr, timeout = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      // while a page is being replaced its document can be missing for a moment: try again
      if (await evaluate(`!!(${expr})`).catch(() => false)) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  };
  /** Follows an internal "#/..." link, as a click in the app would. */
  const open = (hash) => evaluate(`(() => { const a = document.createElement('a'); a.href = ${lit(hash)}; document.body.appendChild(a); a.click(); a.remove(); })()`);
  return { S, evaluate, waitFor, open, errors, requests, close: () => send('Target.closeTarget', { targetId }) };
}

// Every map page has the same layout: the map with its choices on it (Map | Globe first where there is a globe) at the upper
// left and at most one time line along its foot, then the legend and the description.
const LAYOUT = `(() => {
  const p = document.querySelector(".mx .mapview");
  if (!p) return false;
  const kids = [...p.children], shown = (e) => !!e && e.getClientRects().length > 0, top = (e) => e.getBoundingClientRect().top;
  const box = kids.find((c) => c.matches(".map-wrap, .ts-map, .au-box"));
  if (!box) return false;
  const rows = [...p.querySelectorAll(".ml-controls, .mv-controls")], lines = [...p.querySelectorAll(".ml-timeline")].filter(shown);
  const r = box.getBoundingClientRect(), within = (e) => { const b = e.getBoundingClientRect(); return b.left >= r.left && b.right <= r.right && b.top >= r.top && b.bottom <= r.bottom; };
  const legend = kids.find((c) => shown(c) && c.matches(".map-legend, .ml-legend, .ml-scale, .ml-zones, .ts-chips"));
  const desc = kids.find((c) => c.matches(".ml-desc"));
  const sw = document.querySelector(".mx .map-views");
  // the switch of flat map and globe stands in the corner of the map
  return rows.length <= 1 && lines.length <= 1 && shown(box)
    && (!sw || (box.contains(sw) && Math.abs(top(sw) - top(box) - 10) < 3))
    && (!lines[0] || (!!lines[0].closest(".map-hud") && within(lines[0]) && top(lines[0]) < (r.top + r.bottom) / 2))
    && (!rows[0] || (!!rows[0].closest(".map-hud") && [...rows[0].children].filter(shown).every((e) => within(e) && top(e) < (r.top + r.bottom) / 2)))
    && (!legend || top(legend) > top(box))
    && (!desc || top(desc) > top(box));
})()`;
const LAYOUT_MAPS = ['knownworld', 'timezones?era=sun', 'livestock', 'permafrost', 'radio', 'seafloor', 'waterchange', 'waterchange?of=aral', 'groundwater', 'groundwater?by=trend', 'bourses', 'multinationals', 'stockmarkets', 'newbusiness', 'remoteness', 'tsunamis?era=wave', 'tides?era=now', 'journeys', 'migration', 'cyclones?era=season', 'skyscrapers', 'metros', 'hospitals', 'hospitals?era=time', 'heritage', 'stadiums', 'dams', 'aircraft', 'bloodtypes', 'healthreach', 'mothers', 'treatment', 'power?d=1990', 'launchsites?d=1969', 'earthquakes?p=deaths', 'eruptions?era=time', 'coalmines?by=workers', 'airports?by=height', 'tsunamis', 'steel?d=1990', 'covid?look=colours', 'sealevel', 'covid', 'covid?by=vaccinated', 'malaria', 'currents', 'ecoregions', 'faults', 'eclipses', 'minerals', 'ships', 'soils', 'forestloss', 'cropareas', 'waterstress', 'pipelines', 'oilgas', 'steel', 'power?s=planned', 'lightpollution', 'cells', 'fishing', 'earthquakes?view=3d', 'topo?view=3d', 'moon', 'mars', 'stars3d', 'orbits?view=3d', 'speed', 'shaking', 'air', 'geoid', 'popdensity?view=3d', 'inside', 'atmosphere', 'seas', 'vegetation', '', 'military', 'landlocked', 'std:driving', 'climate', 'haze', 'heritage', 'earthquakes', 'railways', 'fires', 'floods', 'species', 'photo', 'aurora', 'history', 'knownworld', 'signlanguages', 'paleo', 'constellations', 'speakers', 'daynight', 'antipodes', 'truesize', 'orbits'];

const ROUTES = [
  ['#/', 'document.querySelector(".launch-bar") && document.querySelector(".home-search input") && document.querySelectorAll(".tools-grid .tool-card").length === 11 && document.querySelectorAll(".tools-grid .ai").length === 11 && document.querySelector(".tool-sources") && !document.querySelector(".hp-card") && document.querySelector(".globe .gl-land")'],
  ['#/explore', 'document.querySelectorAll(".country-tile").length >= 200'],
  ['#/explore/FR', 'document.querySelector(".profile-head h1")?.textContent === "France" && document.querySelectorAll(".g-topics a").length >= 10 && document.querySelectorAll(".glance .gl").length >= 6'],
  ['#/explore/FR?topic=people-and-customs', 'document.querySelector(".g-topics a[aria-current]")?.textContent === "People and customs" && document.querySelector(".wv-credit")'],
  ['#/explore/TV', 'document.querySelector(".profile-head h1")?.textContent === "Tuvalu"'],
  ['#/explore/XK', 'document.querySelector(".profile-head h1")?.textContent === "Kosovo"'],
  ['#/shift/US/JP', '/drives on the left/.test(document.querySelector(".s2-check")?.textContent || "") && document.querySelectorAll(".s2-changes .change").length >= 5 && document.querySelectorAll(".s2-pill").length >= 4'],
  ['#/shift/US/JP?tab=guide&topic=weather', '/warmer|colder|as warm/.test(document.querySelector("main").textContent)'],
  ['#/shift/BR/PT?tab=guide', 'document.querySelectorAll(".g-topics a").length >= 8'],
  ['#/shift/BR/PT?tab=guide&topic=customs-in-portugal', 'document.querySelector(".wv")'],
  ['#/shift', 'document.querySelector(".sec-head") && document.querySelector(".s2-start .s2-bar") && !document.querySelector(".chip")'],
  ['#/shift/BR/PT?tab=money', 'document.querySelector(".pp") && document.querySelector(".price-chart")'],
  ['#/shift/US/JP?tab=guide&topic=getting-there', 'document.querySelectorAll(".clock2").length === 2 && document.querySelector(".route-map")'],
  ['#/shift/BR/US', '/Visa required/.test(document.querySelector(".visa")?.textContent || "")'],
  ['#/explore/BR', 'document.querySelector(".advisory") && document.querySelectorAll(".ib-cities li").length >= 3 && document.querySelector(".infobox") && document.querySelector(".pass-bar") && document.querySelectorAll(".ws-row").length >= 8'],
  ['#/explore/BR?topic=climate', 'document.querySelector(".daylight-year")'],
  ['#/explore/BR?topic=people-and-customs', 'document.querySelector(".rel-bar") && document.querySelector(".picto")'],
  ['#/shift/US/JP?tab=work', 'document.querySelectorAll(".pair").length >= 5 && document.querySelector(".tab[aria-selected=true]").textContent === "Work"'],
  ['#/explore/FR?tab=data', 'document.querySelectorAll("details.cat").length === 13'],
  ['#/shift/GB/IE', 'document.querySelector(".s2-head") && document.querySelector(".s2-same li")'],
  ['#/compare/US,DE,JP,BR', 'document.querySelectorAll(".cmp2-row").length > 100 && document.querySelectorAll(".cmp2-row")[0].querySelectorAll(".cmp2-dot").length === 4 && document.querySelectorAll(".cmp2-cat-select option").length === 14 && document.querySelector(".cmp2-panel")'],
  ['#/compare/US,DE,JP,BR?v=table', 'document.querySelectorAll(".compare-table thead th.v").length === 4 && document.querySelectorAll(".compare-table tbody tr").length > 100'],
  ['#/compare/US,DE,JP,BR?cat=standards', 'document.querySelectorAll("tr.differs").length > 3'],
  ['#/rankings/life_exp', 'document.querySelectorAll(".rk").length > 180'],
  ['#/rankings/pop?y=1990&r=c:Africa', 'document.querySelectorAll(".rk").length > 40'],
  ['#/passports?by=weighted', 'document.querySelectorAll("a.pp-tr .pp-pts").length > 190 && /weights are chosen/.test(document.querySelector(".pp-how").textContent)'],
  ['#/passports?by=open', '(() => { const v = [...document.querySelectorAll("a.pp-tr")].slice(0, 30).map((r) => +r.querySelector(".pp-free").textContent + +r.querySelector(".pp-easy").textContent); return v.length === 30 && v.every((x, i) => !i || v[i - 1] >= x); })()'],
  ['#/timeline/gdp_pc_ppp/CN,IN,US', 'document.querySelector(".timeline-chart svg .series") && !document.querySelector(".series.bridge")'],
  ['#/timeline/literacy/BR,IN,PT?gaps=1', 'document.querySelector(".timeline-chart svg .series.bridge") && /Dashed lines/.test(document.querySelector(".timeline-chart").textContent)'],
  ['#/map/gdp_pc_ppp', 'document.querySelectorAll(".map-svg path[data-id]").length > 200'],
  ['#/map/std:driving', 'document.querySelectorAll(".map-legend .legend span").length >= 2'],
  ['#/twin/DE', 'document.querySelectorAll(".tw2-list > li").length === 12 && document.querySelector(".tw2-pair")'],
  ['#/twin/DE?mode=opposite', 'document.querySelectorAll(".tw2-list > li").length === 12 && parseInt(document.querySelector(".tw2-score b").textContent) < 30'],
  ['#/map/life_exp', 'document.querySelector(".mv-range") && document.querySelector(".mv-bar")'],
  ['#/data?i=life_exp&c=BR,PT', 'document.querySelectorAll(".dx-table tbody tr").length === 2 && document.querySelectorAll(".dx-api li").length >= 6'],
  ['#/quiz/flags?seed=3', 'document.querySelector(".qz-type-in") && document.querySelector(".qz-flag")'],
  ['#/quiz/shapes?seed=3', 'document.querySelector(".qz-type-in") && document.querySelector(".qz-shape-svg")'],
  ['#/quiz/map?seed=3', 'document.querySelector(".qz-type-in") && document.querySelector(".qz-mapbox .map-svg") && /\\/ 195/.test(document.querySelector(".qzm-stats").textContent) && document.querySelector(".qzm-stats .qz-clock")'],
  ['#/quiz/map?seed=3&r=Oceania', '/\\/ 14/.test(document.querySelector(".qzm-stats")?.textContent || "")'],
  ['#/quiz?seed=7', 'document.querySelectorAll(".quiz-opt").length >= 2'],
  ['#/passports', 'document.querySelectorAll("a.pp-tr").length >= 180'],
  ['#/passports?v=map', 'document.querySelectorAll(".pp-map path[data-id]").length > 150'],
  ['#/passports/BR', 'document.querySelectorAll(".pp-group").length >= 3 && document.querySelector(".pp-cover") && document.querySelectorAll(".pp-map path[data-id]").length > 150'],
  ['#/passports/FR', '!document.querySelector(".pp-fom") && /Freedom of movement/.test(document.querySelector(".pp-stats").textContent)'],
  ['#/passports/BR?plus=PT', 'document.querySelectorAll(".pp-held-chip").length === 2 && document.querySelectorAll(".pp-cover").length === 2 && /if they were one passport/.test(document.querySelector(".pp-rank-line").textContent)'],
  ['#/map/truesize?c=GL:20:5,CD', 'document.querySelectorAll(".ts-item path").length === 2 && document.querySelector(".ts-land").getAttribute("d").length > 10000'],
  ['#/map/truesize', 'document.querySelectorAll(".ts-item path").length === 4 && document.querySelector(".mx-panel") && document.querySelector(".ts-add") && document.querySelector(".ts-map .map-controls")'],
  ['#/map/earthquakes', 'document.querySelectorAll(".ml-dot").length >= 4 && document.querySelectorAll(".ml-key").length === 5 && document.querySelectorAll(".ml-top tbody tr").length === 10'],
  ['#/map/eruptions', 'document.querySelectorAll(".ml-dot").length >= 5 && document.querySelector(".ml-lines").getAttribute("d").length > 1000'],
  ['#/map/tsunamis', 'document.querySelectorAll(".ml-dot").length >= 4'],
  ['#/map/airports', 'document.querySelectorAll(".ml-dot").length === 2'],
  ['#/map/power', 'document.querySelectorAll(".ml-key").length === 10'],
  ['#/map/speakers', 'document.querySelectorAll(".map-speakers path[data-id]").length > 150 && document.querySelectorAll(".ml-legend .ml-key").length >= 10'],
  ['#/map/speakers?lang=spanish&country=PY', '/Spanish is spoken/.test(document.querySelector(".ml-top h2")?.textContent || "") && document.querySelectorAll(".ml-top tbody tr").length >= 15 && document.querySelectorAll(".ml-top .chip").length >= 5 && /Spanish: 61.5%/.test(document.querySelector(".mx-card").textContent) && /Added up by WorldShift/.test(document.querySelector(".mx-card-note").textContent)'],
  ['#/map/speakers?lang=portuguese&country=BR', '/Portuguese, official/.test(document.querySelector(".mx-card ul")?.textContent || "") && /Brazil/.test(document.querySelector(".ml-top .chips").textContent)'],
  ['#/map/languages?by=status', 'document.querySelectorAll(".ml-key").length >= 6'],
  ['#/map/climate', 'document.querySelector(".map-picture image").getAttribute("href") && document.querySelectorAll(".ml-zones > button").length === 30'],
  ['#/map/rain?m=7', '/rain-2025-07/.test(document.querySelector(".map-picture image").getAttribute("href") || "") && document.querySelector(".ml-months output").textContent === "July"'],
  ...['lightning', 'airtemp', 'wind', 'snow', 'vegetation', 'seatemp', 'methane', 'plankton', 'landtemp', 'soilmoisture', 'salinity', 'carbonmonoxide', 'watervapour', 'albedo', 'nightlights', 'popdensity', 'traveltime', 'footprint'].map((m) => [`#/map/${m}`, 'document.querySelector(".map-picture image").getAttribute("href") && document.querySelector(".mv-bar")']),
  ['#/map/daynight?t=2026-06-21T12:00', '/23\.4°N/.test(document.querySelector(".ml-legend").textContent) && document.querySelectorAll(".dn-shade").length === 4'],
  ['#/map/antipodes', 'document.querySelectorAll(".an-land").length === 6 && document.querySelector(".an-base[d]") && document.querySelectorAll(".an-pair").length > 15'],
  ['#/sources?s=gibs', 'document.querySelector("#s-gibs[open]") && document.querySelectorAll(".src-row").length === Number([...document.querySelectorAll(".doc-meta div")].find((d) => /^Sources/.test(d.textContent)).querySelector("dd").textContent)'],
  ['#/map', 'document.querySelectorAll(".map-svg path[data-id]").length > 200'],
  ['#/map/std:driving', 'document.querySelectorAll(".map-legend .legend span").length >= 2'],
  ['#/twin/DE', 'document.querySelectorAll(".tw2-list > li").length === 12 && document.querySelector(".tw2-pair")'],
  ['#/twin/DE?mode=opposite', 'document.querySelectorAll(".tw2-list > li").length === 12 && parseInt(document.querySelector(".tw2-score b").textContent) < 30'],
  ['#/map/life_exp', 'document.querySelector(".mv-range") && document.querySelector(".mv-bar")'],
  ['#/data?i=life_exp&c=BR,PT', 'document.querySelectorAll(".dx-table tbody tr").length === 2 && document.querySelectorAll(".dx-api li").length >= 6'],
  ['#/quiz/flags?seed=3', 'document.querySelector(".qz-type-in") && document.querySelector(".qz-flag")'],
  ['#/quiz/shapes?seed=3', 'document.querySelector(".qz-type-in") && document.querySelector(".qz-shape-svg")'],
  ['#/quiz/map?seed=3', 'document.querySelector(".qz-type-in") && document.querySelector(".qz-mapbox .map-svg") && /\\/ 195/.test(document.querySelector(".qzm-stats").textContent) && document.querySelector(".qzm-stats .qz-clock")'],
  ['#/quiz/map?seed=3&r=Oceania', '/\\/ 14/.test(document.querySelector(".qzm-stats")?.textContent || "")'],
  ['#/quiz?seed=7', 'document.querySelectorAll(".quiz-opt").length >= 2'],
  ['#/passports', 'document.querySelectorAll("a.pp-tr").length >= 180'],
  ['#/passports?v=map', 'document.querySelectorAll(".pp-map path[data-id]").length > 150'],
  ['#/passports/BR', 'document.querySelectorAll(".pp-group").length >= 3 && document.querySelector(".pp-cover") && document.querySelectorAll(".pp-map path[data-id]").length > 150'],
  ['#/passports/FR', '!document.querySelector(".pp-fom") && /Freedom of movement/.test(document.querySelector(".pp-stats").textContent)'],
  ['#/passports/BR?plus=PT', 'document.querySelectorAll(".pp-held-chip").length === 2 && document.querySelectorAll(".pp-cover").length === 2 && /if they were one passport/.test(document.querySelector(".pp-rank-line").textContent)'],
  ['#/map/truesize?c=GL:20:5,CD', 'document.querySelectorAll(".ts-item path").length === 2 && document.querySelector(".ts-land").getAttribute("d").length > 10000'],
  ['#/map/truesize', 'document.querySelectorAll(".ts-item path").length === 4 && document.querySelector(".mx-panel") && document.querySelector(".ts-add") && document.querySelector(".ts-map .map-controls")'],
  ['#/map/earthquakes', 'document.querySelectorAll(".ml-dot").length >= 4 && document.querySelectorAll(".ml-key").length === 5 && document.querySelectorAll(".ml-top tbody tr").length === 10'],
  ['#/map/eruptions', 'document.querySelectorAll(".ml-dot").length >= 5 && document.querySelector(".ml-lines").getAttribute("d").length > 1000'],
  ['#/map/tsunamis', 'document.querySelectorAll(".ml-dot").length >= 4'],
  ['#/map/airports', 'document.querySelectorAll(".ml-dot").length === 2'],
  ['#/map/power', 'document.querySelectorAll(".ml-key").length === 10'],
  ['#/map/speakers', 'document.querySelectorAll(".map-speakers path[data-id]").length > 150 && document.querySelectorAll(".ml-legend .ml-key").length >= 10'],
  ['#/map/speakers?lang=spanish&country=PY', '/Spanish is spoken/.test(document.querySelector(".ml-top h2")?.textContent || "") && document.querySelectorAll(".ml-top tbody tr").length >= 15 && document.querySelectorAll(".ml-top .chip").length >= 5 && /Spanish: 61.5%/.test(document.querySelector(".mx-card").textContent) && /Added up by WorldShift/.test(document.querySelector(".mx-card-note").textContent)'],
  ['#/map/speakers?lang=portuguese&country=BR', '/Portuguese, official/.test(document.querySelector(".mx-card ul")?.textContent || "") && /Brazil/.test(document.querySelector(".ml-top .chips").textContent)'],
  ['#/map/languages?by=status', 'document.querySelectorAll(".ml-key").length >= 6'],
  ['#/map/climate', 'document.querySelector(".map-picture image").getAttribute("href") && document.querySelectorAll(".ml-zones > button").length === 30'],
  ['#/map/rain?m=7', '/rain-2025-07/.test(document.querySelector(".map-picture image").getAttribute("href") || "") && document.querySelector(".ml-months output").textContent === "July"'],
  ...['lightning', 'airtemp', 'wind', 'snow', 'vegetation', 'seatemp', 'methane', 'plankton', 'landtemp', 'soilmoisture', 'salinity', 'carbonmonoxide', 'watervapour', 'albedo', 'nightlights', 'popdensity', 'traveltime', 'footprint'].map((m) => [`#/map/${m}`, 'document.querySelector(".map-picture image").getAttribute("href") && document.querySelector(".mv-bar")']),
  ['#/map/daynight?t=2026-06-21T12:00', '/23\.4°N/.test(document.querySelector(".ml-legend").textContent) && document.querySelectorAll(".dn-shade").length === 4'],
  ['#/map/antipodes', 'document.querySelectorAll(".an-land").length === 6 && document.querySelector(".an-base[d]") && document.querySelectorAll(".an-pair").length > 15'],
  ['#/sources?s=gibs', 'document.querySelector("#s-gibs[open]") && document.querySelectorAll(".src-row").length === Number([...document.querySelectorAll(".doc-meta div")].find((d) => /^Sources/.test(d.textContent)).querySelector("dd").textContent)'],
  ['#/map', '!document.querySelector(".mx-all") && !document.querySelector(".mx-group > details.mx-cat[open]") && document.querySelectorAll(".mx-group > details.mx-cat").length >= 12 && document.querySelector(".mv-pick .ind-picker .ind-ic svg")'],
  ['#/passports/BR?plus=PT,JP,EG,DE,SG', 'document.querySelectorAll(".pp-held-chip").length === 5 && !document.querySelector(".pp-held .combo, .pp-held .picker-btn")'],
  ['#/map/ports?country=BR', '/Santos: \\d/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/geoid', 'document.querySelector(".td-canvas, .td-none") && document.querySelector(".td-slider input") && document.querySelector(".ml-state")?.textContent === ""'],
  ['#/map/quakes3d?mag=7', 'document.querySelector(".td-canvas, .td-none") && /earthquakes/.test(document.querySelector(".ml-legend")?.textContent || "")'],
  ['#/map/earthquakes?view=3d&plates=1', 'document.querySelector(".td-canvas, .td-none") && document.querySelector(".ml-state")?.textContent === "" && (document.querySelector(".td-pick select")?.options.length > 20 || document.querySelector(".td-none")) && document.querySelector(".map-views button[aria-pressed=true]")?.textContent === "3D"'],
  ['#/map/shaking?view=3d', 'document.querySelector(".ml-state")?.textContent === "" && document.querySelector(".mx-bar .nc-badge") && document.querySelector(".map-views button[aria-pressed=true]")?.textContent === "3D"'],
  ['#/map/shaking', '[...document.querySelectorAll(".map-views button")].map((b) => b.textContent).join() === "Map,Globe,3D"'],
  // the pages the 3D views had of their own still open them
  ['#/map/quakes3d', 'location.pathname === "/maps/earthquakes" && /view=3d/.test(location.search) && document.querySelector(".map-3d")'],
  ['#/map/moon', 'document.querySelector(".ml-state")?.textContent === "" && (document.querySelectorAll(".td-label").length >= 5 || document.querySelector(".td-none"))'],
  ['#/map/moon?look=height', 'document.querySelector(".ml-state")?.textContent === "" && (document.querySelector(".map-legend:not([hidden]) .mv-bar") || document.querySelector(".td-none"))'],
  ['#/map/mercury', '/Caloris|Borealis/.test(document.querySelector(".td-pick select")?.textContent || "")'],
  ['#/map/venus', '/Ishtar|Aphrodite|Maxwell/.test(document.querySelector(".td-pick select")?.textContent || "")'],
  ['#/map/saturn', 'document.querySelectorAll(".td-label").length === 9 && !!document.querySelector(".td-canvas")'],
  ['#/map/mars?x=1', 'document.querySelector(".ml-state")?.textContent === "" && (/Olympus|Valles|Hellas/.test(document.querySelector(".td-pick select")?.textContent || "") || document.querySelector(".td-none"))'],
  ['#/map/stars3d?r=5', 'document.querySelector(".ml-state")?.textContent === "" && (/Sun/.test(document.querySelector(".td-labels")?.textContent || "") && /stars/.test(document.querySelector(".ml-legend").textContent) || document.querySelector(".td-none"))'],
  ['#/map/orbits?view=3d', 'document.querySelector(".ml-gate button") && document.querySelector(".map-3d")'],
  ['#/map/topo?view=3d&mode=dry', 'document.querySelector(".ml-state")?.textContent === "" && [...document.querySelectorAll(".seg button[aria-pressed=true]")].some((b) => b.textContent === "Water removed")'],
  ['#/map/popdensity?view=3d', 'document.querySelector(".ml-state")?.textContent === "" && document.querySelector(".select")?.options.length === 5'],
  ['#/map/inside?part=top', 'document.querySelectorAll(".pl-layer").length === 7 && /Crust|Lower mantle/.test(document.querySelector(".pl-info h2").textContent) && /GPa/.test(document.querySelector(".pl-info").textContent)'],
  ['#/map/atmosphere?l=stratosphere&to=low', 'document.querySelector(".pl-temp") && document.querySelector(".pl-info h2").textContent.trim() === "Stratosphere"'],
  ['#/map/seas', 'document.querySelectorAll(".ml-fill.ml-edged").length >= 8 && /Atlantic Ocean/.test(document.querySelector(".ml-legend")?.textContent || "")'],
  ['#/timeline/life_exp/BR,JP', 'document.querySelector(".img-export:not([disabled])")'],
  ['#/rankings/life_exp', 'document.querySelector(".img-export:not([disabled])")'],
  ['#/compare/BR,US,DE', 'document.querySelector(".img-export:not([disabled])")'],
  ['#/map/life_exp?y=1960&vs=latest', 'document.querySelectorAll(".mv-two > .map-wrap .map-svg").length === 2 && document.querySelectorAll(".mv-ysel").length === 2'],
  ['#/map/life_exp', 'document.querySelector(".mv-vs[aria-pressed=false]") && document.querySelectorAll(".map-wrap .map-svg").length === 1'],
  ['#/explore/BR', 'document.querySelector(".img-export:not([disabled])")'],
  ['#/passports', 'document.querySelector(".img-export:not([disabled])")'],
  ['#/passports/BR', 'document.querySelector(".img-export:not([disabled])")'],
  ['#/passports/BR/US', 'document.querySelector(".img-export:not([disabled])")'],
  ['#/map/earthquakes', 'document.querySelector(".map-export")'],
  ['#/map/methane', 'document.querySelector(".map-export")'],
  ...['antipodes', 'daynight', 'constellations', 'truesize', 'atmosphere', 'inside', 'aurora', 'paleo', 'moon', 'mars', 'geoid', 'stars3d', 'history', 'sealevel', 'covid'].map((id) => [`#/map/${id}`, 'document.querySelector(".map-export")']),
  ['#/map/earthquakes?v=-15.00,-50.00,4.0', 'Number(document.querySelector(".map-svg")?.style.getPropertyValue("--k")) > 3.5 && document.querySelector(".map-share")'],
  ['#/map/earthquakes', 'Number(document.querySelector(".map-svg")?.style.getPropertyValue("--k")) < 1.1 && document.querySelector(".map-share")'],
  ['#/map/airtemp', 'document.querySelector(".ml-year")?.value === "2025" && /airtemp-2025-01\.webp/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "")'],
  ['#/map/vegetation?y=2010&m=7', 'document.querySelector(".ml-year")?.value === "2010" && /2010-07\.webp/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && document.querySelector(".ml-timeline output").textContent === "July"'],
  // on a computer the time line stands on the map, on the same row as the choices
  // a map with only a time line has no empty row of choices
  ...['climate', 'vegetation'].map((id) => [`#/map/${id}`, 'document.querySelector(".mx .map-hud > .ml-timeline .mv-years") && !document.querySelector(".mx .mapview .ml-controls")']),
  ...['', 'life_exp', 'history', 'paleo', 'daynight'].map((id) => [`#/map${id ? '/' + id : ''}`, '(() => { const a = document.querySelector(".mx .has-hud > .map-hud")?.getBoundingClientRect(), b = document.querySelector(".mx .has-hud > .map-hud > .ml-timeline .mv-years")?.getBoundingClientRect(); return !!a && !!b && !!document.querySelector(".map-hud > :is(.ml-controls, .mv-controls)") && a.height <= 48 && b.height <= 48 && b.top >= a.top && b.bottom <= a.bottom + 1; })()']),
  ['#/map/life_exp?country=BR', 'document.querySelector(".mx-card h2")?.textContent === "Brazil" && /World median/.test(document.querySelector(".mx-card").textContent) && document.querySelector(".mx-card a.btn")'],
  ['#/map/std:driving?country=JP', '/left/i.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/earthquakes?country=CL', '/200 km/.test(document.querySelector(".mx-card")?.textContent || "") && /9\\.5/.test(document.querySelector(".mx-card").textContent)'],
  ['#/map/languages?country=BR', '/Languages placed here/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/airports?country=PT', '/\\(LIS\\)/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/power?country=FR', '/Nuclear/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/climate?country=BR', '/Tropical savanna \\(Aw\\)\\d+%/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/airtemp?m=1&country=EG', '/Average in January 2025\\d+ °C/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/daynight?t=2026-06-21T12:00&country=NO', '/Sunrise\\d\\d:\\d\\d UTC/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/antipodes?country=ES', '/New Zealand/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/explore/JP?topic=land-and-nature', 'document.querySelector(".cn-map .cn-dot") && document.querySelectorAll(".cn-volcano").length > 10 && [...document.querySelectorAll(".cn-figs")].some((e) => /200 km/.test(e.textContent)) && document.querySelectorAll(".cn-hazards .ws-row").length >= 6'],
  ['#/explore/CL?topic=land-and-cities', 'document.querySelector(".gsec").dataset.title === "Land and nature" && [...document.querySelectorAll(".cn-figs")].some((e) => /9\\.5/.test(e.textContent))'],
  ['#/explore/BR?topic=climate', 'document.querySelector(".cn-climate image") && /Tropical savanna Aw48%/.test(document.querySelector(".cn-zones")?.textContent || "")'],
  ['#/explore/BR?topic=people-and-customs', '/Official language/.test(document.querySelector(".gsec")?.textContent || "") && !document.querySelector(".gsec .cn-map")'],
  ['#/explore/PT?topic=getting-around', 'document.querySelector(".cn-map .cn-dot") && /scheduled flights/.test(document.querySelector(".cn-figs")?.textContent || "")'],
  ['#/explore/FR?topic=plugs-and-power', 'document.querySelectorAll(".cn-map .cn-dot").length > 50 && /Nuclear/.test(document.querySelector(".cn-figs")?.textContent || "")'],
  ...['about', 'governance', 'changes', 'contact', 'privacy', 'terms', 'accessibility'].map((page) => [`#/${page}`, 'document.querySelector(".sp-head h1") && document.querySelectorAll("footer a[href$=\\"/privacy\\"]").length === 1']),
  ['#/map/paleo?t=150&country=BR', 'document.querySelector(".pal-canvas") && /Jurassic/.test(document.querySelector("main").textContent)'],
  ['#/map/fossils', 'document.querySelectorAll(".ml-dot").length >= 5 && document.querySelectorAll(".ml-key").length >= 6'],
  ['#/map/constellations?c=ursa-major', 'document.querySelector(".sky-chart svg") && /Ursa Major/.test(document.querySelector("main").textContent)'],
  ['#/map/photo', 'document.querySelector(".ml-gate button") && !document.querySelector(".tile")'],
  ['#/map/military?by=nuclear_warheads', '/9 countries/.test(document.querySelector(".mv-meta")?.textContent || "") && document.querySelectorAll(".seg button").length >= 5 && /No nuclear weapons/.test(document.querySelector(".mv-nodata")?.textContent || "")'],
  ['#/map/landlocked', '/Doubly landlocked/.test(document.querySelector(".map-legend")?.textContent || "")'],
  // sources under non-commercial licences: marked wherever they show, and never offered for download
  ['#/map/speed', 'document.querySelector(".mx-item[aria-current] .mx-name")?.textContent === "Internet speed" && document.querySelector(".mx-bar .nc-badge") && /netfixed/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && document.querySelector(".ml-meta .nc-text")'],
  ...['air'].map((id) => [`#/map/${id}`, `document.querySelector(".ml-gate button") && document.querySelector(".mx-bar .mx-live")?.textContent === "Live"`]),
  ['#/map/speed?by=mobile', '/netmobile/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && [...document.querySelectorAll(".seg button[aria-pressed=true]")].some((b) => b.textContent === "Mobile")'],
  ['#/map/fishing?country=ES', '/fishing/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && document.querySelector(".mx-bar .nc-badge") && /under this flag/.test(document.querySelector(".mx-card")?.textContent || "") && !document.querySelector(".ml-land").getAttribute("style").includes("gap")'],
  ['#/map/fishing?m=03', '/fishing-03/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && document.querySelector(".mv-year")?.textContent === "March"'],
  ['#/map/cells?by=nr&country=FR', '/cells5g/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && /Cells recorded/.test(document.querySelector(".mx-card")?.textContent || "") && document.querySelector(".ml-meta a[rel~=license]")?.href === "https://creativecommons.org/licenses/by-sa/4.0/"'],
  ['#/map/lightpollution?country=NL', '/skyglow/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && document.querySelector(".mx-bar .nc-badge") && /Milky Way is lost/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/lightpollution?x=1', '(() => { const i = document.querySelector(".map-picture image"), r = i.getBoundingClientRect(); const at = { clientX: r.left + r.width * 0.402, clientY: r.top + r.height * 0.5, bubbles: true, pointerType: "mouse" }; document.elementFromPoint(at.clientX, at.clientY)?.dispatchEvent(new PointerEvent("pointermove", at)); return /light pollution|polluted sky|natural sky/i.test(document.querySelector(".tooltip, .tt, #tooltip")?.textContent || ""); })()'],
  ['#/map/power?country=IN', 'document.querySelectorAll(".ml-top tbody tr").length === 10 && /running/.test(document.querySelector(".mx-card")?.textContent || "") && /Coal/.test(document.querySelector(".ml-legend").textContent)'],
  ['#/map/power?s=planned', '[...document.querySelectorAll(".seg button[aria-pressed=true]")].some((b) => b.textContent === "Planned") && document.querySelectorAll(".ml-top tbody tr").length === 10'],
  ['#/map/coalmines?country=AU', 'document.querySelectorAll(".ml-top tbody tr").length === 10 && /million tonnes/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/pipelines?country=US', '/Gas pipelines in operation/.test(document.querySelector(".mx-card")?.textContent || "") && /Source: Global Energy Monitor/.test(document.querySelector(".ml-meta")?.textContent || "")'],
  // enlarged, a picture map asks for its sharper tiles; the globe keeps the whole picture under them
  ['#/map/lightpollution?country=NL&x=2', '/sharp\\/skyglow\\//.test(document.querySelector(".sharp-tiles image.on")?.getAttribute("href") || "")'],
  // the finest squares of some pictures are four in one: twice as wide, numbered as those of the level above
  ['#/map/climate?v=46.5,9,30', '(() => { const t = document.querySelector(".sharp-tiles image.on"); return /sharp\\/koppen\\/5\\/8-5\\.webp/.test(t?.getAttribute("href") || "") && Math.abs(t.getAttribute("width") / document.querySelector(".map-picture image.coarse").getAttribute("width") * 16 - 1) < 0.01; })()'],
  ['#/map/cells?view=globe', '!!document.querySelector(".as-globe .map-svg")?.dataset.focus && getComputedStyle(document.querySelector(".map-svg image.coarse")).opacity === "1"'],
  ['#/map/topo?country=CH', '/above the sea/.test(document.querySelector(".mx-card")?.textContent || "") && document.querySelector(".ml-state")?.textContent === ""'],
  // the rain scale is the site's own, there before anything is asked of NASA
  ['#/map/rainnow', 'document.querySelectorAll(".rt-bar").length === 2 && !document.querySelector(".ml-legend img")'],
  ...[['lng', 'US', 'terminals operating'], ['oilgas', 'NO', 'Fields producing'], ['steel', 'CN', 'plants operating'], ['cement', 'IN', 'Cement plants operating'], ['ironore', 'AU', 'mines operating'], ['chemicals', 'DE', 'Chemical plants operating']]
    .map(([id, country, said]) => [`#/map/${id}?country=${country}`, `document.querySelectorAll(".ml-top tbody tr").length > 3 && /${said}/.test(document.querySelector(".mx-card")?.textContent || "")`]),
  ['#/map/shaking?country=CL', '/seismic/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && /Very strong/.test(document.querySelector(".mx-card")?.textContent || "") && document.querySelector(".mx-bar .nc-badge")'],
  ['#/map/epi', 'document.querySelector(".mx-bar .nc-badge") && document.querySelector(".mv-meta .nc-badge")'],
  ['#/rankings/ookla_fixed_down', 'document.querySelectorAll(".rk").length > 150 && document.querySelector(".nc-note") && [...document.querySelectorAll("button")].find((b) => /Download CSV/.test(b.textContent))?.disabled'],
  ['#/data?i=ookla_fixed_down,life_exp', 'document.querySelector(".dx-nc li") && /Life expectancy/.test(document.querySelector(".dx-chips").textContent) && !/Ookla/.test(document.querySelector(".dx-chips").textContent)'],
  // maps made from large published files
  ['#/map/ecoregions?country=BR', 'document.querySelectorAll(".ml-fill").length >= 12 && /Tropical rainforest\\d+%/.test(document.querySelector(".mx-card")?.textContent || "") && /Cerrado/.test(document.querySelector(".mx-card").textContent)'],
  ['#/map/faults?country=JP', 'document.querySelectorAll(".ml-tracks path").length >= 5 && /Strike-slip/.test(document.querySelector(".mx-card")?.textContent || "") && document.querySelector(".ml-meta a[rel~=license]")?.href === "https://creativecommons.org/licenses/by-sa/4.0/"'],
  ['#/map/meteorites', 'document.querySelectorAll(".ml-dot").length >= 3 && document.querySelectorAll(".ml-top tbody tr").length === 10'],
  ['#/map/mining?country=CL', '/km²/.test(document.querySelector(".mx-card")?.textContent || "") && document.querySelectorAll(".ml-dot").length === 4'],
  ['#/map/minerals?by=mine_cobalt', 'document.querySelectorAll(".seg button").length >= 8 && /U\\.S\\. Geological Survey/.test(document.querySelector(".mv-meta")?.textContent || "")'],
  ['#/map/eclipses?country=EG', 'document.querySelector(".ml-time output")?.textContent === "2020s" && document.querySelectorAll(".ml-fill").length >= 2 && /2 August 2027: total/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/eclipses?d=all', 'document.querySelector(".ml-time output")?.textContent === "All years" && /Annular\\s*70/.test(document.querySelector(".ml-legend")?.textContent || "")'],
  ['#/map/ships?by=fishing', '/shipsfishing/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && /Busiest/.test(document.querySelector(".ml-scale")?.textContent || "")'],
  ['#/map/solar?country=SA', '/kWh\\/m²/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/windpower?country=AR', '/\\d m\\/s/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/waterstress?country=IN', 'document.querySelectorAll(".ml-zones > button").length === 6 && /Extremely high/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/crops?country=BR', 'document.querySelectorAll(".ml-zones > button").length === 20 && /Soybean3\\d\\.\\d million ha/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/cropareas?by=coffee&country=BR', '/cropcoffee/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && /Place among countries1 of/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/landcover?country=CD', 'document.querySelectorAll(".ml-zones > button").length === 16 && /Evergreen broadleaf forest\\d+%/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/soils?by=carbon&country=ID', '/soilcarbon/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && /g\\/kg/.test(document.querySelector(".mx-card")?.textContent || "") && /organic carbon/.test(document.querySelector(".ml-scale")?.textContent || "")'],
  ['#/map/forestloss?country=BR', '/forestloss/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && /Tree cover lost, 2001 to 2025\\d+(\\.\\d)? million ha/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/forestloss?y=2025', '/forestloss-2025/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && document.querySelector(".mv-year")?.textContent === "2021–2025"'],
  // the sea level, covid, current and disease maps, and their figures on country pages
  ['#/map/sealevel?l=66&country=NL', '/^blob:/.test(document.querySelector(".map-sea image")?.getAttribute("href") || "") && /Land under the sea at \\+66 m/.test(document.querySelector(".mx-card")?.textContent || "") && document.querySelectorAll(".map-sea ~ .ml-top, .ml-top .chip").length >= 3'],
  ['#/map/sealevel', 'document.querySelector(".mv-year")?.textContent === "Today" && /let the sea rise/.test(document.querySelector(".ml-top")?.textContent || "")'],
  ['#/map/covid?country=BR', '/676\\.6|677/.test(document.querySelector(".cv-figures")?.textContent || "") && /37,076,053/.test(document.querySelector(".mx-card")?.textContent || "") && document.querySelectorAll(".cv-chart").length === 2 && /Brazil: new/.test(document.querySelector(".cv-charts").textContent) && document.querySelectorAll(".ml-top tbody tr").length === 10'],
  ['#/map/covid?by=vaccinated&w=2021-06-27', '/27 June 2021/.test(document.querySelector(".cv-week")?.textContent || "") && /at least one dose/.test(document.querySelector(".ml-legend")?.textContent || "")'],
  ['#/map/covid?w=2020-03-01', 'document.querySelectorAll(".map-covid .cv-dot").length >= 3 && /Countries and territories with cases/.test(document.querySelector(".cv-figures").textContent) && document.querySelector(".cv-dotkey")'],
  ['#/map/covid?by=vaccinated&country=BR', '/Pfizer\\/BioNTech/.test(document.querySelector(".mx-card ul")?.textContent || "") && /from \\d/.test(document.querySelector(".mx-card ul").textContent) && document.querySelectorAll(".cv-vaccines tbody tr").length >= 15 && document.querySelectorAll(".cv-tick").length >= 15 && document.querySelectorAll(".cv-site").length >= 15'],
  ['#/map/covid?by=vaccinated&vax=began&w=2021-02-28', '/When the first doses were given/.test(document.querySelector(".ml-legend")?.textContent || "")'],
  ['#/map/covid?by=vaccinated&vax=Sinovac&w=2020-12-27', '/When CoronaVac \\(Sinovac\\) arrived/.test(document.querySelector(".ml-legend")?.textContent || "") && document.querySelectorAll(".cv-site").length === 1 && document.querySelector(".cv-pick").value === "Sinovac"'],
  ['#/map/covid?look=colours', '!document.querySelector(".cv-dot") && document.querySelector(".ml-scale")'],
  ['#/map/sealevel?l=5', 'document.querySelector(".map-sea.sea-clear") && document.querySelector(".seg[aria-label=\\"How water looks\\"] button[aria-pressed=true]")?.textContent === "See-through water"'],
  ['#/map/sealevel?l=5&water=blue', '!document.querySelector(".map-sea.sea-clear") && /Land under water/.test(document.querySelector(".sea-key").textContent)'],
  ['#/map/hospitals?country=PT', '/Hospitals mapped here/.test(document.querySelector(".mx-card")?.textContent || "") && document.querySelectorAll(".ml-dot").length >= 2'],
  ['#/map/hospitals?era=time&d=1800', 'document.querySelector(".ml-time output")?.textContent === "Up to 1809" && document.querySelectorAll(".ml-top tbody tr").length === 10 && [...document.querySelectorAll(".seg button[aria-pressed=true]")].some((b) => b.textContent === "Through time (Wikidata)")'],
  ['#/map/bloodtypes', '/O\\+/.test(document.querySelector(".map-legend")?.textContent || "") && document.querySelectorAll(".seg button").length >= 6'],
  ['#/map/currents', 'document.querySelectorAll(".ml-tracks path").length === 4 && document.querySelector(".ml-tracks path").getAttribute("d").length > 10000'],
  ['#/map/malaria?country=NG', '/Children carrying the parasite, 2025/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/diseases?by=hiv_prev', '/UNAIDS|World Bank/.test(document.querySelector(".mv-meta")?.textContent || "") && document.querySelectorAll(".seg button").length >= 6'],
  ['#/map/healthreach?country=BR', '/Within 1 hour of a hospital or clinic/.test(document.querySelector(".mx-card")?.textContent || "") && /healthdrive/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "")'],
  ['#/map/healthreach?by=walk', '/healthwalk/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "")'],
  ['#/map/mothers?by=births_attended', 'document.querySelector(".seg[aria-label=\\"Which figure\\"] button[aria-pressed=true]")?.textContent === "Skilled help at birth" && /UNICEF|World Bank/.test(document.querySelector(".mv-meta")?.textContent || "")'],
  ['#/map/nutrition', 'document.querySelector(".seg[aria-label=\\"Which figure\\"] button[aria-pressed=true]")?.textContent === "Undernourishment" && document.querySelector(".map-legend")?.textContent'],
  ['#/map/risks?by=anaemia', 'document.querySelector(".seg[aria-label=\\"Which figure\\"] button[aria-pressed=true]")?.textContent === "Anaemia" && document.querySelector(".map-legend")?.textContent'],
  ['#/map/treatment?by=hiv_treatment', 'document.querySelector(".seg[aria-label=\\"Which figure\\"] button[aria-pressed=true]")?.textContent === "HIV treatment" && document.querySelector(".map-legend")?.textContent'],
  ['#/explore/BR?topic=land-and-nature', '/Forest loss/.test(document.querySelector(".cn-land-use")?.textContent || "") && /Tropical rainforest/.test(document.querySelector(".cn-land-use").textContent)'],
  ['#/explore/BR?topic=safety-and-health', '/COVID-19/.test(document.querySelector(".cn-health")?.textContent || "") && /37\\.1|37 million/.test(document.querySelector(".cn-health").textContent) && /Reaching a hospital/.test(document.querySelector(".cn-health").textContent)'],
  ['#/map/power?d=1980', 'document.querySelector(".ml-time output")?.textContent === "Up to 1989" && document.querySelectorAll(".ml-dot").length >= 4 && /Largest power plants/.test(document.querySelector(".ml-top h2")?.textContent || "")'],
  ['#/map/eruptions?era=time&d=1810', 'document.querySelector(".ml-time output")?.textContent === "Up to 1819" && document.querySelectorAll(".ml-top tbody tr").length === 10 && /Deadliest eruptions/.test(document.querySelector(".ml-top h2").textContent)'],
  ['#/map/tsunamis?by=cause', '/Landslide/.test(document.querySelector(".ml-legend")?.textContent || "") && /Volcano/.test(document.querySelector(".ml-legend").textContent)'],
  ['#/map/launchsites?d=1969', 'document.querySelector(".ml-time output")?.textContent === "1969" && /Busiest launch sites in 1969/.test(document.querySelector(".ml-top h2")?.textContent || "")'],
  ['#/map/earthquakes?p=deaths', '[...document.querySelectorAll(".seg button[aria-pressed=true]")].some((b) => b.textContent === "Deadliest ever") && document.querySelectorAll(".ml-top tbody tr").length === 10 && document.querySelectorAll(".ml-key").length >= 5'],
  ['#/map/steel?d=1970', 'document.querySelector(".ml-time output")?.textContent === "Up to 1979" && document.querySelectorAll(".ml-dot").length >= 3'],
  ['#/map/pipelines?d=1970', 'document.querySelector(".ml-time output")?.textContent === "Up to 1979" && document.querySelectorAll(".ml-track").length >= 1'],
  ['#/map/coalmines?by=depth', '/600 m and more/.test(document.querySelector(".ml-legend")?.textContent || "")'],
  ['#/map/faults?by=speed', '/20 mm a year or more/.test(document.querySelector(".ml-legend")?.textContent || "")'],
  ['#/map/lighthouses?d=1850', 'document.querySelector(".ml-time output")?.textContent === "Up to 1859" && document.querySelectorAll(".ml-dot").length >= 2'],
  ['#/map/airports?by=height', '/3,000 m and more/.test(document.querySelector(".ml-legend")?.textContent || "") && /Highest airports/.test(document.querySelector(".ml-top h2")?.textContent || "")'],
  ['#/map/tsunamis', 'document.querySelectorAll(".ml-top").length === 2 && /Deadliest tsunamis/.test(document.querySelectorAll(".ml-top h2")[1].textContent) && /Sumatra/i.test(document.querySelectorAll(".ml-top")[1].querySelector("tbody tr").textContent)'],
  ['#/map/heritage', 'document.querySelector(".ml-credits summary") && /Photo credits \\(\\d/.test(document.querySelector(".ml-credits summary").textContent)'],
  ['#/map/aircraft?y=2020-04', '/Apr 2020/.test(document.querySelector(".ml-months output")?.textContent || "") && /aircraft-2020-04/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && document.querySelector(".nc-badge")'],
  ['#/map/radio?by=genre', 'document.querySelectorAll(".ml-dot").length >= 8 && document.querySelector(".rp-card audio") && document.querySelectorAll(".ml-key").length >= 8 && document.querySelector(".ml-top button")'],
  ['#/map/skyscrapers?by=built', 'document.querySelectorAll(".ml-dot").length >= 4 && document.querySelectorAll(".ml-key").length >= 5 && document.querySelector(".ml-timeline:not([hidden])") && document.querySelector(".ml-credits")'],
  ['#/map/metros?d=1990', 'document.querySelectorAll(".ml-dot").length >= 3 && document.querySelector(".ml-timeline:not([hidden])") && /Metro|Subway|Underground|Railway/i.test(document.querySelector(".ml-top")?.textContent || "")'],
  ['#/map/cyclones', 'document.querySelectorAll(".ml-tracks path").length === 5 && document.querySelector(".ml-tracks path").getAttribute("d").length > 10000'],
  ['#/map/rivers', 'document.querySelector(".ml-lines") && document.querySelector(".ml-areas")'],
  ['#/map/timezones', 'document.querySelectorAll(".ml-fill").length > 20 && /Hours from UTC/.test(document.querySelector(".ml-legend")?.textContent || "")'],
  ['#/map/heritage?d=1980', 'document.querySelector(".ml-time output")?.textContent === "1980s" && document.querySelectorAll(".ml-dot").length >= 3'],
  ['#/map/railways', 'document.querySelectorAll(".ml-track").length === 2'],
  ['#/map/landforms', 'document.querySelectorAll(".ml-fill").length === 3'],
  ['#/map/launchsites', 'document.querySelectorAll(".ml-key").length === 3'],
  ['#/map/conflicts?d=1994', 'document.querySelector(".ml-time output")?.textContent === "1994" && document.querySelectorAll(".ml-key").length === 3 && /Deadliest places in 1994, of \\d{3},\\d{3} deaths/.test(document.querySelector(".ml-top h2")?.textContent || "") && /Rwanda/.test(document.querySelector(".ml-top")?.textContent || "")'],
  ['#/map/conflicts?country=UA', '/Deaths in 2025/.test(document.querySelector(".mx-card")?.textContent || "") && /Deadliest year/.test(document.querySelector(".mx-card").textContent)'],
  ['#/map/timezones?era=sun&by=summer&country=ES', '/sunclocksummer/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && /Average over the land\\+2 hr/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/livestock?by=pigs&country=CN', '/herdpigs/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "") && /Place among countries1 of.*For every 100 people/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/permafrost?country=RU', '/Frozen ground/.test(document.querySelector(".mx-card")?.textContent || "") && document.querySelectorAll(".ml-zones > button").length === 4'],
  ['#/map/forestage?country=BR', '/Over 300 years/.test(document.querySelector(".mx-card")?.textContent || "") && document.querySelectorAll(".ml-zones > button").length === 9'],
  // the maps that move
  ['#/map/tides?era=now&at=48.5,-3.5', 'document.querySelector(".map-tide canvas, .map-tide") && /High water/.test(document.querySelector("main").textContent)'],
  ['#/map/currents?era=bottle&from=10,-30', '/Dropped at 10°N, 30°W.*of the 100 bottles came ashore/.test(document.querySelector("main").textContent) && new URLSearchParams(location.search).get("from") === "10,-30" && document.querySelector(".mv-year")'],
  ['#/map/cyclones?era=season&y=2005', 'document.querySelector(".map-storms") && /Strongest storms of 2005/.test(document.querySelector("main").textContent)'],
  ['#/map/eclipses?era=shadow&d=2027-08-02&from=25.69,32.64', '/Total/.test(document.querySelector("main").textContent) && /2027/.test(document.querySelector("main").textContent)'],
  ['#/map/tsunamis?era=wave', 'document.querySelector(".map-wavefront") && document.querySelector(".mv-year")'],
  ['#/map/aurora?era=past&y=2024', 'document.querySelector(".map-aurora-past") && !document.querySelector(".ml-gate")'],
  ['#/map/skyscrapers?era=side', 'document.querySelectorAll(".st-tower").length > 25 && /Burj Khalifa/.test(document.querySelector(".st-svg").textContent) && document.querySelector(".st-svg").getBoundingClientRect().height > 250'],
  ['#/map/migration?country=BR', '/≥ 300,000/.test(document.querySelector(".ml-legend").textContent) && new Set(["BR", "US", "PT", "MN"].map((id) => document.querySelector(`path[data-id=${id}]`).style.fill)).size === 4'],
  ['#/map/citygrowth?y=1975', 'document.querySelector(".map-growth") && /1975/.test(document.querySelector(".mv-year")?.textContent || "") && /Tokyo/.test(document.querySelector("main").textContent)'],
  ['#/map/journeys?animal=ciconia-ciconia', 'document.querySelector(".map-journeys") && document.querySelector(".ml-dots") && /White stork/.test(document.querySelector("main").textContent)'],
  ['#/map/journeys', 'document.querySelectorAll(".ml-legend .ml-art").length === 20 && document.querySelectorAll(".ml-legend .ml-kind").length === 4'],
  ['#/map/seafloor?country=BR', '/about the sea/.test(document.querySelector(".mx-card")?.textContent || "") && document.querySelectorAll(".ml-zones > button").length === 4 && /65%/.test(document.querySelector(".ml-zones").textContent)'],
  ['#/map/waterchange?country=UZ', '/Lasting water lost/.test(document.querySelector(".mx-card")?.textContent || "") && document.querySelectorAll(".ml-zones > button").length === 4'],
  ['#/map/remoteness?country=BR', '/average over land/.test(document.querySelector(".mx-card")?.textContent || "") && /Point Nemo/.test(document.querySelector(".ml-top")?.textContent || "")'],
  ['#/map/waterchange?of=aral', 'document.querySelector(".map-stage") && /cotton fields/.test(document.querySelector(".st-story")?.textContent || "") && !document.querySelector(".st-both").hidden'],
  ['#/map/bourses', '/Exchanges at/.test(document.querySelector("main").textContent) && document.querySelectorAll(".ml-key").length === 3 && /New York/.test(document.querySelector("main").textContent)'],
  ['#/map/multinationals?of=Samsung%20Electronics%20Co%20Ltd', '/Headquarters: South Korea/.test(document.querySelector(".ml-legend").textContent) && document.querySelector("path[data-id=US]").style.fill !== document.querySelector("path[data-id=NG]").style.fill && /Subsidiaries/.test(document.querySelector(".st-firm")?.textContent || "")'],
  ['#/map/groundwater?country=IR', '/Mean depth of the water table/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/stockmarkets', 'document.querySelectorAll(".map-svg path[data-id]").length > 200 && /Value of all shares/.test(document.querySelector("main").textContent)'],
  ['#/map/skyscrapers?era=side&of=all', 'document.querySelectorAll(".st-tower").length > 5 && /#1(?!\\d)/.test(document.querySelector(".st-svg").textContent)'],
  ['#/map/migration?era=wheel', 'document.querySelectorAll(".st-wheel .st-tie").length > 10 && !/NaN/.test(document.querySelector("main").innerHTML) && /largest movements between regions/.test(document.querySelector("main").textContent)'],
  ['#/map/nucleartests', 'document.querySelectorAll(".ml-dot").length >= 4 && document.querySelectorAll(".ml-key").length >= 7'],
  ['#/map/nuclearaccidents', 'document.querySelectorAll(".ml-dot").length >= 4 && document.querySelectorAll(".ml-key").length === 5'],
  ['#/map/nuclearaccidents', '/Photo credits \\(32\\)/.test(document.querySelector(".ml-credits")?.textContent || "")'],
  ['#/map/signlanguages', 'document.querySelectorAll(".sign-table tbody tr").length > 120 && document.querySelectorAll(".ml-legend .ml-key").length >= 8'],
  ['#/map/signlanguages?country=BR', '/Libras/.test(document.querySelector(".mx-card")?.textContent || "") && /2002/.test(document.querySelector(".mx-card")?.textContent || "")'],
  ['#/map/knownworld', '/^43% of the land/.test(document.querySelector(".ml-state")?.textContent || "") && /^blob:/.test(document.querySelector(".known-field")?.getAttribute("href") || "") && document.querySelectorAll(".known-table tbody tr").length > 280 && [...document.querySelectorAll(".known-table tbody tr")].every((r) => /^https?:/.test(r.querySelector(".km-src a")?.href || ""))'],
  ['#/map/knownworld?y=1400&of=europe', '/^3\\d% of the land/.test(document.querySelector(".ml-state")?.textContent || "") && document.querySelectorAll(".known-table thead th").length === 6'],
  ['#/map/knownworld?y=1492', '/Christopher Columbus: .*Cuba/.test(document.querySelector(".ml-state")?.textContent || "")'],
  ['#/map/knownworld?y=1600', '/Sebald de Weert: Falkland/.test(document.querySelector(".ml-state")?.textContent || "")'],
  ['#/map/knownworld?y=1602&of=china', '/Matteo Ricci/.test(document.querySelector(".ml-state")?.textContent || "") && document.querySelector(".hist-year")?.textContent === "1602"'],
  ['#/map/history?show=people&y=-5000', '/19\\.2 million people/.test(document.querySelector(".ml-state")?.textContent || "") && /people-/.test(document.querySelector(".hist-field")?.getAttribute("href") || "")'],
  ['#/map/history?show=fields&y=1500', '/fields in the world/.test(document.querySelector(".ml-state")?.textContent || "") && document.querySelectorAll(".hist-areas path").length > 20'],
  ['#/map/nuclearaccidents?by=ines', 'document.querySelectorAll(".ml-key").length === 7'],
  ['#/map/tsunamis?era=wave&t=2011,38.3,142.37', '/123,661/.test(document.querySelector(".ml-top")?.textContent || "") && /Where it was worst/.test(document.querySelector("main").textContent)'],
  ['#/map/tsunamis?era=wave&from=-10.0,-90.0&m=9.5', '/A rough guess/.test(document.querySelector("main").textContent) && document.querySelector("select[aria-label=Magnitude]:not([hidden])")?.value === "9.5"'],
  ['#/map/pop?size=1', '/India/.test(document.querySelector(".map-bent .bend-words")?.textContent || "") && !/NaN/.test(document.querySelector(".bend").innerHTML)'],
  ['#/map/new_business', 'document.querySelector(".countries path") && !document.querySelector(".mv-size:not([hidden])")'],
  ['#/map/multinationals?of=BMW', '/Bayerische Motoren Werke/.test(document.querySelector(".st-firm")?.textContent || "")'],
  ['#/map/waterchange?of=razazah', '/Euphrates/.test(document.querySelector(".st-story")?.textContent || "")'],
  ['#/map/tides?era=now', 'document.querySelector(".map-tide .map-stage") && document.querySelector(".st-tide").hidden'],
  ['#/map/migration?r=c:Europe', 'document.querySelector(".map-migration .map-stage") && /Arrows between regions/.test(document.querySelector("main").textContent) && document.querySelector("select[aria-label=Region]").value === "c:Europe"'],
  ['#/map/citygrowth?y=1975&r=c:Africa', '/Cairo/.test(document.querySelector(".st-race")?.textContent || "") && !/Tokyo/.test(document.querySelector("main").textContent)'],
  ['#/map/stadiums?r=c:Africa', 'document.querySelectorAll(".ml-dot").length >= 1 && document.querySelector("select[aria-label=Region]").value === "c:Africa" && !/Michigan/.test(document.querySelector(".ml-top")?.textContent || "")'],
  ['#/map/climate?y=1901', 'document.querySelector(".ml-months output")?.textContent === "1901–1930" && /koppen-1901/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "")'],
  ['#/map/popdensity', 'document.querySelector(".ml-months .mv-y0")?.textContent === "2000"'],
  ['#/map/haze?m=8', 'document.querySelector(".ml-months output")?.textContent === "August" && document.querySelector(".mv-bar")'],
  ['#/map/rainnow', 'document.querySelector(".ml-gate button") && !document.querySelector(".lt-tiles image")'],
  ['#/map/species', 'document.querySelector(".ml-gate button") && document.querySelector(".sp-search")'],
  ['#/map/antipodes', '[...document.querySelectorAll("button")].some((b) => b.textContent === "Turn to the other side" && b.hidden) && document.querySelector(".map-wrap > .map-hud > .map-views") && document.querySelector(".map-hud .an-fade") && !document.querySelector(".map-here")'],
  ['#/map/topo', 'document.querySelector(".map-picture image").getAttribute("href") && document.querySelector(".mv-bar")'],
  ['#/map/antipodes?o=80', 'document.querySelector(".an-fade").value === "80" && [...document.querySelectorAll("button")].some((b) => b.textContent === "Turn to the other side")'],
  ['#/map/datacenters', 'document.querySelectorAll(".ml-dot").length >= 5 && document.querySelectorAll(".ml-key").length === 9'],
  ['#/map/history?y=117&s=Roman Empire', 'document.querySelectorAll(".hist-areas path").length > 20 && /Roman Empire/.test(document.querySelector(".hist-card h2")?.textContent || "") && /On the map/.test(document.querySelector(".hist-card").textContent) && !document.querySelector(".hist-names image") && document.querySelectorAll(".ml-top tbody tr").length === 12'],
  ['#/map/orbits?g=stations', '/celestrak/.test(document.querySelector(".ml-gate")?.textContent || "") && !document.querySelector(".sat-dots").getAttribute("d")'],
  ['#/compare/BR,PT', 'document.querySelector("#nav a[aria-current] strong")?.textContent === "Compare" && document.querySelectorAll("#nav strong").length === 1'],
  ['#/map/events', 'document.querySelector(".ml-gate button") && /eonet\.gsfc\.nasa\.gov/.test(document.querySelector(".ml-gate").textContent) && !document.querySelector(".ml-dot")'],
  ['#/map/iss', 'location.pathname === "/maps/orbits" && /sscweb/.test(document.querySelector(".ml-gate")?.textContent || "") && !document.querySelector(".iss-dot").getAttribute("d")'],
  ['#/map/quakes-now', 'location.pathname === "/maps/earthquakes" && location.search === "?p=day" && document.querySelector(".ml-gate button")'],
  ['#/map/earthquakes?p=week', 'document.querySelector(".ml-gate button") && /earthquake\\.usgs\\.gov/.test(document.querySelector(".ml-gate").textContent) && !document.querySelector(".ml-dot")'],
  ['#/map/aurora?v=poles', 'document.querySelectorAll(".au-canvas").length === 2 && document.querySelector(".ml-gate button")'],
  ['#/map/aurora?view=3d', 'document.querySelector(".td-canvas, .au-canvas") && document.querySelector(".ml-gate button") && document.querySelectorAll(".map-hud .seg button").length >= 3'],
  ['#/map/aurora', 'document.querySelector(".map-aurora .au-south")?.getAttribute("d") && document.querySelectorAll(".ml-gate button").length === 2 && document.querySelectorAll(".map-hud .map-views button").length === 3'],
  ['#/map/paleo?view=mercator', 'document.querySelector(".pal-canvas") && document.querySelector(".map-views [aria-pressed=true]")?.textContent === "Mercator"'],
  ...['inside', 'atmosphere'].map((id) => [`#/map/${id}`, 'document.querySelector(".pl-3d .td-canvas, .pl-layer") && document.querySelector(".pl-info h2").textContent.trim().length > 3']),
  ['#/map/fires', 'document.querySelector(".ml-gate button") && document.querySelectorAll(".ml-controls option").length === 8 && !document.querySelector(".fi-world").getAttribute("href")'],
  ['#/quiz', 'document.querySelectorAll(".qz-mode").length === 6'],
  ['#/quiz/daily', 'document.querySelectorAll(".quiz-opt").length >= 2 && document.querySelector(".qz-dots")'],
  ['#/explore/JP', 'document.querySelector(".ib-shape svg path.ib-shape-land")'],
  ['#/compare/US,DE', 'document.querySelectorAll(".cmp-x").length === 2'],
  ['#/shift/BR/AR', '/Free movement/.test(document.querySelector(".visa")?.textContent || "")'],
  ['#/passports/BR/PT', 'document.querySelectorAll(".pp-vs-card").length === 2'],
  ['#/explore/DE?topic=work-and-holidays', 'document.querySelector(".work-year")'],
  ['#/explore/DE?topic=getting-around', '/International Driving Permit/.test(document.querySelector("main").textContent)'],
  ['#/passports/combine', 'document.querySelector(".pp-cmb .picker")'],
  ['#/sources', 'document.querySelectorAll(".src-row").length >= 20 && document.querySelectorAll(".doc-sec").length === 9'],
  ['#/more', 'document.querySelectorAll(".card-link").length >= 8'],
  ['#/doesnotexist', '/not found/i.test(document.querySelector("main").textContent)'],
  ...LAYOUT_MAPS.map((id) => [`#/map${id ? '/' + id : ''}`, LAYOUT]),
];

try {
  // 1. Desktop, every route
  const p = await newPage();
  await p.S('Page.navigate', { url: site.origin + '/' });
  check('app boots from the website', await p.waitFor('document.querySelector(".launch-bar")', 20000));
  // the Content Security Policy enforces Trusted Types: markup able to run code is refused
  check('trusted types refuse an event handler in markup', await p.evaluate(`(() => {
    if (!window.trustedTypes?.defaultPolicy) return false;
    const d = document.createElement('div');
    try { d.innerHTML = '<img src=x onerror="window.__xss=1">'; return false; } catch { /* refused */ }
    d.innerHTML = '<b>plain</b>';
    return d.textContent === 'plain' && !window.__xss;
  })()`));
  check('assets carry Subresource Integrity', await p.evaluate('[...document.querySelectorAll("script[src^=\\"/assets/\\"], link[rel=stylesheet]")].every((e) => /^sha384-/.test(e.integrity))'));
  // the routes, the longest part, are shared among several windows, each with its own storage; a window takes a run
  // of neighbouring routes at a time, as some are written to follow one another. E2E_TABS=1 runs them one by one.
  const tabs = Number(process.env.E2E_TABS) || Math.min(6, Math.max(1, Math.floor(os.cpus().length / 2)));
  let next = 0;
  const again = []; // routes that did not render beside the others: tried once more, alone
  await Promise.all(Array.from({ length: tabs }, async () => {
    const { browserContextId } = await send('Target.createBrowserContext');
    const r = await newPage({ context: browserContextId });
    await r.S('Page.navigate', { url: site.origin + '/' });
    await r.waitFor('document.querySelector(".launch-bar")', 20000);
    while (next < ROUTES.length) {
      const run = ROUTES.slice(next, (next += 10));
      for (const [hash, cond] of run) {
        await r.open(hash);
        if (await r.waitFor(cond, 10000)) check(`route ${hash} renders`, true); else again.push([hash, cond]);
      }
    }
    // what they logged and asked for counts in the checks of the desktop below
    p.errors.push(...r.errors);
    p.requests.push(...r.requests);
    await send('Target.disposeBrowserContext', { browserContextId });
  }));
  for (const [hash, cond] of again) {
    await p.open(hash);
    check(`route ${hash} renders`, await p.waitFor(cond, 15000), `on a second try, alone: ${cond}`);
  }
  // Interactions
  await p.open('#/map/radio');
  await p.waitFor('document.querySelector(".ml-top button")');
  await p.evaluate('[...document.querySelectorAll(".ml-top button")].find((b) => b.textContent === "Listen").click()');
  check('radio map: Listen starts a station from its own https address', await p.waitFor('(document.querySelector(".rp-card audio").getAttribute("src") || "").startsWith("https://") && document.querySelector(".rp-card:not([hidden]) .rp-name")?.textContent'));
  const firstStation = await p.evaluate('document.querySelector(".rp-name").textContent');
  await p.evaluate('document.querySelector(".rp-random").click()');
  check('radio map: Random station goes to another station and plays it', await p.waitFor(`document.querySelector(".rp-name").textContent !== ${lit(firstStation)} && (document.querySelector(".rp-card audio").getAttribute("src") || "").startsWith("https://") && document.querySelector(".ml-ring")?.style.display !== "none"`));
  // what a map adds as it is enlarged: sharper countries, borders of states, names of cities (and the choice of parts)
  await p.open('#/map/life_exp');
  await p.waitFor('document.querySelector(".detail-btn")');
  await p.evaluate('(() => { const svg = document.querySelector(".map-svg"); const r = svg.getBoundingClientRect(); for (let i = 0; i < 12; i++) svg.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, clientX: r.left + r.width * 0.52, clientY: r.top + r.height * 0.42, bubbles: true, cancelable: true })); })()');
  check('map details: enlarged, the map has sharper countries, state borders and city names', await p.waitFor('document.querySelector(".map-svg").classList.contains("hires") && document.querySelectorAll(".dt-places text").length > 3 && [...document.querySelectorAll(".dt-regions path")].reduce((n, p) => n + p.getAttribute("d").length, 0) > 1000 && document.querySelectorAll(".countries.hi path[data-id]").length > 150 && /[0-9]+ km/.test(document.querySelector(".map-scale .ms-bar")?.textContent || "")', 12000));
  await p.evaluate('document.querySelector(".detail-btn").click(); [...document.querySelectorAll(".map-details input")][3].click()');
  check('map details: the panel switches roads on', await p.waitFor('document.querySelectorAll(".map-details input:checked").length === 3 && [...document.querySelectorAll(".dt-roads path")].reduce((n, p) => n + p.getAttribute("d").length, 0) > 1000', 12000));
  await p.evaluate('[...document.querySelectorAll(".map-details input")][3].click()'); // as it was
  // the globe has the same details and crisp dots
  await p.open('#/map/radio?view=globe');
  await p.waitFor('document.querySelector(".globe-canvas") && document.querySelector(".detail-btn")');
  check('globe: dots are drawn over the ball and the button of map details stays', await p.waitFor('document.querySelector(".globe-dots") && document.querySelector(".map-layer .ml-dot-edge") && getComputedStyle(document.querySelector(".detail-btn")).display !== "none"'));
  await p.open('#/quiz?seed=11');
  await p.waitFor('document.querySelector(".quiz-opt")');
  await p.evaluate('document.querySelector(".quiz-opt").click()');
  check('quiz answer shows explanation with source', await p.waitFor('document.querySelector(".quiz-explain .callout a")'));
  check('quiz progress stored locally', await p.evaluate('JSON.parse(localStorage.getItem("worldshift:v1")).quiz.answered >= 1'));
  check('multiple-choice quiz shows a stopwatch', await p.evaluate('!!document.querySelector(".qz-progress .qz-clock")'));
  // On the map: the marked country is one of the pool; answering it fills the map
  await p.open('#/quiz/country/random?seed=3');
  await p.waitFor('document.querySelector(".qz-type-in")');
  const say = (text) => p.evaluate(`(() => { const i = document.querySelector('.qz-type-in'); i.value = '${text}'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  await say('Japan');
  check('a guess of the country game says the distance and how near it is', await p.waitFor('/\\d+ (km|mi)[\\s\\S]*%/.test(document.querySelector(".qc-guess").innerText)'));
  await say('Senegal');
  check('the country game goes on to the questions about it', await p.waitFor('document.querySelector(".qc-guess.right") && document.querySelector(".qz-next .btn")'));
  await p.evaluate('document.querySelector(".qz-next .btn").click()');
  await p.waitFor('document.querySelector(".qz-type-actions .btn")');
  await p.evaluate('document.querySelector(".qz-type-actions .btn").click()');
  check('the neighbours that were missed are shown', await p.waitFor('document.querySelectorAll(".qc-chip.missed").length === 5'));
  for (let i = 0; i < 4; i++) { await p.evaluate('document.querySelector(".qz-next .btn").click()'); await p.waitFor('document.querySelector(".quiz-opt:not(:disabled)")'); await p.evaluate('document.querySelector(".quiz-opt").click()'); }
  await p.evaluate('document.querySelector(".qz-next .btn").click()');
  check('the country game ends with the score', await p.waitFor('/of 6/.test(document.querySelector(".qz-result h2")?.textContent || "")'));
  await p.open('#/quiz/country');
  check('the country of the day opens', await p.waitFor('document.querySelector(".qz-type-in") && document.querySelectorAll(".qc-guess.empty").length === 6'));
  await p.open('#/quiz/map?seed=5&r=South%20America');
  await p.open('#/quiz/map?seed=5&r=Oceania');
  await p.waitFor('/\\/ 14/.test(document.querySelector(".qzm-stats")?.textContent || "")');
  const answerMarked = `(() => { const id = document.querySelector('.qzm-map path.sel, .qzm-map circle.sel').dataset.id; const i = document.querySelector('.qz-type-in');
    const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(id); i.value = name.slice(0, 4); i.dispatchEvent(new Event('input'));
    return { id, flags: document.querySelectorAll('.qz-sugg li .flag').length }; })()`;
  const asked = await p.evaluate(answerMarked);
  check('map quiz suggestions show flags', asked.flags > 0);
  await p.evaluate('[...document.querySelectorAll(".qzm-actions button")].find((b) => b.textContent === "Show it").click()');
  check('map quiz answer shows the flag and moves on', await p.waitFor('document.querySelector(".qzm-feedback .flag") && /^1 \\/ 14/.test(document.querySelector(".qzm-stats").textContent)'));
  const second = await p.evaluate('document.querySelector(".qzm-map path.sel, .qzm-map circle.sel").dataset.id');
  check('map quiz marks the next country', second !== asked.id);
  await p.evaluate('[...document.querySelectorAll(".qzm-actions button")].find((b) => b.textContent === "Give up").click()');
  check('map quiz ends with the time and the filled map', await p.waitFor('/\\d:\\d\\d\\.\\d/.test(document.querySelector(".qzm-done-time b")?.textContent || "") && /0 of 14 found/.test(document.querySelector(".qzm-done").textContent) && !document.querySelector(".qzm-map .nodata[data-id]")'));
  await p.open('#/quiz/shapes?seed=3');
  await p.waitFor('document.querySelector(".qz-shape-svg")');
  await p.evaluate('(() => { const i = document.querySelector(".qz-type-in"); i.value = "ger"; i.dispatchEvent(new Event("input")); })()');
  check('shape quiz suggestions show flags', await p.waitFor('document.querySelector(".qz-sugg li .flag")'));
  await p.evaluate('document.querySelector(".qz-type-actions button").click()');
  check('shape quiz answer shows the flag', await p.waitFor('document.querySelector(".qz-feedback .flag")'));
  await p.open('#/quiz/flags?seed=3');
  await p.waitFor('document.querySelector(".qz-flag")');
  await p.evaluate('(() => { const i = document.querySelector(".qz-type-in"); i.value = "ger"; i.dispatchEvent(new Event("input")); })()');
  check('flag quiz suggestions never show flags', await p.evaluate('document.querySelectorAll(".qz-sugg li").length > 0 && !document.querySelector(".qz-sugg .flag")'));
  await p.open('#/explore/JP');
  await p.waitFor('document.querySelector(".profile-head h1")?.textContent === "Japan"');
  await p.open('#/explore/KE');
  await p.waitFor('document.querySelector(".profile-head h1")?.textContent === "Kenya"');
  await p.evaluate('history.back()');
  check('browser back button restores the previous route', await p.waitFor('document.querySelector(".profile-head h1")?.textContent === "Japan"'));
  await p.evaluate('history.forward()');
  check('browser forward button works', await p.waitFor('document.querySelector(".profile-head h1")?.textContent === "Kenya"'));
  check('recently explored countries are remembered', await p.evaluate('JSON.parse(localStorage.getItem("worldshift:v1")).recent[0] === "KE"'));
  // Search
  await p.evaluate('(() => { const i = document.querySelector("#search input"); i.focus(); i.value = "germ"; i.dispatchEvent(new Event("input")); })()');
  check('global search lists matching countries', await p.waitFor('/Germany/.test(document.querySelector("#search .combo-list")?.textContent || "")'));
  await p.evaluate('document.querySelector("#search input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))');
  check('keyboard selection in search navigates', await p.waitFor('location.pathname === "/countries/germany"'));
  // Category expansion renders indicator rows lazily
  await p.open('#/explore/DE?tab=data');
  await p.waitFor('document.querySelectorAll("details.cat").length === 13');
  await p.evaluate('document.querySelectorAll("details.cat").forEach((d) => (d.open = true))');
  check('all categories expand with indicator rows', await p.waitFor('document.querySelectorAll(".ind").length > 100'));
  await p.open('#/explore/PY?tab=data');
  await p.waitFor('document.querySelector(".profile-head h1")?.textContent === "Paraguay" && document.querySelectorAll("details.cat").length === 13');
  await p.evaluate('document.querySelectorAll("details.cat").forEach((d) => (d.open = true))');
  check('a country page shows the languages of the Factbook', await p.waitFor('/Guarani 80\.3%, Spanish 61\.5%/.test(document.querySelector("main").textContent) && /Added up by WorldShift/.test(document.querySelector("main").textContent)'));
  // the panel of maps finds maps, standards and indicators
  await p.open('#/map/rain');
  await p.waitFor('document.querySelector(".mx-search") && document.querySelector(".mx-title").textContent === "Rain"');
  const type = (q) => p.evaluate(`(() => { const i = document.querySelector('.mx-search'); i.value = ${lit(q)}; i.dispatchEvent(new Event('input')); return [...document.querySelectorAll('.mx-item .mx-name')].map((x) => x.textContent); })()`);
  const found = await type('plug');
  check('the map panel finds standards by name', found.some((x) => /Type G/.test(x)), found.slice(0, 4).join(', '));
  const quake = await type('earthq');
  check('the map panel finds maps and indicators', quake.includes('Earthquakes') && quake.some((x) => /Hazard exposure/.test(x)), quake.slice(0, 4).join(', '));
  await p.evaluate('document.querySelector(".mx-item").click()');
  check('a found map opens from the panel', await p.waitFor('location.pathname === "/maps/earthquakes" && document.querySelectorAll(".ml-dot").length >= 4'));

  // hiding the list leaves a strip to bring it back; a chosen region darkens the rest of the map
  await p.evaluate('document.querySelector(".mx-hide").click()');
  check('a hidden map list leaves a strip', await p.waitFor('(() => { const s = document.querySelector(".mx-strip").getBoundingClientRect(); return s.width > 20 && s.width < 60 && !document.querySelector(".mx-search").offsetParent; })()'));
  await p.evaluate('document.querySelector(".mx-strip").click()');
  check('the strip brings the list back', await p.waitFor('!!document.querySelector(".mx-search").offsetParent'));
  // the search ignores accents and capitals (in every language: the same folding is used)
  const accented = await type('Éarthqüakes');
  check('the map panel search ignores accents and capitals', accented.includes('Earthquakes'), accented.slice(0, 4).join(', '));

  // full screen: a button on the map, the address keeps it, the list stays as a closed strip, Esc leaves
  await p.open('#/map/covid');
  await p.waitFor('document.querySelector(".mx-full-btn") && document.querySelector(".map-views")');
  await p.evaluate('document.querySelector(".mx-full-btn").click()');
  check('full screen covers the window with the map, the controls and the legend', await p.waitFor('(() => { const f = document.querySelector(".mx.mx-full"); if (!f) return false; const m = document.querySelector(".map").getBoundingClientRect(); const r = f.getBoundingClientRect(); return Math.abs(r.width - document.documentElement.clientWidth) < 2 && Math.abs(r.height - innerHeight) < 2 && m.height > innerHeight * 0.5 && document.querySelector(".mapview > .ml-legend").getClientRects().length > 0 && document.querySelector(".map-hud .ml-controls > *").getClientRects().length > 0; })()'));
  check('full screen is in the address and keeps the list as a closed strip', await p.waitFor('location.search.includes("full=1") && (() => { const s = document.querySelector(".mx-strip").getBoundingClientRect(); return s.width > 20 && s.width < 60; })()'));
  check('the flat map takes the whole width in full screen', await p.waitFor('(() => { const m = document.querySelector(".map").getBoundingClientRect(), v = document.querySelector(".map-svg").viewBox.baseVal; return v.width / v.height - m.width / m.height > -0.05; })()'));
  await p.evaluate('document.querySelector(".map-views [data-v=globe]").click()');
  check('switching to the globe stays in full screen', await p.waitFor('!!document.querySelector(".mx.mx-full") && location.search.includes("full=1") && location.search.includes("view=globe") && !!document.querySelector(".as-globe")'));
  await p.evaluate('document.querySelector(".mx-hud-btn").click()');
  check('hiding the controls leaves the map alone', await p.waitFor('!document.querySelector(".map-hud").offsetParent && !document.querySelector(".mx-strip").offsetParent && !!document.querySelector(".map").offsetParent'));
  await p.evaluate('document.querySelector(".mx-hud-btn").click()');
  await p.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
  check('Escape leaves full screen and takes it out of the address', await p.waitFor('!document.querySelector(".mx.mx-full") && !location.search.includes("full")'));

  // the coordinates of the pointer in the corner, over the scale
  await p.open('#/map/covid');
  await p.waitFor('document.querySelector(".map-svg .countries path")');
  await p.evaluate('(() => { const s = document.querySelector(".map-svg"), r = s.getBoundingClientRect(); s.dispatchEvent(new PointerEvent("pointermove", { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerType: "mouse", bubbles: true })); })()');
  check('the flat map writes the coordinates under the pointer', await p.waitFor('(() => { const c = document.querySelector(".ms-coords"); return !!c && !c.hidden && /^-?\\d+\\.\\d{2}°, -?\\d+\\.\\d{2}°$/.test(c.textContent); })()'));
  await p.evaluate('document.querySelector(".map-svg").dispatchEvent(new PointerEvent("pointerleave"))');
  check('the coordinates go when the pointer leaves', await p.waitFor('document.querySelector(".ms-coords").hidden'));

  // what is here: the button, a place in the address, the card with the lines of other maps, the mark and the way out
  await p.open('#/map/crops?here=-12.5,-55.7');
  check('a link to a place opens its card', await p.waitFor('document.querySelector(".here-card h2")?.textContent === "Brazil" && document.querySelectorAll(".here-row").length >= 12 && /Tropical savanna/.test(document.querySelector(".here-card").textContent) && /Soybeans/.test(document.querySelector(".here-card").textContent) && document.querySelector(".here-dot") && document.querySelector(".map-here").getAttribute("aria-pressed") === "true"', 20000));
  check('the card of a place leaves the place in sight', await p.evaluate('(() => { const c = document.querySelector(".here-card").getBoundingClientRect(), d = document.querySelector(".here-dot").getBoundingClientRect(); return d.right < c.left || d.left > c.right; })()'));
  check('the lines of the card lead to their maps at the same place', await p.evaluate('[...document.querySelectorAll(".here-row")].every((a) => /here=-12.50(,|%2C)-55.70/.test(a.getAttribute("href")) || a.getAttribute("href").includes("here"))'));
  await p.evaluate('document.querySelector(".here-card .icon-btn").click()');
  check('closing the card takes the place away', await p.waitFor('!document.querySelector(".here-card") && !document.querySelector(".here-dot") && !location.search.includes("here") && document.querySelector(".map-here").getAttribute("aria-pressed") === "false"'));
  await p.evaluate('document.querySelector(".map-here").click()');
  const sea = await p.evaluate('(() => { const r = document.querySelector(".map-svg").getBoundingClientRect(); return [r.left + r.width * 0.39, r.top + r.height * 0.6]; })()');
  for (const type of ['mousePressed', 'mouseReleased']) await p.S('Input.dispatchMouseEvent', { type, x: sea[0], y: sea[1], button: 'left', clickCount: 1 });
  check('a click at sea is told as the sea', await p.waitFor('document.querySelector(".here-card h2")?.textContent === "At sea" && /Sea temperature/.test(document.querySelector(".here-card").textContent) && !document.querySelector(".mx-card:not(.here-card):not([hidden])")', 15000));
  // the share of each class of a picture, and the map chosen by chance
  await p.open('#/map/crops');
  check('each class says its share of the area', await p.waitFor('(() => { const s = [...document.querySelectorAll(".ml-share")].map((e) => parseInt(e.textContent.replace("<", ""), 10)); const sum = s.reduce((a, b) => a + b, 0); return s.length === 20 && sum > 90 && sum < 112; })()'));
  await p.evaluate('document.querySelector(".mx-surprise").click()');
  check('the random button opens another map', await p.waitFor('!/crops$/.test(location.pathname) && /^\\/maps?\\/./.test(location.pathname) && document.querySelector(".mx-title").textContent !== "Main crops"'));

  // the strength of the other side changes on the globe while the slider is dragged, not only once it is let go
  await p.open('#/map/antipodes?view=globe');
  await p.waitFor('document.querySelector(".as-globe") && document.querySelector(".an-fade")');
  check('the opacity of the antipodes changes on the globe while dragging', await p.waitFor('(() => { const s = document.querySelector(".an-fade"), o = document.querySelector(".mapview .overlay"); s.value = Number(s.max) * 0.3; s.dispatchEvent(new Event("input", { bubbles: true })); const a = o.style.getPropertyValue("--an-fill"); s.value = s.max; s.dispatchEvent(new Event("input", { bubbles: true })); return !!a && a !== o.style.getPropertyValue("--an-fill"); })()'));

  // a row of choices that does not fit on one line turns its widest group into a list, and back when there is room
  await p.S('Emulation.setDeviceMetricsOverride', { width: 1800, height: 1100, deviceScaleFactor: 1, mobile: false });
  await p.open('#/map/covid');
  await p.waitFor('document.querySelector(".mapview .ml-controls .seg")');
  check('a row of choices that fits keeps its buttons', await p.waitFor('!document.querySelector(".mapview .ml-controls .seg-list:not([hidden])")'));
  await p.evaluate('document.querySelector(".mx-body").style.width = "620px"; dispatchEvent(new Event("resize"))');
  check('a row that would wrap turns a group of buttons into a list', await p.waitFor('(() => { const l = document.querySelector(".mapview .ml-controls .seg-list:not([hidden])"); return !!l && l.offsetParent && !!l.previousElementSibling.hidden; })()'));
  await p.evaluate('document.querySelector(".mapview .ml-controls .seg-list:not([hidden])").value = "deaths"; document.querySelector(".mapview .ml-controls .seg-list:not([hidden])").dispatchEvent(new Event("change"))');
  check('the list chooses like the buttons did', await p.waitFor('location.search.includes("by=deaths")'));
  await p.evaluate('document.querySelector(".mx-body").style.width = ""; dispatchEvent(new Event("resize"))');
  check('with room again the buttons come back', await p.waitFor('!document.querySelector(".mapview .ml-controls .seg-list:not([hidden])") && (() => { const b = document.querySelector(".mapview .ml-controls .seg [data-v=deaths]"); return !!b.offsetParent && b.getAttribute("aria-pressed") === "true"; })()'));
  await p.S('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await p.open('#/map/life_exp?r=c:Africa');
  check('outside the chosen region the map is dark', await p.waitFor('(() => { const f = (id) => getComputedStyle(document.querySelector(`.map-svg .countries path[data-id="${id}"]`)).fill; return document.querySelector(".map-svg path.dim") && f("BR") === "rgb(28, 35, 46)" && f("FR") === f("BR") && f("NG") !== f("BR"); })()'));

  // the map list names every category of country data, and the pickers share one design
  await p.open('#/map/life_exp');
  check('the map list shows every category with its icon', await p.waitFor('document.querySelectorAll(".mx-cat summary svg").length >= 12 && document.querySelectorAll(".mx-sub").length > 180'));
  await p.open('#/rankings/life_exp');
  await p.waitFor('document.querySelector(".ind-picker .picker-btn")');
  await p.evaluate('document.querySelector(".ind-picker .picker-btn").click()');
  await p.waitFor('document.querySelector(".ind-picker input")');
  await p.evaluate(`(() => { const i = document.querySelector('.ind-picker input'); i.value = 'fertility'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  check('the indicator picker changes the ranking', await p.waitFor('location.pathname === "/rankings/fertility" && document.querySelector(".ind-picker .ind-name").textContent === "Fertility rate"'));

  // the map beside a country's guide switches layers without changing size
  await p.open('#/explore/BR');
  await p.waitFor('document.querySelector(".ib-switch")');
  const high = await p.evaluate('Math.round(document.querySelector(".ib-stage").getBoundingClientRect().height)');
  await p.evaluate('document.querySelector(".ib-switch [data-v=density]").click()');
  check('the country map switches to a layer of the same size', await p.waitFor(`document.querySelector(".ib-stage image") && /popdensity/.test(document.querySelector(".ib-stage image").getAttribute("href")) && Math.abs(document.querySelector(".ib-stage").getBoundingClientRect().height - ${high}) <= 2 && !document.querySelector(".ib-caption").hidden`));
  await p.evaluate('document.querySelector(".ib-switch [data-v=shape]").click()');
  check('and back to the terrain', await p.waitFor('document.querySelector(".ib-stage .ib-shape-svg") && document.querySelector(".ib-caption").hidden'));

  // chips can be removed, compare stops at five, and the information popover opens upwards on the map
  await p.open('#/timeline/life_exp/CN,IN,US');
  await p.waitFor('document.querySelectorAll(".timeline .chip button").length === 3');
  const size = await p.evaluate('(() => { const r = document.querySelector(".timeline .chip button svg").getBoundingClientRect(); return Math.min(r.width, r.height); })()');
  await p.evaluate('document.querySelector(".timeline .chip button").click()');
  check('a country can be removed from the timeline', size >= 10 && await p.waitFor('document.querySelectorAll(".timeline .chip").length === 2 && location.pathname === "/timeline/life_exp/IN,US"'), `icon ${size}px`);
  await p.open('#/compare/US,DE,JP,BR,FR,GB,IT');
  check('compare takes five countries at most', await p.waitFor('document.querySelectorAll(".cmp2-card").length === 5 && !document.querySelector(".cmp2-panel .add-country")'));
  await p.open('#/map/life_exp');
  await p.waitFor('document.querySelector(".mv-meta .info-btn")');
  await p.evaluate('document.querySelector(".mv-meta .info-btn").click()');
  check('the map information opens above its button', await p.waitFor('document.querySelector(".popover") && document.querySelector(".popover").getBoundingClientRect().bottom <= document.querySelector(".mv-meta .info-btn").getBoundingClientRect().top && document.querySelector(".popover").getBoundingClientRect().top >= 0'));
  await p.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))');

  // a click on a country of a crowded point map opens its card, even among the dots
  await p.open('#/map/airports');
  await p.waitFor('document.querySelectorAll(".ml-dot").length === 2');
  await new Promise((r) => setTimeout(r, 400));
  const spot = await p.evaluate(`(() => { const s = document.querySelector('.map-svg'), path = s.querySelector('.countries path[data-id="BR"]'); const pt = s.createSVGPoint(); const box = path.getBBox(); pt.x = box.x + box.width * 0.62; pt.y = box.y + box.height * 0.5; const q = pt.matrixTransform(path.getScreenCTM()); return [q.x, q.y]; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await p.S('Input.dispatchMouseEvent', { type, x: spot[0], y: spot[1], button: 'left', clickCount: 1 });
  check('a click on a country opens its card', await p.waitFor('document.querySelector(".mx-card h2")?.textContent === "Brazil" && location.search === "?country=BR"'));

  // a picked country: card, the way to its page, and it follows to the next map
  await p.open('#/map/power');
  await p.waitFor('document.querySelectorAll(".ml-dot").length > 4');
  await p.open('#/map/life_exp?country=BR');
  await p.waitFor('document.querySelector(".mx-card h2")');
  await p.evaluate('[...document.querySelectorAll(".mx-item")].find((a) => a.textContent === "Airports").click()');
  check('the picked country follows to the next map', await p.waitFor('location.search === "?country=BR" && /Large airports/.test(document.querySelector(".mx-card")?.textContent || "")'));
  await p.evaluate('document.querySelector(".mx-card .icon-btn").click()');
  check('closing the card forgets the country', await p.waitFor('location.search === "" && document.querySelector(".mx-card").hidden'));
  await p.open('#/map/climate?country=BR');
  await p.waitFor('document.querySelector(".mx-card a.btn")');
  await p.evaluate('document.querySelector(".mx-card a.btn").click()');
  check('the card opens the country page', await p.waitFor('location.pathname === "/countries/brazil"'));

  // live maps, with made-up answers in place of the real sources
  await p.evaluate(`(() => { const real = window.fetch; const json = (x) => Promise.resolve(new Response(JSON.stringify(x)));
    window.fetch = (u, o) => {
      if (/earthquake\\.usgs\\.gov/.test(u)) return json({ metadata: { generated: Date.now() }, features: [4.2, 6.4].map((mag, i) => ({ properties: { type: 'earthquake', mag, place: 'Test place ' + i, time: Date.now() - 60000 * (i + 1), url: 'javascript:alert(1)' }, geometry: { coordinates: [10 * i, 5, 12] } })) });
      if (/eonet/.test(u)) return json({ features: [{ properties: { id: 'E1', title: 'Test storm', categories: [{ id: 'severeStorms', title: 'Severe Storms' }], date: new Date().toISOString(), sources: [] }, geometry: { type: 'Point', coordinates: [-40, 20] } }] });
      if (/sscweb/.test(u)) { const now = Date.now(); const t = Array.from({ length: 200 }, (_, i) => now + (i - 60) * 60000); const a = t.map((_, i) => i * 0.068);
        return json([0, { Result: [0, { Data: [0, [[0, { Coordinates: [0, [[0, { X: [0, a.map((v) => 6791 * Math.cos(v))], Y: [0, a.map((v) => 6791 * Math.sin(v))], Z: [0, a.map(() => 0)] }]]], Time: [0, t.map((v) => [0, new Date(v).toISOString()])] }]]] }] }]); }
      if (/celestrak/.test(u)) return json([{ OBJECT_NAME: 'TEST SAT', NORAD_CAT_ID: 1, EPOCH: new Date().toISOString().slice(0, 19), MEAN_MOTION: 15.5, ECCENTRICITY: 0.001, INCLINATION: 0, RA_OF_ASC_NODE: 0, ARG_OF_PERICENTER: 0, MEAN_ANOMALY: 0, MEAN_MOTION_DOT: 0 }]);
      if (/ovation/.test(u)) return json({ 'Forecast Time': '2026-12-21T00:00:00Z', coordinates: Array.from({ length: 360 }, (_, lon) => [lon, 65, 40]) });
      if (/k-index/.test(u)) return json([{ time_tag: '2026-12-21T00:00:00', kp: 5.33, observed: 'observed' }, { time_tag: '2026-12-21T03:00:00', kp: 2, observed: 'predicted' }]);
      if (/air-quality/.test(u)) return json(new URL(u).searchParams.get('latitude').split(',').map((_, i) => ({ current: { time: '2026-12-04T20:00', european_aqi: i % 130, pm2_5: 5, pm10: 9 } })));
      if (/marine-api/.test(u)) return json(new URL(u).searchParams.get('latitude').split(',').map((_, i) => ({ current: { time: '2026-12-04T20:00', wave_height: i % 3 ? (i % 80) / 10 : null, wave_period: 8, wave_direction: 90 } })));
      return real(u, o);
    }; })()`);
  await p.open('#/map/waves');
  await p.waitFor('document.querySelector(".ml-gate button")');
  await p.evaluate('document.querySelector(".ml-gate button").click()');
  check('live waves load after the visitor agrees', await p.waitFor('document.querySelectorAll(".ml-top tbody tr").length === 10 && /Highest waves/.test((document.querySelector(".ml-known")?.textContent || ""))'));
  await p.open('#/map/earthquakes?p=day');
  await p.waitFor('document.querySelector(".ml-gate button")');
  await p.evaluate('document.querySelector(".ml-gate button").click()');
  check('live earthquakes load after the visitor agrees', await p.waitFor('document.querySelectorAll(".ml-top tbody tr").length === 2 && /2 earthquakes/.test((document.querySelector(".ml-known")?.textContent || ""))'));
  check('a link that is not from the source is dropped', await p.evaluate('!document.querySelector(".ml-top a")'));
  await p.open('#/map/earthquakes?view=3d&p=day');
  check('the latest earthquakes also show at their depth', await p.waitFor('document.querySelector(".td-none") || /2 earthquakes/.test((document.querySelector(".ml-known")?.textContent || ""))'));
  await p.open('#/map/aurora');
  await p.waitFor('document.querySelector(".ml-gate button")');
  await p.evaluate('document.querySelector(".ml-gate button").click()');
  check('the aurora forecast draws', await p.waitFor('/geomagnetic storm/.test((document.querySelector(".ml-known")?.textContent || "")) && document.querySelectorAll(".ml-top h2").length === 1 && document.querySelectorAll(".kp-bar").length === 2 && document.querySelectorAll(".kp-next").length === 1'));
  const live = async (route, ready) => {
    await p.open(route);
    await p.waitFor('document.querySelector(".ml-gate button")');
    await p.evaluate('document.querySelector(".ml-gate button").click()');
    return p.waitFor(ready);
  };
  check('the air of the capitals is shown, and said for a country', await live('#/map/air?country=BR', '/capitals, as of 20:00 UTC/.test((document.querySelector(".ml-known")?.textContent || "")) && /European air quality index/.test(document.querySelector(".mx-card").textContent) && document.querySelector(".mx-bar .nc-badge")'));
  await p.open('#/map/events');
  await p.waitFor('document.querySelector(".ml-gate button")');
  await p.evaluate('document.querySelector(".ml-gate button").click()');
  check('natural events load after the visitor agrees', await p.waitFor('document.querySelectorAll(".ml-dot").length >= 1 && /Test storm/.test(document.querySelector("main").textContent)'));
  await p.open('#/map/species');
  await p.waitFor('document.querySelector(".sp-search")');
  await p.evaluate('new Promise((r) => setTimeout(r, 1500)).then(() => { const i = document.querySelector(".sp-search"); i.value = "tiger"; i.dispatchEvent(new Event("input", { bubbles: true })); })');
  check('the species search answers from this site, before anything is asked', await p.evaluate('/Panthera tigris/.test(document.querySelector(".sp-hit")?.textContent || "") && !!document.querySelector(".ml-gate button")'));
  await p.evaluate('document.querySelector(".sp-hit").click()');
  check('the species chosen shows its scientific name beside the common one', await p.waitFor('document.querySelector(".sp-search").value === "Tiger" && document.querySelector(".sp-latin i")?.textContent === "Panthera tigris"'));
  await p.open('#/map/orbits');
  await p.waitFor('document.querySelector(".ml-gate button")');
  await p.evaluate('document.querySelector(".ml-gate button").click()');
  check('the space station is placed on the map', await p.waitFor('/km up/.test(document.querySelector(".iss-now").textContent) && document.querySelector(".iss-dot").getAttribute("d")'));
  await p.open('#/map/orbits?g=stations');
  await p.waitFor('document.querySelector(".sat-dots") && document.querySelector(".ml-gate button")');
  await p.evaluate('document.querySelector(".ml-gate button")?.click()');
  check('satellites are placed on the map', await p.waitFor('/1 satellite/.test((document.querySelector(".ml-known")?.textContent || "")) && document.querySelector(".sat-dots").getAttribute("d")'));
  await p.open('#/map/orbits?view=3d&g=stations');
  check('and around the globe in 3D', await p.waitFor('document.querySelector(".td-none") || (/1 satellite/.test((document.querySelector(".ml-known")?.textContent || "")) && /Under 2,000 km/.test(document.querySelector(".ml-legend").textContent))'));
  check('no console errors or exceptions (desktop)', p.errors.length === 0, p.errors.slice(0, 3).join(' | '));
  const external = p.requests.filter((u) => !u.startsWith(site.origin) && !u.startsWith('data:') && !u.startsWith('blob:'));
  check('no request leaves the site', external.length === 0, external.slice(0, 3).join(', '));
  await p.S('Page.navigate', { url: site.origin + '/countries/japan' });
  check('a deep link opens directly', await p.waitFor('document.querySelector(".profile-head h1")?.textContent === "Japan"', 20000));
  await p.S('Page.navigate', { url: site.origin + '/#/compare/US,DE' });
  check('old "#/..." links still work', await p.waitFor('location.pathname.startsWith("/compare/") && document.querySelectorAll(".cmp-x").length === 2', 20000));
  await p.close();

  // 1b. "From" on the home page starts with the visitor's country (Cloudflare's answer, made up here)
  const w = await newPage();
  await w.S('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const real = window.fetch; window.fetch = (u, o) => (u === '/cdn-cgi/trace' ? Promise.resolve(new Response('fl=1\\nip=0.0.0.0\\nloc=JP\\ntls=x\\n')) : real(u, o)); })()` });
  await w.S('Page.navigate', { url: site.origin + '/' });
  check('"From" starts with the country of the visit', await w.waitFor('/Japan/.test(document.querySelector(".p-origin .picker-btn")?.textContent || "")', 20000));
  await w.close();

  // 1c. the home search finds things, and a click on the globe opens a country
  const g = await newPage();
  await g.S('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await g.S('Page.navigate', { url: site.origin + '/' });
  await g.waitFor('document.querySelector(".globe .gl-land")?.getAttribute("d")', 20000);
  check('scenes crowd the globe, also with reduced motion', await g.waitFor('document.querySelectorAll(".gl-fx > g.fx").length >= 4 && [...document.querySelectorAll(".gl-fx [class^=fx-]")].some((e) => parseFloat(getComputedStyle(e).animationDuration) > 0.1)', 8000));
  const box = await g.evaluate('(() => { const r = document.querySelector(".globe").getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()');
  let x = 0, y = 0;
  for (const [fx, fy] of [[0.68, 0.5], [0.72, 0.45], [0.62, 0.35], [0.4, 0.68], [0.5, 0.2], [0.3, 0.4]]) {
    [x, y] = [box[0] + box[2] * fx, box[1] + box[3] * fy];
    await g.S('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
    if (await g.evaluate('document.querySelector(".globe").classList.contains("pick")')) break;
  }
  check('the country under the pointer is painted', await g.evaluate('document.querySelector(".gl-over").getAttribute("d").length > 20'));
  for (const type of ['mousePressed', 'mouseReleased']) await g.S('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  check('a click on the globe opens a country', await g.waitFor('/^\\/countries\\/[a-z-]+$/.test(location.pathname)', 8000), await g.evaluate('location.pathname'));
  await g.open('#/');
  await g.waitFor('document.querySelector(".home-search input")');
  await g.evaluate(`(() => { const i = document.querySelector('.home-search input'); i.focus(); i.value = 'japan'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  check('the home search opens a country', await g.waitFor('location.pathname === "/countries/japan"'));
  await g.close();

  // 1d. languages: a browser in a language the site does not have (Zulu) still gets English; one in a finished one (Portuguese) gets it by itself; ?lang= shows that translation; ?lang=en ends it
  const l = await newPage();
  await l.S('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 WorldShift-test', acceptLanguage: 'zu-ZA,zu' });
  await l.S('Page.navigate', { url: site.origin + '/countries/japan' });
  await l.waitFor('document.querySelector(".profile-head h1")', 20000);
  check('a language the site does not have is not chosen by itself', await l.evaluate('document.documentElement.lang === "en" && document.querySelector(".profile-head h1").textContent === "Japan" && !performance.getEntriesByType("resource").some((r) => r.name.includes("/assets/locales/"))'));
  await l.S('Page.navigate', { url: site.origin + '/countries/japan?lang=pt-BR' });
  check('?lang= shows a translation', await l.waitFor('document.documentElement.lang === "pt-BR" && document.querySelector(".profile-head h1")?.textContent === "Japão" && document.querySelector(".nav a[data-view=compare]")?.textContent.includes("Comparar")', 20000));
  await l.open('#/');
  check('the translation stays while browsing, with English where it is not written yet', await l.waitFor('/Como o mundo vive/.test(document.querySelector("main").textContent) && location.pathname === "/"'));
  await l.S('Page.navigate', { url: site.origin + '/?lang=en' });
  check('?lang=en goes back to English', await l.waitFor('document.documentElement.lang === "en" && document.querySelector(".nav a[data-view=compare]")?.textContent.includes("Compare")', 20000));
  check('no console errors (languages)', l.errors.length === 0, l.errors.slice(0, 3).join(' | '));
  await l.close();
  // a browser set to a finished language gets it with no ?lang=
  const pt = await newPage();
  await pt.S('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 WorldShift-test', acceptLanguage: 'pt-BR,pt' });
  await pt.S('Page.navigate', { url: site.origin + '/' });
  check('a browser in a finished language gets it by itself', await pt.waitFor('document.documentElement.lang === "pt-BR" && /Como o mundo vive/.test(document.querySelector("main")?.textContent || "")', 20000));
  // an address that starts with a language opens in it, whatever the browser asks, and its links keep the prefix
  await pt.S('Page.navigate', { url: site.origin + '/en/countries/japan' });
  check('/en/... opens in English in a Portuguese browser', await pt.waitFor('document.documentElement.lang === "en" && document.querySelector(".profile-head h1")?.textContent === "Japan" && document.querySelector(".nav a[data-view=compare]")?.getAttribute("href") === "/en/compare"', 20000));
  await pt.close();
  const pre = await newPage();
  await pre.S('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 WorldShift-test', acceptLanguage: 'en-US,en' });
  await pre.S('Page.navigate', { url: site.origin + '/pt/countries/japan' });
  check('/pt/... opens in Portuguese in an English browser', await pre.waitFor('document.documentElement.lang === "pt-BR" && document.querySelector(".profile-head h1")?.textContent === "Japão" && document.querySelector(".nav a[data-view=compare]")?.getAttribute("href") === "/pt/compare"', 20000));
  await pre.evaluate('document.querySelector(".nav a[data-view=compare]").click()');
  check('a link followed under /pt stays in it', await pre.waitFor('location.pathname === "/pt/compare" && document.documentElement.lang === "pt-BR" && document.querySelector("main")?.textContent.length > 0'));
  check('a /pt page is its own canonical', await pre.waitFor('document.querySelector("link[rel=canonical]")?.href === "https://worldshift.org/pt/compare"'));
  await pre.S('Page.navigate', { url: site.origin + '/de/countries/japan' });
  check('every language is its own canonical and names the others', await pre.waitFor('document.querySelector("link[rel=canonical]")?.href === "https://worldshift.org/de/countries/japan" && document.querySelector("link[hreflang=pt-BR]")?.href === "https://worldshift.org/pt/countries/japan" && document.querySelectorAll("link[rel=alternate][hreflang]").length === 43', 20000));
  check('no console errors (language in the address)', pre.errors.length === 0, pre.errors.slice(0, 3).join(' | '));
  await pre.close();

  // small laptops with a scaled screen: the choices in one row, the whole map and its legend without scrolling
  const low = await newPage();
  for (const [width, height] of [[1093, 510], [1280, 600], [1366, 650]]) {
    await low.S('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await low.S('Page.navigate', { url: site.origin + '/maps/gdp_pc_ppp' });
    await low.waitFor('document.querySelector(".map-legend .mv-ticks span") && document.querySelector(".ml-timeline .mv-year")');
    check(`${width} x ${height}: the map and its legend are in sight together`, await low.waitFor(`(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect(), map = box(".map"), svg = document.querySelector(".map-svg").viewBox.baseVal;
      return box(".map-legend").bottom <= innerHeight && map.height > innerHeight * 0.6 && box(".map-hud").top > map.top && box(".map-hud").height <= 40 && box(".map-hud .ml-timeline").bottom <= box(".map-hud").bottom + 1 && Math.abs(svg.width / svg.height - map.width / map.height) < 0.05 && document.documentElement.scrollWidth <= innerWidth;
    })()`, 6000));
    await low.evaluate('document.querySelector(".mx-full-btn").click()');
    check(`${width} x ${height}: full screen keeps the legend inside the window`, await low.waitFor('document.querySelector(".mx-full") && document.querySelector(".map-legend").getBoundingClientRect().bottom <= innerHeight', 6000));
  }
  await low.S('Page.navigate', { url: site.origin + '/maps/gdp_pc_ppp?v=-15,-50,4' });
  await low.waitFor('document.querySelector(".map-legend .mv-ticks span")');
  await new Promise((r) => setTimeout(r, 900));
  check('a link to a place opens at the place on a low window', await low.evaluate('(() => { const v = document.querySelector(".map-svg").viewBox.baseVal; return Math.abs(v.width - 1000) < 5 && Math.abs(v.x + v.width / 2 - 4000 * 130 / 360) < 5 && location.search.includes("v=-15"); })()'));
  check('no console errors (small laptops)', low.errors.length === 0, low.errors.slice(0, 3).join(' | '));
  await low.close();

  // 2. Mobile layout: no horizontal overflow
  const m = await newPage({ mobile: true });
  await m.S('Page.navigate', { url: site.origin + '/' });
  await m.waitFor('document.querySelector(".launch-bar")', 20000);
  for (const hash of ['#/', '#/passports', '#/passports/BR', '#/explore/IN', '#/explore/JP?topic=land-and-nature', '#/explore/BR?topic=climate', '#/explore/BR?topic=people-and-customs', '#/explore/FR?topic=plugs-and-power', '#/shift/US/JP', '#/compare/US,DE,JP,BR', '#/rankings/life_exp', '#/map/gdp_pc_ppp', '#/map/power', '#/map/rain', '#/map/daynight', '#/map/antipodes', '#/map/power?country=BR', '#/map/earthquakes?p=week', '#/map/aurora', '#/map/moon', '#/map/stars3d', '#/map/earthquakes?view=3d&plates=1', '#/map/air', '#/map/clouds', '#/map/waves', '#/map/fires', '#/map/events', '#/map/orbits', '#/map/datacenters', '#/map/photo', '#/map/antipodes', '#/map/history?y=1914', '#/map/orbits?g=starlink', '#/map/speakers', '#/quiz', '#/data', '#/map/paleo?t=150', '#/map/fossils', '#/map/constellations?c=orion', '#/about', '#/privacy', '#/contact', '#/twin/FR', '#/timeline/life_exp/CN,IN', '#/quiz?seed=3', '#/quiz/flags?seed=3', '#/quiz/map?seed=3', '#/data', '#/shift', '#/sources']) {
    await m.open(hash);
    // a map page has .mx instead of .page: waiting only for .page cost 15 seconds on every map
    await m.waitFor('document.querySelector("main .page, main .mx .mapview")');
    await new Promise((r) => setTimeout(r, 700));
    const over = await m.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    check(`mobile ${hash} has no horizontal overflow`, over <= 1, `${over}px`);
  }
  // on a phone the buttons of a map stand under it, all of them in sight
  await m.open('#/map/crops');
  await m.waitFor('document.querySelector(".ml-zones > button") && document.querySelector(".map-controls .mx-full-btn")');
  await new Promise((r) => setTimeout(r, 700));
  check('mobile: the buttons of a map are under it and inside the screen', await m.evaluate(`(() => {
    const map = document.querySelector(".map-svg").getBoundingClientRect();
    const all = [...document.querySelectorAll(".map-controls .btn, .map-zoom .btn")].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect());
    return all.length >= 7 && all.every((r) => r.top >= map.bottom - 1 && r.left >= 0 && r.right <= innerWidth + 1) && all.every((r, i) => all.every((o, j) => j <= i || r.right <= o.left + 1 || o.right <= r.left + 1));
  })()`));
  // a class of a picture can be seen alone, and the whole picture comes back
  await m.waitFor('/crops/.test(document.querySelector(".map-picture image")?.getAttribute("href") || "")');
  const press = () => m.evaluate('document.querySelectorAll(".ml-zones > button")[2].click()');
  await press();
  check('a class of the legend can be seen alone', await m.waitFor('document.querySelector(".map-picture image").getAttribute("href").startsWith("blob:") && document.querySelectorAll(".ml-zones > [aria-pressed=true]").length === 1'));
  await press();
  check('pressed again, every class comes back', await m.waitFor('/crops/.test(document.querySelector(".map-picture image").getAttribute("href")) && !document.querySelector(".ml-zones > [aria-pressed=true]")'));
  // on a phone the name of the map opens the list, and so does a second touch on Maps in the bar below; the switch of the globe is beside the name
  await m.open('#/map/crops');
  check('on a phone the switch stands beside the name of the map', await m.waitFor('(() => { const t = document.querySelector(".mx-title")?.getBoundingClientRect(), v = document.querySelector(".mx-bar > .map-views")?.getBoundingClientRect(); return !!v && v.left >= t.right && v.top < t.bottom && v.right <= innerWidth; })()'));
  await m.evaluate('document.querySelector("#tabbar a[data-view=map]").click()');
  check('a second touch on Maps opens the list', await m.waitFor('document.querySelector(".mx-panel").offsetParent && document.querySelector(".mx-toggle").getAttribute("aria-expanded") === "true" && /crops$/.test(location.pathname)'));
  await m.evaluate('document.querySelector(".mx-title .mx-toggle").click()');
  check('the name of the map closes the list again', await m.waitFor('!document.querySelector(".mx-panel").offsetParent && document.querySelector(".mx-title").textContent === "Main crops"'));
  // on a phone, full screen takes the whole screen and turns it on its side; the map then has most of the width and the legend is beside it
  await m.S('Emulation.setTouchEmulationEnabled', { enabled: true });
  await m.evaluate('window.__turn = []; document.documentElement.requestFullscreen = async () => { window.__turn.push("full"); }; ScreenOrientation.prototype.lock = async (to) => { window.__turn.push(to); }');
  await m.evaluate('document.querySelector(".mx-full-btn").click()');
  check('mobile: full screen asks for the whole screen on its side', await m.waitFor('window.__turn.join() === "full,landscape"'), await m.evaluate('window.__turn.join() + " " + matchMedia("(pointer: coarse)").matches'));
  await m.S('Emulation.setDeviceMetricsOverride', { width: 812, height: 375, deviceScaleFactor: 2, mobile: true });
  check('mobile on its side: the map takes the height, the choices and the legend stand beside it', await m.waitFor(`(() => {
    const box = (s) => document.querySelector(s).getBoundingClientRect(), map = box(".map"), legend = box(".mapview > .ml-zones"), rows = box(".mx-bar");
    return map.height > innerHeight * 0.9 && map.width > innerWidth * 0.6 && legend.right <= map.left && rows.right <= map.left && legend.bottom <= innerHeight + 1;
  })()`));
  await m.evaluate('document.querySelector(".mx-full-btn").click()');
  await m.waitFor('!document.querySelector(".mx-full")');
  await m.S('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
  check('mobile tab bar visible', await m.evaluate('getComputedStyle(document.getElementById("tabbar")).display !== "none"'));
  check('no console errors (mobile)', m.errors.length === 0, m.errors.slice(0, 3).join(' | '));
  await m.close();

  // 3. Startup time (4× CPU throttling approximates a mid-range phone)
  for (const rate of [1, 4]) {
    const t = await newPage({ mobile: rate > 1 });
    await t.S('Emulation.setCPUThrottlingRate', { rate });
    await t.S('Page.navigate', { url: site.origin + '/shift/US/JP' });
    await t.waitFor('window.__wsReady', 30000);
    const ms = await t.evaluate('Math.round(window.__wsReady)');
    check(`first view rendered in ${ms} ms (CPU ×${rate})`, ms < (rate > 1 ? 4000 : 1500));
    await t.close();
  }

  // 4. Offline after the first visit (service worker)
  const o = await newPage();
  await o.S('Page.navigate', { url: site.origin + '/' });
  await o.waitFor('document.querySelector(".launch-bar")', 20000);
  const ready = await o.waitFor('navigator.serviceWorker.controller', 20000);
  site.close();
  await o.S('Page.navigate', { url: site.origin + '/countries/brazil' });
  check('works offline after the first visit', ready && await o.waitFor('document.querySelector(".profile-head h1")?.textContent === "Brazil"', 20000));
  await o.close();
} catch (err) {
  check('e2e runner', false, err.stack);
} finally {
  try { await send('Browser.close'); } catch {}
  proc.kill();
  site.close();
  setTimeout(() => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }, 500);
}

console.log(`\n${results.length - failures}/${results.length} end-to-end checks passed.`);
process.exitCode = failures ? 1 : 0;
setTimeout(() => process.exit(process.exitCode), 800);
