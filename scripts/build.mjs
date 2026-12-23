#!/usr/bin/env node
// Builds the WorldShift website into dist/: pages sharing cached /assets files with clean URLs
// (/countries/brazil, see scripts/build-site.mjs), the static API (scripts/build-api.mjs) and a
// service worker, so the site keeps working offline after the first visit.
//
// Usage: node scripts/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, PROCESSED, readJSON } from './lib/util.mjs';
import { HOME_META, headTags, LOGO, FAVICON, SITE } from './lib/site-meta.mjs';
import { fontFaceCSS, copyFonts } from './lib/fonts.mjs';
import { HOSTS } from '../src/js/live.js';
import { LANGUAGES, prefixOf } from '../src/js/i18n.js';
import { localeFiles } from './i18n.mjs';

const P = (f) => readJSON(path.join(PROCESSED, f));
const pkg = readJSON(path.join(ROOT, 'package.json'));

/** Encodes a number compactly with `digits` significant digits. */
export function compactNumber(v, digits = 4) {
  if (v === 0) return '0';
  let s = Number(v.toPrecision(digits)).toString();
  const e = Number(v.toPrecision(digits)).toExponential().replace('e+', 'e');
  if (e.replace(/\.?0+e/, 'e').length < s.length) s = e.replace(/\.?0+e/, 'e');
  return s.replace(/^0\./, '.').replace(/^-0\./, '-.');
}

/** Rounds a value to the precision shown in the UI (≥3 significant digits; 4 above a million). */
export function displayPrecision(ind, v) {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e6) return compactNumber(v, 4);
  const dec = ind.fmt === 'int' ? 0 : Math.max(ind.dec ?? 0, ind.fmt === 'usd' && a < 100 ? 2 : 0);
  const eff = Math.max(dec, Math.min(6, 2 - Math.floor(Math.log10(a))));
  return String(Number(v.toFixed(eff))).replace(/^0\./, '.').replace(/^-0\./, '-.');
}

/** Builds the JSON payloads the app loads. */
export function buildPayloads() {
  const meta = P('meta.json');
  const entities = P('entities.json');
  const indicators = P('indicators.json');
  const values = P('values.json');
  const series = P('series.json');
  const standards = P('standards.json');
  const sources = P('sources.json');
  const categories = P('categories.json');
  const coverage = P('coverage.json');

  const core = {
    meta: { ...meta, app: pkg.version },
    categories,
    entities: entities.map((e) => ({ id: e.id, iso3: e.iso3, name: e.name, aliases: e.aliases, status: e.status, continent: e.continent, subregion: e.subregion, income: e.incomeGroup, neighbors: e.neighbors })),
    indicators: indicators.map((i) => {
      const { code, src, coverage: cov, range, sourceName, originalSource, ...rest } = i;
      return { ...rest, src, code, range, sourceName: sourceName || null, originalSource: originalSource || null, n: cov.countries };
    }),
    values,
    standards,
    sources: Object.fromEntries(Object.entries(sources).map(([k, s]) => { const { checksums, files, ...r } = s; return [k, r]; })),
    coverage,
    // License notices that must accompany copies of the data/graphics (Unicode, MIT)
    licenseTexts: Object.fromEntries([['Unicode License v3 (CLDR)', 'unicode-cldr.txt'], ['MIT License (flag-icons)', 'flag-icons.txt'], ['BSD 3-Clause License (d3-celestial)', 'd3-celestial.txt'], ['MIT License (python-holidays)', 'python-holidays.txt'], ['Apache License 2.0 (libphonenumber)', 'apache-2.0.txt'], ['SIL Open Font License 1.1 (IBM Plex Sans)', 'ofl-ibm-plex-sans.txt'], ['SIL Open Font License 1.1 (Source Serif 4)', 'ofl-source-serif-4.txt']]
      .map(([k, f]) => [k, fs.readFileSync(path.join(ROOT, 'data', 'licenses', f), 'utf8').trim()])),
  };
  // Series: "start|v,v,,v" strings, empty = missing (no interpolation). Values keep the
  // precision the interface displays (and at least 3 significant digits).
  const byId = Object.fromEntries(indicators.map((i) => [i.id, i]));
  const ts = {};
  for (const [ind, per] of Object.entries(series)) {
    ts[ind] = {};
    for (const [id, [start, arr]] of Object.entries(per)) ts[ind][id] = `${start}|${arr.map((v) => (v === null ? '' : displayPrecision(byId[ind], v))).join(',')}`;
  }
  core.extras = P('extras.json');
  core.extras.layers.v = layersVersion();
  // the long run (Maddison, centuries of population and income): a file of its own, fetched only by the page of a country
  const longrun = fs.readFileSync(path.join(PROCESSED, 'longrun.json'), 'utf8');
  core.extras.longrun = `longrun.${shortHash(longrun)}.json`;
  return { longrun, core, series: ts, map: P('map.json'), flags: P('flags.json'), guides: P('guides.json'), visas: P('visas.json') };
}

