// Migration as a wheel (/maps/migration?era=wheel): the regions of the world round a circle, tied by ribbons as wide as the people born in
// one who live in the other. A ribbon has the colour of where they were born; it stops short of the side where they live now.
import { DB } from '../data.js';
import { h, clear, segmented, showTip, hideTip } from '../ui.js';
import { setQuery } from '../router.js';
import { number, compact } from '../format.js';
import { loadLayer } from '../maplayers.js';
import { metaLine, layerTip } from '../views/layermap.js';
import { addSvgExport } from '../sceneexport.js';
import { playbar } from './stage.js';
import { frameOf } from './tale.js';
import { tr, td } from '../i18n.js';

const NS = 'http://www.w3.org/2000/svg', TAU = 2 * Math.PI;
export const CONTINENTS = { Africa: '#ffb03a', Americas: '#ff7a88', Asia: '#4fc3f7', Europe: '#a99bff', Oceania: '#6fe39a' };
const s = (name, attrs, into) => { const e = document.createElementNS(NS, name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); into?.append(e); return e; };

/**
 * Where everything stands on the wheel. `flows` is [[from, to, people]…], `order` the names round it. Each name gets the angles { a0, a1 }
 * that its people take, those who left first and then those who came; each flow the two pieces it joins.
 */
export function wheelOf(flows, order, gap = 0.02) {
  const at = Object.fromEntries(order.map((n, i) => [n, i])), all = flows.reduce((sum, f) => sum + f[2], 0) || 1;
  const unit = (TAU - gap * order.length) / (all * 2), total = order.map(() => 0);
  for (const [a, b, v] of flows) { total[at[a]] += v; total[at[b]] += v; }
  let angle = 0;
  const arcs = order.map((name, i) => { const a0 = angle; angle += total[i] * unit; const arc = { name, a0, a1: angle }; angle += gap; return arc; });
  // round the circle the ribbons leave in the order of where they go, so that few cross
  const n = order.length, away = (i, j) => (i === j ? n / 2 : (i - j + n) % n), next = arcs.map((a) => a.a0), ribbons = flows.map(([a, b, v]) => ({ a, b, v }));
  for (const side of ['a', 'b']) order.forEach((name, i) => {
    for (const r of ribbons.filter((x) => x[side] === name).sort((x, y) => away(i, at[side === 'a' ? x.b : x.a]) - away(i, at[side === 'a' ? y.b : y.a]))) { r[`${side}0`] = next[i]; next[i] += r.v * unit; r[`${side}1`] = next[i]; }
  });
  return { arcs, ribbons };
}

