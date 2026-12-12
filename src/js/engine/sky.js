// What part of the Earth sees a place in the sky. Declinations and latitudes in degrees.
const RAD = Math.PI / 180;
const norm = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

/** The lowest and highest declination of a figure made of lines of [right ascension, declination]. */
export function declinations(lines) {
  const d = lines.flat().map((p) => p[1]);
  return [Math.min(...d), Math.max(...d)];
}

/** Latitudes [south, north] that see all of it, and any of it, at some time (it clears the horizon). */
export const seesAll = ([lo, hi]) => [Math.max(-90, hi - 90), Math.min(90, lo + 90)];
export const seesSome = ([lo, hi]) => [Math.max(-90, lo - 90), Math.min(90, hi + 90)];
/** Does it stay above the horizon all day at this latitude? */
export const neverSets = ([lo, hi], lat) => (lat > 0 ? lo > 90 - lat : hi < -90 - lat);
/** Greatest height over the horizon of a declination at a latitude. */
export const highest = (dec, lat) => 90 - Math.abs(lat - dec);

/** The point of the Earth right under a place in the sky at a moment. */
export function under(ra, dec, date) {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545;
  return { lon: norm(ra - (18.697374558 + 24.06570982441908 * n) * 15), lat: dec };
}

/** Day of the year (0 to 365) on which it stands highest at nine in the evening, local solar time. */
export function eveningDay(ra) {
  // at 21 h the sky overhead is nine hours east of the sun, whose place is 0 around 20 March (day 79)
  const sun = (((ra - 135) % 360) + 360) % 360;
  return Math.round(79 + (sun / 360) * 365.25) % 365;
}

/** Outline [lon, lat] of the area within `radius` degrees of a point. Longitudes run on past ±180. */
export function circle({ lon, lat }, radius) {
  const lat0 = lat * RAD, r = radius * RAD;
  const pts = [];
  let last = null;
  for (let b = 0; b <= 360; b += 2) {
    const t = b * RAD;
    const p = Math.asin(Math.sin(lat0) * Math.cos(r) + Math.cos(lat0) * Math.sin(r) * Math.cos(t));
    let l = lon + Math.atan2(Math.sin(t) * Math.sin(r) * Math.cos(lat0), Math.cos(r) - Math.sin(lat0) * Math.sin(p)) / RAD;
    if (last !== null) { while (l - last > 180) l -= 360; while (l - last < -180) l += 360; }
    last = l;
    pts.push([l, p / RAD]);
  }
  if (Math.abs(last - pts[0][0]) > 180) { const pole = lat0 > 0 ? 90 : -90; pts.push([last, pole], [pts[0][0], pole]); }
  return pts;
}

/** Angle in degrees between two points { lon, lat }. */
export function apart(a, b) {
  return Math.acos(Math.max(-1, Math.min(1, Math.sin(a.lat * RAD) * Math.sin(b.lat * RAD) + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((a.lon - b.lon) * RAD)))) / RAD;
}
