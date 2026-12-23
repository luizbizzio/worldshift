// Arrows between places of the world, wider where they stand for more, with dots that run along them: people who moved
// (migration.js), the subsidiaries of a company (giants.js).
const RAD = Math.PI / 180;
export const POINTS = 40;

/** The great circle between two places as [lon, lat, …]. */
export function arc(a, b) {
  const v = ([lon, lat]) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
  const p = v(a), q = v(b), w = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))) || 1e-6, out = [];
  for (let i = 0; i <= POINTS; i++) {
    const t = i / POINTS, s = Math.sin((1 - t) * w) / Math.sin(w), u = Math.sin(t * w) / Math.sin(w), x = p[0] * s + q[0] * u, y = p[1] * s + q[1] * u, z = p[2] * s + q[2] * u;
    out.push(Math.atan2(y, x) / RAD, Math.atan2(z, Math.hypot(x, y)) / RAD);
  }
  return out;
}

/**
 * The way from one place to another in pixels, as one or two lists of [x, y, …]: a bow on the flat map, over its edge where that is much
 * shorter, and the great circle on the globe. Those that go and those that come bend to different sides.
 */
export function bow(lens, l) {
  if (lens.globe) {
    const runs = [];
    let on = null;
    for (let i = 0; i < l.path.length; i += 2) { if (!lens.spot(l.path[i], l.path[i + 1])) { on = null; continue; } if (!on) runs.push(on = []); on.push(lens.x, lens.y); }
    return runs.filter((r) => r.length > 6);
  }
  const world = lens.W * lens.k;
  lens.spot(...l.from); const x0 = lens.x, y0 = lens.y;
  lens.spot(...l.to); let x1 = lens.x; const y1 = lens.y;
  const other = x1 + (x1 > x0 ? -world : world), over = Math.abs(other - x0) < Math.abs(x1 - x0) * 0.78;
  if (over) x1 = other;
  const dx = x1 - x0, dy = y1 - y0, cx = (x0 + x1) / 2 + dy * 0.2, cy = (y0 + y1) / 2 - dx * 0.2, out = [];
  for (let i = 0; i <= POINTS; i++) { const t = i / POINTS, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t; out.push(x0 * a + cx * b + x1 * c, y0 * a + cy * b + y1 * c); }
  return over ? [out, out.map((v, i) => (i % 2 ? v : v + (x1 > x0 ? -world : world)))] : [out];
}
/** An arrow along `p`, thin where it starts and `w` wide where it ends, as a closed path. */
export function arrow(ctx, p, w, head) {
  const n = p.length / 2, left = [], right = [];
  let far = 0;
  for (let i = 1; i < n; i++) far += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
  const point = head ? Math.min(far * 0.4, w * 0.9 + 5 * head) : 0;
  let gone = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = p[b * 2] - p[a * 2], dy = p[b * 2 + 1] - p[a * 2 + 1], d = Math.hypot(dx, dy) || 1;
    if (i) gone += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
    if (far - gone <= point && head) {
      const tip = [p[n * 2 - 2], p[n * 2 - 1]], wide = w / 2 + 3 * head;
      left.push([p[i * 2] - (dy / d) * wide, p[i * 2 + 1] + (dx / d) * wide], tip);
      right.push([p[i * 2] + (dy / d) * wide, p[i * 2 + 1] - (dx / d) * wide]);
      break;
    }
    const half = (w / 2) * (0.3 + (0.7 * gone) / (far || 1));
    left.push([p[i * 2] - (dy / d) * half, p[i * 2 + 1] + (dx / d) * half]);
    right.push([p[i * 2] + (dy / d) * half, p[i * 2 + 1] - (dx / d) * half]);
  }
  ctx.beginPath();
  [...left, ...right.reverse()].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

/**
 * Draws `lines` ({ from, to, path: arc(from, to), colour }), the widest first; `w(line)` is the width of each and `wide` the most it can be.
 * `clock` (seconds) moves the dots. On screen a line keeps where it was drawn (seen, wide) for the pointer. Returns them in the order drawn.
 */
export function flows(ctx, lens, size, lines, w, wide, clock) {
  const live = size === 1, head = size * Math.max(0.5, Math.min(1, lens.w / size / 760)), drawn = [...lines].sort((a, b) => w(b) - w(a));
  ctx.lineJoin = 'round';
  for (const l of drawn) {
    const v = Math.max(1.2 * size, w(l)), runs = bow(lens, l);
    if (live) { l.seen = runs; l.wide = v; }
    l.runs = runs;
    runs.forEach((p, i) => {
      arrow(ctx, p, v, !lens.globe || (i === runs.length - 1 && lens.spot(...l.to)) ? head : 0);
      ctx.fillStyle = l.colour; ctx.globalAlpha = 0.66; ctx.fill();
      ctx.globalAlpha = 0.8; ctx.strokeStyle = 'rgba(8, 14, 22, .75)'; ctx.lineWidth = 0.8 * size; ctx.stroke();
    });
  }
  // dots, more of them along the wider ones
  ctx.globalAlpha = 0.95;
  ctx.fillStyle = '#fff';
  drawn.forEach((l, n) => {
    const v = w(l), many = Math.max(1, Math.round((v / wide) * 6));
    if (v < 1.5 * size) return;
    for (const p of l.runs) for (let i = 0; i < many; i++) {
      const t = ((clock * 0.13 + i / many + n * 0.37) % 1) * (p.length / 2 - 1) * 0.94, j = Math.floor(t) * 2, f = t % 1;
      ctx.beginPath(); ctx.arc(p[j] + (p[j + 2] - p[j]) * f, p[j + 1] + (p[j + 3] - p[j + 1]) * f, Math.max(1.1 * size, Math.min(2.6 * size, v * 0.16)), 0, 7); ctx.fill();
    }
  });
  ctx.globalAlpha = 1;
  return drawn;
}

/** The arrow nearest to a point of the canvas, within 9 pixels, or null. */
export function lineAt(lines, x, y) {
  let best = null, near = 9;
  for (const l of lines) for (const p of l.seen || []) for (let i = 0; i < p.length; i += 2) { const d = Math.hypot(p[i] - x, p[i + 1] - y) - l.wide / 2; if (d < near) { near = d; best = l; } }
  return best;
}