/**
 * Bundles the app script and stylesheet, and the translations (scripts/i18n.mjs). The script is the app wrapped in a
 * function, then src/js/boot.js, which fetches the visitor's language (when it is not English) and starts the app:
 * every text of the app is then translated as its code runs. One file, so Subresource Integrity covers both.
 */
export async function buildBundle({ dev = false } = {}) {
  const esbuild = await import('esbuild');
  const common = { bundle: true, format: 'iife', target: ['es2020', 'chrome97', 'firefox104', 'safari15.4'], minify: !dev, write: false, legalComments: 'none' };
  const locales = localeFiles();
  // translated Wikivoyage excerpts of the country guides (data/curated/guides.<code>.json), fetched next to the translation
  const curated = (f) => { const at = path.join(ROOT, 'data', 'curated', f); return fs.existsSync(at) ? JSON.parse(fs.readFileSync(at, 'utf8')) : null; };
  // names that come from the data (seas, deserts, ecoregions, anthems) join the dictionary of their language
  for (const l of locales) {
    // and, where browsers lack them, names of countries, languages and currencies (places.<code>.json)
    const names = { ...curated(`places.${l.code}.json`), ...curated(`names.${l.code}.json`) };
    if (!Object.keys(names).length) continue;
    l.text = JSON.stringify({ ...names, ...JSON.parse(l.text) });
    l.file = `${l.code}.${shortHash(l.text)}.json`;
  }
  // a language may have the country facts and no guides yet, so either file makes one
  const curatedCodes = new Set(fs.readdirSync(path.join(ROOT, 'data', 'curated')).map((f) => /^(?:guides|factbook)\.([\w-]+)\.json$/.exec(f)?.[1]).filter(Boolean));
  const guideFiles = [...curatedCodes].sort().map((code) => {
    // the country facts of the Factbook in that language travel with the guides, under _factbook
    const text = JSON.stringify({ ...curated(`guides.${code}.json`), _factbook: curated(`factbook.${code}.json`) || {} });
    return { code, file: `guides-${code}.${shortHash(text)}.json`, text };
  });
  for (const l of locales) l.guides = guideFiles.find((g) => g.code === l.code) || null;
  const js = await esbuild.build({ ...common, entryPoints: [path.join(ROOT, 'src', 'js', 'main.js')], define: { __DEV__: String(dev) } });
  const boot = await esbuild.build({ ...common, entryPoints: [path.join(ROOT, 'src', 'js', 'boot.js')], define: { __LOCALES__: JSON.stringify(Object.fromEntries(locales.map((l) => [l.code, { file: l.file, share: Number(l.share.toFixed(4)), ...(l.guides ? { guides: l.guides.file } : {}) }]))) } });
  const css = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src', 'css', 'main.css')],
    bundle: true,
    minify: !dev,
    write: false,
    loader: { '.svg': 'dataurl' },
  });
  const script = `window.__wsApp=function(){${js.outputFiles[0].text}};\n${boot.outputFiles[0].text}`;
  return { script: script.replace(/<\/script/gi, '<\\/script'), style: css.outputFiles[0].text, locales };
}

const BOOT = `<p class="boot"><span class="boot-mark">${LOGO}</span>Loading the atlas…</p>`;

/** Fills the page template. `parts` maps markers to content. */
export function fillTemplate(parts, { dev = false, version, dataset }) {
  let html = fs.readFileSync(path.join(ROOT, 'src', 'index.html'), 'utf8')
    .replace(/__VERSION__/g, version)
    .replace(/__DATASET__/g, dataset);
  // Collapse template indentation. Replacements use functions so that "$&", "$'" etc.
  // inside the content are not interpreted as replacement patterns.
  if (!dev) html = html.replace(/\n\s+/g, '\n');
  for (const [marker, content] of Object.entries({ '<!--LOGO-->': LOGO, ...parts })) {
    if (!html.includes(marker)) throw new Error(`Template marker missing: ${marker}`);
    html = html.replace(marker, () => content);
  }
  return html;
}

