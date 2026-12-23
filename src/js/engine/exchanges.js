// When a stock exchange is open: its usual hours on its own clock, the days it is closed and the days it closes early
// (data/processed/layers/bourses.json). Works for any moment; times are milliseconds since 1970.
const DAY = 86400000, clocks = new Map();
const clockOf = (zone) => {
  if (!clocks.has(zone)) clocks.set(zone, new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }));
  return clocks.get(zone);
};
/** What a clock of the zone shows at a moment, as if it were UTC. */
export function wallClock(zone, t) {
  const p = Object.fromEntries(clockOf(zone).formatToParts(t).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
/** The moment at which the clock of a zone shows `wall`. */
export function momentOf(zone, wall) {
  let t = wall - (wallClock(zone, wall) - wall);
  t = wall - (wallClock(zone, t) - t); // once more, for the days the clocks change
  return t;
}
const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** The hours of an exchange on a day of its own calendar ("2026-12-24"), as pairs of "09:30"; none when it is closed. */
export function hoursOf(x, date) {
  const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  if (x.days[weekday] !== '1' || x.shut.includes(date)) return [];
  const [open, close] = x.short[date] || [x.open, x.close];
  if (!x.pause || minutes(x.pause[0]) >= minutes(close)) return [[open, close]];
  return minutes(x.pause[1]) >= minutes(close) ? [[open, x.pause[0]]] : [[open, x.pause[0]], [x.pause[1], close]];
}

/** Whether an exchange is 'open', at its 'pause' or 'closed' at a moment, and when that changes: { state, next }. `next` is null when it stays closed for two weeks. */
export function stateOf(x, t) {
  const today = Math.floor(wallClock(x.clock, t) / DAY) * DAY;
  let state = 'closed';
  for (let d = -1; d < 15; d++) {
    const day = today + d * DAY, hours = hoursOf(x, new Date(day).toISOString().slice(0, 10));
    for (let i = 0; i < hours.length; i++) {
      const [from, to] = hours[i].map((v) => momentOf(x.clock, day + minutes(v) * 60000));
      if (t < from) return { state, next: from };
      if (t < to) return { state: 'open', next: to };
      state = i < hours.length - 1 ? 'pause' : 'closed';
    }
  }
  return { state: 'closed', next: null };
}
