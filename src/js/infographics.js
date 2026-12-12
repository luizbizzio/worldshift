// Infographics built from the dataset: route map, paired clocks, price-level chart,
// "compared with the world" strips, religion bar and urban pictogram.
import { DB, val, stats, mapData } from './data.js';
import { h, esc, whenVisible, icon, showTip, hideTip } from './ui.js';
import { inside } from './engine/area.js';
import { globeEffects } from './globefx.js';
import { fmt, number, dateLang } from './format.js';
import { createMap, project } from './map.js';
import { outlineLonLat, outlineOf } from './geo.js';
import { tr } from './i18n.js';

const O = 'var(--origin)', D = 'var(--dest)';

// ── Route map: both countries highlighted, great-circle line between capitals ──
function greatCircle(a, b, n = 64) {
  const r = Math.PI / 180;
  const [la1, lo1, la2, lo2] = [a.lat * r, a.lon * r, b.lat * r, b.lon * r];
  const d = 2 * Math.asin(Math.sqrt(Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2));
  if (d === 0) return [[a.lon, a.lat]];
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(la1) * Math.cos(lo1) + B * Math.cos(la2) * Math.cos(lo2);
    const y = A * Math.cos(la1) * Math.sin(lo1) + B * Math.cos(la2) * Math.sin(lo2);
    const z = A * Math.sin(la1) + B * Math.sin(la2);
    pts.push([Math.atan2(y, x) / r, Math.atan2(z, Math.sqrt(x * x + y * y)) / r]);
  }
  return pts;
}

export function routeMap(a, b) {
  const box = h('div.route-map');
  const ca = DB.standards[a]?.capitals?.[0], cb = DB.standards[b]?.capitals?.[0];
  whenVisible(box, () => {
    const overlay = (W, H) => {
      if (ca?.lat == null || cb?.lat == null) return '';
      const pts = greatCircle(ca, cb).map(([lon, lat]) => project(lon, lat, W, H));
      // split the line where it crosses the antimeridian
      let d = '';
      pts.forEach((p, i) => { d += `${i && Math.abs(p[0] - pts[i - 1][0]) < W / 3 ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`; });
      const [xa, ya] = project(ca.lon, ca.lat, W, H), [xb, yb] = project(cb.lon, cb.lat, W, H);
      return `<path d="${d}" class="route" vector-effect="non-scaling-stroke"/><circle cx="${xa}" cy="${ya}" r="7" class="cap cap-o"/><circle cx="${xb}" cy="${yb}" r="7" class="cap cap-d"/>`;
    };
    const m = createMap(box, {
      static: true,
      overlay,
      fill: (id) => (id === a ? '#4fc2a2' : id === b ? '#f2a65a' : DB.standards[id] ? '#232a33' : null),
      tip: (id) => h('div', DB.byId[id].name),
    });
    // frame the two capitals; long routes keep the whole world in view
    if (ca?.lat != null && cb?.lat != null) {
      const { width: W, height: H } = mapData();
      const [xa, ya] = project(ca.lon, ca.lat, W, H), [xb, yb] = project(cb.lon, cb.lat, W, H);
      const w = Math.abs(xa - xb), hh = Math.abs(ya - yb);
      if (w < W * 0.45) {
        const pad = Math.max(w, hh) * 0.6 + 260;
        m.zoomTo([Math.min(xa, xb) - pad, Math.min(ya, yb) - pad, Math.max(xa, xb) + pad, Math.max(ya, yb) + pad], true);
      }
    }
  });
  return box;
}

