// Natural Earth 1:50m admin-0 countries (public domain) → compact SVG paths in a cropped
// Web Mercator projection, land-border adjacency, label points and country outlines.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, log } from '../lib/util.mjs';

// Web Mercator (the projection of most online maps), cropped at 80°N and 56°S: Antarctica and
// the far Arctic are left out. Areas grow towards the poles; the true-size tool shows real sizes.
export const PROJECTION = 'mercator';
export const LAT_N = 80, LAT_S = -56;
export const MAP_W = 4000;
const R = MAP_W / (2 * Math.PI);
const my = (lat) => R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const Y_TOP = my(LAT_N);
export const MAP_H = Math.round(Y_TOP - my(LAT_S));

export function project(lon, lat) {
  const p = Math.max(LAT_S - 4, Math.min(LAT_N + 4, lat));
  return [((lon + 180) / 360) * MAP_W, Y_TOP - my(p)];
}

// Douglas–Peucker on a closed ring (iterative)
export function simplify(points, eps) {
  if (points.length <= 4) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  const e2 = eps * eps;
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = points[a], [bx, by] = points[b];
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let maxD = -1, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i];
      let d;
      if (len2 === 0) d = (px - ax) ** 2 + (py - ay) ** 2;
      else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
        d = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2;
      }
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > e2) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

export function ringArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return Math.abs(a / 2);
}

function ringCentroid(pts) {
  let x = 0, y = 0, a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const f = pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    x += (pts[j][0] + pts[i][0]) * f;
    y += (pts[j][1] + pts[i][1]) * f;
    a += f;
  }
  if (a === 0) return pts[0];
  return [x / (3 * a), y / (3 * a)];
}

/** Paths are stored at RES× the map's coordinate frame (the app draws them scaled by 1/RES). */
export const RES = 2;

/** Encodes rings as an SVG path with integer coordinates and relative line commands. */
function encode(rings, res = RES) {
  let d = '';
  for (const r0 of rings) {
    const r = r0.map(([x, y]) => [x * res, y * res]);
    const x0 = Math.round(r[0][0]), y0 = Math.round(r[0][1]);
    let px = x0, py = y0;
    let seg = '';
    let n = 0;
    for (let i = 1; i < r.length; i++) {
      const x = Math.round(r[i][0]), y = Math.round(r[i][1]);
      const dx = x - px, dy = y - py;
      if (dx === 0 && dy === 0) continue;
      seg += (dx < 0 ? '' : seg ? ' ' : '') + dx + (dy < 0 ? '' : ' ') + dy;
      px = x; py = y; n++;
    }
    // rings that collapse to fewer than three distinct points at this precision are dropped
    if (n >= 2) d += `M${x0} ${y0}l${seg}z`;
  }
  return d;
}

/** Fallback for countries whose every ring collapsed: a 2×2 unit square at the centroid. */
const dot = ([x, y]) => `M${(x - 1) * RES} ${(y - 1) * RES}l${2 * RES} 0 0 ${2 * RES}-${2 * RES} 0z`;

