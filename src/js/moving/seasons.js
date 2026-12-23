// A season of tropical storms played day by day (/maps/cyclones?era=season&y=2005): each storm moves along its path, its
// colour following its wind. The storms of a year are a file of their own.
import { h, clear } from '../ui.js';
import { setQuery } from '../router.js';
import { number, dateLang } from '../format.js';
import { measure } from '../units-text.js';
import { loadLayer } from '../maplayers.js';
import { stage, playbar } from './stage.js';
import { tale } from './tale.js';
import { tr } from '../i18n.js';

// the strongest one-minute wind, in knots, from which each class starts (Saffir–Simpson)
const CLASSES = [[0, tr('Tropical storm'), '#9fb2c8'], [64, 1, '#4fb3f5'], [83, 2, '#35c25a'], [96, 3, '#ffec4a'], [113, 4, '#ff9130'], [137, 5, '#e5265f']];
const nameOf = (c) => (typeof c[1] === 'number' ? tr('Category {a}', { a: c[1] }) : c[1]);
export const classOf = (knots) => { let i = 0; while (i < CLASSES.length - 1 && knots >= CLASSES[i + 1][0]) i++; return i; };
const kmh = (knots) => measure(knots * 1.852, 'km/h');

export function seasons(page, route, m) {
  let storms = [], gone = false, layer = null, year = 0, index = null, turn = 0;
  const when = (t) => new Date(Date.UTC(year, 0, 1) + t * 21600000);
  const pick = h('select.select.ml-year', { 'aria-label': tr('Year'), onchange: () => { setQuery({ y: pick.value }); open(Number(pick.value)); } });
  const bar = playbar({ max: 1460, step: 1, pace: 26, label: tr('Day of the year'), text: (t) => (year ? when(t).toLocaleDateString(dateLang(), { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '') });
  bar.el.prepend(pick);
  /** Where a storm is at a time: [lon, lat, wind], or null before it is born and after it dies. */
  function at(s, t) {
    const p = s.p;
    if (t < p[0] || t > p[p.length - 4]) return null;
    let i = 0;
    while (i < p.length - 8 && p[i + 4] <= t) i += 4;
    const f = Math.min(1, (t - p[i]) / Math.max(1, p[i + 4] - p[i])), dl = ((p[i + 5] - p[i + 1] + 540) % 360) - 180;
    return [((p[i + 1] + dl * f + 540) % 360) - 180, p[i + 2] + (p[i + 6] - p[i + 2]) * f, p[i + 3] + (p[i + 7] - p[i + 3]) * f];
  }
  const title = (s) => (s.name ? `${m.stormOf(s.basin)} ${s.name}` : m.stormOf(s.basin));
  const T = tale(page, route, m, {
    bar: bar.el, cls: '.map-storms',
    keys: CLASSES.map((c) => [c[2], nameOf(c)]),
    at: (lon, lat) => {
      const l = layer?.lens;
      if (!l || !l.spot(lon, lat)) return null;
      const x = l.x, y = l.y;
      let best = null, near = 11;
      for (const s of storms) for (let i = 0; i < s.p.length; i += 4) {
        if (s.p[i] > bar.value || !l.spot(s.p[i + 1], s.p[i + 2])) continue;
        const d = Math.hypot(l.x - x, l.y - y);
        if (d < near) { near = d; best = [s, i]; }
      }
      if (!best) return null;
      const [s, i] = best, wind = s.p[i + 3];
      return [title(s), when(s.p[i]).toLocaleDateString(dateLang(), { day: 'numeric', month: 'long', timeZone: 'UTC' }), wind ? `${nameOf(CLASSES[classOf(wind)])}: ${kmh(wind)}` : null, `${tr('Highest wind')}: ${kmh(s.max)}`];
    },
    card: (id) => {
      if (!storms.length) return null;
      const near = storms.filter((s) => { for (let i = 0; i < s.p.length; i += 4) if (T.over(s.p[i + 1], s.p[i + 2]) === id) return true; return false; });
      return near.length ? { rows: [[tr('Storms of {year} over it', { year }), number(near.length)]], list: near.sort((a, b) => b.max - a.max).slice(0, 8).map((s) => `${title(s)}: ${kmh(s.max)}`) } : { rows: [[tr('Storms of {year} over it', { year }), '0']] };
    },
  });
  function draw(ctx, lens, size) {
    const t = bar.value;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of storms) {
      if (s.p[0] > t) continue;
      const over = t > s.p[s.p.length - 4];
      ctx.globalAlpha = over ? 0.42 : 1;
      ctx.lineWidth = (over ? 1.4 : 2.6) * size;
      for (let i = 0; i < s.p.length - 4 && s.p[i] <= t; i += 4) {
        const end = s.p[i + 4] <= t ? [s.p[i + 5], s.p[i + 6]] : at(s, t);
        if (!lens.spot(s.p[i + 1], s.p[i + 2])) continue;
        const x = lens.x, y = lens.y;
        if (!lens.spot(end[0], end[1]) || (!lens.globe && Math.abs(lens.x - x) > (lens.W * lens.k) / 2)) continue;
        ctx.strokeStyle = CLASSES[classOf(s.p[i + 3])][2];
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(lens.x, lens.y); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
    ctx.font = `600 ${12 * size}px system-ui, sans-serif`;
    for (const s of storms) {
      const now = at(s, t);
      if (!now || !lens.spot(now[0], now[1])) continue;
      const c = classOf(now[2]), r = (4 + c * 1.5) * size, x = lens.x, y = lens.y;
      whirl(ctx, x, y, r, now[1] < 0 ? 1 : -1, CLASSES[c][2], size);
      if (!s.name || c < 1 || lens.w < 420) continue;
      ctx.lineWidth = 3 * size;
      ctx.strokeStyle = 'rgba(8, 14, 22, .85)';
      ctx.strokeText(s.name, x + r + 6 * size, y + 4 * size);
      ctx.fillStyle = '#fff';
      ctx.fillText(s.name, x + r + 6 * size, y + 4 * size);
    }
  }
  /** The sign of a storm: an eye with two arms, which turn the way its winds do (the other way south of the equator). */
  function whirl(ctx, x, y, r, way, colour, size) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(way, 1);
    ctx.rotate(turn);
    ctx.fillStyle = colour;
    ctx.strokeStyle = 'rgba(8, 14, 22, .8)';
    ctx.lineWidth = 1 * size;
    ctx.beginPath();
    for (const half of [0, Math.PI]) {
      ctx.moveTo(r * Math.cos(half), r * Math.sin(half));
      ctx.quadraticCurveTo(1.9 * r * Math.cos(half + 0.55), 1.9 * r * Math.sin(half + 0.55), 2.1 * r * Math.cos(half + 1.35), 2.1 * r * Math.sin(half + 1.35));
      ctx.quadraticCurveTo(1.25 * r * Math.cos(half + 1.25), 1.25 * r * Math.sin(half + 1.25), r * Math.cos(half + 1.7), r * Math.sin(half + 1.7));
    }
    ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.stroke(); ctx.fill();
    ctx.fillStyle = 'rgba(8, 14, 22, .9)';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.36, 0, 7); ctx.fill();
    ctx.restore();
  }
  function table() {
    clear(T.after);
    const top = [...storms].sort((a, b) => b.max - a.max).slice(0, 12);
    T.after.append(T.table(tr('Strongest storms of {year}', { year }), ['#', tr('Highest wind'), tr('Storm'), tr('Date'), ''], top.map((s, i) => {
      let k = 0;
      for (let j = 0; j < s.p.length; j += 4) if (s.p[j + 3] > s.p[k + 3]) k = j;
      return [String(i + 1), kmh(s.max), title(s), when(s.p[k]).toLocaleDateString(dateLang(), { day: 'numeric', month: 'long', timeZone: 'UTC' }),
        h('button.btn.btn-sm', { type: 'button', onclick: () => { bar.play(false); bar.set(s.p[k]); T.show(s.p[k + 1], s.p[k + 2]); layer.redraw(); } }, tr('Show'))];
    }), `${tr('Total')}: ${number(storms.length)}`));
  }
  function open(y) {
    year = y;
    pick.value = String(y);
    loadLayer(`seasons/${y}`).then((d) => {
      if (gone || y !== year) return;
      storms = d.storms.map(([name, basin, p]) => ({ name, basin, p, max: Math.max(...p.filter((_, i) => i % 4 === 3)) })).sort((a, b) => a.max - b.max);
      const last = Math.max(...storms.map((s) => s.p[s.p.length - 4]));
      bar.span(0, last);
      bar.set(0);
      bar.play(!matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (!bar.on) bar.set(last);
      table();
      T.focus.refresh();
      layer ||= stage(T.map, { draw, step: (dt) => { const moved = bar.tick(dt); if (moved) turn += dt * 3.2; return moved; } });
      layer.redraw();
    }).catch(() => { if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  }
  loadLayer('seasons').then((d) => {
    if (gone) return;
    index = d;
    pick.append(...[...d.years].reverse().map((y) => h('option', { value: String(y) }, String(y))));
    open(index.years.includes(Number(route.query.y)) ? Number(route.query.y) : m.year);
  }).catch(() => { if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; layer?.stop(); };
}
