// Tests on the built website: no inline code, strict CSP, only the allowed third party,
// data matching the processed dataset, reproducible output.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import vm from 'node:vm';
import { buildBundle, buildWebAssets } from '../../scripts/build.mjs';
import { headTags, HOME_META } from '../../scripts/lib/site-meta.mjs';
import { buildApi } from '../../scripts/build-api.mjs';
import { ROOT } from '../../scripts/lib/util.mjs';

const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

async function build() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'worldshift-test-'));
  dirs.push(out);
  const page = await buildWebAssets(out, await buildBundle());
  const html = page({ head: headTags(HOME_META) });
  const assets = fs.readdirSync(path.join(out, 'assets')).filter((f) => /\.(js|css)$/.test(f)).sort();
  const read = (re) => fs.readFileSync(path.join(out, 'assets', assets.find((f) => re.test(f))), 'utf8');
  return { html, assets, app: read(/^app\..*\.js$/), css: read(/^app\..*\.css$/), data: read(/^data\./) };
}
const site = await build();

test('pages load their code from the site and run nothing inline', () => {
  assert.ok(site.html.startsWith('<!doctype html>'));
  const inline = [...site.html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>/g)];
  assert.equal(inline.length, 0, 'no inline scripts');
  assert.ok(!/<script[^>]+src="https?:/i.test(site.html), 'no external scripts');
  assert.ok(!/url\(\s*['"]?https?:/i.test(site.css), 'no remote CSS urls');
});

test('the Content Security Policy allows the site, Cloudflare Web Analytics and the live map sources only', () => {
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(site.html)[1];
  assert.match(csp, /default-src 'none'/);
  assert.ok(!/connect-src[^;]*\shttps:(\s|;|$)/.test(csp), 'no request to just any host: radio stations are only heard');
  const hosts = [...new Set(csp.match(/https:\/\/[a-z0-9.-]+/g) || [])].sort();
  assert.deepEqual(hosts, ['https://air-quality-api.open-meteo.com', 'https://api.gbif.org', 'https://celestrak.org', 'https://cloudflareinsights.com', 'https://earthquake.usgs.gov', 'https://eonet.gsfc.nasa.gov', 'https://gibs.earthdata.nasa.gov', 'https://marine-api.open-meteo.com', 'https://services.swpc.noaa.gov', 'https://sscweb.gsfc.nasa.gov', 'https://static.cloudflareinsights.com', 'https://view.eumetsat.int']);
  assert.ok(!/XMLHttpRequest|sendBeacon|new WebSocket|EventSource/.test(site.app), 'no network APIs in the app code');
  // the app makes four kinds of request: a map layer from this site, a listed live feed, a map
  // square of GBIF (checked before it is drawn) and the visitor's country from the host of this site
  // before all that, the start-up code asks this site for the files of the chosen language (src/js/boot.js)
  // and the button that saves a map as an image reads the pictures that the map itself shows (src/js/imageframe.js)
  // and the page of a country reads the long run of population and income, a file of this site (src/js/data.js)
  // and the card of a place reads one point of the pictures of other maps, files of this site (src/js/herecard.js)
  // and the map of the continents through time reads its own pictures ahead, files of this site (src/js/views/paleomap.js)
  assert.equal((site.app.match(/\bfetch\(/g) || []).length, 9, 'nine fetches in the app code');
  const paleo = fs.readFileSync(path.join(ROOT, 'src', 'js', 'views', 'paleomap.js'), 'utf8');
  assert.ok(/fetch\(address\(time\)\)/.test(paleo) && !/https?:\/\//.test(paleo), 'the old continents come from this site');
  const exporter = fs.readFileSync(path.join(ROOT, 'src', 'js', 'imageframe.js'), 'utf8');
  assert.equal((exporter.match(/\bfetch\(/g) || []).length, 1, 'one fetch when a map is saved as an image');
  assert.match(exporter, /clone\.querySelectorAll\('image'\)[\s\S]*fetch\(url\)/, 'of the pictures of the map itself');
  assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(exporter), 'and from no other address');
  const boot = fs.readFileSync(path.join(ROOT, 'src', 'js', 'boot.js'), 'utf8');
  assert.equal((boot.match(/\bfetch\(/g) || []).length, 1, 'one fetch at start-up');
  assert.match(boot, /fetch\(`\/assets\/locales\/\$\{file\}`\)/, 'the translations come from this site');
  assert.deepEqual(boot.match(/\bload\([\w.]+\)/g), ['load(entry.guides)', 'load(entry.file)'], 'and only the files the build lists');
  assert.ok(!/https?:/.test(boot), 'and from nowhere else');
  const here = fs.readFileSync(path.join(ROOT, 'src', 'js', 'here.js'), 'utf8');
  assert.match(here, /fetch\('\/cdn-cgi\/trace'/, 'the country is asked from this site');
  assert.ok(!/https?:/.test(here), 'and from nowhere else');
  const live = fs.readFileSync(path.join(ROOT, 'src', 'js', 'live.js'), 'utf8');
  assert.match(live, /function loadFeed\(name\) \{[\s\S]*?ask\(FEEDS\[name\]\)/, 'feeds are asked by their listed name');
  assert.match(live, /return ask\(`\$\{SSC\}/, 'the space station from its listed address');
  assert.match(live, /return ask\(`\$\{CELESTRAK\}\?FORMAT=JSON&GROUP=/, 'satellite lists from their listed address');
  assert.equal((live.match(/ask\(`\$\{GBIF\}v1\/species\//g) || []).length, 4, 'species from GBIF\'s listed address');
  assert.equal((live.match(/ask\(`\$\{GBIF\}v1\/occurrence\/search\?/g) || []).length, 1, 'record counts from GBIF\'s listed address');
  assert.match(live, /return ask\(`\$\{AIR\}\?latitude=/, 'the air from its listed address');
  assert.match(live, /return ask\(`\$\{MARINE\}\?latitude=/, 'the waves from their listed address');
  assert.equal((live.match(/\bask\(/g) || []).length, 11, 'and nothing else is asked');
  assert.equal((live.match(/\bfetch\(url,/g) || []).length, 2, 'answers and map squares, nothing else');
  assert.deepEqual([...new Set(live.match(/https:\/\/[a-z0-9.-]+/g))].sort(), ['https://air-quality-api.open-meteo.com', 'https://api.gbif.org', 'https://celestrak.org', 'https://earthquake.usgs.gov', 'https://eonet.gsfc.nasa.gov', 'https://gibs.earthdata.nasa.gov', 'https://marine-api.open-meteo.com', 'https://services.swpc.noaa.gov', 'https://sscweb.gsfc.nasa.gov', 'https://view.eumetsat.int'], 'live hosts match the policy');
  const layers = fs.readFileSync(path.join(ROOT, 'src', 'js', 'maplayers.js'), 'utf8');
  assert.match(layers, /const assetURL = \(file\) => `\/assets\/layers\//, 'map layers come from this site');
  assert.match(layers, /fetch\(assetURL\(/, 'one fetch loads a map layer');
});

test('the data file matches the processed dataset', () => {
  const sandbox = { window: {} };
  vm.runInNewContext(site.data, sandbox);
  const core = sandbox.window.__WS_DATA['ws-core'];
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'processed', 'meta.json'), 'utf8'));
  assert.equal(core.meta.datasetVersion, meta.datasetVersion);
  assert.equal(core.entities.length, meta.entities);
  assert.equal(core.indicators.length, meta.indicators);
});

test('data under non-commercial licences is on the website and never in the API', () => {
  const read = (...p) => JSON.parse(fs.readFileSync(path.join(...p), 'utf8'));
  const sources = read(ROOT, 'data', 'processed', 'sources.json');
  const indicators = read(ROOT, 'data', 'processed', 'indicators.json');
  const nc = Object.keys(sources).filter((k) => sources[k].nc).sort();
  assert.deepEqual(nc, ['epi', 'gaia', 'gbif', 'gemhazard', 'gfw', 'lightatlas', 'ookla', 'openmeteoair', 'openmeteomarine', 'sipri']);
  for (const [k, s] of Object.entries(sources)) assert.equal(/-NC\b|non-commercial/.test(s.license), !!s.nc, `${k}: ${s.license}`);
  const held = indicators.filter((i) => sources[i.src].nc).map((i) => i.id);
  assert.ok(held.includes('ookla_fixed_down') && held.includes('epi') && held.includes('fishing_hours'));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'worldshift-api-'));
  dirs.push(out);
  buildApi(out, 'https://worldshift.org');
  const api = path.join(out, 'api', 'v1');
  const index = read(api, 'index.json');
  assert.deepEqual(index.notInApi.indicators.map((i) => i.id).sort(), [...held].sort(), 'what is left out is listed');
  assert.match(index.nonCommercial, /not part|None of it is part/);
  assert.ok(read(api, 'sources.json').sources.every((s) => !nc.includes(s.id)));
  const values = fs.readFileSync(path.join(api, 'values.csv'), 'utf8');
  const list = read(api, 'indicators.json').indicators.map((i) => i.id);
  const brazil = Object.keys(read(api, 'countries', 'BR.json').values);
  for (const id of held) {
    assert.ok(!list.includes(id) && !brazil.includes(id) && !values.includes(`,${id},`), `${id} is not served`);
    assert.ok(!fs.existsSync(path.join(api, 'indicators', `${id}.json`)), `${id} has no file`);
  }
  assert.ok(brazil.includes('net_speed'), 'the open speed figure is served');
  // the maps: the catalogue leaves out the non-commercial and the live ones, and no file of places comes from them
  const catalogue = read(api, 'maps.json');
  const heldMaps = catalogue.notInApi.maps.map((m) => m.id).sort();
  assert.deepEqual(heldMaps, ['aircraft', 'air', 'fishing', 'lightpollution', 'shaking', 'species', 'speed', 'waves'].sort(), 'the maps left out are listed');
  const listed = catalogue.maps.map((m) => m.id);
  for (const id of [...heldMaps, 'fires', 'aurora', 'earthquakes', 'orbits']) {
    assert.ok(!listed.includes(id) && !fs.existsSync(path.join(api, 'maps', `${id}.json`)), `${id} is not served`);
  }
  assert.ok(catalogue.maps.every((m) => !m.source || !nc.includes(m.source.id)), 'no map of the catalogue has a non-commercial source');
  const dams = read(api, 'maps', 'dams.json');
  assert.equal(dams.count, dams.places.length);
  assert.ok(catalogue.maps.find((m) => m.id === 'dams').data.csv && fs.existsSync(path.join(api, 'maps', 'dams.csv')), 'the places of a map come as JSON and CSV');
  assert.ok(dams.source.license && !('line' in dams.places[0]) && !('photo' in dams.places[0]), 'with their licence and without drawings');
});

test('the build is reproducible', async () => {
  const again = await build();
  assert.deepEqual(again.assets, site.assets, 'content hashes are identical');
  assert.equal(again.html, site.html);
});

test('download size budget (gzip)', () => {
  const kib = [site.app, site.css, site.data].reduce((n, s) => n + zlib.gzipSync(s).length, 0) / 1024;
  assert.ok(kib < 3200, `app, styles and data are ${kib.toFixed(0)} KiB compressed (budget 3200 KiB)`);
});
