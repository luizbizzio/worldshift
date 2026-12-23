// The tide going round the seas, hour by hour (/maps/tides?era=now), worked out here from NASA's tide model (src/js/engine/tide.js).
import { h, clear, icon, retext } from '../ui.js';
import { setQuery } from '../router.js';
import { number, dateLang } from '../format.js';
import { measure } from '../units-text.js';
import { loadLayer } from '../maplayers.js';
import { Tide, waves, closed } from '../engine/tide.js';
import { stage, playbar, shader, unpack, isLand } from './stage.js';
import { glField, spread } from './glfield.js';
import { tale, place, aimer } from './tale.js';
import { tr } from '../i18n.js';

const HOUR = 3600000, SPAN = 72; // hours shown
const RAMP = [[-3, [122, 60, 20]], [-1.5, [214, 120, 48]], [-0.6, [240, 190, 120]], [0, [226, 232, 238]], [0.6, [112, 190, 232]], [1.5, [36, 118, 204]], [3, [20, 48, 128]]];
/** The colours of the tide on the graphics card: the two parts of each wave in the first fourteen channels, and in the fifteenth where there is sea. */
function colours(d, tide) {
  const n = d.w * d.h, all = new Float32Array(n * 16), layers = [0, 1, 2, 3].map(() => new Float32Array(n * 4));
  for (let i = 0; i < n; i++) if (tide.parts[0][1][i] === tide.parts[0][1][i]) { // NaN alone is not itself
    tide.parts.forEach(([, z], k) => { all[i * 16 + k * 2] = z[i]; all[i * 16 + k * 2 + 1] = z[n + i]; });
    all[i * 16 + 14] = 1;
  }
  spread(all, d.w, d.h, 16, (i) => all[i * 16 + 14] > 0, 3, (x, y) => closed(d.lon0 + x * d.step, d.lat0 - y * d.step));
  for (let i = 0; i < n; i++) for (let k = 0; k < 16; k++) layers[k >> 2][i * 4 + (k & 3)] = all[i * 16 + k];
  const vec = ([r, g, b]) => `vec3(${r}., ${g}., ${b}.) / 255.`; // i18n-ignore
  return glField({ ...d, layers, extra: 'uniform float c[7], s[7];', shade: `
    vec4 a = smooth4(g0, ll), b = smooth4(g1, ll), e = smooth4(g2, ll), f = smooth4(g3, ll);
    if (f.z < .02) return vec4(0.);
    float v = (a.x * c[0] - a.y * s[0] + a.z * c[1] - a.w * s[1] + b.x * c[2] - b.y * s[2] + b.z * c[3] - b.w * s[3] + e.x * c[4] - e.y * s[4] + e.z * c[5] - e.w * s[5] + f.x * c[6] - f.y * s[6]) / f.z;
    vec3 q = ${vec(RAMP[0][1])};
    ${RAMP.slice(1).map(([to, rgb], i) => `q = mix(q, ${vec(rgb)}, clamp((v - (${RAMP[i][0].toFixed(2)})) / ${(to - RAMP[i][0]).toFixed(2)}, 0., 1.));`).join('\n    ')}
    return vec4(q, .92);` });
}
const signed = (v) => `${v < 0 ? '−' : '+'}${measure(Math.abs(v), 'm', 1)}`;

