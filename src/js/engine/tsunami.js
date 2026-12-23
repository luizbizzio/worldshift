// How long a wave as long as a tsunami takes to cross the sea. Such a wave feels the bottom everywhere, and runs at the
// square root of gravity times the depth: 700 km/h over 4,000 m of water, 36 km/h over 10 m. The way it takes is the quickest one,
// found square by square over a grid of depths (Dijkstra's method).
const G = 9.81, R = 6371008.8, RAD = Math.PI / 180;

/** `root` holds the square root of the depth of each square (0 on land) times 1/unit, from the north-west corner. */
export class Sea {
  constructor({ w, h, step, unit }, root) { Object.assign(this, { w, h, step, unit, root }); }
  square(lon, lat) {
    const i = Math.floor(((((lon + 180) % 360) + 360) % 360) / this.step), j = Math.max(0, Math.min(this.h - 1, Math.floor((90 - lat) / this.step)));
    return j * this.w + Math.min(this.w - 1, i);
  }
  /** The nearest square of sea within `reach` squares, or −1. */
  near(lon, lat, reach = 4) {
    const n = this.square(lon, lat), i = n % this.w, j = (n / this.w) | 0;
    let best = -1, bd = Infinity;
    const far = Math.ceil(reach);
    for (let b = -far; b <= far; b++) for (let a = -far; a <= far; a++) {
      const y = j + b;
      if (y < 0 || y >= this.h) continue;
      const k = y * this.w + ((i + a + this.w) % this.w), d = Math.hypot(a * Math.cos(lat * RAD), b);
      if (this.root[k] && d < bd && d <= reach) { bd = d; best = k; }
    }
    return best;
  }
  /** Hours the wave takes to each square (Infinity where it never comes). */
  spread(lon, lat) {
    const { w, h, step, unit, root } = this, hours = new Float32Array(w * h).fill(Infinity), from = this.near(lon, lat);
    if (from < 0) return null;
    const NEXT = [];
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (a || b) { if (Math.abs(a) < 2 && Math.abs(b) < 2) NEXT.push([a, b]); else if (Math.abs(a * b) === 2) NEXT.push([a, b]); }
    // how far each neighbour is, row by row, in metres
    const far = Array.from({ length: h }, (_, j) => { const c = Math.cos((90 - (j + 0.5) * step) * RAD); return NEXT.map(([a, b]) => Math.hypot(a * step * RAD * R * c, b * step * RAD * R)); });
    const slow = Float32Array.from(root, (v) => (v ? 1 / (Math.sqrt(G) * v * unit) / 3600 : 0)); // hours to a metre
    // buckets of a minute: quicker than a sorted heap for so many squares
    const T = 1 / 60, buckets = [[from]];
    hours[from] = 0;
    for (let k = 0; k < buckets.length && k < 60 * 60; k++) {
      const list = buckets[k];
      if (!list) continue;
      for (let q = 0; q < list.length; q++) {
        const n = list[q], t = hours[n];
        if (Math.floor(t / T) < k) continue; // reached sooner another way
        const i = n % w, j = (n / w) | 0, d = far[j];
        for (let e = 0; e < NEXT.length; e++) {
          const y = j + NEXT[e][1];
          if (y < 0 || y >= h) continue;
          const o = y * w + ((i + NEXT[e][0] + w) % w);
          if (!slow[o]) continue;
          // a long step may not jump over a neck of land
          if ((NEXT[e][0] === 2 || NEXT[e][0] === -2 || NEXT[e][1] === 2 || NEXT[e][1] === -2) && !slow[(j + Math.trunc(NEXT[e][1] / 2)) * w + ((i + Math.trunc(NEXT[e][0] / 2) + w) % w)]) continue;
          const u = t + (d[e] * (slow[n] + slow[o])) / 2;
          if (u < hours[o] - 1e-6) { hours[o] = u; (buckets[Math.floor(u / T)] ||= []).push(o); }
        }
      }
      buckets[k] = null;
    }
    return hours;
  }
  /** The hours at a place, smooth between squares. */
  at(hours, lon, lat) {
    const fx = (((lon + 180) % 360) + 360) % 360 / this.step - 0.5, fy = (90 - lat) / this.step - 0.5, i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    let s = 0, sum = 0;
    for (let c = 0; c < 4; c++) {
      const y = j + (c >> 1);
      if (y < 0 || y >= this.h) continue;
      const v = hours[y * this.w + ((i + (c & 1) + this.w) % this.w)];
      if (v === Infinity) continue;
      const q = (c & 1 ? tx : 1 - tx) * (c >> 1 ? ty : 1 - ty);
      s += v * q; sum += q;
    }
    return sum > 0.05 ? s / sum : Infinity;
  }
}