export function buildMap(entityIds) {
  const gj = JSON.parse(fs.readFileSync(path.join(RAW, 'naturalearth', 'ne_50m_admin_0_countries.geojson'), 'utf8'));
  const wanted = new Set(entityIds);
  const shapes = {};
  const other = [];
  const vertexOwners = new Map();
  const ringsById = {};
  const lonLatById = {};
  const a3ToCode = {};

  for (const f of gj.features) {
    let code = f.properties.ISO_A2_EH;
    if (wanted.has(code)) a3ToCode[f.properties.ADM0_A3] = code;
    const name = f.properties.NAME;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    const isOurs = wanted.has(code);
    if (isOurs) {
      // all rings, so that enclaves (Lesotho, San Marino, Vatican City) border their host
      for (const poly of polys) for (const ring of poly) for (const [lon, lat] of ring) {
        const key = `${lon.toFixed(5)},${lat.toFixed(5)}`;
        let s = vertexOwners.get(key);
        if (!s) vertexOwners.set(key, (s = new Set()));
        s.add(code);
      }
    }
    const rings = [];
    for (const poly of polys) {
      for (let k = 0; k < poly.length; k++) {
        const projected = poly[k].map(([lon, lat]) => project(lon, lat));
        rings.push({ pts: projected, hole: k > 0 });
      }
    }
    if (isOurs) {
      (ringsById[code] ||= []).push(...rings);
      for (const poly of polys) (lonLatById[code] ||= []).push(...poly.map((ring, k) => ({ ll: ring, hole: k > 0 })));
    }
    else if (code !== 'AQ' && !/antarc/i.test(name)) other.push({ name, code, rings });
  }

  const EPS = 0.35;
  const MIN_AREA = 8;
  for (const [code, rings] of Object.entries(ringsById)) {
    const outer = rings.filter((r) => !r.hole);
    const largest = outer.reduce((m, r) => (ringArea(r.pts) > ringArea(m.pts) ? r : m), outer[0]);
    const kept = [];
    let total = 0;
    for (const r of rings) {
      const a = ringArea(r.pts);
      if (r !== largest && a < MIN_AREA) continue;
      const s = simplify(r.pts, EPS);
      if (s.length < 4 && r !== largest) continue;
      kept.push(s.length >= 3 ? s : r.pts);
      if (!r.hole) total += a;
    }
    const [cx, cy] = ringCentroid(largest.pts);
    const xs = kept.flat().map((p) => p[0]), ys = kept.flat().map((p) => p[1]);
    shapes[code] = {
      d: encode(kept) || dot([Math.round(cx), Math.round(cy)]),
      c: [Math.round(cx), Math.round(cy)],
      b: [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys)), Math.ceil(Math.max(...xs)), Math.ceil(Math.max(...ys))],
      small: total < 120 || undefined,
    };
  }
  const background = other.map((o) => {
    const kept = o.rings.filter((r) => !r.hole && ringArea(r.pts) >= MIN_AREA).map((r) => simplify(r.pts, EPS)).filter((s) => s.length >= 3);
    const d = encode(kept);
    return d ? { name: o.name, d } : null;
  }).filter(Boolean);

  // Land borders: countries whose polygons share at least one boundary vertex
  const pairs = new Set();
  for (const owners of vertexOwners.values()) {
    if (owners.size < 2) continue;
    const list = [...owners].sort();
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) pairs.add(`${list[i]}|${list[j]}`);
  }
  // what the drawn outlines get wrong, checked against the land boundaries of the CIA World Factbook: Namibia and Zimbabwe only come
  // within 200 m of each other; Ceuta and Melilla, Gibraltar and the coast of Somalia next to Djibouti do have a border
  pairs.delete('NA|ZW');
  for (const p of ['ES|MA', 'ES|GI', 'DJ|SO']) pairs.add(p);
  const neighbors = {};
  for (const p of pairs) {
    const [a, b] = p.split('|');
    (neighbors[a] ||= []).push(b);
    (neighbors[b] ||= []).push(a);
  }
  for (const k of Object.keys(neighbors)) neighbors[k].sort();

  const missing = entityIds.filter((id) => !shapes[id]);
  log(`map: ${Object.keys(shapes).length} shapes, ${background.length} background features, ${pairs.size} land borders, no shape for: ${missing.join(' ') || 'none'}`);
  const water = loadWater();
  const provinces = loadProvinces(a3ToCode);
  const outlines = {};
  for (const [code, rings] of Object.entries(lonLatById)) outlines[code] = outline(rings, water, provinces[code] || []);
  log(`map: province borders for ${Object.values(outlines).filter((o) => o.pv).length} countries`);
  return { width: MAP_W, height: MAP_H, res: RES, proj: PROJECTION, latN: LAT_N, latS: LAT_S, shapes, background, outlines, neighbors, missing };
}