export function tides(page, route, m) {
  let tide = null, gone = false, layer = null, spot = null, curve = null;
  const start = Math.floor(Date.now() / HOUR) * HOUR;
  const at = () => start + bar.value * HOUR;
  const clock = new Intl.DateTimeFormat(dateLang(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }), say = (t) => clock.format(t);
  const bar = playbar({ max: SPAN, step: 0.25, pace: 2.2, label: tr('Hour by hour'), text: (v) => `${say(start + Math.round(v * 4) / 4 * HOUR)} UTC`, onChange: () => plot() });
  const chart = h('canvas.st-curve', { width: '680', height: '220', role: 'img' }), said = h('div.st-said', { 'aria-live': 'polite' });
  const aim = aimer(tr('Choose a place'), tr('Click on the sea'));
  const T = tale(page, route, m, {
    aim,
    controls: [aim.el], bar: bar.el, cls: '.map-day.map-tide',
    keys: [[-3, '≤ −3 m'], [-0.6, tr('Low water')], [0, tr('Mean level')], [0.6, tr('High water')], [3, '≥ +3 m']].map(([v, t]) => [`rgb(${RAMP.find(([x]) => x === v)[1]})`, t]),
    at: (lon, lat, id) => {
      if (!tide || id || isLand(lon, lat)) return null;
      if (closed(lon, lat)) return [place(lat, lon), tr('A closed sea: its tide is only a few centimetres')];
      const v = tide.at(lon, lat, at());
      return Number.isNaN(v) ? [place(lat, lon), tr('No data')] : [place(lat, lon), signed(v)];
    },
    press: (lon, lat, id) => { if (!aim.on) return false; if (!id && tide && !isLand(lon, lat) && !Number.isNaN(tide.at(lon, lat, at()))) { aim.set(false); stand(lon, lat); } return true; },
  });
  const side = h('aside.st-side.st-tide', { hidden: true }, h('button.btn.btn-icon.btn-sm.st-close', { type: 'button', title: tr('Close'), 'aria-label': tr('Close'), html: icon('close'), onclick: () => { side.hidden = true; spot = curve = null; setQuery({ at: '' }); layer?.redraw(); } }), said, chart);
  T.box.append(side);
  let gpu = null;
  const fill = shader({ sea: true });
  function draw(ctx, lens, size) {
    if (!tide) return;
    if (gpu) {
      const now = Object.values(waves(at()));
      gpu.fill(ctx, lens, { c: now.map(([a, f]) => f * Math.cos(a)), s: now.map(([a, f]) => f * Math.sin(a)) });
    } else tide.set(at());
    if (!gpu) fill(ctx, lens, (lon, lat, out) => {
      const v = tide.read(lon, lat);
      if (Number.isNaN(v)) return;
      let i = 0;
      while (i < RAMP.length - 2 && v > RAMP[i + 1][0]) i++;
      const [a, A] = RAMP[i], [b, B] = RAMP[i + 1], f = Math.max(0, Math.min(1, (v - a) / (b - a)));
      for (let k = 0; k < 3; k++) out[k] = A[k] + (B[k] - A[k]) * f;
      out[3] = 235;
    }, size);
    if (spot && lens.spot(spot.lon, spot.lat)) { ctx.beginPath(); ctx.arc(lens.x, lens.y, 6 * size, 0, 7); ctx.fillStyle = '#ff5d7a'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * size; ctx.stroke(); }
  }
  function stand(lon, lat) {
    spot = { lon, lat };
    side.hidden = false;
    setQuery({ at: `${lat.toFixed(1)},${lon.toFixed(1)}` });
    curve = Array.from({ length: SPAN * 4 + 1 }, (_, i) => tide.at(lon, lat, start + i * HOUR / 4));
    clear(said);
    const turns = [];
    for (let i = 1; i < curve.length - 1; i++) if ((curve[i] - curve[i - 1]) * (curve[i + 1] - curve[i]) < 0) turns.push([i, curve[i], curve[i] > curve[i - 1]]);
    const next = turns.slice(0, 2);
    said.append(h('b.st-place', place(lat, lon)), h('p.st-now'), h('dl', next.map(([i, v, up]) => h('div', h('dt', up ? tr('High water') : tr('Low water')), h('dd', `${say(start + i * HOUR / 4)} UTC (${signed(v)})`)))));
    plot();
    layer?.redraw();
  }
  /** The curve of the tide of the place chosen, with the moment shown on the map. */
  function plot() {
    if (!curve) return;
    const ctx = chart.getContext('2d'), W = 680, H = 220, top = Math.max(0.3, ...curve.map(Math.abs)) * 1.12;
    const X = (i) => 46 + (i / (curve.length - 1)) * (W - 54), Y = (v) => H / 2 - 8 - (v / top) * (H / 2 - 18);
    ctx.clearRect(0, 0, W, H);
    ctx.font = '18px system-ui, sans-serif'; ctx.fillStyle = '#98a3b6'; ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 1; // i18n-ignore
    for (const v of [-top / 1.12, 0, top / 1.12]) { ctx.beginPath(); ctx.moveTo(46, Y(v)); ctx.lineTo(W, Y(v)); ctx.stroke(); ctx.fillText(number(v, 1), 0, Y(v) + 6); }
    for (let d = Math.ceil(start / 86400000) * 86400000; d < start + SPAN * HOUR; d += 86400000) { const x = X((d - start) / HOUR * 4); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H - 22); ctx.stroke(); ctx.fillText(new Date(d).toLocaleDateString(dateLang(), { day: 'numeric', month: 'short', timeZone: 'UTC' }), x + 5, H - 3); }
    ctx.strokeStyle = '#6cc3ff'; ctx.lineWidth = 4; ctx.beginPath(); curve.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v)))); ctx.stroke();
    const i = bar.value * 4, v = curve[Math.min(curve.length - 1, Math.round(i))];
    ctx.strokeStyle = '#ff5d7a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(i), 0); ctx.lineTo(X(i), H - 22); ctx.stroke();
    ctx.fillStyle = '#ff5d7a'; ctx.beginPath(); ctx.arc(X(i), Y(v), 8, 0, 7); ctx.fill();
    const text = `${bar.el.querySelector('output').textContent}: ${signed(v)}`;
    retext(said.querySelector('.st-now'), text);
    chart.setAttribute('aria-label', text);
  }
  loadLayer('tides').then((d) => {
    if (gone) return;
    tide = new Tide(d, (t) => unpack(t, true));
    gpu = colours(d, tide);
    layer = stage(T.map, { draw, step: (dt) => bar.tick(dt), rate: gpu ? 40 : 20 });
    const asked = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(route.query.at || '');
    if (asked && !Number.isNaN(tide.at(Number(asked[2]), Number(asked[1]), start))) stand(Number(asked[2]), Number(asked[1]));
  }).catch((err) => { console.warn(err); if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; layer?.stop(); gpu?.stop(); };
}
