#!/usr/bin/env node
// Captures README screenshots of the built website (dist/, served locally) with headless
// Chrome/Edge over the DevTools protocol. Usage: node scripts/screenshots.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT } from './lib/util.mjs';
import { startSite } from './lib/static.mjs';

// the page keeps room for its scrollbar (scrollbar-gutter: stable); the picture is cut before it, so no empty strip shows on the right
const GUTTER = 15;
const SHOTS = [
  ['home', '', 1920, 1200],
  ['shift', 'shift/US/JP', 1920, 1200],
  ['explore', 'countries/brazil', 1920, 1200],
  ['compare', 'compare/US,DE,JP,BR?i=life_exp', 1920, 1200],
  ['map', 'maps/std:driving', 1920, 1200],
  // maps need longer: their pictures load, and the globe and 3D are drawn (in software here)
  ['globe', 'maps/life_exp?view=globe', 1920, 1200, false, 12000],
  ['power', 'maps/power', 1920, 1200, false, 8000],
  ['population3d', 'maps/popdensity?view=3d', 1920, 1200, false, 16000],
];

const browser = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find((p) => fs.existsSync(p));
if (!browser) { console.error('No Chrome found; set CHROME_PATH.'); process.exit(2); }
const out = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'worldshift-shots-'));
const proc = spawn(browser, ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsURL = await new Promise((res) => { let b = ''; proc.stderr.on('data', (d) => { b += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(b); if (m) res(m[1]); }); });
const ws = new WebSocket(wsURL);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0; const pend = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } });
const send = (method, params = {}, sessionId) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });

const site = await startSite(path.join(ROOT, 'dist'));
for (const [name, hash, w, hgt, mobile, wait = 2500] of SHOTS) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  await S('Emulation.setDeviceMetricsOverride', { width: w + GUTTER, height: hgt, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  await S('Emulation.setScrollbarsHidden', { hidden: true }); // no scrollbar track along the right edge
  await S('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await S('Page.enable');
  await S('Page.navigate', { url: `${site.origin}/${hash}` });
  await new Promise((r) => setTimeout(r, wait));
  const { data } = await S('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: hgt, scale: 1 } });
  fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(data, 'base64'));
  console.log('[worldshift] screenshot', name);
  await send('Target.closeTarget', { targetId });
}
await send('Browser.close');
proc.kill();
site.close();
setTimeout(() => process.exit(0), 300);
