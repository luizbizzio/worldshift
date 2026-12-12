// The paths of the central solar eclipses of 2001 to 2100, from the path tables of Fred Espenak
// (NASA's Goddard Space Flight Center): for each, the line along which it is central and the band
// from its northern to its southern limit, inside which it is total or annular.
import fs from 'node:fs';
import path from 'node:path';
import { RAW } from '../lib/util.mjs';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const ECLIPSE_CATALOG = 'https://eclipse.gsfc.nasa.gov/SEcat5/SE2001-2100.html';
/** The path tables the catalogue of the century links to: ['SEpath2001/SE2027Aug02Tpath.html', …]. */
export const eclipseTables = (catalogue) => [...new Set([...catalogue.matchAll(/SEpath\/(SEpath\d{4}\/SE\d{4}[A-Z][a-z]{2}\d{2}[A-Za-z+-]*path\.html)/g)].map((m) => m[1]))];

const text = (html) => html.replace(/<[^>]+>/g, '').replace(/[<>]/g, '');
const POINT = /(\d{1,2}) (\d{2}\.\d)([NS]) (\d{3}) (\d{2}\.\d)([EW])/y;
const TIME = /^\s*(\d{2}:\d{2}|Limits)\s+/;

/** One row of a table: the northern limit, southern limit and central line, each [lon, lat] or null
 *  where the Sun is below the horizon there ("-"). */
function row(line) {
  const head = TIME.exec(line);
  if (!head) return null;
  let at = head[0].length;
  const points = [];
  while (points.length < 3) {
    const skip = /\s*/y;
    skip.lastIndex = at; skip.exec(line); at = skip.lastIndex;
    if (line[at] === '-') { while (line[at] === '-' || line.slice(at).match(/^\s+-/)) at++; points.push(null); continue; }
    POINT.lastIndex = at;
    const m = POINT.exec(line);
    if (!m) break;
    const lat = (Number(m[1]) + Number(m[2]) / 60) * (m[3] === 'S' ? -1 : 1);
    const lon = (Number(m[4]) + Number(m[5]) / 60) * (m[6] === 'W' ? -1 : 1);
    points.push([lon, lat]);
    at = POINT.lastIndex;
  }
  return points.length === 3 ? points : null;
}

/** Longitudes that follow one another without the jump at the date line (they may pass ±180). */
function unwrap(pts) {
  const out = [];
  for (const [x, y] of pts) {
    let lon = x;
    if (out.length) while (Math.abs(lon - out[out.length - 1][0]) > 180) lon -= Math.sign(lon - out[out.length - 1][0]) * 360;
    out.push([lon, y]);
  }
  return out;
}
/** The part of a polygon on one side of a meridian (Sutherland–Hodgman). */
function clip(ring, edge, keepBelow) {
  const inside = ([x]) => (keepBelow ? x <= edge : x >= edge);
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[(i + ring.length - 1) % ring.length], b = ring[i];
    if (inside(a) !== inside(b)) out.push([edge, a[1] + ((b[1] - a[1]) * (edge - a[0])) / (b[0] - a[0])]);
    if (inside(b)) out.push(b);
  }
  return out;
}
/** A polygon with unwrapped longitudes as rings that stay between −180 and 180. */
function pieces(ring) {
  const out = [];
  for (const turn of [-360, 0, 360]) {
    const part = clip(clip(ring.map(([x, y]) => [x + turn, y]), -180, false), 180, true);
    if (part.length < 3) continue;
    // every ring turns the same way, so that bands which overlap do not cut holes in one another
    const turns = part.reduce((s, [x, y], i) => { const [a, b] = part[(i + 1) % part.length]; return s + x * b - a * y; }, 0);
    if (turns < 0) part.reverse();
    out.push([...part, part[0]]);
  }
  return out;
}
/** Degrees from one longitude to another the short way round. */
const turn = (a, b) => ((((b - a) % 360) + 540) % 360) - 180;
/** Each missing point of a column filled with the nearest one it has: a limit starts after, or ends
 *  before, the other where the Sun is on the horizon. */
