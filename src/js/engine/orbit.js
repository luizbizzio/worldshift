// The path of the space station as seen from the ground. Positions are [x, y, z] in km, in axes
// that turn with the Earth (x through 0° east on the equator, z through the North Pole).
const RAD = Math.PI / 180;
const A = 6378.137, E2 = 0.00669437999; // WGS 84
export const EARTH = 6371;

/** Longitude and latitude in degrees, and height over the ellipsoid in km. */
export function geodetic([x, y, z]) {
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - E2)), n = A;
  for (let i = 0; i < 4; i++) { n = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2); lat = Math.atan2(z + E2 * n * Math.sin(lat), p); }
  return { lon: Math.atan2(y, x) / RAD, lat: lat / RAD, height: p / Math.cos(lat) - n };
}

/** Where a place on the ground is, and the direction straight up from it. */
export function place(lon, lat) {
  const a = lat * RAD, b = lon * RAD, n = A / Math.sqrt(1 - E2 * Math.sin(a) ** 2);
  const up = [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)];
  return { at: [n * up[0], n * up[1], n * (1 - E2) * up[2]], up };
}

/** Height over the horizon, in degrees, of a position seen from a place. */
export function elevation({ at, up }, pos) {
  const d = pos.map((v, i) => v - at[i]);
  const len = Math.hypot(...d);
  return Math.asin((d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / len) / RAD;
}

/** Does the sun, overhead at { lon, lat }, shine on a position? (a round Earth, without penumbra) */
export function sunlit(pos, sun) {
  const s = [Math.cos(sun.lat * RAD) * Math.cos(sun.lon * RAD), Math.cos(sun.lat * RAD) * Math.sin(sun.lon * RAD), Math.sin(sun.lat * RAD)];
  const along = pos[0] * s[0] + pos[1] * s[1] + pos[2] * s[2];
  return along > 0 || Math.hypot(...pos.map((v, i) => v - along * s[i])) > EARTH;
}

/** Position at a time, from rows [time, x, y, z] one minute apart (cubic between them); null outside. */
export function positionAt(rows, time) {
  const i = Math.floor((time - rows[0][0]) / 60000);
  if (i < 1 || i + 2 >= rows.length) return null;
  const t = (time - rows[i][0]) / (rows[i + 1][0] - rows[i][0]);
  return [1, 2, 3].map((k) => {
    const [a, b, c, d] = [rows[i - 1][k], rows[i][k], rows[i + 1][k], rows[i + 2][k]];
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  });
}

/** Passes over a place that rise at least `min` degrees: { start, end, top, time } (times in ms). */
export function passes(rows, spot, from, min = 10) {
  const out = [];
  let cur = null;
  for (let t = from; ; t += 20000) {
    const pos = positionAt(rows, t);
    if (!pos) break;
    const e = elevation(spot, pos);
    if (e >= min) {
      cur ||= { start: t, top: e, time: t };
      if (e > cur.top) { cur.top = e; cur.time = t; }
      cur.end = t;
    } else if (cur) { out.push(cur); cur = null; }
  }
  return out;
}
