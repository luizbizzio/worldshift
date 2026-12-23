// The large cities growing from 1975 to 2050 (/maps/citygrowth): a circle for each, its area its people, and the ten largest in a race.
import { DB, inRegion } from '../data.js';
import { regionSelect, zoomRegion } from '../views/common.js';
import { h, clear, flag, retext } from '../ui.js';
import { setQuery } from '../router.js';
import { number, compact } from '../format.js';
import { loadLayer } from '../maplayers.js';
import { stage, playbar } from './stage.js';
import { tale, known, cityNames } from './tale.js';
import { tr, td } from '../i18n.js';

const SIZES = [[500, `${number(500000)} – ${compact(1e6)}`, '#5f8fd0'], [1000, `1 – ${compact(5e6)}`, '#5fd0c0'], [5000, `5 – ${compact(1e7)}`, '#ffe066'], [10000, `10 – ${compact(2e7)}`, '#ff9d4a'], [20000, `≥ ${compact(2e7)}`, '#f2506a']];
const colour = (v) => { let i = SIZES.length - 1; while (i > 0 && v < SIZES[i][0]) i--; return SIZES[i][2]; };
const NOW = 2025; // the last year that is not a projection

export function growth(page, route, m) {
  let every = [], region = route.query.r || '', cities = [], years = [1975, 2050], gone = false, layer = null, race = [];
  const wanted = Number(route.query.y);
  const bar = playbar({ min: 1975, max: 2050, step: 1, pace: 4.5, value: wanted >= 1975 && wanted <= 2050 ? wanted : 1975, start: !wanted, label: tr('Year'), text: (v) => (Math.round(v) > NOW ? tr('{year} (projection)', { year: Math.round(v) }) : String(Math.round(v))), onRest: (v) => { if (cities.length) { setQuery({ y: String(Math.round(v)) }); T.focus.refresh(); } } });
  /** The people of a city at a year, in thousands. */
  const people = (c, y = bar.value) => { const t = (y - years[0]) / 5, i = Math.min(c.pop.length - 1, Math.floor(t)), j = Math.min(c.pop.length - 1, i + 1); return (c.pop[i] || 0) * (1 - t + i) + (c.pop[j] || 0) * (t - i); };
  const said = (v) => compact(v * 1000);
  // the cities of one continent or part of it: on the map, in the race and in the table
  const where = regionSelect(region, (v) => { region = v; setQuery({ r: v }); choose(); zoomRegion(T.map, region); });
  const T = tale(page, route, m, {
    controls: [where], map: { fill: (id) => (inRegion(DB.byId[id], region) ? '#243040' : '#18202b') },
    bar: bar.el, cls: '.map-growth', keys: SIZES.map(([, t, c]) => [c, t]),
    at: (lon, lat) => {
      const l = layer?.lens;
      if (!l || !l.spot(lon, lat)) return null;
      const x = l.x, y = l.y;
      let best = null, near = 1e9;
      for (const c of cities) { const v = people(c); if (v < 300 || !l.spot(c.lon, c.lat)) continue; const d = Math.hypot(l.x - x, l.y - y), r = radius(v, l) + 3; if (d < r && r < near) { near = r; best = c; } }
      if (!best) return null;
      return [`${best.name}, ${T.nameOf(best.country)}`, `${Math.round(bar.value)}: ${said(people(best))}`, `1975: ${said(best.pop[0])}`, `${NOW}: ${said(people(best, NOW))}`, `${tr('{year} (projection)', { year: 2050 })}: ${said(best.pop[best.pop.length - 1])}`];
    },
    card: (id) => {
      if (!every.length) return null;
      const mine = every.filter((c) => c.country === id).sort((a, b) => people(b) - people(a));
      if (!mine.length) return { note: tr('No data') };
      return { rows: [[tr('Cities of a million or more') + ', 1975', number(mine.filter((c) => c.pop[0] >= 1000).length)], [String(NOW), number(mine.filter((c) => people(c, NOW) >= 1000).length)], [tr('{year} (projection)', { year: 2050 }), number(mine.filter((c) => c.pop[c.pop.length - 1] >= 1000).length)]],
        list: mine.slice(0, 6).map((c) => `${c.name}: ${said(people(c, 1975))} → ${said(people(c, NOW))} → ${said(people(c, 2050))}`) };
    },
  });
  const side = h('aside.st-side.st-race', { 'aria-label': tr('Largest cities') });
  T.box.append(side);
  const radius = (v, lens) => Math.sqrt(v / 1000) * Math.max(1.5, Math.min(4.2, lens.per * (lens.globe ? 1 : 1.25)));
  function draw(ctx, lens, size) {
    for (const c of cities) c.now = people(c);
    for (const c of cities) {
      if (c.now < 300 || !lens.spot(c.lon, c.lat)) continue;
      const r = lens.globe || size === 1 ? radius(c.now, lens) : Math.sqrt(c.now / 1000) * Math.max(1.5 * size, Math.min(4.2 * size, lens.per * 1.25));
      ctx.beginPath(); ctx.arc(lens.x, lens.y, Math.max(1.2 * size, r), 0, 7);
      ctx.fillStyle = colour(c.now); ctx.globalAlpha = 0.62; ctx.fill(); ctx.globalAlpha = 0.95; ctx.strokeStyle = 'rgba(8, 14, 22, .7)'; ctx.lineWidth = 0.7 * size; ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (lens.w / size < 560) return;
    ctx.font = `600 ${12 * size}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = 3 * size; ctx.strokeStyle = 'rgba(8, 14, 22, .85)'; ctx.fillStyle = '#fff';
    const boxes = [];
    for (const c of [...cities].sort((a, b) => b.now - a.now).slice(0, 24)) {
      if (!lens.spot(c.lon, c.lat)) continue;
      const half = ctx.measureText(c.name).width / 2 + 3 * size, x = lens.x, y = lens.y + 4 * size;
      if (boxes.some(([p, q, r]) => Math.abs(p - x) < r + half && Math.abs(q - y) < 14 * size)) continue;
      boxes.push([x, y, half]);
      ctx.strokeText(c.name, x, y); ctx.fillText(c.name, x, y);
    }
  }
  /** The ten largest at the year shown: a bar each, which change places as they pass one another. */
  function rank() {
    const top = [...cities].sort((a, b) => people(b) - people(a)).slice(0, 10), most = people(top[0] || { pop: [1] });
    for (const c of race) if (!top.includes(c)) { c.row.remove(); }
    race = top;
    top.forEach((c, i) => {
      c.row ||= h('div.st-bar', { style: { '--c': '#5f8fd0' } }, h('i'), h('span.st-bar-n', DB.byId[c.country] ? flag(c.country) : null, c.name), h('b'));
      if (!c.row.isConnected) side.append(c.row);
      c.row.style.transform = `translateY(${i * 21}px)`;
      c.row.style.setProperty('--c', colour(people(c)));
      c.row.firstChild.style.width = `${(people(c) / most) * 100}%`;
      retext(c.row.lastChild, said(people(c)));
    });
  }
  function choose() {
    cities = region ? every.filter((c) => DB.byId[c.country] && inRegion(DB.byId[c.country], region)) : every;
    side.hidden = !cities.length;
    T.map.update({});
    rank();
    table();
    layer?.redraw();
  }
  function table() {
    clear(T.after);
    const gain = (c) => people(c, NOW) - c.pop[0], rows = [...cities].sort((a, b) => gain(b) - gain(a)).slice(0, 15);
    if (rows.length) T.after.append(T.table(tr('Cities that grew the most since 1975'), [tr('People'), tr('City'), '1975', String(NOW), tr('{year} (projection)', { year: 2050 })], rows.map((c) => [`+${said(gain(c))}`, h('span.row', DB.byId[c.country] ? flag(c.country) : null, c.name), said(c.pop[0]), said(people(c, NOW)), said(c.pop[c.pop.length - 1])])));
  }
  Promise.all([loadLayer('citygrowth'), cityNames()]).then(([d, names]) => {
    if (gone) return;
    years = d.years;
    every = d.rows.map((r) => { const c = Object.fromEntries(d.cols.map((k, i) => [k, r[i]])); c.name = names[known(c.name)] || td(known(c.name)); return c; }).sort((a, b) => Math.max(...b.pop) - Math.max(...a.pop)); // i18n-data
    choose();
    if (region) zoomRegion(T.map, region);
    T.focus.refresh();
    layer = stage(T.map, { draw, step: (dt) => { const moved = bar.tick(dt); if (moved) rank(); return moved; } });
  }).catch((err) => { console.warn(err); if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; layer?.stop(); };
}
