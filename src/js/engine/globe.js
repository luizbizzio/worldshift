// Drawing a longitude/latitude picture on a canvas as a flat map (Equal Earth) or as a globe
// (orthographic), and turning points on the sphere.
const RAD = Math.PI / 180;

/** Point [lon, lat] turned by a quaternion [w, x, y, z]. */
export function turned([w, a, b, c], [lon, lat]) {
  const k = Math.cos(lat * RAD), x = k * Math.cos(lon * RAD), y = k * Math.sin(lon * RAD), z = Math.sin(lat * RAD);
  // v + 2w(q × v) + 2(q × (q × v))
  const tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  const X = x + w * tx + b * tz - c * ty, Y = y + w * ty + c * tx - a * tz, Z = z + w * tz + a * ty - b * tx;
  return [Math.atan2(Y, X) / RAD, Math.asin(Math.max(-1, Math.min(1, Z))) / RAD];
}

const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, M = Math.sqrt(3) / 2, XMAX = 2.7066297319215575, YMAX = 1.3173627591574;
const poly = (t) => { const t2 = t * t, t6 = t2 * t2 * t2; return [t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)), A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)]; };

/** Copies the picture: which of its pixels each pixel of the canvas shows is worked out once.
 *  With `other` and a share `f`, the two pictures are mixed (a picture turning into the next). */
function filler(w, h, lonLat) {
  let map = null;
  return (out, picture, tw, th, empty, other = null, f = 0) => {
    if (!map) {
      map = new Int32Array(w * h).fill(-1);
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          const p = lonLat(i + 0.5, j + 0.5);
          if (p) map[j * w + i] = Math.min(th - 1, Math.floor(((90 - p[1]) / 180) * th)) * tw + Math.min(tw - 1, Math.floor((((p[0] + 540) % 360) / 360) * tw));
        }
      }
    }
    if (!other || f <= 0) {
      for (let k = 0; k < map.length; k++) out[k] = map[k] < 0 ? empty : picture[map[k]];
      return;
    }
    const b2 = Math.round(f * 256), b1 = 256 - b2;
    for (let k = 0; k < map.length; k++) {
      const i = map[k];
      if (i < 0) { out[k] = empty; continue; }
      const p = picture[i], q = other[i];
      out[k] = 0xff000000 | ((((p >>> 16) & 255) * b1 + ((q >>> 16) & 255) * b2) >> 8) << 16
        | ((((p >>> 8) & 255) * b1 + ((q >>> 8) & 255) * b2) >> 8) << 8 | (((p & 255) * b1 + (q & 255) * b2) >> 8);
    }
  };
}

export function flatMap(w, h) {
  const s = Math.min((w * 0.98) / (2 * XMAX), (h * 0.96) / (2 * YMAX));
  const project = ([lon, lat]) => {
    const t = Math.asin(M * Math.sin(lat * RAD)), [y, d] = poly(t);
    return [w / 2 + (s * lon * RAD * Math.cos(t)) / (M * d), h / 2 - s * y];
  };
  const row = new Map(); // the angle of each row
  const lonLat = (x, y) => {
    const Y = (h / 2 - y) / s;
    if (Math.abs(Y) > YMAX) return null;
    if (!row.has(y)) {
      let t = Y;
      for (let i = 0; i < 12; i++) { const [v, d] = poly(t); t -= (v - Y) / d; }
      row.set(y, [t, poly(t)[1]]);
    }
    const [t, d] = row.get(y);
    const lon = ((x - w / 2) / s) * M * d / Math.cos(t) / RAD;
    return Math.abs(lon) > 180 ? null : [lon, Math.asin(Math.max(-1, Math.min(1, Math.sin(t) / M))) / RAD];
  };
  return {
    scale: s,
    project,
    fill: filler(w, h, lonLat),
    frame(c) {
      c.beginPath();
      for (let lat = 90; lat >= -90; lat -= 3) c.lineTo(...project([180, lat]));
      for (let lat = -90; lat <= 90; lat += 3) c.lineTo(...project([-180, lat]));
      c.closePath();
      c.strokeStyle = 'rgba(160, 185, 215, .35)';
      c.lineWidth = 1;
      c.stroke();
    },
  };
}

/** The flat map of most web maps (Mercator), as far as 80° north and south: nearer to the poles it stretches without end. */
export function mercatorMap(w, h) {
  const EDGE = 80, yOf = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)), Y = yOf(EDGE);
  const s = Math.min((w * 0.98) / (2 * Math.PI), (h * 0.98) / (2 * Y));
  const project = ([lon, lat]) => (Math.abs(lat) > EDGE ? null : [w / 2 + s * lon * RAD, h / 2 - s * yOf(lat)]);
  const lonLat = (x, y) => {
    const lon = (x - w / 2) / s / RAD, up = (h / 2 - y) / s;
    return Math.abs(lon) > 180 || Math.abs(up) > Y ? null : [lon, (2 * Math.atan(Math.exp(up)) - Math.PI / 2) / RAD];
  };
  return {
    scale: s,
    project,
    fill: filler(w, h, lonLat),
    frame(c) {
      c.strokeStyle = 'rgba(160, 185, 215, .35)';
      c.lineWidth = 1;
      c.strokeRect(w / 2 - s * Math.PI, h / 2 - s * Y, 2 * s * Math.PI, 2 * s * Y);
    },
  };
}

/** `turn`: the [lon, lat] in the middle of the globe. */
export function globeMap(w, h, [lon0, lat0]) {
  const R = h * 0.48, s0 = Math.sin(lat0 * RAD), c0 = Math.cos(lat0 * RAD);
  const lonLat = (x, y) => {
    const a = (x - w / 2) / R, b = (h / 2 - y) / R, r2 = a * a + b * b;
    if (r2 > 1) return null;
    const z = Math.sqrt(1 - r2);
    const lon = lon0 + Math.atan2(a, z * c0 - b * s0) / RAD;
    return [((((lon + 180) % 360) + 360) % 360) - 180, Math.asin(Math.max(-1, Math.min(1, z * s0 + b * c0))) / RAD];
  };
  return {
    project([lon, lat]) {
      const l = (lon - lon0) * RAD, p = lat * RAD;
      if (Math.sin(p) * s0 + Math.cos(p) * c0 * Math.cos(l) < 0) return null;
      return [w / 2 + R * Math.cos(p) * Math.sin(l), h / 2 - R * (Math.sin(p) * c0 - Math.cos(p) * s0 * Math.cos(l))];
    },
    fill: filler(w, h, lonLat),
    frame(c) {
      c.beginPath();
      c.arc(w / 2, h / 2, R, 0, 2 * Math.PI);
      c.strokeStyle = 'rgba(160, 185, 215, .45)';
      c.lineWidth = 1.2;
      c.stroke();
    },
  };
}
