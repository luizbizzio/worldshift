// The height of the tide at any place and hour, from the main waves it is made of (NASA's GOT5.5 model). Each wave has a height and a
// delay at each place, and runs with the Moon or the Sun; their angles and the slow swing of the Moon's orbit are those of
// Schureman's Manual of Harmonic Analysis.
const RAD = Math.PI / 180, DAY = 86400000, J2000 = Date.UTC(2000, 0, 1, 12);

/** The angle (radians) and the strength of each wave at a moment. */
export function waves(time) {
  const d = (time - J2000) / DAY, T = (((time % DAY) + DAY) % DAY) / 3600000 * 15;
  const s = 218.3165 + 13.17639648 * d, h = 280.4661 + 0.98564736 * d, p = 83.3535 + 0.11140353 * d, N = (125.0445 - 0.05295377 * d) * RAD;
  const c = Math.cos(N), n = Math.sin(N);
  return {
    m2: [(2 * T - 2 * s + 2 * h - 2.1 * n) * RAD, 1 - 0.037 * c],
    s2: [2 * T * RAD, 1],
    n2: [(2 * T - 3 * s + 2 * h + p - 2.1 * n) * RAD, 1 - 0.037 * c],
    k2: [(2 * T + 2 * h - 17.7 * n) * RAD, 1.024 + 0.286 * c],
    k1: [(T + h + 90 - 8.9 * n) * RAD, 1.006 + 0.115 * c],
    o1: [(T - 2 * s + h + 270 + 10.8 * n) * RAD, 1.009 + 0.187 * c],
    p1: [(T - h + 270) * RAD, 1],
  };
}

/** The Caspian Sea: closed, with a tide of a few centimetres that the model leaves out. No colour of the seas near it may reach it. */
export const closed = (lon, lat) => lon > 45.5 && lon < 56 && lat > 36 && lat < 48;

export class Tide {
  /** `d` is the file tides.json; `unpack` turns its text into signed bytes. */
  constructor(d, unpack) {
    Object.assign(this, { w: d.w, h: d.h, lat0: d.lat0, lon0: d.lon0, step: d.step });
    this.parts = Object.entries(d.waves).map(([name, { unit, grid }]) => {
      const raw = unpack(grid), out = new Float32Array(raw.length);
      for (let i = 0; i < raw.length; i++) out[i] = raw[i] === -128 ? NaN : Math.sign(raw[i]) * raw[i] * raw[i] * unit;
      return [name, out];
    });
    this.now = new Float32Array(this.w * this.h);
    this.sea = this.parts[0][1].slice(0, this.w * this.h).map((v) => (v === v ? 1 : 0)); // the squares the model knows // NaN alone is not itself
    this.spread(3);
    this.time = NaN;
  }
  /** Carries the waves a few squares into the land, so that the colours reach every coast. */
  spread(times) {
    const { w, h } = this, n = w * h;
    for (const [, z] of this.parts) for (let t = 0; t < times; t++) {
      const old = z.slice();
      for (let i = 0; i < n; i++) {
        if (old[i] === old[i]) continue; // NaN alone is not itself
        const x = i % w, y = (i - x) / w;
        if (closed(this.lon0 + x * this.step, this.lat0 - y * this.step)) continue;
        let a = 0, b = 0, m = 0;
        for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
          const k = (y + q) * w + ((x + p + w) % w);
          if (y + q < 0 || y + q >= h || old[k] !== old[k]) continue;
          a += old[k]; b += old[n + k]; m++;
        }
        if (m) { z[i] = a / m; z[n + i] = b / m; }
      }
    }
  }
  /** Works out the height of every square at a moment. */
  set(time) {
    if (time === this.time) return;
    this.time = time;
    const n = this.w * this.h, W = waves(time);
    this.now.fill(0);
    for (const [name, z] of this.parts) {
      // the real part of (a + ib) e^(i angle)
      const [angle, f] = W[name], c = f * Math.cos(angle), s = f * Math.sin(angle);
      for (let i = 0; i < n; i++) this.now[i] += z[i] * c - z[n + i] * s;
    }
  }
  /** The height in metres over the mean level of the sea, or NaN far inland. */
  read(lon, lat) {
    const { w, h, now } = this, fx = ((((lon - this.lon0) % 360) + 360) % 360) / this.step, fy = Math.max(0, Math.min(h - 1.001, (this.lat0 - lat) / this.step));
    const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    let v = 0, sum = 0;
    for (let c = 0; c < 4; c++) {
      const x = now[(j + (c >> 1)) * w + ((i + (c & 1)) % w)];
      if (x !== x) continue; // true for NaN alone: land
      const q = (c & 1 ? tx : 1 - tx) * (c >> 1 ? ty : 1 - ty);
      v += x * q; sum += q;
    }
    return sum > 0.2 ? v / sum : NaN;
  }
  /** The height at a place and moment, or NaN where the model has no sea around it. */
  at(lon, lat, time) {
    const i = Math.floor((((lon - this.lon0) % 360 + 360) % 360) / this.step), j = Math.max(0, Math.min(this.h - 2, Math.floor((this.lat0 - lat) / this.step)));
    if (![0, 1, 2, 3].some((c) => this.sea[(j + (c >> 1)) * this.w + ((i + (c & 1)) % this.w)])) return NaN;
    this.set(time);
    return this.read(lon, lat);
  }
}
