// Which stock exchanges are open (/maps/bourses), now or at any hour of the next day: green ones trade, amber ones are at their midday pause.
// The size of a circle is what the companies of the country are worth on the stock market; the shadow is the night.
import { val } from '../data.js';
import { h, clear, flag, retext } from '../ui.js';
import { number, dateLang, amount, compact, lasting } from '../format.js';
import { loadLayer } from '../maplayers.js';
import { stateOf, wallClock } from '../engine/exchanges.js';
import { subsolar, sunAltitude } from '../engine/sun.js';
import { stage, playbar, shader } from './stage.js';
import { tale, cityNames } from './tale.js';
import { tr, trc } from '../i18n.js';

const HOUR = 3600000, COLOUR = { open: '#3ddc84', pause: '#ffc24a', closed: '#7d8796' };
const STATE = { open: tr('Open'), pause: tr('Midday pause'), closed: trc('exchange', 'Closed') };

export function bourses(page, route, m) {
  let all = [], gone = false, layer = null, minute = 0;
  const clock = new Intl.DateTimeFormat(dateLang(), { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const local = (zone, more = {}) => new Intl.DateTimeFormat(dateLang(), { ...more, hour: '2-digit', minute: '2-digit', timeZone: zone });
  // the slider starts at the present, which moves on with the clock
  const at = (v = bar.value) => Math.floor((Date.now() + v * HOUR) / 60000) * 60000;
  const bar = playbar({ max: 24, step: 0.25, pace: 2, value: 0, start: false, loop: false, label: tr('Hour by hour'), text: (v) => (v ? clock.format(at(v)) : `${tr('Now')}, ${clock.format(Date.now())}`), onChange: () => tell(false), onRest: () => tell(true) });
  const keys = Object.fromEntries(Object.keys(STATE).map((k) => [k, h('span.muted')]));
  const until = (x) => { const now = at(); return !x.next ? '' : (x.state === 'open' ? tr('Closes in {time}', { time: wait(x.next - now) }) : tr('Opens in {time}', { time: wait(x.next - now) })); };
  const wait = (ms) => (ms >= 48 * HOUR ? amount(Math.round(ms / 24 / HOUR), 'day') : lasting(ms / 60000));
  const T = tale(page, route, m, {
    bar: bar.el, cls: '.map-growth',
    keys: Object.entries(STATE).map(([k, label]) => h('span.ml-key.ml-still', h('i.ml-sw', { style: { background: COLOUR[k], width: '12px', height: '12px' } }), h('span', label), keys[k])),
    at: (lon, lat) => {
      const x = under(lon, lat);
      return x ? [`${x.name}, ${x.city}`, `${STATE[x.state]}. ${until(x)}`, `${tr('Local time')}: ${x.said.format(at())}`, `${tr('Usual hours')}: ${hours(x)}`, x.worth ? `${tr('Listed companies of the country are worth {value}', { value: `$${compact(x.worth)}` })}` : null].filter(Boolean) : null;
    },
    card: (id) => {
      if (!all.length) return null;
      const mine = all.filter((x) => x.country === id);
      if (!mine.length) return { note: tr('No data') };
      return { rows: mine.flatMap((x) => [[x.name, `${STATE[x.state]}. ${until(x)}`], [tr('Usual hours'), hours(x)], [tr('Next day closed'), holiday(x)]]) };
    },
  });
  const days = (x) => (x.days === '1111001' ? tr('Sunday to Thursday') : tr('Monday to Friday'));
  const hours = (x) => `${(x.pause ? [[x.open, x.pause[0]], [x.pause[1], x.close]] : [[x.open, x.close]]).map(([a, b]) => `${a} – ${b}`).join(', ')}, ${days(x)}`;
  /** The next weekday without trading. */
  const holiday = (x) => { const today = new Date(wallClock(x.clock, at())).toISOString().slice(0, 10), d = x.shut.find((s) => s >= today); return d ? new Date(`${d}T00:00:00Z`).toLocaleDateString(dateLang(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : tr('n/a'); };
  function under(lon, lat) {
    const lens = layer?.lens;
    if (!lens?.spot(lon, lat)) return null;
    const x = lens.x, y = lens.y;
    return all.filter((b) => b.at && Math.hypot(b.at[0] - x, b.at[1] - y) < b.at[2] + 3).sort((a, b) => Math.hypot(a.at[0] - x, a.at[1] - y) - Math.hypot(b.at[0] - x, b.at[1] - y))[0] || null;
  }
  /** Works out every exchange for the moment of the slider; the list under the map follows once it rests. */
  function tell(list) {
    if (!all.length) return;
    const t = at(), n = { open: 0, pause: 0, closed: 0 };
    for (const x of all) { Object.assign(x, stateOf(x, t)); n[x.state]++; }
    for (const k of Object.keys(n)) retext(keys[k], number(n[k]));
    layer?.redraw();
    if (!list) return;
    T.focus.refresh();
    clear(T.after);
    const order = { open: 0, pause: 1, closed: 2 };
    T.after.append(T.table(tr('Exchanges at {time}', { time: clock.format(t) }), [tr('State'), tr('Exchange'), tr('City'), tr('Local time'), tr('Usual hours')],
      [...all].sort((a, b) => order[a.state] - order[b.state] || (a.next || Infinity) - (b.next || Infinity) || b.worth - a.worth).map((x) => [h('span.row', h('i.ml-sw', { style: { background: COLOUR[x.state], width: '10px', height: '10px' } }), `${STATE[x.state]}. ${until(x)}`), x.name, h('span.row', flag(x.country), x.city), x.said.format(t), hours(x)])));
  }
  const night = shader({ cell: 6 });
  function draw(ctx, lens, size) {
    const sun = subsolar(new Date(at()));
    night(ctx, lens, (lon, lat, out) => { const a = sunAltitude(sun, lon, lat); out[0] = 3; out[1] = 6; out[2] = 16; out[3] = Math.round(Math.max(0, Math.min(1, (2 - a) / 16)) * 105); }, size);
    const most = Math.max(10, Math.min(24, (lens.w / size / 60) * Math.min(1.8, (lens.per / size / 3.4) ** 0.3))) * size;
    for (const x of all) {
      const on = lens.spot(x.lon, x.lat), r = Math.max(4.5 * size, Math.sqrt(x.worth / 7e13) * most * 1.3);
      x.spot = on ? [lens.x, lens.y, r] : null;
      if (size === 1) x.at = x.spot;
    }
    const drawn = all.filter((x) => x.spot).sort((a, b) => b.spot[2] - a.spot[2]);
    for (const x of drawn) {
      const [X, Y, r] = x.spot;
      ctx.beginPath(); ctx.arc(X, Y, r, 0, 7); ctx.fillStyle = COLOUR[x.state]; ctx.globalAlpha = x.state === 'closed' ? 0.6 : 0.9; ctx.fill();
      ctx.globalAlpha = 1; ctx.strokeStyle = 'rgba(8, 14, 22, .85)'; ctx.lineWidth = 1.2 * size; ctx.stroke();
    }
    if (lens.w / size < 560) return;
    ctx.font = `600 ${12 * size}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = 3 * size; ctx.strokeStyle = 'rgba(8, 14, 22, .9)'; ctx.fillStyle = '#fff';
    const boxes = drawn.map((x) => [x.spot[0], x.spot[1], x.spot[2] * 0.6]);
    for (const x of drawn) {
      const [X, Y, r] = x.spot, text = `${x.city} ${x.hour.format(at())}`, half = ctx.measureText(text).width / 2 + 3 * size, y = Y + r + 13 * size;
      if ((!lens.globe && (X - half < lens.left || X + half > lens.left + lens.w)) || boxes.some(([p, q, w]) => Math.abs(p - X) < w + half && Math.abs(q - (y - 4 * size)) < 13 * size)) continue;
      boxes.push([X, y - 4 * size, half]);
      ctx.strokeText(text, X, y); ctx.fillText(text, X, y);
    }
  }
  Promise.all([loadLayer('bourses'), cityNames()]).then(([d, names]) => {
    if (gone) return;
    all = d.rows.map((r) => Object.fromEntries(d.cols.map((c, i) => [c, r[i]])));
    for (const x of all) { x.city = names[x.city] || x.city; x.worth = val('market_cap_usd', x.country)?.v ?? 0; x.said = local(x.zone, { weekday: 'short' }); x.hour = local(x.zone); }
    tell(true);
    layer = stage(T.map, { draw, step: (dt) => {
      const now = Math.floor(Date.now() / 60000);
      if (now !== minute) { const first = !minute; minute = now; if (!first && !bar.on) { if (!bar.value) bar.set(0); tell(true); } }
      return bar.tick(dt);
    } });
  }).catch((err) => { console.warn(err); if (!gone) T.legend.textContent = tr('This map could not be loaded. Check the connection and open it again.'); });
  return () => { gone = true; layer?.stop(); };
}
