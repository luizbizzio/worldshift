// Where today's land was in the geological past: the PALEOMAP plate model (Scotese 2016, CC BY 4.0)
// read into one rotation per plate and time, and today's outlines (Natural Earth) and capitals
// assigned to their plates. The app turns them back in time over the pictures of build_paleo.py.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, readJSON } from '../lib/util.mjs';
import { openZip } from '../lib/zip.mjs';

export const TIMES = Array.from({ length: 109 }, (_, i) => i * 5); // million years ago
const RAD = Math.PI / 180;

// ── Rotations as quaternions [w, x, y, z] ─────────────────────────────────
export const quat = (lat, lon, angle) => {
  const s = Math.sin((angle * RAD) / 2), c = Math.cos(lat * RAD);
  return [Math.cos((angle * RAD) / 2), s * c * Math.cos(lon * RAD), s * c * Math.sin(lon * RAD), s * Math.sin(lat * RAD)];
};
export const mul = ([a, b, c, d], [e, f, g, h]) => [a * e - b * f - c * g - d * h, a * f + b * e + c * h - d * g, a * g - b * h + c * e + d * f, a * h + b * g - c * f + d * e];
export function slerp(p, q, t) {
  let dot = p.reduce((s, v, i) => s + v * q[i], 0);
  const r = dot < 0 ? q.map((v) => -v) : q;
  dot = Math.min(1, Math.abs(dot));
  const a = Math.acos(dot);
  if (a < 1e-9) return [...p];
  return p.map((v, i) => (v * Math.sin((1 - t) * a) + r[i] * Math.sin(t * a)) / Math.sin(a));
}
/** Point [lon, lat] turned by a quaternion. */
export function turn(q, [lon, lat]) {
  const c = Math.cos(lat * RAD);
  const [, x, y, z] = mul(mul(q, [0, c * Math.cos(lon * RAD), c * Math.sin(lon * RAD), Math.sin(lat * RAD)]), [q[0], -q[1], -q[2], -q[3]]);
  return [Math.atan2(y, x) / RAD, Math.asin(Math.max(-1, Math.min(1, z))) / RAD];
}

/** Reads a .rot file: plate → rows of { t, q, fixed } in file order. */
export function readRotations(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(\d+)/.exec(line);
    if (!m || m[1] === '999') continue;
    (out[Number(m[1])] ||= []).push({ t: Number(m[2]), q: quat(Number(m[3]), Number(m[4]), Number(m[5])), fixed: Number(m[6]) });
  }
  return out;
}

/** Rotation of a plate from today to `t`, or null when the model does not go that far. */
export function rotationAt(model, plate, t, depth = 0) {
  if (plate === 0) return [1, 0, 0, 0];
  const rows = model[plate];
  if (!rows || depth > 30) return null;
  for (let i = 0; i + 1 < rows.length; i++) {
    const a = rows[i], b = rows[i + 1];
    if (a.fixed !== b.fixed || a.t < 0 || t < a.t || t > b.t || b.t <= a.t) continue;
    const base = rotationAt(model, a.fixed, t, depth + 1);
    return base && mul(base, slerp(a.q, b.q, (t - a.t) / (b.t - a.t)));
  }
  return null;
}