// ── Clock showing a given time ───────────────────────────────────────────
export function clockAt(minutes, label, color) {
  const m = ((minutes % 1440) + 1440) % 1440;
  const hh = Math.floor(m / 60), mm = m % 60;
  const ha = ((hh % 12) + mm / 60) * 30, ma = mm * 6;
  const night = hh < 6 || hh >= 20;
  const ticks = Array.from({ length: 12 }, (_, i) => { const t = (i / 12) * Math.PI * 2; return `<line x1="${50 + Math.sin(t) * 36}" y1="${50 - Math.cos(t) * 36}" x2="${50 + Math.sin(t) * 41}" y2="${50 - Math.cos(t) * 41}" class="tick"/>`; }).join('');
  return `<svg class="illu clock2${night ? ' night' : ''}" viewBox="0 0 100 128" role="img" aria-label="${esc(label)} ${hh}:${String(mm).padStart(2, '0')}">
    <circle cx="50" cy="50" r="45" class="face" style="stroke:${color}"/>${ticks}
    <line x1="50" y1="50" x2="50" y2="27" class="hh" transform="rotate(${ha} 50 50)"/>
    <line x1="50" y1="50" x2="50" y2="15" class="mh" transform="rotate(${ma} 50 50)"/>
    <circle cx="50" cy="50" r="3" style="fill:${color}"/>
    <text x="50" y="112" class="t">${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}</text>
    <text x="50" y="126" class="l">${esc(label)}</text></svg>`;
}

/** Two clocks for the same moment (noon in the origin capital, January). */
export function clockPair(a, b) {
  const za = DB.standards[a]?.capitalZone, zb = DB.standards[b]?.capitalZone;
  if (!za || !zb) return null;
  const ca = DB.standards[a].capitals?.[0]?.name || DB.byId[a].name, cb = DB.standards[b].capitals?.[0]?.name || DB.byId[b].name;
  const base = 12 * 60, d = zb.jan - za.jan;
  const day = Math.floor((base + d) / 1440);
  return h('div.clock-pair', { html: clockAt(base, ca, O) + `<span class="cp-arrow">→</span>` + clockAt(base + d, cb + (day > 0 ? tr(' (next day)') : day < 0 ? tr(' (day before)') : ''), D) });
}

// ── Price levels, both countries on the same scale ───────────────────────
const PRICE_CATS = [['pli_food', tr('Food')], ['pli_housing', tr('Housing & utilities')], ['pli_transport', tr('Transport')], ['pli_restaurants', tr('Restaurants & hotels')], ['pli_communication', tr('Phone & internet')], ['pli_health', tr('Health')], ['pli_clothing', tr('Clothing')], ['pli_recreation', tr('Recreation')]];

export function priceChart(a, b) {
  const rows = PRICE_CATS.map(([k, l]) => ({ l, va: val(k, a)?.v, vb: val(k, b)?.v })).filter((r) => r.va != null && r.vb != null);
  if (!rows.length) return null;
  const max = Math.max(150, ...rows.flatMap((r) => [r.va, r.vb])) * 1.05;
  const W = 640, L = 170, R = 60, rowH = 34, H = rows.length * rowH + 30;
  const x = (v) => L + (v / max) * (W - L - R);
  let s = `<svg class="price-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(tr('Price levels by category, world average = 100'))}">`;
  s += `<line x1="${x(100)}" x2="${x(100)}" y1="4" y2="${H - 22}" class="pc-ref"/><text x="${x(100)}" y="${H - 6}" class="pc-ref-t">${esc(tr('World average = 100'))}</text>`;
  rows.forEach((r, i) => {
    const y = 8 + i * rowH;
    s += `<text x="${L - 10}" y="${y + 17}" class="pc-l">${esc(r.l)}</text>`;
    s += `<rect x="${L}" y="${y + 2}" width="${x(r.va) - L}" height="11" rx="2" style="fill:${O}"><title>${esc(DB.byId[a].name)}: ${number(r.va, 0)}</title></rect>`;
    s += `<rect x="${L}" y="${y + 15}" width="${x(r.vb) - L}" height="11" rx="2" style="fill:${D}"><title>${esc(DB.byId[b].name)}: ${number(r.vb, 0)}</title></rect>`;
    const pct = (r.vb / r.va - 1) * 100;
    s += `<text x="${Math.max(x(r.va), x(r.vb)) + 8}" y="${y + 18}" class="pc-d ${pct > 3 ? 'up' : pct < -3 ? 'down' : ''}">${Math.abs(pct) < 3 ? '≈' : `${pct > 0 ? '+' : '−'}${number(Math.abs(pct), 0)}%`}</text>`;
  });
  return h('figure.price-fig', h('div', { html: s + '</svg>' }),
    h('figcaption', h('span.legend', h('span', h('i.swatch-o'), DB.byId[a].name), h('span', h('i.swatch-d'), DB.byId[b].name)), tr(' Percentages compare the destination with the origin. Source: World Bank ICP 2021.')));
}

