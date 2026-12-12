// Geometry for the country summaries of the maps. A country is a list of rings [[x, y], ...] in
// the coordinates of the map; holes work through the even-odd rule.

export function bounds(ring) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of ring) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
  return [a, b, c, d];
}

/** Is the point inside the rings? */
export function inside(x, y, rings) {
  let odd = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x1, y1] = ring[i], [x2, y2] = ring[j];
      if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) odd = !odd;
    }
  }
  return odd;
}

/** Distance from a point to the nearest outline, in map units. */
export function distanceTo(x, y, rings) {
  let best = Infinity;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x1, y1] = ring[j], dx = ring[i][0] - x1, dy = ring[i][1] - y1;
      const t = dx || dy ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy))) : 0;
      const d = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

/**
 * The points {x, y} inside a country or within `km` of its outline. `kmPerUnit(y)` is the length
 * of a map unit at that height; `world` the width of the map, so points across its edge count.
 */
export function within(points, rings, km, kmPerUnit, world) {
  const boxes = rings.map(bounds);
  return points.filter((p) => {
    const reach = km / kmPerUnit(p.y);
    return [0, -world, world].some((dx) => {
      const x = p.x + dx;
      const close = rings.filter((_, i) => x >= boxes[i][0] - reach && x <= boxes[i][2] + reach && p.y >= boxes[i][1] - reach && p.y <= boxes[i][3] + reach);
      return close.length > 0 && (inside(x, p.y, close) || (reach > 0 && distanceTo(x, p.y, close) <= reach));
    });
  });
}

/** The pixels [x, y] of a `w` × `h` grid laid over a map of `W` × `H` units whose centres are inside the rings. */
export function pixelsInside(rings, W, H, w, h) {
  const out = [];
  const sx = w / W, sy = h / H;
  const scaled = rings.map((r) => r.map(([x, y]) => [x * sx, y * sy]));
  const [, top, , bottom] = bounds(scaled.flat());
  for (let row = Math.max(0, Math.floor(top)); row <= Math.min(h - 1, Math.ceil(bottom)); row++) {
    const y = row + 0.5, cuts = [];
    for (const ring of scaled) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [x1, y1] = ring[i], [x2, y2] = ring[j];
        if ((y1 > y) !== (y2 > y)) cuts.push(((x2 - x1) * (y - y1)) / (y2 - y1) + x1);
      }
    }
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      for (let col = Math.max(0, Math.ceil(cuts[k] - 0.5)); col <= Math.min(w - 1, Math.floor(cuts[k + 1] - 0.5)); col++) out.push([col, row]);
    }
  }
  return out;
}

/**
 * Statistics of a gridded value over an area. `cells` are { v, a }: a value (null where there is
 * none) and the true area of the cell.
 */
export function areaStats(cells) {
  let total = 0, known = 0, sum = 0, min = Infinity, max = -Infinity;
  for (const { v, a } of cells) {
    total += a;
    if (v === null) continue;
    known += a;
    sum += v * a;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return {
    n: cells.length,
    covered: total ? known / total : 0,
    mean: known ? sum / known : null,
    min: known ? min : null,
    max: known ? max : null,
    /** Share of the whole area whose value passes the test. */
    share: (test) => (total ? cells.reduce((s, c) => s + (c.v !== null && test(c.v) ? c.a : 0), 0) / total : 0),
  };
}
