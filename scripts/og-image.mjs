#!/usr/bin/env node
// Renders the social sharing image (src/assets/og.png, 1200x630) with headless Chrome/Edge.
// Usage: node scripts/og-image.mjs   (run again only when the design changes)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, PROCESSED, readJSON } from './lib/util.mjs';
import { LOGO_PATHS, SITE } from './lib/site-meta.mjs';

const map = readJSON(path.join(PROCESSED, 'map.json'));
const ORIGIN = 'BR', DEST = 'PT';
const shapes = Object.entries(map.shapes).map(([id, s]) => `<path d="${s.d}" fill="${id === ORIGIN ? '#4fc2a2' : id === DEST ? '#f2a65a' : '#2a3340'}"/>`).join('');
const c = (id) => map.shapes[id].c;
const [a, b] = [c(ORIGIN), c(DEST)];
const mid = [(a[0] + b[0]) / 2, Math.min(a[1], b[1]) - 420];
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;background:#0e1013;color:#e9ecf0;font-family:"Segoe UI",Inter,system-ui,sans-serif;overflow:hidden;position:relative}
.map{position:absolute;right:-140px;top:40px;width:980px;opacity:.95}
.txt{position:absolute;left:72px;top:72px;width:560px}
.brand{display:flex;align-items:center;gap:14px;font-size:34px;font-weight:800;letter-spacing:-.5px}
h1{font-size:62px;line-height:1.05;font-weight:800;letter-spacing:-1.5px;margin-top:70px}
p{font-size:26px;color:#bcc3cc;margin-top:24px;line-height:1.35}
.url{position:absolute;left:72px;bottom:56px;font-size:22px;color:#86bcff;font-weight:600}
.bar{position:absolute;left:0;right:0;bottom:0;height:8px;background:linear-gradient(90deg,#4fc2a2,#4d9bff 50%,#f2a65a)}
</style></head><body>
<svg class="map" viewBox="0 0 ${map.width} ${map.height}"><g transform="scale(${1 / (map.res || 1)})">${shapes}</g>
<path d="M${a[0]} ${a[1]}Q${mid[0]} ${mid[1]} ${b[0]} ${b[1]}" fill="none" stroke="#e9ecf0" stroke-width="10" stroke-dasharray="26 18" stroke-linecap="round"/>
<circle cx="${a[0]}" cy="${a[1]}" r="22" fill="#4fc2a2" stroke="#0e1013" stroke-width="8"/><circle cx="${b[0]}" cy="${b[1]}" r="22" fill="#f2a65a" stroke="#0e1013" stroke-width="8"/></svg>
<div class="txt"><div class="brand"><svg width="48" height="48" viewBox="0 0 32 32">${LOGO_PATHS.replace('class="lg-a"', 'fill="#e9ecf0"').replace('class="lg-b"', 'fill="#4d9bff"')}</svg><span>World<b style="color:#4d9bff">Shift</b></span></div>
<h1>How the world lives</h1>
<p>Countries compared on money, health, work, nature and daily habits, from open data.</p></div>
<div class="url">${SITE.replace('https://', '')}</div><div class="bar"></div>
</body></html>`;

const browser = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find((p) => fs.existsSync(p));
if (!browser) { console.error('No Chrome found; set CHROME_PATH.'); process.exit(2); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'worldshift-og-'));
const src = path.join(tmp, 'og.html');
fs.writeFileSync(src, html);
const out = path.join(ROOT, 'src', 'assets', 'og.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
const proc = spawn(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${path.join(tmp, 'profile')}`, `--screenshot=${out}`, '--window-size=1200,630', '--default-background-color=0e1013ff', src], { stdio: 'ignore' });
proc.on('exit', (code) => { console.log(code === 0 && fs.existsSync(out) ? `[worldshift] wrote ${path.relative(ROOT, out)}` : `screenshot failed (${code})`); process.exit(code || 0); });