// ── "Compared with the world" strips ─────────────────────────────────────
const WORLD_INDS = ['life_exp', 'gdp_pc_ppp', 'median_age', 'urban', 'internet', 'fertility', 'co2_pc', 'pli_hh', 'temp_mean', 'density'];

export function worldStrips(id, inds = WORLD_INDS) {
  const rows = inds.map((k) => DB.ind[k]).filter((ind) => ind && val(ind.id, id));
  if (!rows.length) return null;
  const W = 420, P = 8;
  return h('div.world-strips', rows.map((ind) => {
    const st = stats(ind.id);
    const tf = (v) => (ind.log ? Math.log10(Math.max(v, st.sorted.find((x) => x > 0) || 1e-6)) : v);
    const lo = tf(st.min), hi = tf(st.max);
    const x = (v) => P + ((tf(v) - lo) / (hi - lo || 1)) * (W - 2 * P);
    const v = val(ind.id, id).v;
    let s = `<svg viewBox="0 0 ${W} 26" class="ws-svg" aria-hidden="true"><line x1="${P}" x2="${W - P}" y1="13" y2="13" class="ws-axis"/>`;
    for (const t of st.sorted) s += `<line x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="7" y2="19" class="ws-tick"/>`;
    s += `<line x1="${x(st.median)}" x2="${x(st.median)}" y1="3" y2="23" class="ws-med"/><circle cx="${x(v)}" cy="13" r="6.5" class="ws-dot"/></svg>`;
    return h('div.ws-row',
      h('span.ws-l', ind.label),
      h('span.ws-chart', { html: s }),
      h('span.ws-v', fmt(ind, v, { short: true })));
  }),
  h('p.ws-key', h('span.ws-key-dot'), DB.byId[id].name, h('span.ws-key-med'), tr('World median'), h('span.ws-key-tick'), tr('Other countries')));
}

// ── Religion (CIA Factbook text → stacked bar) ───────────────────────────
const REL_COLORS = ['#4d9bff', '#f2a65a', '#4fc2a2', '#d593e0', '#e9d36a', '#f2808f', '#a4a9f2', '#8a94a3'];
export function religionBar(text) {
  if (!text) return null;
  const parts = [];
  for (const m of text.matchAll(/(\p{L}[^,;%().\d]*?)\s*(?:\([^)]*\))?\s*(\d*[.,]?\d+)%/gu)) {
    const name = m[1].replace(/^(and|or|e|ou)\s+/i, '').trim();
    const pct = Number(m[2].replace(',', '.'));
    if (name && pct > 0 && pct <= 100) parts.push({ name, pct });
  }
  const total = parts.reduce((a, p) => a + p.pct, 0);
  if (parts.length < 2 || total < 60 || total > 110) return null;
  const shown = parts.filter((p) => p.pct >= 1);
  return h('figure.rel-fig',
    h('div.rel-bar', shown.map((p, i) => h('span', { style: { width: (p.pct / Math.max(100, total)) * 100 + '%', background: REL_COLORS[i % REL_COLORS.length] }, 'data-tip': `${p.name}: ${p.pct.toLocaleString(dateLang())}%` }))),
    h('figcaption.legend', shown.slice(0, 6).map((p, i) => h('span', { html: `<i style="background:${REL_COLORS[i % REL_COLORS.length]}"></i>${esc(p.name)} ${p.pct.toLocaleString(dateLang())}%` }))));
}

