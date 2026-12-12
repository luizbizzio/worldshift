// Where the sun is: low-precision formulas of the Astronomical Almanac (good to about 0.01°).
const RAD = Math.PI / 180;
const norm = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

/** The point where the sun is straight overhead at a moment: { lat, lon } in degrees. */
export function subsolar(date) {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545;
  const L = 280.46 + 0.9856474 * n, g = (357.528 + 0.9856003 * n) * RAD;
  const lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const eps = (23.439 - 4e-7 * n) * RAD;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / RAD;
  const gmst = (18.697374558 + 24.06570982441908 * n) * 15;
  return { lat: Math.asin(Math.sin(eps) * Math.sin(lam)) / RAD, lon: norm(ra - gmst) };
}

/** Height of the sun above the horizon, in degrees. */
export function sunAltitude(sun, lon, lat) {
  const a = lat * RAD, b = sun.lat * RAD;
  return Math.asin(Math.max(-1, Math.min(1, Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos((lon - sun.lon) * RAD)))) / RAD;
}

/** Sunrise and sunset count from the sun's upper edge, with refraction. */
export const HORIZON = -0.833;

/** Hours of daylight at a latitude on a day with this solar declination. */
export function dayLength(lat, decl) {
  const a = lat * RAD, d = decl * RAD;
  const c = (Math.sin(HORIZON * RAD) - Math.sin(a) * Math.sin(d)) / (Math.cos(a) * Math.cos(d));
  return c <= -1 ? 24 : c >= 1 ? 0 : (2 * Math.acos(c)) / RAD / 15;
}

/** Outline [lon, lat] of the area where the sun is below `alt` degrees (alt ≤ 0). Longitudes run on past ±180. */
export function darkRing(sun, alt) {
  // starting near the middle of the map, so that copies one world to each side always cover it
  const lat0 = -sun.lat * RAD, lon0 = norm(sun.lon + 180), r = (90 + alt) * RAD;
  const pts = [];
  let last = null;
  for (let b = 0; b <= 360; b += 2) {
    const t = b * RAD;
    const lat = Math.asin(Math.sin(lat0) * Math.cos(r) + Math.cos(lat0) * Math.sin(r) * Math.cos(t));
    let lon = lon0 + Math.atan2(Math.sin(t) * Math.sin(r) * Math.cos(lat0), Math.cos(r) - Math.sin(lat0) * Math.sin(lat)) / RAD;
    if (last !== null) { while (lon - last > 180) lon -= 360; while (lon - last < -180) lon += 360; }
    last = lon;
    pts.push([lon, lat / RAD]);
  }
  // an area around a pole reaches along the whole map: close it over that pole
  if (Math.abs(last - pts[0][0]) > 180) { const pole = lat0 > 0 ? 90 : -90; pts.push([last, pole], [pts[0][0], pole]); }
  return pts;
}