function filled(column) {
  return column.map((p, i) => {
    if (p) return p;
    for (let d = 1; d < column.length; d++) { const q = column[i - d] || column[i + d]; if (q) return q; }
    return null;
  });
}
/**
 * The band between the two limits as rings, in the stretches where the limits run side by side.
 * Where the path passes close to a pole they race round it in opposite directions and no flat ring
 * can say what lies between them: that short stretch, beyond the edge of the map, is left open.
 */
function bandRings(read) {
  const north = filled(read.map((p) => p[0])), south = filled(read.map((p) => p[1]));
  const calm = (i) => Math.abs(north[i][1]) < 84 && Math.abs(south[i][1]) < 84 && Math.abs(turn(north[i][0], south[i][0])) < 60;
  const joined = (i) => calm(i) && calm(i - 1) && Math.abs(turn(north[i - 1][0], north[i][0])) < 40 && Math.abs(turn(south[i - 1][0], south[i][0])) < 40;
  const rings = [];
  let from = 0;
  for (let i = 1; i <= read.length; i++) {
    if (i < read.length && joined(i)) continue;
    if (i - from > 1) rings.push(...pieces(unwrap([...north.slice(from, i), ...south.slice(from, i).reverse()])));
    from = i;
  }
  return rings;
}
const flat = (pts) => pts.flatMap(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);

const KIND = { T: 'Total', A: 'Annular', H: 'Hybrid' };
export function buildEclipses() {
  const dir = path.join(RAW, 'eclipses');
  const catalogue = fs.readFileSync(path.join(dir, 'catalogue.html'), 'latin1');
  // the lines of the catalogue: date, …, type, …, path width (km) and central duration at greatest
  const listed = new Map();
  for (const l of catalogue.split('\n')) {
    const m = /SEpath\/SEpath\d{4}\/(SE\d{4}[A-Z][a-z]{2}\d{2}[A-Za-z+-]*path\.html)/.exec(l);
    if (!m) continue;
    const t = text(l).trim().split(/\s+/);
    listed.set(m[1], { duration: t[t.length - 1], width: Number(t[t.length - 2]) });
  }
  const rows = [];
  for (const table of eclipseTables(catalogue)) {
    const file = table.split('/')[1];
    const [, y, mon, d, type] = /SE(\d{4})([A-Z][a-z]{2})(\d{2})([ATH])/.exec(file);
    const body = /<pre>([\s\S]*?)<\/pre>/i.exec(fs.readFileSync(path.join(dir, file), 'latin1'))?.[1];
    if (!body) throw new Error(`eclipses: no table in ${file}`);
    const read = body.replace(/&#176;|&deg;/g, '°').split('\n').map(row).filter(Boolean);
    const central = read.map((p) => p[2]).filter(Boolean);
    const band = read.some((p) => p[0]) && read.some((p) => p[1]) ? bandRings(read) : [];
    if (central.length < 2 || !band.length) throw new Error(`eclipses: ${file} read as ${central.length} central points and ${band.length} rings`);
    const about = listed.get(file);
    const [min, sec] = /(\d+)m(\d+)s/.exec(about?.duration || '')?.slice(1).map(Number) || [null, null];
    const day = `${y}-${String(MONTHS.indexOf(mon) + 1).padStart(2, '0')}-${d}`;
    const mid = central[central.length >> 1];
    rows.push([flat([mid])[0], flat([mid])[1], day, Number(y), KIND[type], min === null ? null : min * 60 + sec, about?.width || null, band.map(flat)]);
  }
  if (rows.length < 130) throw new Error(`eclipses: only ${rows.length} read`);
  return { cols: ['lon', 'lat', 'date', 'year', 'kind', 'seconds', 'width', 'area'], rows: rows.sort((a, b) => a[2].localeCompare(b[2])) };
}
