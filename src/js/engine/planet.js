// The inside of the Earth and the air above it, as two published reference models.
// Inside: PREM, the Preliminary Reference Earth Model (Dziewonski and Anderson, 1981): densities
// are its polynomials; pressure and gravity are integrated from them here.
// Above: the U.S. Standard Atmosphere of 1976, up to 86 km.

export const RADIUS = 6371; // km

// [outer radius km, density in g/cm³ as coefficients of x = r / RADIUS]
const PREM = [
  [1221.5, [13.0885, 0, -8.8381]],
  [3480, [12.5815, -1.2638, -3.6426, -5.5281]],
  [5701, [7.9565, -6.4761, 5.5283, -3.0807]],
  [5771, [5.3197, -1.4836]],
  [5971, [11.2494, -8.0298]],
  [6151, [7.1089, -3.8045]],
  [6346.6, [2.691, 0.6924]],
  [6356, [2.9]],
  [6368, [2.6]],
  [6371, [1.02]],
];

/** Density in g/cm³ at a radius in km (at a boundary, that of the layer inside it). */
export function density(r) {
  const [, c] = PREM.find(([outer]) => r <= outer) || PREM[PREM.length - 1];
  const x = Math.min(r, RADIUS) / RADIUS;
  return c.reduce((sum, k, i) => sum + k * x ** i, 0);
}

const STEP = 0.5; // km
let table = null; // at every STEP of radius: [pressure GPa, gravity m/s²]
function integrate() {
  const n = Math.round(RADIUS / STEP), G = 6.6743e-11;
  const g = new Float64Array(n + 1), p = new Float64Array(n + 1);
  let mass = 0; // kg within the radius
  for (let i = 1; i <= n; i++) {
    const mid = (i - 0.5) * STEP;
    mass += (4 / 3) * Math.PI * ((i * STEP * 1000) ** 3 - ((i - 1) * STEP * 1000) ** 3) * density(mid) * 1000;
    g[i] = (G * mass) / (i * STEP * 1000) ** 2;
  }
  // pressure builds up from the surface inwards
  for (let i = n - 1; i >= 0; i--) p[i] = p[i + 1] + (density((i + 0.5) * STEP) * 1000 * ((g[i] + g[i + 1]) / 2) * STEP * 1000) / 1e9;
  table = { g, p, mass };
}

/** { depth, density (g/cm³), pressure (GPa), gravity (m/s²) } at a depth in km. */
export function inside(depth) {
  if (!table) integrate();
  const d = Math.max(0, Math.min(RADIUS, depth)), r = RADIUS - d;
  const i = Math.min(table.p.length - 2, Math.floor(r / STEP)), f = r / STEP - i;
  const mix = (a) => a[i] + (a[i + 1] - a[i]) * f;
  return { depth: d, density: density(r), pressure: mix(table.p), gravity: mix(table.g) };
}

/** The mass PREM adds up to, in kg. */
export function earthMass() { if (!table) integrate(); return table.mass; }

// U.S. Standard Atmosphere 1976: [base geopotential height km, temperature K, change K/km]
const AIR = [[0, 288.15, -6.5], [11, 216.65, 0], [20, 216.65, 1], [32, 228.65, 2.8], [47, 270.65, 0], [51, 270.65, -2.8], [71, 214.65, -2]];
const EARTH_R = 6356.766, G0 = 9.80665, M = 0.0289644, RS = 8.31432;
export const AIR_TOP = 86; // km: as far as the simple formulas of the standard reach

/** { temperature (°C), pressure (Pa), density (kg/m³) } at a height in km above sea level, or null above 86 km. */
export function air(height) {
  if (height > AIR_TOP || height < 0) return null;
  const h = (EARTH_R * height) / (EARTH_R + height); // geopotential height
  let p = 101325, layer = AIR[0];
  for (let k = 0; k < AIR.length; k++) {
    const [base, t, lapse] = AIR[k];
    if (h < base) break;
    layer = AIR[k];
    const top = Math.min(h, AIR[k + 1]?.[0] ?? h), dh = (top - base) * 1000;
    p *= lapse ? ((t + lapse * (top - base)) / t) ** ((-G0 * M) / (RS * (lapse / 1000))) : Math.exp((-G0 * M * dh) / (RS * t));
  }
  const kelvin = layer[1] + layer[2] * (h - layer[0]);
  return { temperature: kelvin - 273.15, pressure: p, density: (p * M) / (RS * kelvin) };
}