// ── Country outlines ─────────────────────────────────────────────────────
// The main landmass of each country (rings within reach of the largest one, so overseas
// territories are left out) in an orthographic projection centred on it: the shape as seen
// from above, without the distortion of a world projection. Normalised to a 1000-unit box.
// `o` = [lon0, lat0, minX, maxY, scale] lets the app turn the outline back into longitude and
// latitude (used by the true-size tool).
const RAD = Math.PI / 180;
const EARTH_KM = 6371;
function gcKm([l1, p1], [l2, p2]) {
  const a = Math.sin(((p2 - p1) * RAD) / 2) ** 2 + Math.cos(p1 * RAD) * Math.cos(p2 * RAD) * Math.sin(((l2 - l1) * RAD) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}
function sample(ring, n = 40) { const step = Math.max(1, Math.floor(ring.length / n)); return ring.filter((_, i) => i % step === 0); }
function llArea(ring) { // rough area in km² (equirectangular around the ring)
  const lat0 = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  return ringArea(ring.map(([l, p]) => [l * 111.32 * Math.cos(lat0 * RAD), p * 110.57]));
}

/** Natural Earth 1:50m rivers (centre lines) and lakes, as [lon, lat] lines and rings. */
function loadWater() {
  const read = (f) => { const p = path.join(RAW, 'naturalearth', f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')).features : []; };
  const rivers = [], lakes = [];
  for (const f of read('ne_50m_rivers_lake_centerlines.geojson')) {
    const g = f.geometry; if (!g) continue;
    for (const line of g.type === 'LineString' ? [g.coordinates] : g.coordinates) rivers.push(line);
  }
  for (const f of read('ne_50m_lakes.geojson')) {
    const g = f.geometry; if (!g) continue;
    for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) lakes.push(poly[0]);
  }
  return { rivers, lakes };
}

/** Natural Earth 1:10m admin-1 boundary lines (states, provinces, regions), by country code. */
function loadProvinces(a3ToCode) {
  const p = path.join(RAW, 'naturalearth', 'ne_10m_admin_1_states_provinces_lines.geojson');
  if (!fs.existsSync(p)) return {};
  const out = {};
  for (const f of JSON.parse(fs.readFileSync(p, 'utf8')).features) {
    const code = a3ToCode[f.properties.ADM0_A3];
    if (!code || /indicator/i.test(String(f.properties.FEATURECLA)) || !f.geometry) continue;
    const g = f.geometry;
    for (const line of g.type === 'LineString' ? [g.coordinates] : g.coordinates) (out[code] ||= []).push(line);
  }
  return out;
}

/** Open polyline → "Mx yl…" (integers, relative steps). */
function encodeLine(pts) {
  let d = '', px, py;
  for (const [i, p] of pts.entries()) {
    const x = Math.round(p[0]), y = Math.round(p[1]);
    if (i === 0) { d += `M${x} ${y}l`; px = x; py = y; continue; }
    const dx = x - px, dy = y - py;
    if (!dx && !dy) continue;
    d += (d.endsWith('l') ? '' : dx < 0 ? '' : ' ') + dx + (dy < 0 ? '' : ' ') + dy;
    px = x; py = y;
  }
  return d.endsWith('l') ? '' : d;
}

function outline(rings, water = { rivers: [], lakes: [] }, provinceLines = []) {
  const outer = rings.filter((r) => !r.hole).map((r) => ({ ...r, area: llArea(r.ll), pts: sample(r.ll) }));
  outer.sort((a, b) => b.area - a.area);
  // single-link clustering from the largest ring: add rings less than GAP km from the cluster
  const GAP = 650;
  const inCluster = [outer[0]];
  let grown = true;
  while (grown) {
    grown = false;
    for (const r of outer) {
      if (inCluster.includes(r)) continue;
      if (inCluster.some((c) => c.pts.some((p) => r.pts.some((q) => gcKm(p, q) < GAP)))) { inCluster.push(r); grown = true; }
    }
  }
  const clusterArea = inCluster.reduce((s, r) => s + r.area, 0);
  const keepOuter = inCluster.filter((r) => r === outer[0] || r.area >= clusterArea * 0.0004);
  const holes = rings.filter((r) => r.hole && llArea(r.ll) >= clusterArea * 0.002);
  // projection centre: area-weighted centre of the cluster
  let cl = 0, cp = 0, w = 0;
  for (const r of keepOuter) {
    const n = r.ll.length;
    let sl = 0, sp = 0;
    const ref = r.ll[0][0];
    for (const [l, p] of r.ll) { sl += ((l - ref + 540) % 360) - 180 + ref; sp += p; }
    cl += (sl / n) * r.area; cp += (sp / n) * r.area; w += r.area;
  }
  const lon0 = cl / w, lat0 = cp / w;
  const sp0 = Math.sin(lat0 * RAD), cp0 = Math.cos(lat0 * RAD);
  const ortho = ([l, p]) => {
    const dl = (l - lon0) * RAD, pr = p * RAD;
    return [Math.cos(pr) * Math.sin(dl), cp0 * Math.sin(pr) - sp0 * Math.cos(pr) * Math.cos(dl)];
  };
  const proj = [...keepOuter, ...holes].map((r) => r.ll.map(ortho));
  const xs = proj.flat().map((p) => p[0]), ys = proj.flat().map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const S = 1000 / Math.max(maxX - minX, maxY - minY);
  const box = proj.map((r) => r.map(([x, y]) => [(x - minX) * S, (maxY - y) * S]));
  const simplified = box.map((r) => simplify(r, 1.6)).filter((r) => r.length >= 4 && ringArea(r) > 2);
  // rivers and lakes in the same frame (the app clips them to the country's shape)
  const front = ([l, p]) => sp0 * Math.sin(p * RAD) + cp0 * Math.cos(p * RAD) * Math.cos((l - lon0) * RAD) > 0;
  const toBox = (pt) => { const [x, y] = ortho(pt); return [(x - minX) * S, (maxY - y) * S]; };
  const W = (maxX - minX) * S, H = (maxY - minY) * S, m = 20;
  const inside = ([x, y]) => x > -m && y > -m && x < W + m && y < H + m;
  let rv = '';
  for (const line of water.rivers) {
    let run = [];
    const flush = () => { if (run.length >= 2) { const s = simplify(run, 1.6); if (s.length >= 2) rv += encodeLine(s); } run = []; };
    for (const pt of line) { const q = front(pt) ? toBox(pt) : null; if (q && inside(q)) run.push(q); else flush(); }
    flush();
  }
  // internal administrative borders (states, provinces, cantons…), own country only
  // (dense subdivisions such as municipalities are simplified harder to keep the size down)
  const provincePath = (eps) => {
    let d = '';
    for (const line of provinceLines) {
      let run = [];
      const flush = () => { if (run.length >= 2) { const s = simplify(run, eps); const len = s.reduce((t, q, i) => (i ? t + Math.hypot(q[0] - s[i - 1][0], q[1] - s[i - 1][1]) : 0), 0); if (s.length >= 2 && len >= eps * 2) d += encodeLine(s); } run = []; };
      for (const pt of line) { const q = front(pt) ? toBox(pt) : null; if (q && inside(q)) run.push(q); else flush(); }
      flush();
    }
    return d;
  };
  let pv = provincePath(2.2);
  if (pv.length > 4500) pv = provincePath(4);
  const lakeRings = [];
  for (const ring of water.lakes) {
    if (!ring.every(front)) continue;
    const pts = ring.map(toBox);
    if (!pts.some(inside) || ringArea(pts) < 40) continue;
    const s = simplify(pts, 1.6);
    if (s.length >= 4) lakeRings.push(s);
  }
  return {
    ...(rv ? { rv } : {}),
    ...(pv ? { pv } : {}),
    ...(lakeRings.length ? { lk: encode(lakeRings, 1) } : {}),
    d: encode(simplified.length ? simplified : box, 1),
    w: Math.round((maxX - minX) * S),
    h: Math.round((maxY - minY) * S),
    o: [+lon0.toFixed(3), +lat0.toFixed(3), +minX.toFixed(6), +maxY.toFixed(6), +S.toFixed(3)],
  };
}