/** Service worker source: precaches the app; pages network-first, assets cache-first. */
function serviceWorker(version, precache) {
  return `// WorldShift service worker (generated by scripts/build.mjs)
const CACHE = 'worldshift-${version}';
const PRECACHE = ${JSON.stringify(precache)};
const keep = (req, res) => { if (res.ok && res.status === 200) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; };
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('worldshift-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // /cdn-cgi/ is answered by Cloudflare itself (the visitor's country): never cached
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/cdn-cgi/')) return;
  if (req.mode === 'navigate') {
    // pages: network first; offline, the cached page or the app shell (it renders any path)
    e.respondWith(fetch(req).then((res) => keep(req, res)).catch(() => caches.match(req).then((r) => r || caches.match('/'))));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => keep(req, res))));
    return;
  }
  e.respondWith(caches.match(req).then((r) => { const net = fetch(req).then((res) => keep(req, res)).catch(() => r); return r || net; }));
});
`;
}

const LAYERS = path.join(PROCESSED, 'layers');
/** Changes whenever a map layer does: part of the layer URLs, because /assets is cached for a year. */
function layersVersion() {
  const hash = crypto.createHash('sha256');
  for (const f of fs.readdirSync(LAYERS, { recursive: true }).map(String).sort()) {
    const file = path.join(LAYERS, f);
    if (fs.statSync(file).isFile()) hash.update(f.replace(/\\/g, '/')).update(fs.readFileSync(file));
  }
  return hash.digest('hex').slice(0, 10);
}

const shortHash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 10);
/** Subresource Integrity value of a file's contents. */
const sri = (s) => `sha384-${crypto.createHash('sha384').update(s).digest('base64')}`;

/**
 * Content Security Policy of every page (also sent as a header, with the parts a <meta> cannot
 * carry). Only the live sources of src/js/live.js are allowed besides this site, and the Cloudflare
 * Web Analytics beacon, which Cloudflare injects when it is switched on for the domain.
 */
const CSP = [
  "default-src 'none'",
  "script-src 'self' https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${HOSTS.img.join(' ')}`,
  "font-src 'self'",
  // radio stations (the radio map) are played straight from each station's own server, over https only
  "media-src 'self' https:",
  "manifest-src 'self'",
  "worker-src 'self'",
  `connect-src 'self' https://cloudflareinsights.com ${HOSTS.connect.join(' ')}`,
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
  // every string written as HTML or loaded as a script goes through src/js/trusted.js
  "require-trusted-types-for 'script'",
  'trusted-types default',
];

/** Cloudflare Pages headers (ignored by other hosts). */
export function headersFile() {
  const all = [
    `Content-Security-Policy: ${[...CSP, "frame-ancestors 'none'", 'upgrade-insecure-requests'].join('; ')}`,
    'X-Content-Type-Options: nosniff',
    'X-Frame-Options: DENY',
    'Referrer-Policy: strict-origin-when-cross-origin',
    'Permissions-Policy: accelerometer=(), ambient-light-sensor=(), autoplay=(), bluetooth=(), browsing-topics=(), camera=(), display-capture=(), encrypted-media=(), fullscreen=(self), geolocation=(), gyroscope=(), hid=(), idle-detection=(), interest-cohort=(), magnetometer=(), microphone=(), midi=(), payment=(), publickey-credentials-get=(), screen-wake-lock=(), serial=(), usb=(), xr-spatial-tracking=()',
    'Cross-Origin-Opener-Policy: same-origin',
    'Cross-Origin-Resource-Policy: same-origin',
    'Strict-Transport-Security: max-age=31536000',
  ];
  return [
    '/*', ...all.map((x) => `  ${x}`),
    '/assets/*', '  Cache-Control: public, max-age=31536000, immutable',
    '/sw.js', '  Cache-Control: no-cache',
    // the open data API is meant to be read by other sites
    '/api/*', '  ! Cross-Origin-Resource-Policy', '  Cross-Origin-Resource-Policy: cross-origin', '  Access-Control-Allow-Origin: *', '  Cache-Control: public, max-age=3600',
    // the picture shown when a page is shared
    '/og.png', '  ! Cross-Origin-Resource-Policy', '  Cross-Origin-Resource-Policy: cross-origin',
    // the one part other sites may put in a frame: a view of a map or chart, never indexed
    '/embed/*', '  ! X-Frame-Options', '  ! Cross-Origin-Resource-Policy', '  Cross-Origin-Resource-Policy: cross-origin', '  ! Content-Security-Policy', `  Content-Security-Policy: ${[...CSP, 'frame-ancestors *', 'upgrade-insecure-requests'].join('; ')}`, '  X-Robots-Tag: noindex',
    '',
  ].join('\n');
}