// ── Urban / rural pictogram ──────────────────────────────────────────────
const PERSON = '<path d="M12 4.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM7.5 21v-6.5a4.5 4.5 0 0 1 9 0V21z"/>';
export function urbanPictogram(id) {
  const u = val('urban', id);
  if (!u) return null;
  const n = Math.round(u.v / 10);
  const people = Array.from({ length: 10 }, (_, i) => `<svg viewBox="0 0 24 24" class="pp ${i < n ? 'urban' : 'rural'}" aria-hidden="true">${PERSON}</svg>`).join('');
  return h('figure.picto', h('div.picto-row', { html: people }),
    h('figcaption', tr('{n} in 10 people live in cities ({b}%, {c}).', { n: number(n), b: number(u.v, 0), c: u.y })));
}

// ── Hero globe: real country outlines in an orthographic view, clipped at the horizon ──
// Turns slowly on its own; drag to turn it. Routes are drawn as raised great-circle arcs.
let globeRings = null;
export function heroGlobe({ routes = [], highlight = [], size = 560, onPick = null, effects = false } = {}) {
  const RAD = Math.PI / 180;
  if (!globeRings) {
    // per vertex: [sinφ, cosφ, sinλ, cosλ] so a frame needs only multiplications
    globeRings = DB.entities.map((e) => {
      const rings = outlineOf(e.id) ? outlineLonLat(e.id) : null;
      if (!rings) return null;
      return [e.id, rings.map((r) => { const a = new Float64Array(r.length * 4); r.forEach(([l, p], i) => { a[i * 4] = Math.sin(p * RAD); a[i * 4 + 1] = Math.cos(p * RAD); a[i * 4 + 2] = Math.sin(l * RAD); a[i * 4 + 3] = Math.cos(l * RAD); }); return a; })];
    }).filter(Boolean);
  }
  const R = size / 2 - 14, C = size / 2;
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('class', 'globe');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', onPick ? tr('Globe of the world. Drag to turn it, click a country to open it.') : tr('Globe with routes between countries. Drag to turn it.'));
  svg.innerHTML = `<defs>
    <radialGradient id="gl-sea" cx="38%" cy="32%" r="78%"><stop offset="0" stop-color="#173252"/><stop offset=".6" stop-color="#0d1b2d"/><stop offset="1" stop-color="#070d16"/></radialGradient>
    <radialGradient id="gl-light" cx="34%" cy="28%" r="70%"><stop offset="0" stop-color="#cfe3ff" stop-opacity=".16"/><stop offset=".5" stop-color="#cfe3ff" stop-opacity="0"/></radialGradient>
    <radialGradient id="gl-shade" cx="38%" cy="32%" r="72%"><stop offset=".62" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></radialGradient>
    <radialGradient id="gl-atmo" cx="50%" cy="50%" r="50%"><stop offset=".88" stop-color="#4d9bff" stop-opacity="0"/><stop offset=".93" stop-color="#4d9bff" stop-opacity=".22"/><stop offset="1" stop-color="#4d9bff" stop-opacity="0"/></radialGradient>
    </defs>
    <circle cx="${C}" cy="${C}" r="${R + 14}" fill="url(#gl-atmo)"/>
    <circle cx="${C}" cy="${C}" r="${R}" fill="url(#gl-sea)"/>
    <path class="gl-grat"/><path class="gl-land"/><path class="gl-hi"/><path class="gl-over"/>
    <circle cx="${C}" cy="${C}" r="${R}" fill="url(#gl-shade)" pointer-events="none"/>
    <circle cx="${C}" cy="${C}" r="${R}" fill="url(#gl-light)" pointer-events="none"/>
    <g class="gl-routes"></g>
    <circle class="gl-rim" cx="${C}" cy="${C}" r="${R}"/>`;
  const land = svg.querySelector('.gl-land'), hi = svg.querySelector('.gl-hi'), grat = svg.querySelector('.gl-grat'), rg = svg.querySelector('.gl-routes');
  const hiSet = new Set(highlight);
  const overPath = svg.querySelector('.gl-over');
  let overId = null; // the country under the pointer
  const markOver = () => { const found = overId && globeRings.find(([id]) => id === overId); overPath.setAttribute('d', found ? found[1].map(ringPath).join('') : ''); };
  const setOver = (id) => { if (id !== overId) { overId = id; markOver(); } };
  let lon0 = -28, lat0 = 22;
  let sl0, cl0, sp0, cp0;
  const setView = () => { sl0 = Math.sin(lon0 * RAD); cl0 = Math.cos(lon0 * RAD); sp0 = Math.sin(lat0 * RAD); cp0 = Math.cos(lat0 * RAD); };
  // view coordinates of a unit vector: x right, y up, z towards the viewer
  const view = (sp, cp, sl, cl) => {
    const sd = sl * cl0 - cl * sl0, cd = cl * cl0 + sl * sl0; // sin, cos of (λ − λ0)
    return [cp * sd, cp0 * sp - sp0 * cp * cd, sp0 * sp + cp0 * cp * cd];
  };
  const fmt = (x, y) => `${(C + x * R).toFixed(1)} ${(C - y * R).toFixed(1)}`;
  const rimArc = (a, b) => { // from angle a to angle b along the shorter way
    let d = b - a;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const n = Math.max(1, Math.ceil(Math.abs(d) / 0.08));
    let s = '';
    for (let i = 1; i <= n; i++) { const t = a + (d * i) / n; s += 'L' + fmt(Math.cos(t), Math.sin(t)); }
    return s;
  };
  /** One ring clipped to the visible hemisphere; the hidden part follows the rim. */
  function ringPath(arr) {
    const n = arr.length / 4;
    const pts = new Array(n);
    let anyFront = false, allFront = true;
    for (let i = 0; i < n; i++) {
      const v = view(arr[i * 4], arr[i * 4 + 1], arr[i * 4 + 2], arr[i * 4 + 3]);
      pts[i] = v;
      if (v[2] >= 0) anyFront = true; else allFront = false;
    }
    if (!anyFront) return '';
    if (allFront) { let d = 'M' + fmt(pts[0][0], pts[0][1]); for (let i = 1; i < n; i++) d += 'L' + fmt(pts[i][0], pts[i][1]); return d + 'Z'; }
    // start from a visible vertex so every exit is followed by an entry
    let s = 0;
    while (pts[s][2] < 0) s++;
    let d = '', exitAngle = null;
    for (let k = 0; k <= n; k++) {
      const i = (s + k) % n, j = (s + k + 1) % n;
      const a = pts[i], b = pts[j];
      if (k === 0) d = 'M' + fmt(a[0], a[1]);
      if (k === n) break;
      if (a[2] >= 0 && b[2] >= 0) d += 'L' + fmt(b[0], b[1]);
      else if (a[2] >= 0 && b[2] < 0) { const t = a[2] / (a[2] - b[2]); const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; exitAngle = Math.atan2(y, x); d += 'L' + fmt(Math.cos(exitAngle), Math.sin(exitAngle)); }
      else if (a[2] < 0 && b[2] >= 0) { const t = a[2] / (a[2] - b[2]); const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; const enter = Math.atan2(y, x); d += rimArc(exitAngle ?? enter, enter) + 'L' + fmt(b[0], b[1]); exitAngle = null; }
    }
    return d + 'Z';
  }
  const lineThrough = (ll) => { // open line (graticule), hidden part skipped
    let d = '', pen = false;
    for (const [l, p] of ll) {
      const v = view(Math.sin(p * RAD), Math.cos(p * RAD), Math.sin(l * RAD), Math.cos(l * RAD));
      if (v[2] < 0) { pen = false; continue; }
      d += (pen ? 'L' : 'M') + fmt(v[0], v[1]);
      pen = true;
    }
    return d;
  };
  const GRAT = [];
  for (let lo = -180; lo < 180; lo += 30) GRAT.push(Array.from({ length: 37 }, (_, i) => [lo, -90 + i * 5]));
  for (let la = -60; la <= 60; la += 30) GRAT.push(Array.from({ length: 73 }, (_, i) => [-180 + i * 5, la]));
  const vec = ([l, p]) => [Math.cos(p * RAD) * Math.cos(l * RAD), Math.cos(p * RAD) * Math.sin(l * RAD), Math.sin(p * RAD)];
  const routeArcs = routes.map(([a, b]) => {
    const A = vec(a), B = vec(b);
    const w = Math.acos(Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])), s = Math.sin(w) || 1;
    const lift = 0.06 + 0.16 * (w / Math.PI);
    return Array.from({ length: 61 }, (_, i) => {
      const t = i / 60, k1 = Math.sin((1 - t) * w) / s, k2 = Math.sin(t * w) / s, hgt = 1 + lift * Math.sin(Math.PI * t);
      const P = [0, 1, 2].map((q) => (k1 * A[q] + k2 * B[q]) * hgt);
      const r = Math.hypot(P[0], P[1]);
      return [P[2] / hgt, Math.hypot(...P), Math.sqrt(1 - Math.min(1, (P[2] / Math.hypot(...P)) ** 2)), P[1] / (r || 1), P[0] / (r || 1)];
    });
  });
  function draw() {
    setView();
    let dl = '', dh = '';
    for (const [id, rings] of globeRings) { let d = ''; for (const r of rings) d += ringPath(r); if (hiSet.has(id)) dh += d; else dl += d; }
    land.setAttribute('d', dl);
    hi.setAttribute('d', dh);
    markOver();
    grat.setAttribute('d', GRAT.map(lineThrough).join(''));
    rg.innerHTML = routeArcs.map((arc, ri) => {
      // [sinφ, |P|, cosφ, sinλ, cosλ] → view, scaled by the height above the ground
      const p = arc.map(([sp, m, cp, sl, cl]) => { const v = view(sp, cp, sl, cl); return [v[0] * m, v[1] * m, v[2] >= 0 || Math.hypot(v[0], v[1]) * m > 1]; });
      let d = '';
      p.forEach((q, i) => { if (q[2]) d += `${i && p[i - 1][2] ? 'L' : 'M'}${fmt(q[0], q[1])}`; });
      const ends = [p[0], p[p.length - 1]].map((q, i) => (q[2] ? `<circle cx="${(C + q[0] * R).toFixed(1)}" cy="${(C - q[1] * R).toFixed(1)}" r="4" class="${i ? 'gl-b' : 'gl-a'}"/>` : '')).join('');
      return `<path d="${d}" class="gl-route-bg"/><path d="${d}" class="gl-route" style="animation-delay:${-ri * 0.7}s"/>${ends}`;
    }).join('');
  }
  draw();
  /** The country under a point of the screen: the orthographic projection, run backwards. */
  function countryAt(clientX, clientY) {
    const m = svg.getScreenCTM();
    if (!m) return null;
    const q = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    const x = (q.x - C) / R, y = (C - q.y) / R, rho = Math.hypot(x, y);
    if (rho >= 1) return null;
    const c = Math.asin(rho);
    const lat = rho ? Math.asin(Math.cos(c) * sp0 + (y * Math.sin(c) * cp0) / rho) / RAD : lat0;
    const lon = lon0 + Math.atan2(x * Math.sin(c), rho * cp0 * Math.cos(c) - y * sp0 * Math.sin(c)) / RAD;
    const wrapped = ((((lon + 180) % 360) + 360) % 360) - 180;
    pickRings ||= globeRings.map(([id]) => [id, outlineLonLat(id).map((ring) => {
      // a ring that crosses the 180th meridian is unrolled so it stays in one piece
      let prev = ring[0][0];
      return ring.map(([l, p]) => { while (l - prev > 180) l -= 360; while (prev - l > 180) l += 360; prev = l; return [l, p]; });
    })]);
    return pickRings.find(([, rings]) => [0, 360, -360].some((d) => inside(wrapped + d, lat, rings)))?.[0] || null;
  }
  let pickRings = null, over = false;
  // drag to turn; it keeps turning slowly on its own, and waits while the pointer is on it
  let dragging = null, velocity = 0, last = performance.now();
  svg.addEventListener('pointerdown', (e) => { dragging = { x: e.clientX, y: e.clientY, lon: lon0, lat: lat0, t: performance.now() }; svg.setPointerCapture(e.pointerId); svg.classList.add('grab'); });
  svg.addEventListener('pointermove', (e) => {
    if (!dragging) {
      if (!onPick || e.pointerType === 'touch') return;
      over = true;
      const id = countryAt(e.clientX, e.clientY);
      svg.classList.toggle('pick', !!id);
      setOver(id);
      if (id) showTip(DB.byId[id].name, e.clientX, e.clientY); else hideTip();
      return;
    }
    hideTip();
    setOver(null);
    const k = 180 / (svg.getBoundingClientRect().width || size);
    const nl = dragging.lon - (e.clientX - dragging.x) * k;
    velocity = (nl - lon0) / Math.max(8, performance.now() - (dragging.t || 0));
    dragging.t = performance.now();
    lon0 = nl;
    lat0 = Math.max(-60, Math.min(70, dragging.lat + (e.clientY - dragging.y) * k));
    draw();
  });
  const up = () => { dragging = null; svg.classList.remove('grab'); };
  svg.addEventListener('pointerup', (e) => {
    // a press that did not turn the globe is a click on a country
    const still = dragging && Math.hypot(e.clientX - dragging.x, e.clientY - dragging.y) < 5;
    if (still && onPick) { const id = countryAt(e.clientX, e.clientY); if (id) { hideTip(); onPick(id); } }
  });
  svg.addEventListener('pointerleave', () => { over = false; hideTip(); setOver(null); });
  svg.addEventListener('pointerup', up);
  svg.addEventListener('pointercancel', up);
  // The globe moves for everyone, also when the system asks for reduced motion (a choice of the
  // site's owner: the moving globe is the point of the home page). It rests while out of sight.
  const fx = effects ? globeEffects(svg, (l, p, height = 1) => {
    const v = view(Math.sin(p * RAD), Math.cos(p * RAD), Math.sin(l * RAD), Math.cos(l * RAD));
    return [C + v[0] * height * R, C - v[1] * height * R, v[2]];
  }) : null;
  let seen = false, visible = true;
  if ('IntersectionObserver' in window) new IntersectionObserver((entries) => { visible = entries[entries.length - 1].isIntersecting; }).observe(svg);
  const tick = (now) => {
    if (svg.isConnected) seen = true; else if (seen) return;
    const dt = now - last;
    if (!visible || dragging || over) last = now;
    else if (dt > 33) {
      velocity *= Math.pow(0.94, dt / 16);
      lon0 += velocity * dt + (dt / 1000) * 5;
      last = now;
      draw();
    }
    if (visible) fx?.step(now); // the scenes go on even while the globe is held still
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return svg;
}

