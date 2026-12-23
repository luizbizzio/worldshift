// "Resize countries" on the maps of countries: each country keeps its outline and takes the area its figure asks for (src/js/engine/cartogram.js),
// drawn over the hidden map and moved there from its usual place.
import { DB, mapData } from '../data.js';
import { ringsOf, trueShape, reach, settle, evenLand } from '../engine/cartogram.js';
import { unproject } from '../map.js';

const NS = 'http://www.w3.org/2000/svg';

/** The indicators that count something, whose figure a country can take as its area; a rate, a mean or an index has no total to share out, so those maps have no such button. */
const COUNTS = /^(pop|gdp|area|land|tourists|mil_spend_usd|carriers|nuclear_warheads|pop_2100|satellites|mine_.+|reserves_.+|refugees|armed_forces|co2|air_passengers|patents|rail_km|railways_km|fishing_hours)$/;
export const countable = (id) => COUNTS.test(id);

export function resizer(map) {
  const md = mapData(), k = md.res || 1, W = md.width, H = md.height;
  const svg = map.el.querySelector('.map-svg');
  let group = null, words = null, items = null, run = 0, raf = 0;
  const make = (name, attrs, into) => { const e = document.createElementNS(NS, name); for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, v); into?.append(e); return e; };
  const text = (rings) => rings.map((r) => { let d = `M${r[0].toFixed(1)} ${r[1].toFixed(1)}L`; for (let i = 2; i < r.length; i += 2) d += `${r[i].toFixed(1)} ${r[i + 1].toFixed(1)} `; return `${d}z`; }).join('');

  /** The countries at their usual places, each with its true outline at hand. */
  function build() {
    group = make('g', { class: 'bend' });
    const front = make('g', { class: 'countries' }, group);
    words = make('g', { class: 'bend-words', 'aria-hidden': 'true' }, group);
    const even = evenLand(W, H, md.latN);
    items = DB.entities.filter((e) => md.shapes[e.id]).map((e) => {
      let home = ringsOf(md.shapes[e.id].d).filter((r) => r.length >= 6).map((r) => Float64Array.from(r, (v) => v / k));
      let shape = trueShape(home.map((r) => { const o = new Float64Array(r.length); for (let i = 0; i < r.length; i += 2) [o[i], o[i + 1]] = unproject(r[i], r[i + 1], W, H); return o; }));
      if (!(shape.area > 0)) { // so small that its outline is a single point here: a disc
        const n = 24, disc = new Float64Array(n * 2), [hx, hy] = home[0];
        home = [new Float64Array(n * 2).map((_, i) => (i % 2 ? hy : hx))];
        for (let i = 0; i < n; i++) { disc[i * 2] = Math.cos((i / n) * 2 * Math.PI); disc[i * 2 + 1] = Math.sin((i / n) * 2 * Math.PI); }
        shape = { ...shape, rings: [disc], area: Math.PI };
      }
      const [mx, my] = placeOf(shape), [x, y] = even(mx, my);
      const el = make('path', { 'data-id': e.id }, front);
      return { id: e.id, el, home, now: home, shape, ...reach(shape.rings), x, y, seen: true };
    });
  }
  const placeOf = ({ lon, lat }) => { const R = W / (2 * Math.PI), y = (p) => R * Math.log(Math.tan(Math.PI / 4 + (p * Math.PI) / 360)); return [((lon + 180) / 360) * W, y(md.latN) - y(lat)]; };

  /** Moves every border from where it is to `next` (one list of rings an item). */
  function move(next, time) {
    cancelAnimationFrame(raf);
    const from = items.map((x) => x.now), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    return new Promise((done) => {
      const t0 = performance.now();
      const frame = (now) => {
        const t = still ? 1 : Math.min(1, Math.max(0, (now - t0) / time)), e = t * t * (3 - 2 * t);
        items.forEach((x, n) => {
          x.now = t === 1 ? next[n] : next[n].map((r, q) => { const a = from[n][q], o = new Float64Array(r.length); for (let i = 0; i < r.length; i++) o[i] = a[i] + (r[i] - a[i]) * e; return o; });
          x.el.setAttribute('d', text(x.now));
        });
        if (t < 1) raf = requestAnimationFrame(frame); else done();
      };
      raf = requestAnimationFrame(frame);
    });
  }
  /** The names, with their figures, of the countries wide enough to hold them. */
  function name(list, said) {
    words.replaceChildren();
    const u = W / Math.max(300, svg.getBoundingClientRect().width); // map units of a pixel
    for (const x of list) {
      const r = x.main, wide = r.w * 0.86, label = DB.byId[x.id].name, value = said(x.id);
      const size = Math.min(22 * u, r.h * 0.2, wide / (Math.max(label.length, value.length * 0.9) * 0.56));
      const short = size < 9.5 * u, one = short ? x.id : label, s = short ? Math.min(13 * u, r.h * 0.34, wide / 1.7) : size;
      if (s < 8 * u) continue;
      const t = make('text', { x: r.x.toFixed(1), y: (r.y + (short ? s * 0.35 : 0)).toFixed(1), 'font-size': s.toFixed(1), 'text-anchor': 'middle' }, words);
      make('tspan', { 'font-weight': '700' }, t).textContent = one;
      if (!short) make('tspan', { x: r.x.toFixed(1), dy: (s * 1.05).toFixed(1), 'font-size': (s * 0.86).toFixed(1) }, t).textContent = value;
    }
  }
  return {
    get on() { return !!group; },
    /**
     * Sizes the countries by `amount(id)` (a number; a country without one is not shown). `said(id)`: its figure in words.
     */
    async show(amount, said = () => '') {
      const mine = ++run, first = !group;
      if (first) {
        build();
        for (const x of items) x.el.setAttribute('d', text(x.now));
        svg.querySelector('.markers').after(group);
        map.adopt(items.map((x) => x.el));
        map.el.classList.add('map-bent');
        map.reset();
      }
      words.replaceChildren();
      const total = items.reduce((s, x) => s + Math.max(0, amount(x.id) || 0), 0) || 1, unit = (W * H * 0.3) / total;
      const list = [];
      for (const x of items) {
        const v = amount(x.id);
        x.seen = v > 0;
        x.el.style.display = x.seen ? '' : 'none';
        if (!x.seen) continue;
        x.s = Math.sqrt((v * unit) / x.shape.area);
        list.push(x);
      }
      // the largest first; from the places of the year shown before, where there was one
      list.sort((a, b) => amount(b.id) - amount(a.id));
      if (first) for (const x of list) x.px = x.py = undefined;
      settle(list, { gap: W / 700, grow: first });
      // as large as the frame allows
      const q = [Infinity, Infinity, -Infinity, -Infinity];
      for (const x of list) { q[0] = Math.min(q[0], x.px + x.lo[0] * x.s); q[2] = Math.max(q[2], x.px + x.hi[0] * x.s); q[1] = Math.min(q[1], x.py + x.lo[6] * x.s); q[3] = Math.max(q[3], x.py + x.hi[6] * x.s); }
      const z = Math.min((W * 0.94) / (q[2] - q[0]), (H * 0.84) / (q[3] - q[1])), ox = W / 2 - ((q[0] + q[2]) / 2) * z, oy = H * 0.55 - ((q[1] + q[3]) / 2) * z;
      const next = items.map((x) => {
        if (!x.seen) return x.now;
        const X = x.px * z + ox, Y = x.py * z + oy, f = x.s * z;
        let best = null;
        const out = x.shape.rings.map((r, n) => {
          const o = new Float64Array(x.home[n].length);
          for (let i = 0; i < o.length; i += 2) { o[i] = r ? X + r[i] * f : X; o[i + 1] = r ? Y + r[i + 1] * f : Y; }
          if (r) { const b = inner(o); if (!best || b.w * b.h > best.w * best.h) best = b; }
          return o;
        });
        x.main = best;
        return out;
      });
      await move(next, first ? 1300 : 500);
      if (mine === run) name(list, said);
    },
    /** Back to the usual map. */
    async off() {
      const mine = ++run;
      if (!group) return;
      words.replaceChildren();
      for (const x of items) x.el.style.display = '';
      if (!map.isGlobe()) await move(items.map((x) => x.home), 700);
      if (mine !== run) return;
      map.drop(items.map((x) => x.el));
      group.remove();
      group = items = words = null;
      map.el.classList.remove('map-bent');
    },
  };
}

/** A box for a name inside a ring: the widest of the rows across its middle part, { x, y: its middle, w, h }. */
function inner(r) {
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 1; i < r.length; i += 2) { y0 = Math.min(y0, r[i]); y1 = Math.max(y1, r[i]); }
  let best = { x: r[0], y: r[1], w: 0, h: 0 };
  for (let q = 3; q <= 9; q++) {
    const y = y0 + ((y1 - y0) * q) / 12, xs = [];
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y)) xs.push(r[i] + ((y - r[i + 1]) / (r[j + 1] - r[i + 1])) * (r[j] - r[i]));
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > best.w * 1.04) best = { x: (xs[i] + xs[i + 1]) / 2, y, w: xs[i + 1] - xs[i], h: y1 - y0 };
  }
  return best;
}