/**
 * Cloudflare Pages rewrites: an address that starts with a language (/pt/maps/life_exp, src/js/i18n.js) is served the
 * page of the same address without it, and the app shows it in that language. A rewrite (200), not a redirect: the
 * address the visitor sees keeps its language.
 */
export function redirectsFile() {
  const prefixes = [...new Set(LANGUAGES.map(([c]) => prefixOf(c)))];
  return [
    '# the address keeps its language; the page is the same (scripts/build.mjs redirectsFile)',
    ...prefixes.flatMap((p) => [`/${p} / 200`, `/${p}/* /:splat 200`]),
    '',
  ].join('\n');
}

/**
 * Website assets: app script, stylesheet and data as separate, cacheable files with content
 * hashes in their names. Returns a function that renders one page of the website.
 */
/** Makes `to` a copy of `from`, writing only the files whose size or date changed: the map layers are thousands. */
export function syncDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  const old = new Map(fs.readdirSync(to, { withFileTypes: true }).map((e) => [e.name, e]));
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    const there = old.get(e.name);
    old.delete(e.name);
    if (there && there.isDirectory() !== e.isDirectory()) fs.rmSync(b, { recursive: true, force: true });
    if (e.isDirectory()) { syncDir(a, b); continue; }
    const source = fs.statSync(a);
    const copy = there?.isFile() ? fs.statSync(b) : null;
    if (copy && copy.size === source.size && Math.abs(copy.mtimeMs - source.mtimeMs) < 2) continue;
    fs.copyFileSync(a, b);
    fs.utimesSync(b, source.atime, source.mtime);
  }
  for (const name of old.keys()) fs.rmSync(path.join(to, name), { recursive: true, force: true });
}

