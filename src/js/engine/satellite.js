// Where a satellite is, from the mean orbital elements published for it (OMM, as CelesTrak gives
// them): a Keplerian orbit whose plane and perigee turn as the flattening of the Earth makes them.
// Much simpler than the SGP4 model the elements were fitted with, so it is good to some tens of
// kilometres within a few days of their date: enough for a dot on a map of the world.
const RAD = Math.PI / 180, TWO = 2 * Math.PI;
const MU = 398600.4418, RE = 6378.137, J2 = 1.08262668e-3; // km³/s², km

/** The numbers needed to place one satellite, worked out once; null for a broken record. */
export function orbitOf(r) {
  const n = (Number(r.MEAN_MOTION) * TWO) / 86400, e = Number(r.ECCENTRICITY), i = Number(r.INCLINATION) * RAD;
  const epoch = Date.parse(`${r.EPOCH}Z`);
  if (!(n > 0) || !(e >= 0 && e < 1) || !Number.isFinite(epoch)) return null;
  const a = Math.cbrt(MU / (n * n)), p = a * (1 - e * e), k = n * J2 * (RE / p) ** 2, c = Math.cos(i);
  return {
    name: r.OBJECT_NAME, id: r.NORAD_CAT_ID, epoch, n, e, i, a,
    raan: Number(r.RA_OF_ASC_NODE) * RAD, argp: Number(r.ARG_OF_PERICENTER) * RAD, m: Number(r.MEAN_ANOMALY) * RAD,
    // the published rate of change of the mean motion is already half of it, in revolutions
    drag: (Number(r.MEAN_MOTION_DOT || 0) * TWO) / 86400 ** 2,
    dRaan: -1.5 * k * c, dArgp: 0.75 * k * (5 * c * c - 1),
  };
}

/** Position [x, y, z] in km at a time (ms), in axes that turn with the Earth. */
export function positionOf(o, time) {
  const t = (time - o.epoch) / 1000;
  const M = (o.m + o.n * t + o.drag * t * t) % TWO;
  let E = M;
  for (let k = 0; k < 8; k++) E -= (E - o.e * Math.sin(E) - M) / (1 - o.e * Math.cos(E));
  const a = o.a * (1 - (4 * o.drag * t) / (3 * o.n)); // a falling orbit shrinks as it speeds up
  const x = a * (Math.cos(E) - o.e), y = a * Math.sqrt(1 - o.e * o.e) * Math.sin(E);
  const w = o.argp + o.dArgp * t, node = o.raan + o.dRaan * t - gmst(time);
  const u = x * Math.cos(w) - y * Math.sin(w), v = x * Math.sin(w) + y * Math.cos(w);
  const cn = Math.cos(node), sn = Math.sin(node), ci = Math.cos(o.i), si = Math.sin(o.i);
  return [u * cn - v * ci * sn, u * sn + v * ci * cn, v * si];
}

/** How far the Earth has turned under the stars (Greenwich mean sidereal time), in radians. */
export function gmst(time) {
  const n = time / 86400000 + 2440587.5 - 2451545;
  return ((((18.697374558 + 24.06570982441908 * n) % 24) + 24) % 24) * 15 * RAD;
}

/** Minutes one revolution takes. */
export const minutes = (o) => TWO / o.n / 60;
