#!/usr/bin/env node
// Asks every radio station of the Radio Browser list for the start of its stream, as the player of the site would, and
// writes down what it answers (data/raw/radiobrowser/checked.json, read by scripts/data/radio.mjs). A station that asks
// for a name and a password makes the browser open a window over the map; one that sends a page, or has no secure address,
// plays nothing. Only the headers are read, then the connection is closed. About ten minutes.
//
// Usage: node scripts/check-radio.mjs
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { RAW, readJSON } from './lib/util.mjs';

if (!process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = '128'; // the names of the servers are looked up in threads
const TOGETHER = 150, WAIT = 9000;

/** What an address answers: { status, type, secure } — status 0 when nothing came. */
function ask(address, hops = 5) {
  return new Promise((done) => {
    let url;
    try { url = new URL(address); } catch { done({ status: 0 }); return; }
    if (!/^https?:$/.test(url.protocol)) { done({ status: 0 }); return; }
    let over = false, timer = 0;
    const end = (answer) => { if (over) return; over = true; clearTimeout(timer); request.destroy(); done(answer); };
    // some servers send their page, not the sound, to anything that calls itself a browser, so this does
    const request = (url.protocol === 'https:' ? https : http).get(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; stream check)', accept: '*/*' }, insecureHTTPParser: true }, (r) => {
      const next = r.statusCode >= 300 && r.statusCode < 400 && r.headers.location;
      if (!next || !hops) { end({ status: r.statusCode, type: r.headers['content-type'] || '', secure: url.protocol === 'https:' }); return; }
      let to = '';
      try { to = new URL(next, url).href; } catch { /* not an address */ }
      over = true;
      clearTimeout(timer);
      request.destroy();
      ask(to, hops - 1).then(done);
    });
    request.on('error', () => end({ status: 0 }));
    timer = setTimeout(() => end({ status: 0 }), WAIT);
  });
}
const sound = (a) => a.status === 200 && a.secure && !/^text\/html/i.test(a.type);

/** The address to play a station from, '' when there is none, null when it did not answer this time. */
async function check(address) {
  const secure = address.replace(/^http:/i, 'https:'), plain = secure !== address;
  let a = await ask(secure);
  if (a.status === 0 && !plain) a = await ask(secure);
  if (sound(a)) return secure;
  // SHOUTcast servers send browsers a page about the station; the sound is behind a semicolon
  if (a.status === 200 && /^text\/html/i.test(a.type) && !/[?;]/.test(secure)) {
    const behind = secure.replace(/\/?$/, '/;');
    if (sound(await ask(behind))) return behind;
  }
  // a server that is busy, slow, or closed to the country this runs from may still play for others
  if (!plain && (a.status === 0 || a.status === 403 || a.status === 429 || a.status >= 500)) return null;
  return '';
}

const dir = path.join(RAW, 'radiobrowser');
const list = [...new Set(fs.readdirSync(dir).filter((f) => /^stations-\d+\.json$/.test(f)).flatMap((f) => readJSON(path.join(dir, f)))
  .filter((s) => s.lastcheckok === 1 && Number(s.geo_lat) && s.url_resolved && s.url_resolved.length <= 300).map((s) => s.url_resolved))];
const checked = {};
let at = 0;
await Promise.all(Array.from({ length: TOGETHER }, async () => {
  while (at < list.length) {
    const address = list[at++];
    checked[address] = await check(address);
    if (at % 2000 === 0) console.log(`[worldshift] radio: ${at} of ${list.length}`);
  }
}));
fs.writeFileSync(path.join(dir, 'checked.json'), JSON.stringify(checked));
const all = Object.entries(checked);
console.log(`[worldshift] radio: ${all.length} addresses, ${all.filter(([k, v]) => v && v !== k).length} found a secure or better one, ${all.filter(([, v]) => v === '').length} cannot be played, ${all.filter(([, v]) => v === null).length} did not answer`);
process.exit(0);
