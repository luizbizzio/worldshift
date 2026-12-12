// SVG charts. Missing years are drawn as gaps, values are never interpolated. On request a dashed
// line may cross a short gap between two real values; it adds no value.
import { h, esc, showTip, hideTip, flagHTML } from './ui.js';
import { convert } from './units.js';
import { DB } from './data.js';
import { fmt, MONTHS, number } from './format.js';
import { tr, td } from './i18n.js';

export const PALETTE = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)', 'var(--c7)', 'var(--c8)'];

function niceTicks(min, max, count = 5) {
  if (min === max) { const d = Math.abs(min) || 1; min -= d / 2; max += d / 2; }
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const err = step0 / mag;
  const step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

function logTicks(min, max) {
  const lo = Math.floor(Math.log10(Math.max(min, 1e-9)));
  const hi = Math.ceil(Math.log10(max));
  const t = [];
  for (let e = lo; e <= hi; e++) t.push(10 ** e);
  return t;
}

function shortNum(v) {
  const a = Math.abs(v);
  if (a >= 1e12) return number(v / 1e12, 1).replace(/\.0$/, '') + 'T';
  if (a >= 1e9) return number(v / 1e9, 1).replace(/\.0$/, '') + 'B';
  if (a >= 1e6) return number(v / 1e6, 1).replace(/\.0$/, '') + 'M';
  if (a >= 1e4) return number(v / 1e3, 0) + 'k';
  if (a >= 100) return number(v, 0);
  if (a >= 10) return number(v, 1).replace(/\.0$/, '');
  return number(v, 2).replace(/\.?0+$/, '') || '0';
}

/**
 * Pairs of real values with 1 to `max` missing years between them. A gap at the start or the end
 * of a series has no pair, so a line never begins or ends where there is no value.
 */
export function bridges(points, max) {
  const out = [];
  let last = null, holes = false;
  for (const p of points) {
    if (p[1] === null) { holes = true; continue; }
    if (last && holes && p[0] - last[0] - 1 <= max) out.push([last, p]);
    last = p;
    holes = false;
  }
  return out;
}

/**
 * Multi-series line chart.
 * series: [{ id, label, color, points: [[year, value|null], ...] }]
 * opts: { ind, height, log, yearRange, onHoverYear, bridge }
 * bridge: the longest run of missing years a dashed line may cross (0 = never).
 */
export function lineChart(series, opts = {}) {
  const all = series.flatMap((s) => s.points.filter((p) => p[1] !== null));
  const wrap = h('div.chart.line-chart');
  if (!all.length) { wrap.appendChild(h('div.empty', tr('No historical data available for this selection.'))); return wrap; }
  const plot = h('div.plot');
  wrap.appendChild(plot);
  if (series.length > 1 || opts.legend) {
    wrap.appendChild(h('div.legend', series.map((s, i) => h('span', { html: `<i style="background:${s.color || PALETTE[i % PALETTE.length]}"></i>${esc(s.label)}` }))));
  }
  // Drawn at the real pixel width so that text stays legible on every screen size.
  let lastW = 0;
  const ro = new ResizeObserver(() => {
    const w = Math.round(plot.clientWidth);
    if (w > 0 && Math.abs(w - lastW) > 4) { lastW = w; drawLine(plot, series, all, opts, w); }
  });
  ro.observe(plot);
  return wrap;
}

function drawLine(plot, series, all, opts, W) {
  const H = opts.height || (W < 500 ? 220 : 300);
  const m = { t: 14, r: 14, b: 28, l: W < 500 ? 40 : 52 };
  const years = all.map((p) => p[0]);
  const x0 = opts.yearRange?.[0] ?? Math.min(...years), x1 = opts.yearRange?.[1] ?? Math.max(...years);
  const vals = all.filter((p) => p[0] >= x0 && p[0] <= x1).map((p) => p[1]);
  let log = !!opts.log && vals.every((v) => v > 0);
  let y0 = Math.min(...vals), y1 = Math.max(...vals);
  if (!log && y0 > 0 && y0 < (y1 - y0) * 0.6) y0 = 0;
  const ticks = log ? logTicks(y0, y1) : niceTicks(y0, y1, 5);
  y0 = log ? Math.min(ticks[0], y0) : Math.min(ticks[0], y0);
  y1 = Math.max(ticks[ticks.length - 1], y1);
  const sx = (x) => m.l + ((x - x0) / Math.max(1, x1 - x0)) * (W - m.l - m.r);
  const sy = log
    ? (v) => H - m.b - ((Math.log10(v) - Math.log10(y0)) / (Math.log10(y1) - Math.log10(y0) || 1)) * (H - m.t - m.b)
    : (v) => H - m.b - ((v - y0) / (y1 - y0 || 1)) * (H - m.t - m.b);

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="chart-svg" role="img" aria-label="${esc(opts.label || tr('Line chart'))}">`;
  for (const tk of ticks) {
    if (tk < y0 || tk > y1) continue;
    const y = sy(tk).toFixed(1);
    svg += `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" class="grid"/><text x="${m.l - 8}" y="${y}" class="ax ax-y" dy="0.32em">${esc(shortNum(tk))}</text>`;
  }
  const span = x1 - x0;
  // centuries: the step grows with the span, so there are never more labels than fit
  const stepX = span > 100 ? [20, 25, 50, 100, 200, 250, 500, 1000].find((st) => span / st <= (W < 500 ? 5 : 9)) || 1000 : (span > 40 ? 10 : span > 16 ? 5 : span > 6 ? 2 : 1) * (W < 500 && span > 16 ? 2 : 1);
  for (let yr = Math.ceil(x0 / stepX) * stepX; yr <= x1; yr += stepX) svg += `<text x="${sx(yr).toFixed(1)}" y="${H - 8}" class="ax ax-x">${yr}</text>`;
  series.forEach((s, i) => {
    const color = s.color || PALETTE[i % PALETTE.length];
    let d = '';
    let pen = false;
    const singles = [];
    const pts = s.points.filter((p) => p[0] >= x0 && p[0] <= x1);
    pts.forEach((p, k) => {
      if (p[1] === null || (log && p[1] <= 0)) { pen = false; return; }
      const prevNull = k === 0 || pts[k - 1][1] === null;
      const nextNull = k === pts.length - 1 || pts[k + 1][1] === null;
      if (prevNull && nextNull) singles.push(p);
      else if (opts.markers && (prevNull || nextNull)) singles.push(p); // the ends of every run of years that exist
      d += `${pen ? 'L' : 'M'}${sx(p[0]).toFixed(1)} ${sy(p[1]).toFixed(1)}`;
      pen = true;
    });
    svg += `<path d="${d}" class="series" style="stroke:${color}"/>`;
    // a series published only every few years (ind.bridge) is joined unless the chart says otherwise
    const reach = opts.bridge ?? opts.ind?.bridge;
    if (reach) {
      const dashed = bridges(pts, reach).filter(([a, b]) => !log || (a[1] > 0 && b[1] > 0))
        .map(([a, b]) => `M${sx(a[0]).toFixed(1)} ${sy(a[1]).toFixed(1)}L${sx(b[0]).toFixed(1)} ${sy(b[1]).toFixed(1)}`).join('');
      if (dashed) svg += `<path d="${dashed}" class="series bridge" style="stroke:${color}"/>`;
    }
    for (const p of singles) svg += `<circle cx="${sx(p[0]).toFixed(1)}" cy="${sy(p[1]).toFixed(1)}" r="2.5" style="fill:${color}"/>`;
  });
  svg += `<line class="cursor" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" visibility="hidden"/>`;
  svg += `<g class="dots"></g></svg>`;
  plot.innerHTML = svg;
  const svgEl = plot.firstChild;
  const cursor = svgEl.querySelector('.cursor');
  const dots = svgEl.querySelector('.dots');

  const move = (ev) => {
    const r = svgEl.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    const yr = Math.round(x0 + ((px - m.l) / (W - m.l - m.r)) * (x1 - x0));
    if (yr < x0 || yr > x1) { leave(); return; }
    const x = sx(yr);
    cursor.setAttribute('x1', x); cursor.setAttribute('x2', x); cursor.setAttribute('visibility', 'visible');
    let dotsHTML = '';
    const rows = [];
    series.forEach((s, i) => {
      const p = s.points.find((q) => q[0] === yr);
      const color = s.color || PALETTE[i % PALETTE.length];
      if (p && p[1] !== null) dotsHTML += `<circle cx="${x}" cy="${sy(p[1])}" r="4" style="fill:${color}" class="hover-dot"/>`;
      rows.push({ s, color, v: p ? p[1] : null });
    });
    dots.innerHTML = dotsHTML;
    const tipEl = h('div', h('div.tt-title', String(yr)),
      rows.sort((a, b) => (b.v ?? -Infinity) - (a.v ?? -Infinity)).map((r) => h('div.tt-row', h('span', { html: `<i class="tt-sw" style="background:${r.color}"></i>${esc(r.s.label)}` }), h('b', r.v === null ? tr('no data') : opts.ind ? fmt(opts.ind, r.v, { short: true }) : shortNum(r.v)))));
    showTip(tipEl, ev.clientX, ev.clientY);
    opts.onHoverYear?.(yr);
  };
  const leave = () => { cursor.setAttribute('visibility', 'hidden'); dots.innerHTML = ''; hideTip(); };
  svgEl.addEventListener('pointermove', move);
  svgEl.addEventListener('pointerleave', leave);
}

