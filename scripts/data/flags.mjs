// Flags from flag-icons (MIT, https://github.com/lipis/flag-icons), 4:3 variant.
// SVGs are minified at build time (see minifySVG).
import path from 'node:path';
import { RAW, log } from '../lib/util.mjs';
import { openZip } from '../lib/zip.mjs';
import { LANGUAGES } from '../../src/js/i18n.js';

const LANGUAGE_FLAGS = new Set(LANGUAGES.map((l) => l[2]).filter((f) => !f.startsWith('@')));

// Rendered at ≤160 px wide, a 640-unit-wide flag maps 1 unit to ≤0.25 px. Unfilled hairline
// strokes (outline duplicates of coat-of-arms shapes, width < 1 unit) are invisible at that
// size and are removed. Path data is re-serialised with rounded coordinates.

const ARITY = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/**
 * Parses SVG path data into [command, params[]] pairs. Arc flags (which compact path syntax
 * may write without separators, e.g. "a1 1 0 01-1-1") are read as single digits.
 */
export function parsePath(d) {
  const out = [];
  let i = 0;
  let cmd = null;
  let params = [];
  const n = d.length;
  const skip = () => { while (i < n && /[\s,]/.test(d[i])) i++; };
  const num = () => {
    const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(d.slice(i, i + 40));
    if (!m) throw new Error(`bad path data near "${d.slice(i, i + 20)}"`);
    i += m[0].length;
    return Number(m[0]);
  };
  while (true) {
    skip();
    if (i >= n) break;
    if (/[a-zA-Z]/.test(d[i])) {
      if (cmd) out.push([cmd, params]);
      cmd = d[i++]; params = [];
      continue;
    }
    if (!cmd) throw new Error('path data must start with a command');
    const lower = cmd.toLowerCase();
    if (lower === 'a' && (params.length % 7 === 3 || params.length % 7 === 4)) { params.push(Number(d[i++])); continue; }
    params.push(num());
  }
  if (cmd) out.push([cmd, params]);
  return out;
}

/** Serialises parsed path data with `dec` decimals, using separators only where needed. */
export function serializePath(cmds, dec) {
  const f = 10 ** dec;
  const fmtN = (x) => {
    let s = String(Math.round(x * f) / f);
    if (s === '-0') s = '0';
    return s.replace(/^(-?)0\./, '$1.');
  };
  let out = '';
  for (const [c, ps] of cmds) {
    out += c;
    let prev = null;
    const lower = c.toLowerCase();
    ps.forEach((p, k) => {
      const isFlag = lower === 'a' && (k % 7 === 3 || k % 7 === 4);
      const s = isFlag ? String(p) : fmtN(p);
      // a separator is needed unless the token starts with '-', or starts with '.' after a
      // token that already contains a '.'
      if (prev !== null && !(s[0] === '-' || (s[0] === '.' && prev.includes('.')))) out += ' ';
      out += s;
      prev = s;
    });
  }
  return out;
}

/**
 * Quantises coordinates without drift: absolute positions are rounded and relative commands
 * are re-expressed as differences between rounded positions, so rounding errors never
 * accumulate along a path.
 */
export function quantizePath(cmds, dec) {
  const f = 10 ** dec;
  const R = (x) => Math.round(x * f) / f;
  let cx = 0, cy = 0, rx = 0, ry = 0, sx = 0, sy = 0, srx = 0, sry = 0;
  const out = [];
  for (const [c, ps] of cmds) {
    const rel = c === c.toLowerCase();
    const k = c.toLowerCase();
    const np = [];
    const ar = ARITY[k];
    if (k === 'z') { cx = sx; cy = sy; rx = srx; ry = sry; out.push([c, []]); continue; }
    for (let g = 0; g + ar <= ps.length; g += ar) {
      const seg = ps.slice(g, g + ar);
      const bx = cx, by = cy, brx = rx, bry = ry; // segment base (control points are relative to it)
      const pt = (x, y) => {
        const ax = rel ? bx + x : x, ay = rel ? by + y : y;
        const qx = R(ax), qy = R(ay);
        return [ax, ay, rel ? R(qx - brx) : qx, rel ? R(qy - bry) : qy, qx, qy];
      };
      let end;
      if (k === 'h') {
        const ax = rel ? bx + seg[0] : seg[0]; const qx = R(ax);
        np.push(rel ? R(qx - brx) : qx); end = [ax, cy, qx, ry];
      } else if (k === 'v') {
        const ay = rel ? by + seg[0] : seg[0]; const qy = R(ay);
        np.push(rel ? R(qy - bry) : qy); end = [cx, ay, rx, qy];
      } else if (k === 'a') {
        const p = pt(seg[5], seg[6]);
        np.push(R(seg[0]), R(seg[1]), R(seg[2]), seg[3], seg[4], p[2], p[3]); end = [p[0], p[1], p[4], p[5]];
      } else {
        let last;
        for (let j = 0; j < ar; j += 2) { last = pt(seg[j], seg[j + 1]); np.push(last[2], last[3]); }
        end = [last[0], last[1], last[4], last[5]];
      }
      [cx, cy, rx, ry] = end;
      if (k === 'm' && g === 0) { sx = cx; sy = cy; srx = rx; sry = ry; }
    }
    out.push([c, np]);
  }
  return out;
}