// ── Plates ────────────────────────────────────────────────────────────────
function readPlates(gpml) {
  const out = [];
  for (const f of gpml.split('<gml:featureMember>').slice(1)) {
    const id = /<gpml:reconstructionPlateId>[\s\S]*?<gpml:value>(\d+)<\/gpml:value>/.exec(f);
    const born = /<gml:begin>[\s\S]*?<gml:timePosition[^>]*>([^<]*)</.exec(f);
    for (const p of f.matchAll(/<gml:posList[^>]*>([^<]*)</g)) {
      const n = p[1].trim().split(/\s+/).map(Number);
      let ring = [];
      // pairs of latitude and longitude; longitudes run on past ±180
      for (let i = 0; i + 1 < n.length; i += 2) {
        let lon = n[i + 1];
        const last = ring[ring.length - 1]?.[0];
        if (last !== undefined) { while (lon - last > 180) lon -= 360; while (lon - last < -180) lon += 360; }
        ring.push([lon, n[i]]);
      }
      if (!id || ring.length < 4) continue;
      const gap = ring[ring.length - 1][0] - ring[0][0];
      if (Math.abs(gap) > 300) { const pole = ring.reduce((s, r) => s + r[1], 0) < 0 ? -90 : 90; ring = [...ring, [ring[ring.length - 1][0], pole], [ring[0][0], pole]]; }
      const xs = ring.map((r) => r[0]), ys = ring.map((r) => r[1]);
      out.push({ id: Number(id[1]), born: Number(born?.[1]) || 9999, ring, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
    }
  }
  return out;
}
function contains(p, lon, lat) {
  if (lat < p.box[1] || lat > p.box[3]) return false;
  for (const x of [lon - 360, lon, lon + 360]) {
    if (x < p.box[0] || x > p.box[2]) continue;
    let inside = false;
    for (let i = 0, j = p.ring.length - 1; i < p.ring.length; j = i++) {
      const [xi, yi] = p.ring[i], [xj, yj] = p.ring[j];
      if (yi > lat !== yj > lat && x < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

/** Loads the plate model: plateOf(lon, lat) → { id, born } or null, rotation(plate, t). */
export function loadPlates() {
  const zip = openZip(path.join(RAW, 'paleo', 'atlas3.zip'));
  const read = (end) => zip.read(zip.entries.find((e) => e.name.endsWith(end) && !e.name.includes('__MACOSX')).name).toString('utf8');
  const model = readRotations(read('PALEOMAP_PlateModel.rot'));
  const plates = readPlates(read('PALEOMAP_PlatePolygons.gpml')).filter((p) => model[p.id]);
  return {
    // pieces that overlap today: the one that has existed longer
    plateOf: (lon, lat) => plates.filter((p) => contains(p, lon, lat)).sort((a, b) => b.born - a.born)[0] || null,
    rotation: (id, t) => rotationAt(model, id, t),
  };
}

/** Rows of paleo.json. `caps`: { country: [lon, lat] }. Returns the layer and the plates it uses. */
export function buildPaleo(caps, fossils) {
  const P = loadPlates();
  const index = new Map();
  const list = []; // plates used
  const use = (p) => {
    if (!p) return -1;
    const key = `${p.id}|${p.born}`;
    if (!index.has(key)) { index.set(key, list.length); list.push(p); }
    return index.get(key);
  };
  const r1 = (v) => Math.round(v * 10) / 10;

  // coasts and borders, cut where they pass from one plate to another
  const lines = [];
  const gj = readJSON(path.join(RAW, 'naturalearth', 'ne_50m_admin_0_countries.geojson'));
  for (const f of gj.features) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const [outer] of polys) {
      const ring = [];
      for (const [x, y] of outer) {
        const last = ring[ring.length - 1];
        if (!last || Math.hypot((x - last[0]) * Math.cos(y * RAD), y - last[1]) > 0.8) ring.push([r1(x), r1(y)]);
      }
      if (ring.length < 5) continue;
      ring.push(ring[0]);
      let cur = null;
      for (const [x, y] of ring) {
        // a point just off the edge of every plate stays with the one before it
        const on = P.plateOf(x, y), k = on ? use(on) : cur ? cur[0] : -1;
        if (cur && cur[0] === k) cur[1].push(x, y); else cur = null;
        if (!cur && k >= 0) lines.push(cur = [k, [x, y], f.properties.ISO_A2_EH]);
      }
    }
  }
  const kept = lines.filter(([, l]) => l.length >= 4);
  const at = {};
  for (const [id, [lon, lat]] of Object.entries(caps)) { const k = use(P.plateOf(lon, lat)); if (k >= 0) at[id] = k; }
  // the plate of each fossil place, as a last column of its rows
  for (const row of fossils.rows) row.push(use(P.plateOf(row[0], row[1])));
  fossils.cols.push('plate');

  // each plate: when it appears, and its turn [w, x, y, z] at every time (thousandths)
  const plates = list.map((p) => {
    const turns = [];
    for (const t of TIMES) {
      const q = t <= p.born ? P.rotation(p.id, t) : null;
      if (!q) break;
      turns.push(q.map((v) => Math.round(v * 1e4)));
    }
    return turns.flat();
  });
  return { plates, lines: kept, at };
}
