// The shadow of the Moon on the Earth, from the Besselian elements NASA publishes for each eclipse (Explanatory
// Supplement to the Astronomical Almanac, chapter 11). An eclipse is { t0, dT, x, y, d, l1, l2, mu, f1, f2 }, the letters
// being the polynomials of the elements in hours from t0 (Terrestrial Time).
const RAD = Math.PI / 180;
const E2 = 0.00669438; // the flattening of the Earth
const at = (c, t) => c.reduceRight((s, k) => s * t + k, 0);

/** The elements at an hour of the day in Universal Time. */
export function elements(e, ut) {
  const t = ut + e.dT / 3600 - e.t0;
  const d = at(e.d, t) * RAD;
  return { x: at(e.x, t), y: at(e.y, t), sd: Math.sin(d), cd: Math.cos(d), l1: at(e.l1, t), l2: at(e.l2, t), mu: at(e.mu, t) - 0.00417807 * e.dT, f1: e.f1, f2: e.f2 };
}

/**
 * The eclipse as seen from a place at sea level: { cover: the share of the Sun's width covered (over 1: total), up: the sine of the Sun's height,
 * sun, moon: their radii, u, v: how far the Moon's middle is from the Sun's (east, north), all in the same measure }.
 */
export function seen(b, lon, lat) {
  const p = lat * RAD, H = (b.mu + lon) * RAD;
  const C = 1 / Math.sqrt(1 - E2 * Math.sin(p) ** 2), sp = (1 - E2) * C * Math.sin(p), cp = C * Math.cos(p), ch = Math.cos(H);
  const xi = cp * Math.sin(H), eta = sp * b.cd - cp * ch * b.sd, zeta = sp * b.sd + cp * ch * b.cd;
  const L1 = b.l1 - zeta * b.f1, L2 = b.l2 - zeta * b.f2, u = b.x - xi, v = b.y - eta, m = Math.hypot(u, v);
  return { cover: (L1 - m) / (L1 + L2), up: zeta, sun: (L1 + L2) / 2, moon: (L1 - L2) / 2, u, v, m, L1, L2 };
}

/** The share of the Sun's disc that is covered, from the radii of the discs and how far apart they are. */
export function covered({ sun, moon, m }) {
  if (m >= sun + moon) return 0;
  if (m <= Math.abs(moon - sun)) return moon >= sun ? 1 : (moon / sun) ** 2;
  const a = Math.acos((m * m + sun * sun - moon * moon) / (2 * m * sun)), b = Math.acos((m * m + moon * moon - sun * sun) / (2 * m * moon));
  return (sun * sun * (a - Math.sin(2 * a) / 2) + moon * moon * (b - Math.sin(2 * b) / 2)) / (Math.PI * sun * sun);
}

/** The outline on the ground of the dark core of the shadow (or of the ring) as [lon, lat, …]; empty while it misses the Earth. */
export function core(b, n = 48) {
  const out = [], r1 = Math.sqrt(1 - E2 * b.cd ** 2), s1 = b.sd / r1, c1 = (Math.sqrt(1 - E2) * b.cd) / r1;
  for (let i = 0; i <= n; i++) {
    const q = (i / n) * 2 * Math.PI;
    let zeta = 0.7, xi = 0, eta = 0, on = true;
    for (let k = 0; k < 5 && on; k++) {
      const L = Math.abs(b.l2 - zeta * b.f2);
      xi = b.x - L * Math.sin(q); eta = (b.y - L * Math.cos(q)) / r1;
      const z2 = 1 - xi * xi - eta * eta;
      on = z2 > 0;
      zeta = Math.sqrt(Math.max(0, z2));
    }
    if (!on) continue;
    const phi = Math.asin(Math.max(-1, Math.min(1, eta * c1 + zeta * s1)));
    const H = Math.atan2(xi, zeta * c1 - eta * s1) / RAD;
    out.push((((H - b.mu + 180) % 360) + 360) % 360 - 180, Math.atan(1.00336409 * Math.tan(phi)) / RAD);
  }
  return out;
}

/** The hours (Universal Time) between which the shadow touches the Earth anywhere. */
export function span(e) {
  const touches = (ut) => { const b = elements(e, ut); return Math.hypot(b.x, b.y) < 1 + b.l1; };
  const mid = e.t0 - e.dT / 3600;
  let a = mid, z = mid;
  while (a > mid - 5 && touches(a)) a -= 1 / 60;
  while (z < mid + 5 && touches(z)) z += 1 / 60;
  return [a, z];
}

/** The eclipse from one place: { start, max, end (hours UT, only with the Sun up), cover, part, kind }, or null where it is not seen. */
export function local(e, lon, lat) {
  const [a, z] = span(e);
  let start = null, end = null, best = null, dark = 0;
  for (let ut = a; ut <= z; ut += 1 / 120) {
    const s = seen(elements(e, ut), lon, lat);
    if (s.up < 0 || s.cover <= 0) continue;
    start ??= ut;
    end = ut;
    if (s.m < Math.abs(s.L2)) dark += 30;
    if (!best || s.cover > best.cover) best = { ut, cover: s.cover, part: covered(s), kind: s.m < Math.abs(s.L2) ? (s.L2 < 0 ? 'total' : 'ring') : 'part' };
  }
  return best && { start, max: best.ut, end, cover: best.cover, part: best.part, kind: best.kind, dark };
}
