// Local static server that behaves like Cloudflare Pages for a built site:
// /x → x or x.html or x/index.html, any other path → index.html.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { stripLanguage } from '../../src/js/i18n.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain', '.json': 'application/json', '.csv': 'text/csv; charset=utf-8', '.webmanifest': 'application/manifest+json' };

/** The file `p` points to inside `root`, or null. */
export function inDir(root, p) {
  const f = path.join(root, p);
  return f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : null;
}

export function sendFile(res, file, cache = 'no-store', req = null) {
  const type = TYPES[path.extname(file)] || 'application/octet-stream';
  // a byte range, as Cloudflare Pages answers it: the packs of photographs are read this way
  const range = /^bytes=(\d*)-(\d*)$/.exec(req?.headers.range || '');
  if (range && (range[1] || range[2])) {
    const size = fs.statSync(file).size;
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { 'Content-Type': type, 'Cache-Control': cache, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache, 'Accept-Ranges': 'bytes' });
  fs.createReadStream(file).pipe(res);
}

export function pagesHandler(root) {
  return (req, res) => {
    // /pt/maps is served /maps, as the _redirects file of the build asks Cloudflare Pages to
    const p = stripLanguage(decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    sendFile(res, inDir(root, p) || inDir(root, p.replace(/\/$/, '') + '.html') || inDir(root, path.join(p, 'index.html')) || path.join(root, 'index.html'), 'no-store', req);
  };
}

/** Serves `root` on a free local port. `close()` also drops open connections. */
export function startSite(root) {
  const server = http.createServer(pagesHandler(root));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => { server.closeAllConnections(); server.close(); },
  })));
}