// ── Climate at the capital: rain bars and temperature line (ERA5 via Open-Meteo) ──
const MON = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
export function climateFigure(id) {
  const c = DB.extras.climate?.[id];
  if (!c) return null;
  const W = 640, H = 210, L = 34, R = 34, T = 16, B = 28;
  const cw = (W - L - R) / 12;
  const pMax = Math.max(100, ...c.months.map((m) => m[1]));
  const ts = c.months.map((m) => m[0]);
  const tMin = Math.min(0, Math.floor(Math.min(...ts) / 5) * 5), tMax = Math.max(25, Math.ceil(Math.max(...ts) / 5) * 5);
  const yP = (p) => T + (H - T - B) * (1 - p / pMax);
  const yT = (t) => T + (H - T - B) * (1 - (t - tMin) / (tMax - tMin));
  const bars = c.months.map((m, i) => `<rect x="${(L + i * cw + cw * 0.18).toFixed(1)}" y="${yP(m[1]).toFixed(1)}" width="${(cw * 0.64).toFixed(1)}" height="${(H - B - yP(m[1])).toFixed(1)}" rx="3" class="cf-rain"><title>${MON[i]}: ${m[1]} mm</title></rect>`).join('');
  const line = ts.map((t, i) => `${i ? 'L' : 'M'}${(L + i * cw + cw / 2).toFixed(1)} ${yT(t).toFixed(1)}`).join('');
  const dots = ts.map((t, i) => `<circle cx="${(L + i * cw + cw / 2).toFixed(1)}" cy="${yT(t).toFixed(1)}" r="3.5" class="cf-tdot"><title>${MON[i]}: ${t} °C</title></circle>`).join('');
  const labels = MON.map((l, i) => `<text x="${(L + i * cw + cw / 2).toFixed(1)}" y="${H - B + 16}" class="cf-m">${l}</text>`).join('');
  const axisL = [0, pMax / 2, pMax].map((p) => `<text x="${L - 6}" y="${(yP(p) + 4).toFixed(1)}" class="cf-ax cf-axl">${Math.round(p)}</text>`).join('');
  const axisR = [tMin, (tMin + tMax) / 2, tMax].map((t) => `<text x="${W - R + 6}" y="${(yT(t) + 4).toFixed(1)}" class="cf-ax">${Math.round(t)}°</text>`).join('');
  const svg = `<svg class="cf-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(tr('Monthly climate in {city}', { city: c.city }))}">${bars}<path d="${line}" class="cf-tline"/>${dots}${labels}${axisL}${axisR}</svg>`;
  const wet = c.months.reduce((best, m, i) => (m[1] > c.months[best][1] ? i : best), 0);
  const FULL = [tr('January'), tr('February'), tr('March'), tr('April'), tr('May'), tr('June'), tr('July'), tr('August'), tr('September'), tr('October'), tr('November'), tr('December')];
  const rain = val('cap_rain', id)?.v;
  const tiles = [
    ['map', DB.extras.koppen?.[c.k] || c.k, tr('Climate type (Köppen {a})', { a: c.k })],
    ['info', rain != null ? `${number(rain)} mm` : null, tr('Rain a year')],
    ['calendar', FULL[wet], tr('Wettest month')],
  ].filter((t) => t[1]);
  return h('figure.cf',
    h('div.cf-tiles', tiles.map(([ic, value, label]) => h('div.cf-tile', h('span.cf-ic', { html: icon(ic) }), h('b', value), h('span', label)))),
    h('div', { html: svg }),
    h('figcaption.legend', h('span', h('i.cf-k-rain'), tr('Rain (mm)')), h('span', h('i.cf-k-t'), tr('Temperature (°C)')),
      h('span.muted', tr('{city}, {period} averages · ', { city: c.city, period: c.period }), h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener noreferrer' }, 'Open-Meteo'), ', ', h('a', { href: 'https://creativecommons.org/licenses/by/4.0/', target: '_blank', rel: 'noopener noreferrer' }, 'CC BY 4.0'))));
}