/** Tiny trend line (no axes). */
export function sparkline(points, { w = 120, h: H = 28, color = 'var(--sea)' } = {}) {
  const pts = (points || []).filter((p) => p[1] !== null);
  if (pts.length < 2) return '';
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const sx = (x) => ((x - x0) / Math.max(1, x1 - x0)) * (w - 4) + 2;
  const sy = (y) => H - 3 - ((y - y0) / (y1 - y0 || 1)) * (H - 6);
  let d = '', pen = false;
  for (const p of points) {
    if (p[1] === null) { pen = false; continue; }
    d += `${pen ? 'L' : 'M'}${sx(p[0]).toFixed(1)} ${sy(p[1]).toFixed(1)}`;
    pen = true;
  }
  const last = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 ${w} ${H}" width="${w}" height="${H}" aria-hidden="true"><path d="${d}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${sx(last[0]).toFixed(1)}" cy="${sy(last[1]).toFixed(1)}" r="2.2" fill="${color}"/></svg>`;
}

/** Horizontal bars, one per country. items: [{ id, v, y, color }] */
export function barList(items, ind, { max, highlight } = {}) {
  const top = max ?? Math.max(...items.map((i) => Math.abs(i.v ?? 0)), 1e-9);
  return h('div.bars', items.map((it, i) => {
    const e = DB.byId[it.id];
    const pct = it.v === null ? 0 : Math.max(0.5, (Math.abs(it.v) / top) * 100);
    return h(`div.bar-row${highlight === it.id ? '.hl' : ''}`,
      h('a.bar-label', { href: `#/explore/${it.id}`, html: `${flagHTML(it.id)}<span>${esc(e?.name || it.id)}</span>` }),
      h('div.bar-track', it.v === null ? h('span.bar-na', tr('No data')) : h('div.bar-fill', { style: { width: pct + '%', background: it.color || PALETTE[i % PALETTE.length] } })),
      h('div.bar-value', it.v === null ? tr('n/a') : fmt(ind, it.v, { short: true }), it.y && !ind.static ? h('span.year', ' ' + it.y) : null));
  }));
}