export async function buildWebAssets(out, bundle, { dev = false } = {}) {
  const { script } = bundle;
  copyFonts(path.join(out, 'assets', 'fonts'));
  // passport cover photos
  const photoDir = path.join(PROCESSED, 'passport-photos');
  const photos = readJSON(path.join(PROCESSED, 'extras.json')).passportPhotos || {};
  fs.rmSync(path.join(out, 'assets', 'passports'), { recursive: true, force: true });
  if (Object.keys(photos).length) fs.mkdirSync(path.join(out, 'assets', 'passports'), { recursive: true });
  for (const [id, p] of Object.entries(photos)) fs.copyFileSync(path.join(photoDir, `${id}.${p.ext}`), path.join(out, 'assets', 'passports', `${id}.${p.ext}`));
  // map layers (points and pictures), loaded one at a time when their map is opened. Thousands of
  // files: the development server reads them where they are, instead of copying them on each reload
  if (dev) fs.rmSync(path.join(out, 'assets', 'layers'), { recursive: true, force: true });
  else syncDir(LAYERS, path.join(out, 'assets', 'layers'));
  const style = fontFaceCSS((f) => `/assets/fonts/${f}`) + bundle.style;
  const payloads = buildPayloads();
  const data = `window.__WS_DATA=${JSON.stringify({ 'ws-core': payloads.core, 'ws-series': payloads.series, 'ws-map': payloads.map, 'ws-flags': payloads.flags, 'ws-guides': payloads.guides, 'ws-visas': payloads.visas })};`;
  const files = { [`app.${shortHash(script)}.js`]: script, [`app.${shortHash(style)}.css`]: style, [`data.${shortHash(data)}.js`]: data };
  const dir = path.join(out, 'assets');
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (!['fonts', 'passports', 'layers'].includes(f)) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), c);
  fs.writeFileSync(path.join(dir, payloads.core.extras.longrun), payloads.longrun);
  // the translations, fetched by src/js/boot.js for a visitor in that language (not precached: one language is needed)
  fs.mkdirSync(path.join(dir, 'locales'), { recursive: true });
  for (const l of bundle.locales || []) { fs.writeFileSync(path.join(dir, 'locales', l.file), l.text); if (l.guides) fs.writeFileSync(path.join(dir, 'locales', l.guides.file), l.guides.text); }
  const [js, css, dataJs] = Object.keys(files);
  // the browser refuses a file whose contents differ from what was built (Subresource Integrity)
  const integrity = Object.fromEntries(Object.entries(files).map(([f, c]) => [f, sri(c)]));
  // Service worker: the site keeps working offline after the first visit
  const fontFiles = fs.existsSync(path.join(dir, 'fonts')) ? fs.readdirSync(path.join(dir, 'fonts')).filter((f) => f.endsWith('.woff2')).map((f) => `/assets/fonts/${f}`) : [];
  // app icons for installing the site (scripts/python/icons.py)
  fs.cpSync(path.join(ROOT, 'src', 'assets', 'icons'), path.join(out, 'icons'), { recursive: true });
  const precache = ['/', `/assets/${js}`, `/assets/${css}`, `/assets/${dataJs}`, ...fontFiles, '/favicon.svg', '/site.webmanifest', '/icons/icon-192.png'];
  fs.writeFileSync(path.join(out, 'sw.js'), serviceWorker(shortHash(precache.join('|')), precache));
  // The live maps ask their public sources (src/js/live.js) once the visitor chooses to.
  // Besides them, the website may load one third party: the Cloudflare Web Analytics beacon, which Cloudflare
  // injects when it is switched on for the domain. It reports to /cdn-cgi/rum on this domain (or
  // to cloudflareinsights.com with the manual snippet).
  // style-src keeps 'unsafe-inline' because the SVG maps carry style attributes; scripts never run inline
  const csp = CSP.join('; ');
  const meta = { version: pkg.version, dataset: payloads.core.meta.datasetVersion };
  /** One website page: SEO head + prerendered content (shown without JavaScript) + the app. */
  const page = function page({ head, content = '' }) {
    return fillTemplate({
      '<!--CSP-->': `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
      '<!--HEAD-->': head,
      // the development server registers no service worker, so edits always show
      '<!--ICON-->': `<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">\n<link rel="manifest" href="/site.webmanifest">${dev ? '' : '\n<meta name="ws-sw" content="/sw.js">'}`,
      '<!--STYLE-->': `<link rel="stylesheet" href="/assets/${css}" integrity="${integrity[css]}">\n<noscript><style>.boot{display:none}.seo{display:block}</style></noscript>`,
      '<!--MAIN-->': `${BOOT}<div class="seo">${content}</div>`,
      '<!--DATA-->': `<script src="/assets/${dataJs}" integrity="${integrity[dataJs]}" defer></script>`,
      '<!--SCRIPT-->': `<script src="/assets/${js}" integrity="${integrity[js]}" defer></script>`,
    }, { ...meta, dev }).replace('<a class="brand" href="#/"', '<a class="brand" href="/"');
  };
  page.sizes = { script: script.length, style: style.length, data: data.length };
  return page;
}

/** Unminified build for the development server, written to `out`; returns the app page. */
export async function buildDev(out) {
  fs.mkdirSync(out, { recursive: true });
  const page = await buildWebAssets(out, await buildBundle({ dev: true }), { dev: true });
  fs.writeFileSync(path.join(out, 'favicon.svg'), FAVICON);
  return page({ head: headTags(HOME_META) });
}

const MAX_FILES = 20000;
async function main() {
  const out = path.join(ROOT, 'dist');
  fs.mkdirSync(out, { recursive: true });
  const bundle = await buildBundle();
  // Cloudflare Pages headers (ignored by GitHub Pages)
  fs.writeFileSync(path.join(out, '_headers'), headersFile());
  fs.writeFileSync(path.join(out, '_redirects'), redirectsFile());
  fs.writeFileSync(path.join(out, '.nojekyll'), '');
  const page = await buildWebAssets(out, bundle);
  const kib = (n) => (n / 1024).toFixed(0).padStart(6) + ' KiB';
  for (const [k, v] of Object.entries(page.sizes)) console.log('[worldshift]', k.padEnd(8), kib(v));
  const { buildSite } = await import('./build-site.mjs');
  console.log(`[worldshift] website: ${buildSite(page)} URLs in sitemap.xml`);
  const { buildApi } = await import('./build-api.mjs');
  console.log(`[worldshift] api: ${buildApi(out, SITE)} files in dist/api/v1`);
  const files = fs.readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length;
  console.log(`[worldshift] ${files} files in dist (Cloudflare Pages takes up to ${MAX_FILES})`);
  if (files > MAX_FILES) throw new Error(`dist has ${files} files: Cloudflare Pages refuses more than ${MAX_FILES}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(ROOT, 'scripts', 'build.mjs')) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
