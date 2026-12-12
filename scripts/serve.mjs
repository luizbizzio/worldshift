#!/usr/bin/env node
// Development server.
//   node scripts/serve.mjs [port]            rebuilds the app (unminified, into build/dev) on
//                                            the first page load after an edit; every path without a file
//                                            extension gets the app
//   node scripts/serve.mjs [port] --dist     serves the production website in dist/ like
//                                            Cloudflare Pages
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { inDir, sendFile, pagesHandler } from './lib/static.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, '..', 'dist');
const dev = path.resolve(here, '..', 'build', 'dev');
const layers = path.resolve(here, '..', 'data', 'processed', 'layers');
const port = Number(process.argv.find((a) => /^\d+$/.test(a)) || process.env.PORT || 5173);
const prod = process.argv.includes('--dist');
const builder = pathToFileURL(path.join(here, 'build.mjs')).href;

/** The newest change among the files a build reads, so a reload without edits is not built again. */
function stamp() {
  let newest = 0;
  const walk = (dir, deep) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, d.name);
      if (d.isDirectory()) { if (deep) walk(f, deep); } else newest = Math.max(newest, fs.statSync(f).mtimeMs);
    }
  };
  walk(path.resolve(here, '..', 'src'), true);
  walk(here, true);
  walk(path.resolve(here, '..', 'data', 'processed'), false);
  walk(path.resolve(here, '..', 'data', 'curated'), false);
  return newest;
}
let built = null; // { at: stamp, html }

let building = Promise.resolve();
/** One build at a time, each in a thread of its own, so edits to any build script apply without a restart. */
const buildPage = () => (building = building.catch(() => {}).then(() => new Promise((ok, fail) => {
  // the two paths travel as data, never written into the code of the thread
  const code = "const { workerData, parentPort } = require('node:worker_threads'); import(workerData.builder).then((b) => b.buildDev(workerData.dev)).then((html) => parentPort.postMessage(html))";
  new Worker(code, { eval: true, argv: [], workerData: { builder, dev } }).once('message', ok).once('error', fail);
})));

async function devHandler(req, res) {
  const p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  // Cloudflare's own addresses do not exist here
  if (p.startsWith('/cdn-cgi/')) { res.writeHead(204); return res.end(); }
  if (/\.\w{2,12}$/.test(p)) {
    // app assets come from the dev build, map layers straight from the processed data; the API and
    // sharing files from the last full build
    const layer = p.startsWith('/assets/layers/') ? inDir(layers, p.slice('/assets/layers'.length)) : null;
    const f = layer || inDir(dev, p) || inDir(dist, p);
    // files whose name or ?v= carries a hash of their contents never change: kept by the browser
    const fixed = /^\/assets\/\w+\.[0-9a-f]{10}\.(js|css)$/.test(p) || (layer && /[?&]v=[0-9a-f]+/.test(req.url));
    if (f) return sendFile(res, f, fixed ? 'public, max-age=31536000, immutable' : 'no-store', req);
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found. Run npm run build to generate the website files.');
  }
  try {
    const at = stamp();
    if (built?.at !== at) built = { at, html: await buildPage() };
    const { html } = built;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('The page could not be built: see the terminal that runs this server.');
    console.error(err);
  }
}

http.createServer(prod ? pagesHandler(dist) : devHandler)
  .listen(port, () => console.log(`[worldshift] ${prod ? 'production preview of dist/' : 'dev server'} on http://localhost:${port}`));