/** Monthly temperature profile for one or two countries. */
export function climateChart(data) {
  const unit = convert(0, '°C').unit;
  const rows = data.map((r) => ({ ...r, months: r.months.map((v) => Math.round(convert(v, '°C').v * 10) / 10) }));
  const W = 520, H = 190, m = { t: 12, r: 10, b: 24, l: 34 };
  const all = rows.flatMap((r) => r.months);
  // Fahrenheit spans nearly twice the numbers, so its lines are further apart
  const step = unit === '°F' ? 20 : 5;
  let y0 = Math.floor(Math.min(...all, unit === '°F' ? 32 : 0) / step) * step, y1 = Math.ceil(Math.max(...all) / step) * step;
  if (y1 - y0 < step * 3) y1 = y0 + step * 3;
  const sx = (i) => m.l + (i + 0.5) * ((W - m.l - m.r) / 12);
  const sy = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="chart-svg climate" role="img" aria-label="${esc(tr('Average monthly temperature'))}">`;
  for (let v = y0; v <= y1; v += step) svg += `<line x1="${m.l}" x2="${W - m.r}" y1="${sy(v)}" y2="${sy(v)}" class="grid${v === 0 ? ' zero' : ''}"/><text x="${m.l - 6}" y="${sy(v)}" dy="0.32em" class="ax ax-y">${v}°</text>`;
  MONTHS.forEach((mo, i) => { svg += `<text x="${sx(i)}" y="${H - 7}" class="ax ax-x">${mo[0]}</text>`; });
  rows.forEach((r) => {
    const d = r.months.map((v, i) => `${i ? 'L' : 'M'}${sx(i).toFixed(1)} ${sy(v).toFixed(1)}`).join('');
    svg += `<path d="${d}" class="series" style="stroke:${r.color}"/>`;
    r.months.forEach((v, i) => { svg += `<circle cx="${sx(i).toFixed(1)}" cy="${sy(v).toFixed(1)}" r="3" style="fill:${r.color}"><title>${MONTHS[i]}: ${v} ${unit}</title></circle>`; });
  });
  svg += '</svg>';
  return h('div.chart', { html: svg });
}

const MIX = [
  ['elec_coal', tr('Coal'), '#6b6f78'], ['elec_gas', tr('Gas'), '#b08a5a'], ['elec_oil', tr('Oil'), '#8a5a4a'], ['elec_nuclear', tr('Nuclear'), '#c9a0e8'],
  ['elec_hydro', tr('Hydro'), '#4f9bd9'], ['elec_wind', tr('Wind'), '#79d0d6'], ['elec_solar', tr('Solar'), '#e9d36a'], ['elec_other_renew', tr('Bioenergy & other'), '#8fd18b'],
];

/** Electricity generation mix as a 100% stacked bar. */
export function mixBar(id) {
  const parts = MIX.map(([k, label, color]) => ({ k, label, color, v: DB.values[k]?.[id]?.[0] ?? null, y: DB.values[k]?.[id]?.[1] }));
  if (parts.every((p) => p.v === null)) return null;
  const total = parts.reduce((a, p) => a + (p.v || 0), 0) || 1;
  const year = parts.find((p) => p.y)?.y;
  return h('div.mix',
    h('div.mix-bar', parts.filter((p) => p.v > 0).map((p) => h('span', { style: { width: (p.v / total) * 100 + '%', background: p.color }, 'data-tip': `${p.label}: ${number(p.v, 1)}%` }))),
    h('div.legend.small', parts.filter((p) => p.v > 0.05).map((p) => h('span', { html: `<i style="background:${p.color}"></i>${esc(p.label)} ${number(p.v, p.v < 10 ? 1 : 0)}%` })), year ? h('span.year', String(year)) : null));
}

/** Position of a value (and optional second value) within the distribution of all countries. */
export function distStrip(st, v, v2, log) {
  if (!st || !st.n || v === null) return null;
  const tf = (x) => (log ? Math.log10(Math.max(x, st.sorted.find((s) => s > 0) || 1e-9)) : x);
  const lo = tf(st.min), hi = tf(st.max);
  const pos = (x) => (hi === lo ? 50 : ((tf(x) - lo) / (hi - lo)) * 100);
  return h('div.dist', { 'aria-hidden': 'true' },
    h('span.q', { style: { left: pos(st.q1) + '%', width: Math.max(0.5, pos(st.q3) - pos(st.q1)) + '%' } }),
    h('span.med', { style: { left: pos(st.median) + '%' } }),
    v2 != null ? h('span.dot.b', { style: { left: pos(v2) + '%' } }) : null,
    h('span.dot', { style: { left: pos(v) + '%' } }));
}

/** 12-month holiday strip: dots on the days that are public holidays. */
export function holidayStrip(list, color = 'var(--brass)') {
  const W = 600, H = 34;
  const days = (y, mo) => new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="chart-svg holidays" aria-hidden="true">`;
  const mw = W / 12;
  for (let i = 0; i < 12; i++) {
    svg += `<rect x="${i * mw + 1}" y="6" width="${mw - 2}" height="10" rx="2" class="month"/><text x="${i * mw + mw / 2}" y="${H - 2}" class="ax ax-x">${MONTHS[i]}</text>`;
  }
  for (const [d, name] of list || []) {
    const [y, mo, da] = d.split('-').map(Number);
    const x = (mo - 1) * mw + 1 + ((da - 0.5) / days(y, mo - 1)) * (mw - 2);
    svg += `<circle cx="${x.toFixed(1)}" cy="11" r="3.6" style="fill:${color}"><title>${esc(d)}: ${esc(td(name))}</title></circle>`;
  }
  return svg + '</svg>';
}
