// An eclipse of the Sun as it happens (/maps/eclipses?era=shadow&d=2027-08-02): the Moon's shadow crosses the map minute by
// minute, and a small picture shows the Sun as it looks from a place the visitor chooses.
import { DB } from '../data.js';
import { h, clear, retext } from '../ui.js';
import { setQuery } from '../router.js';
import { number, amount, dateLang } from '../format.js';
import { loadLayer, loadPoints } from '../maplayers.js';
import { elements, seen, covered, core, span, local } from '../engine/eclipse.js';
import { stage, playbar, shader } from './stage.js';
import { tale, cityBox, place } from './tale.js';
import { tr, td } from '../i18n.js';

const clock = (ut) => { const t = Math.round((((ut % 24) + 24) % 24) * 60); return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
const lasting = (s) => (s < 60 ? amount(s, 'second') : tr('{min} min {s} s', { min: Math.floor(s / 60), s: s % 60 }));

export function shadow(page, route, m) {
  let list = [], paths = [], e = null, path = null, gone = false, layer = null, spot = null, mine = null;
  const day = () => Date.parse(`${e.date}T00:00:00Z`);
  const long = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString(dateLang(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const pick = h('select.select', { 'aria-label': tr('Solar eclipses'), onchange: () => { setQuery({ d: pick.value }); open(pick.value); } });
  const city = cityBox((c) => { stand(c.lon, c.lat, c.name); T.show(c.lon, c.lat, 420); });
  const bar = playbar({ max: 1, step: 1 / 120, pace: 0.33, label: tr('Time'), text: (t) => `${clock(t)} UTC`, onChange: () => sun() });
  const disc = h('canvas.st-disc', { width: '320', height: '320', role: 'img' });
  const said = h('div.st-said', { 'aria-live': 'polite' });
  const side = h('aside.st-side', disc, said);
  const T = tale(page, route, m, {
    controls: [pick, city], bar: bar.el, cls: '.map-day.map-shadow',
    keys: [['#04060a', tr('Total eclipse')], ['#ff9922', tr('Ring of fire')], ['rgba(10, 14, 26, .6)', tr('Part of the Sun covered')], ['#ffd35a', tr('Path of the middle of the shadow'), 'line'], ['#16283f', tr('Night')]],
    at: (lon, lat) => {
      if (!e) return null;
      const s = seen(elements(e, bar.value), lon, lat), l = local(e, lon, lat);
      return [place(lat, lon), s.up < 0 ? tr('The Sun is below the horizon now') : tr('{n}% of the Sun covered now', { n: number(s.cover > 0 ? covered(s) * 100 : 0) }), l ? `${tr('At most {n}% of the Sun is covered', { n: number(l.part * 100) })} (${clock(l.max)} UTC)` : tr('This eclipse is not seen from here')];
    },
    press: (lon, lat) => { if (e) stand(lon, lat, ''); return true; },
  });
  T.box.append(side);
  const fill = shader();
  function draw(ctx, lens, size) {
    if (!e) return;
    const b = elements(e, bar.value);
    fill(ctx, lens, (lon, lat, out) => {
      const s = seen(b, lon, lat);
      if (s.up < 0) { out[0] = 5; out[1] = 10; out[2] = 24; out[3] = 150 * Math.min(1, 0.4 - s.up * 4); return; }
      if (s.cover <= 0) return;
      const c = covered(s);
      out[0] = 6; out[1] = 9; out[2] = 18;
      out[3] = 24 + 160 * c - (c * 5 % 1 < 0.06 ? 22 : 0); // a faint line at every fifth
    }, size);
    ctx.lineJoin = 'round';
    if (path) {
      ctx.strokeStyle = 'rgba(255, 211, 90, .85)'; ctx.lineWidth = 1.6 * size; ctx.setLineDash([6 * size, 4 * size]);
      ctx.beginPath(); for (const line of path) lens.trace(ctx, line); ctx.stroke(); ctx.setLineDash([]);
    }
    // the core: small on a map of the world, so it is given a halo that shows where it is
    const ring = core(b), dark = b.l2 < 0;
    if (ring.length > 4) {
      ctx.beginPath(); lens.trace(ctx, ring); ctx.closePath();
      ctx.fillStyle = dark ? '#04060a' : '#ff9922'; ctx.fill();
      ctx.lineWidth = 1.5 * size; ctx.strokeStyle = '#fff'; ctx.stroke();
      let lon = ring[0], lat = ring[1];
      const half = Math.floor(ring.length / 4) * 2;
      if (Math.abs(ring[half] - lon) < 90) { lon = (lon + ring[half]) / 2; lat = (lat + ring[half + 1]) / 2; }
      if (lens.spot(lon, lat)) { ctx.beginPath(); ctx.arc(lens.x, lens.y, 13 * size, 0, 7); ctx.strokeStyle = 'rgba(255, 255, 255, .75)'; ctx.lineWidth = 1.5 * size; ctx.stroke(); }
    }
    if (spot && lens.spot(spot.lon, spot.lat)) {
      ctx.beginPath(); ctx.arc(lens.x, lens.y, 5 * size, 0, 7); ctx.fillStyle = '#ff5d7a'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * size; ctx.stroke();
      if (spot.name) {
        ctx.font = `600 ${13 * size}px system-ui, sans-serif`; ctx.textAlign = 'left'; ctx.lineWidth = 3 * size; ctx.strokeStyle = 'rgba(8, 14, 22, .85)';
        ctx.strokeText(spot.name, lens.x + 9 * size, lens.y + 4 * size); ctx.fillStyle = '#fff'; ctx.fillText(spot.name, lens.x + 9 * size, lens.y + 4 * size);
      }
    }
  }
  /** The Sun as it looks from the place chosen, north at the top. */
  function sun() {
    if (!e || !spot) return;
    const ctx = disc.getContext('2d'), s = seen(elements(e, bar.value), spot.lon, spot.lat), c = 160, r = 88;
    const part = s.up < 0 ? 0 : covered(s), whole = s.up >= 0 && s.m < s.moon - s.sun;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    // the sky darkens only in the last moments before totality
    const light = s.up < 0 ? 0.08 : whole ? 0.06 : 1 - 0.75 * part ** 6;
    ctx.fillStyle = `rgb(${10 + 70 * light}, ${16 + 124 * light}, ${32 + 168 * light})`;
    ctx.fillRect(0, 0, 320, 320);
    if (s.up < 0) {
      ctx.fillStyle = '#c3cad6'; ctx.font = '600 20px system-ui, sans-serif'; ctx.textAlign = 'center'; // i18n-ignore
      ctx.fillText(tr('Night'), c, c + 6, 290);
    } else {
      const glow = ctx.createRadialGradient(c, c, r * 0.9, c, c, r * (whole ? 1.75 : 1.4));
      glow.addColorStop(0, whole ? 'rgba(240, 246, 255, .95)' : `rgba(255, 236, 170, ${0.65 * (1 - part * 0.8)})`);
      glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glow; ctx.fillRect(0, 0, 320, 320);
      ctx.fillStyle = '#ffdf6b'; ctx.beginPath(); ctx.arc(c, c, r, 0, 7); ctx.fill();
      if (s.cover > -0.6) {
        const k = r / s.sun;
        ctx.save();
        // outside the Sun the Moon cannot be seen
        if (!whole) { ctx.beginPath(); ctx.arc(c, c, r + 0.5, 0, 7); ctx.clip(); }
        ctx.fillStyle = whole ? '#05070c' : '#0d1626'; ctx.beginPath(); ctx.arc(c + s.u * k, c - s.v * k, s.moon * k, 0, 7); ctx.fill();
        ctx.restore();
      }
    }
    const text = s.up < 0 ? tr('The Sun is below the horizon now') : tr('{n}% of the Sun covered now', { n: number(part * 100) });
    disc.setAttribute('aria-label', text);
    if (said.firstChild?.nextSibling) retext(said.firstChild.nextSibling, text);
  }
  /** Chooses the place the Sun is seen from. */
  function stand(lon, lat, name) {
    spot = { lon, lat, name };
    setQuery({ from: `${lat.toFixed(2)},${lon.toFixed(2)}` });
    tell();
  }
  function tell() {
    if (!spot || !e) return;
    mine = local(e, spot.lon, spot.lat);
    const here = (ut) => new Date(day() + ut * 3600000).toLocaleTimeString(dateLang(), { hour: '2-digit', minute: '2-digit' });
    const row = (k, ut) => h('div', h('dt', k), h('dd', `${clock(ut)} UTC`, h('span.muted', {}, ` (${here(ut)})`)));
    clear(said);
    said.append(h('b.st-place', spot.name || place(spot.lat, spot.lon)), h('p.st-now'), mine ? h('dl', row(tr('Start'), mine.start), row(tr('Greatest'), mine.max), row(tr('Ends'), mine.end)) : '',
      h('p.st-sum', !mine ? tr('This eclipse is not seen from here') : mine.kind === 'part' ? tr('At most {n}% of the Sun is covered', { n: number(Math.min(99, mine.part * 100)) }) : mine.kind === 'total' ? `${tr('Total eclipse')}: ${lasting(mine.dark)}` : `${tr('Ring of fire')}: ${lasting(mine.dark)}`));
    sun();
    layer?.redraw();
  }
  function open(date) {
    e = list.find((x) => x.date === date) || list[0];
    pick.value = e.date;
    path = paths[e.date]?.line || null;
    const [a, z] = span(e);
    bar.span(a, z);
    bar.set(a);
    bar.play(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (!bar.on) bar.set((a + z) / 2);
    tell();
    layer ||= stage(T.map, { draw, step: (dt) => bar.tick(dt) });
    layer.redraw();
    capitals();
  }
  /** The capitals that see the most of it. */
  function capitals() {
    const found = [];
    for (const c of DB.entities) {
      const cap = DB.standards[c.id]?.capitals?.[0];
      if (cap?.lat == null) continue;
      const l = local(e, cap.lon, cap.lat);
      if (l && l.part > 0.05) found.push([c, cap, l]);
    }
    found.sort((a, b) => b[2].cover - a[2].cover);
    clear(T.after);
    if (!found.length) return;
    T.after.append(T.table(tr('Capitals that see the most of it'), [tr('Sun covered'), tr('Capital'), tr('Country'), `${tr('Greatest')} (UTC)`, ''], found.slice(0, 12).map(([c, cap, l]) => [l.kind === 'part' ? `${number(Math.min(99, l.part * 100))}%` : l.kind === 'total' ? tr('Total') : tr('Ring of fire'), cap.name, c.name, clock(l.max),
      h('button.btn.btn-sm', { type: 'button', onclick: () => { stand(cap.lon, cap.lat, cap.name); bar.play(false); bar.set(l.max); T.show(cap.lon, cap.lat, 420); layer.redraw(); } }, tr('Show'))])));
  }
  Promise.all([loadLayer('shadows'), loadPoints('eclipses')]).then(([d, rows]) => {
    if (gone) return;
    list = d.rows.map((r) => Object.fromEntries(d.cols.map((c, i) => [c, r[i]])));
    paths = Object.fromEntries(rows.map((r) => [r.date, { line: r.lines || (r.line ? [r.line] : null), kind: r.kind }]));
    pick.append(...list.map((x) => h('option', { value: x.date }, `${long(x.date)} · ${td(paths[x.date]?.kind || '')}`)));
    const today = new Date().toISOString().slice(0, 10), next = list.find((x) => x.date >= today) || list[0];
    const at = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(route.query.from || '');
    open(list.some((x) => x.date === route.query.d) ? route.query.d : next.date);
    if (at) stand(Number(at[2]), Number(at[1]), '');
    else {
      // where the shadow is darkest, until a place is chosen
      const mid = core(elements(e, e.t0 - e.dT / 3600));
      if (mid.length) { spot = { lon: mid[0], lat: mid[1], name: '' }; tell(); }
    }
  }).catch((err) => { console.warn(err); if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; layer?.stop(); };
}