const on = (r, a) => `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;
const bend = (r, a0, a1) => `A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${on(r, a1)}`;
const ribbon = (q, r, short) => `M${on(r, q.a0)}${bend(r, q.a0, q.a1)}Q0 0 ${on(short, q.b0)}${bend(short, q.b0, q.b1)}Q0 0 ${on(r, q.a0)}Z`;

export function wheel(page, route, m) {
  let world = null, gone = false, raf = 0, last = 0, picked = route.query.of || '', level = route.query.by === 'continent' ? 'continent' : 'region', near = null;
  const years = () => world?.years || [1990, 2024];
  const continent = {};
  for (const e of DB.entities) continent[e.subregion] = e.continent;
  const colourOf = (n) => CONTINENTS[continent[n] || n];
  const bar = playbar({ max: 7, step: 1, value: 7, pace: 0.8, start: false, label: tr('Year'), text: (v) => String(years()[Math.round(v)] ?? ''), onRest: () => table() });
  const by = segmented([['region', tr('Regions')], ['continent', tr('Continents')]], level, (v) => { level = v; picked = ''; setQuery({ by: v === 'region' ? '' : v, of: '' }); draw(); table(); }, tr('Which figure'));
  const after = h('div');
  const svg = s('svg', { class: 'st-svg', role: 'img', 'aria-label': m.label }), ties = s('g', {}, svg), rim = s('g', {}, svg), words = s('g', {}, svg);
  const frame = frameOf('.st-wheel', svg), box = frame.map;
  addSvgExport(frame.buttons, page, () => svg);
  const born = tr('Born in');
  const keys = h('div.ml-legend', h('span.ml-label', born), Object.entries(CONTINENTS).map(([c, colour]) => h('span.ml-key.ml-still', h('i.ml-sw', { style: { background: colour, width: '12px', height: '12px' } }), h('span', td(c)))), // i18n-data
    h('span.muted.small', tr('The ribbon stops short of the side where they live now. Click a region to see only its own.')));
  page.append(h('p.ml-desc', m.desc), h('div.ml-controls', by), bar.el, frame.box, keys, metaLine(m), after);

  /** The people of every pair at the moment of the bar, between two years where it runs. */
  function flows() {
    const n = world.years.length, i = Math.min(n - 1, Math.floor(bar.value)), j = Math.min(n - 1, i + 1), f = bar.value - i, sum = new Map();
    for (const [a, b, list] of world.regions) {
      const from = level === 'continent' ? continent[a] : a, to = level === 'continent' ? continent[b] : b, key = `${from}|${to}`;
      sum.set(key, (sum.get(key) || 0) + (list[i] || 0) * (1 - f) + (list[j] || 0) * f);
    }
    return [...sum].map(([k, v]) => [...k.split('|'), v]).filter((x) => x[2] > 0);
  }
  const order = () => (level === 'continent' ? Object.keys(CONTINENTS) : Object.keys(CONTINENTS).flatMap((c) => [...new Set(world.regions.map(([a]) => a))].filter((r) => continent[r] === c).sort()));
  const shown = (q) => (near ? q === near || (near.name && (q.a === near.name || q.b === near.name)) : !picked || q.a === picked || q.b === picked);
  let plan = null;
  function draw() {
    if (!world || gone) return;
    const W = Math.max(300, box.clientWidth), H = Math.max(300, box.clientHeight - frame.top()), small = W < 560; // under the choices
    const R = Math.min(H / 2 - 22, W / 2 - (small ? 62 : 170)), thick = Math.max(9, R * 0.045), inner = R - thick - 3;
    svg.setAttribute('viewBox', `${-W / 2} ${-H / 2} ${W} ${H}`);
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    plan = wheelOf(flows(), order(), level === 'continent' ? 0.05 : 0.022);
    // the widest first, so that the narrow ones can still be reached
    const list = [...plan.ribbons].sort((a, b) => b.v - a.v);
    while (ties.children.length < list.length) s('path', { class: 'st-tie' }, ties);
    while (ties.children.length > list.length) ties.lastChild.remove();
    list.forEach((q, i) => { const p = ties.children[i]; p.flow = q; p.setAttribute('d', ribbon(q, inner, inner - Math.max(5, R * 0.03))); p.setAttribute('fill', colourOf(q.a)); });
    while (rim.children.length < plan.arcs.length) s('path', { class: 'st-rim', tabindex: '0', role: 'button' }, rim);
    while (rim.children.length > plan.arcs.length) rim.lastChild.remove();
    plan.arcs.forEach((q, i) => { const p = rim.children[i]; p.arc = q; p.setAttribute('d', `M${on(R, q.a0)}${bend(R, q.a0, q.a1)}L${on(R - thick, q.a1)}A${R - thick} ${R - thick} 0 ${q.a1 - q.a0 > Math.PI ? 1 : 0} 0 ${on(R - thick, q.a0)}Z`); p.setAttribute('fill', colourOf(q.name)); p.setAttribute('aria-label', td(q.name)); });
    name(R, small ? 10 : 12.5, H, small);
    light();
  }
  /** The names round the wheel, each beside its arc, pushed apart where they would touch. */
  function name(R, size, H, small) {
    words.replaceChildren();
    for (const side of [1, -1]) {
      const mine = plan.arcs.map((q) => ({ q, a: (q.a0 + q.a1) / 2 })).filter((x) => (Math.sin(x.a) >= 0 ? 1 : -1) === side).map((x) => ({ ...x, y: -(R + 10) * Math.cos(x.a) })).sort((a, b) => a.y - b.y);
      const step = size * (small ? 2.05 : 1.3), top = -H / 2 + size, end = H / 2 - size * (small ? 1.6 : 0.6);
      mine.forEach((x, i) => { x.y = Math.max(x.y, i ? mine[i - 1].y + step : top); });
      for (let i = mine.length - 1; i >= 0; i--) mine[i].y = Math.min(mine[i].y, i === mine.length - 1 ? end : mine[i + 1].y - step);
      for (const x of mine) {
        const edge = Math.sqrt(Math.max(0, (R + 12) ** 2 - Math.min(Math.abs(x.y), R + 12) ** 2)), X = side * Math.max(edge, (R + 12) * Math.abs(Math.sin(x.a)) * 0.9);
        s('path', { class: 'st-lead', d: `M${on(R + 2, x.a)}L${X.toFixed(1)} ${x.y.toFixed(1)}` }, words);
        const t = s('text', { x: (X + side * 4).toFixed(1), y: (x.y + size * 0.35).toFixed(1), 'font-size': size, 'text-anchor': side > 0 ? 'start' : 'end', fill: colourOf(x.q.name) }, words), said = td(x.q.name);
        t.flow = x.q;
        // two lines where there is little room
        const cut = small && said.length > 11 ? said.indexOf(' ', 3) : -1;
        if (cut < 0) t.textContent = said;
        else [said.slice(0, cut), said.slice(cut + 1)].forEach((part, i) => { s('tspan', { x: t.getAttribute('x'), dy: i ? size : 0 }, t).textContent = part; });
      }
    }
  }
  /** Which ribbons are bright: all, those of the region chosen, or the one under the pointer. */
  function light() {
    const quiet = !!near || !!picked;
    for (const p of ties.children) p.setAttribute('opacity', shown(p.flow) ? (quiet ? 0.85 : 0.6) : 0.06);
    for (const p of rim.children) p.setAttribute('opacity', !picked || p.arc.name === picked || plan.ribbons.some((q) => (q.a === p.arc.name && q.b === picked) || (q.b === p.arc.name && q.a === picked)) ? 1 : 0.35);
  }
  const year = () => String(years()[Math.round(bar.value)]);
  function tip(e, what) {
    if (what.a) { showTip(layerTip({ title: what.a === what.b ? td(what.a) : `${td(what.a)} → ${td(what.b)}`, lines: [`${year()}: ${number(Math.round(what.v))}`, what.a === what.b ? tr('Moved within the region') : null] }), e.clientX, e.clientY); return; }
    const of = (k, other) => plan.ribbons.filter((q) => q[k] === what.name && q[other] !== what.name).reduce((sum, q) => sum + q.v, 0);
    const out = tr('People born here who live elsewhere'), come = tr('People born elsewhere who live here'), stay = tr('Moved within the region');
    showTip(layerTip({ title: td(what.name), lines: [`${out}: ${compact(of('a', 'b'))}`, `${come}: ${compact(of('b', 'a'))}`, `${stay}: ${compact(plan.ribbons.filter((q) => q.a === what.name && q.b === what.name).reduce((sum, q) => sum + q.v, 0))}`] }), e.clientX, e.clientY); // i18n-data
  }
  const under = (e) => e.target.closest('path, text')?.flow || e.target.closest('path')?.arc || e.target.closest('text')?.flow || null;
  svg.addEventListener('pointermove', (e) => { const q = under(e); if (q && (q.name || shown(q) || !picked)) tip(e, q); else hideTip(); if (near !== q) { near = q; light(); } });
  svg.addEventListener('pointerleave', () => { near = null; hideTip(); light(); });
  const choose = (n) => { picked = picked === n ? '' : n; near = null; setQuery({ of: picked }); light(); table(); };
  svg.addEventListener('click', (e) => { const q = under(e); if (q?.name) choose(q.name); else if (picked && !q) choose(picked); });
  svg.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.arc) { e.preventDefault(); choose(e.target.arc.name); } });
  function table() {
    if (!world || gone) return;
    clear(after);
    const rows = flows().filter(([a, b]) => a !== b && (!picked || a === picked || b === picked)).sort((a, b) => b[2] - a[2]).slice(0, 12);
    const dot = (n) => h('span.row', h('i.ml-sw', { style: { background: colourOf(n), width: '10px', height: '10px' } }), td(n));
    const largest = tr('The largest movements between regions');
    after.append(h('section.ml-top', h('h2', `${picked ? td(picked) : largest}, ${year()}`), h('div.table-wrap', h('table.data', // i18n-data
      h('thead', h('tr', [tr('People'), tr('Born in'), tr('Live in')].map((t) => h('th', t)))),
      h('tbody', rows.map(([a, b, v]) => h('tr', h('td', number(Math.round(v))), h('td', dot(a)), h('td', dot(b)))))))));
  }
  let wait = 0;
  // the choices take their place on the frame a moment after its size changes
  const seen = new ResizeObserver(() => { draw(); clearTimeout(wait); wait = setTimeout(draw, 80); });
  function tick(now) {
    if (gone) return;
    raf = requestAnimationFrame(tick);
    if (document.hidden || now - last < 30) return;
    const was = bar.on;
    if (bar.tick(Math.min(0.1, (now - last) / 1000))) { draw(); if (was && !bar.on) table(); }
    last = now;
  }
  loadLayer('migration').then((d) => {
    if (gone) return;
    world = d;
    if (picked && !order().includes(picked)) picked = '';
    bar.span(0, d.years.length - 1);
    bar.set(d.years.length - 1);
    seen.observe(box);
    draw();
    table();
    raf = requestAnimationFrame(tick);
  }).catch((err) => { console.warn(err); if (!gone) after.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; cancelAnimationFrame(raf); clearTimeout(wait); seen.disconnect(); hideTip(); };
}