const roundPathData = (dec) => (d) => {
  try { return serializePath(quantizePath(parsePath(d), dec), dec); } catch { return d; }
};
const round1 = roundPathData(1);
const roundInt = roundPathData(0);

/** Largest scale factor applied by any transform in the document. */
function maxScale(svg) {
  let max = 1;
  for (const m of svg.matchAll(/transform="([^"]*)"/g)) {
    for (const s of m[1].matchAll(/scale\(([-\d.e]+)(?:[ ,]+([-\d.e]+))?\)/g)) max = Math.max(max, Math.abs(Number(s[1])), Math.abs(Number(s[2] ?? s[1])));
    for (const s of m[1].matchAll(/matrix\(([-\d.e]+)[ ,]+([-\d.e]+)[ ,]+([-\d.e]+)[ ,]+([-\d.e]+)/g)) max = Math.max(max, Math.hypot(Number(s[1]), Number(s[2])), Math.hypot(Number(s[3]), Number(s[4])));
  }
  return max;
}

export function minifySVG(svg) {
  // Very detailed emblems (>20 kB): integer path coordinates when no transform enlarges them,
  // i.e. an error of at most 0.5 unit = 0.125 px at 160 px display width.
  const coarse = svg.length > 20000 && maxScale(svg) <= 1.05;
  const roundPath = coarse ? roundInt : round1;
  return svg
    .replace(/<\?xml[^>]*>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!--|-->/g, '')
    .replace(/<metadata[\s\S]*?<\/metadata>/g, '')
    .replace(/<path\b[^>]*\/>/g, (tag) => {
      const sw = /stroke-width="([\d.]+)"/.exec(tag);
      const noFill = /fill="none"/.test(tag);
      return noFill && sw && Number(sw[1]) < 1 ? '' : tag;
    })
    .replace(/\s(?:data-name|xmlns:xlink|inkscape:[\w-]+|sodipodi:[\w-]+)="[^"]*"/g, '')
    .replace(/\sd="([^"]*)"/g, (m, v) => ` d="${roundPath(v)}"`)
    .replace(/>\s+</g, '><')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function buildFlags(ids) {
  const zip = openZip(path.join(RAW, 'flags', 'flag-icons.zip'));
  const flags = {};
  let bytes = 0;
  for (const e of zip.entries) {
    const m = /flags\/4x3\/([a-z]{2}(?:-[a-z]{2,3})?)\.svg$/.exec(e.name);
    if (!m) continue;
    const id = m[1].toUpperCase();
    if (!ids.includes(id) && !LANGUAGE_FLAGS.has(id)) continue; // the countries, and the flags of the language menu (a region such as ES-CT too)
    // ids must stay unique when several flags are inlined in one document
    const svg = minifySVG(zip.readText(e.name)).replace(/\bid="([^"]+)"/g, `id="f${id}-$1"`).replace(/#([A-Za-z][\w-]*)\)/g, `#f${id}-$1)`).replace(/href="#([^"]+)"/g, `href="#f${id}-$1"`);
    flags[id] = svg;
    bytes += svg.length;
  }
  log(`flags: ${Object.keys(flags).length} flags, ${(bytes / 1024).toFixed(0)} KiB after minification; missing: ${ids.filter((i) => !flags[i]).join(' ') || 'none'}`);
  return flags;
}
