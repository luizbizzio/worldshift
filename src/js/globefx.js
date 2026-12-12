// Little scenes that play on the home page globe: weather, volcanoes, people, traffic, animals,
// cities and rockets. Decoration only: the places are plausible ones, and
// nothing here is data. Scenes stay on their spot while the globe turns.
const NS = 'http://www.w3.org/2000/svg';
const each = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');
const delay = (s) => `style="animation-delay:${s.toFixed(2)}s"`;

const cloud = (fill) => `<g fill="${fill}"><circle cx="-9" cy="-33" r="8"/><circle cx="3" cy="-38" r="11"/><circle cx="14" cy="-32" r="7"/><rect x="-17" y="-33" width="37" height="9" rx="4.5"/></g>`;
const person = (x, color, d) => `<g transform="translate(${x} 0)"><ellipse class="fx-shadow" cy="1" rx="5" ry="1.8" ${delay(d)}/><g class="fx-jump" ${delay(d)} fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cy="-20" r="3.8" fill="${color}" stroke="none"/><path d="M0-15v7l-4 7M0-8l4 7M-6-19l6 5 6-5"/></g></g>`;
const pine = (x, h, d) => `<g transform="translate(${x} 0)"><g class="fx-grow" ${delay(d)}><path fill="#7a5638" d="M-1.5 0v-5h3v5z"/><path fill="#3fae6d" d="M0-${h} 7-${h - 9}H3.5L9-4H-9l5.5-${h - 13}H-7z"/></g></g>`;
const house = (x, w, h, color) => `<g transform="translate(${x} 0)"><path fill="${color}" d="M0 0v-${h}h${w}V0z"/>${each(Math.floor(h / 8), (r) => each(2, (c) => `<path class="fx-window" d="M${2 + c * (w - 7)} -${h - 4 - r * 8}h3v4h-3z" ${delay(-((r * 3 + c * 2 + Math.abs(x)) % 11) / 4)}/>`))}</g>`;
const blades = '<g class="fx-rotor" fill="#eef3fa"><path d="M0 0-2-17 1-18 2-1z"/><path d="M0 0 15.7 6.8 14.4 9.5 0 1.5z"/><path d="M0 0-13.7 10.2-15.4 8.5-1-1z"/></g>';
const turbine = (x, h, s) => `<g transform="translate(${x} 0) scale(${s})"><path fill="#c3d0e4" d="M-2 0-1-${h}h2L2 0z"/><g transform="translate(0 -${h})">${blades}<circle r="2.2" fill="#fff"/></g></g>`;
const burst = (x, y, color, d) => `<g transform="translate(${x} ${y})"><g class="fx-burst" ${delay(d)} stroke="${color}" stroke-width="2" stroke-linecap="round">${each(10, (i) => `<path d="M0-5v-8" transform="rotate(${i * 36})"/>`)}</g></g>`;

const car = (color) => `<path fill="${color}" d="M-13-4v-5l4-1.5 4-5.5h9l5 5.5 4 1.5v5z"/><path fill="#cfe8ff" d="M-6.5-10.5-3.6-14.4H-.8v3.9zM1.6-10.5v-3.9h2.3l3.7 3.9z"/><g fill="#0b1018" stroke="#d5dbe4" stroke-width="1.2"><circle cx="-7" cy="-3.5" r="3.2"/><circle cx="7" cy="-3.5" r="3.2"/></g>`;
const wheels = '<g fill="#0b1018" stroke="#d5dbe4" stroke-width="1"><circle cx="-6" cy="-2.5" r="2.6"/><circle cx="6" cy="-2.5" r="2.6"/></g>';
const loco = `<path fill="#e0605a" d="M-11-4v-13h10v5h12v8z"/><path fill="#cfe8ff" d="M-9-15h6v5h-6z"/><path fill="#2a1c1c" d="M5-12v-6h4v6z"/>${each(3, (i) => `<circle class="fx-puff" cx="7" cy="-19" r="3" ${delay(-i * 0.4)}/>`)}${wheels}`;
const wagon = (color) => `<path fill="${color}" d="M-10-4v-10h20v10z"/><path fill="#cfe8ff" d="M-7-11h4v4h-4zM-1-11h4v4h-4zM5-11h3v4h-3z"/>${wheels}`;
const camel = (d) => `<g class="fx-trot" ${delay(d)}><path fill="#d9a861" d="M-13-8c0-5 3-6 5-6 1-5 6-6 8-1 2 1 4 1 6-1l2-8 5 1 1 4-4 1-1 7c-1 3-3 3-4 3v8h-2v-8h-9v8h-2v-8c-3 0-5 0-5-0z"/></g>`;
const bird = (x, y, d) => `<g transform="translate(${x} ${y})"><path class="fx-wing" ${delay(d)} d="M-7-3q4-3 7 2 3-5 7-2"/></g>`;
const flock = bird(0, -28, 0) + bird(-15, -19, -0.18) + bird(-13, -39, -0.33) + bird(-29, -30, -0.1);

/** Scenes that stand on one spot: markup drawn upwards from the ground point (0, 0). */
const STILL = {
  rain: {
    spots: [[-62, -4], [22, 1], [-3, 53], [90, 23], [102, 14], [-84, 10], [115, 1], [-123, 48], [-45, -22], [10, 7], [-150, 10], [-172, -8], [160, 32]],
    draw: () => cloud('#b9c9e0') + each(6, (i) => `<path class="fx-drop" d="M${-13 + i * 5.4}-20l-2 6" ${delay(-((i * 37) % 90) / 100)}/>`),
  },
  storm: {
    spots: [[-72, 9], [27, -2], [-82, 28], [114, 0], [-58, -30], [80, 22], [14, 8], [-95, 36], [130, -13], [-140, 5], [165, 8], [-165, 35]],
    draw: () => `<circle class="fx-flash" cy="-14" r="24"/>${cloud('#8e9dbd')}<path class="fx-bolt" d="M3-25-6-11h6l-4 13L10-14H4l5-11z"/>${each(3, (i) => `<path class="fx-drop" d="M${-14 + i * 12}-19l-2 6" ${delay(-i * 0.27)}/>`)}`,
  },
  snow: {
    spots: [[-100, 60], [18, 64], [60, 62], [100, 62], [-42, 72], [10, 46.5], [-70, -48], [-150, 63], [130, 63], [86, 33]],
    draw: () => cloud('#e6eefa') + each(8, (i) => `<circle class="fx-flake" cx="${-14 + i * 4.3}" cy="-19" r="${i % 3 ? 1.5 : 2.1}" ${delay(-((i * 53) % 180) / 100)}/>`),
  },
  sun: {
    spots: [[8, 23], [46, 22], [133, -24], [-110, 31], [20, -23], [-69, -23], [-5, 38], [65, 27]],
    draw: () => `<g transform="translate(0 -24)"><circle class="fx-glow" r="17" fill="#ffd35a"/><g class="fx-spin" stroke="#ffd35a" stroke-width="2.4" stroke-linecap="round">${each(8, (i) => `<path d="M0-13v-5" transform="rotate(${i * 45})"/>`)}</g><circle r="8.5" fill="#ffd35a"/></g>`,
  },
  volcano: {
    spots: [[15, 37.7], [138.7, 35.4], [-98.6, 19], [-155.3, 19.4], [-78.4, -0.7], [29.2, -1.5], [-19.6, 63.6], [110.4, -7.5], [-72, -39.4]],
    draw: () => `${each(3, (i) => `<circle class="fx-smoke" cx="${i * 2 - 2}" cy="-27" r="5" ${delay(-i * 0.7)}/>`)}<path fill="#8a6150" stroke="#2c1d17" stroke-width="1" d="M-22 1-6-23h3l3 3 3-3h3L22 1z"/><path fill="#ff7a2f" d="M-6-23h3l3 3 3-3h3l-3 6-2-2-2 9-2-8-2 2z"/>${each(7, (i) => `<circle class="fx-lava" cy="-23" r="${i % 2 ? 1.8 : 2.4}" style="--dx:${(i - 3) * 6}px;animation-delay:${-((i * 29) % 120) / 100}s"/>`)}`,
  },
  people: {
    spots: [[-47, -15], [8, 9], [79, 22], [138, 36], [2, 47], [-102, 23], [-98, 39], [31, 27], [-66, -35], [37, -1], [105, 35], [-74, 4]],
    draw: () => person(-14, '#ffd35a', 0) + person(0, '#6fe0b8', -0.22) + person(14, '#ff9d8a', -0.41),
  },
  city: {
    spots: [[-74, 40.7], [-46.6, -23.5], [31.2, 30], [116.4, 39.9], [72.9, 19], [37.6, 55.7], [151.2, -33.9], [-0.1, 51.5], [3.4, 6.5], [-99.1, 19.4], [55.3, 25.2], [106.8, -6.2]],
    draw: () => house(-18, 10, 22, '#4a5f84') + house(-6, 12, 34, '#5a729c') + house(8, 11, 27, '#44587a'),
  },
  fireworks: {
    spots: [[151.2, -33.9], [-43.2, -22.9], [2.35, 48.9], [-115, 36], [139.7, 35.7], [114.2, 22.3], [77.2, 28.6], [-3.7, 40.4], [28, -26]],
    draw: () => `<path class="fx-fuse" d="M0 0V-24"/>${burst(0, -38, '#ffd35a', 0)}${burst(-17, -27, '#ff7ab0', -0.55)}${burst(17, -29, '#6fe0ff', -1.05)}`,
  },
  music: {
    spots: [[-43, -23], [-77.5, 18.1], [-81, 23], [3.4, 6.5], [-4, 37.4], [-90, 30], [127, 37.5], [18.4, -33.9], [78, 13]],
    draw: () => each(3, (i) => `<g transform="translate(${i * 13 - 13} -6)"><g class="fx-note" ${delay(-i * 0.55)} fill="${['#ffd35a', '#ff7ab0', '#6fe0b8'][i]}"><ellipse cx="-2.5" cy="0" rx="4" ry="3"/><path d="M.5 0v-15l7 3v3.5l-5.5-2.3V0z"/></g></g>`),
  },
  forest: {
    spots: [[-63, -8], [20, 0], [114, 1], [-122, 45], [28, 62], [95, 60], [-85, 50], [102, 20], [145, -6]],
    draw: () => pine(-13, 22, -0.3) + pine(1, 31, 0) + pine(15, 19, -0.6),
  },
  turbine: {
    spots: [[3, 55], [8, 54], [-102, 35], [-38, -6], [106, 41], [-70, -50], [75, 9], [-9, 40], [117, -33]],
    draw: () => turbine(-11, 30, 1) + turbine(13, 30, 0.72),
  },
  balloon: {
    spots: [[34.8, 38.6], [-106.6, 35.1], [98, 19], [36, -2], [24, -18], [-8, 31.6], [150, -33], [16, 47]],
    draw: () => '<g class="fx-float"><path fill="#ff7a59" d="M0-52c11 0 17 8 17 16 0 10-11 15-13 21h-8c-2-6-13-11-13-21 0-8 6-16 17-16z"/><path fill="#ffd35a" d="M0-52c5 0 8 8 8 16 0 10-5 15-5.5 21h-5c-.5-6-5.5-11-5.5-21 0-8 3-16 8-16z"/><path stroke="#d5dbe4" stroke-width=".9" d="M-4-15l1 6M4-15l-1 6"/><path fill="#a9744a" d="M-4.5-9h9v7h-9z"/></g>',
  },
  rocket: {
    spots: [[-80.6, 28.5], [63.3, 45.9], [-52.8, 5.2], [80.2, 13.7], [100.3, 41], [130.9, 30.4], [-120.6, 34.7]],
    life: 5200,
    draw: () => `${each(5, (i) => `<circle class="fx-cloudlet" cx="${(i - 2) * 6}" cy="-2" r="${5 + (i % 2) * 2}" ${delay(i * 0.12)}/>`)}<g class="fx-launch"><path class="fx-flame" fill="#ffb13d" d="M-4-4h8L0 12z"/><path fill="#f4f7fb" d="M0-36c6 6 7 14 5 30H-5c-2-16-1-24 5-30z"/><circle cy="-22" r="3" fill="#4d9bff"/><path fill="#e0605a" d="M-5-14-11-3l6-3zM5-14 11-3 5-6z"/></g>`,
  },
  aurora: {
    spots: [[-100, 66], [20, 69], [90, 70], [-150, 65], [150, 68], [-40, 73], [50, 68], [-75, 62]],
    draw: () => each(5, (i) => `<path class="fx-aurora" fill="none" stroke="${i % 2 ? '#a58bff' : '#5cf0a8'}" stroke-width="5" stroke-linecap="round" d="M${i * 9 - 18}-8q${i % 2 ? 7 : -7}-14 0-27" ${delay(-i * 0.4)}/>`),
  },
  quake: {
    spots: [[142, 38], [-72, -30], [-120, 36], [39, 38], [96, 4], [-156, 58], [85, 28], [175, -40], [-92, 15]],
    draw: () => `${each(3, (i) => `<ellipse class="fx-ripple" rx="24" ry="13" ${delay(-i * 0.5)}/>`)}<path class="fx-shake" fill="none" stroke="#ffb13d" stroke-width="2.4" stroke-linejoin="round" d="M-14 0h6l3-8 5 15 5-17 3 10h6"/>`,
  },
  hurricane: {
    spots: [[-60, 20], [-110, 15], [135, 18], [88, 13], [65, -15], [160, -17], [-45, 28], [120, 22], [-135, 15], [175, 14]],
    draw: () => '<g transform="translate(0 -10) scale(1 .78)"><g class="fx-whirl" fill="none" stroke="#e6eefa" stroke-linecap="round"><path stroke-width="4" d="M0-5c10 0 14 12 4 18-8 5-18 2-22-5M0 5c-10 0-14-12-4-18 8-5 18-2 22 5"/><circle r="2.5" fill="#e6eefa" stroke="none"/></g></g>',
  },
  boat: {
    spots: [[-38, 28], [-25, -18], [-140, 12], [75, -16], [155, 25], [-120, -22], [62, 14], [-50, 40], [5, -35], [-170, 5], [-150, -25], [-135, 32], [178, 40], [-100, -15]],
    draw: () => '<g class="fx-bob"><path fill="#e0805a" d="M-16-6h32l-7 8h-18z"/><path fill="#eef3fa" d="M-1-28v20h-13z"/><path fill="#c3d3ea" d="M2-24v16h11z"/></g><path class="fx-wave" d="M-22 6q5.5-4 11 0t11 0 11 0 11 0"/>',
  },
  whale: {
    spots: [[-30, 45], [-160, 25], [-110, -35], [80, -30], [170, 0], [-20, -35], [-45, 15], [150, -45], [-140, -8], [-178, -32], [-155, 48]],
    draw: () => `${each(5, (i) => `<circle class="fx-spout" cx="-9" cy="-17" r="2" style="--dx:${(i - 2) * 5}px;animation-delay:${-i * 0.22}s"/>`)}<g class="fx-swim"><path fill="#8fb0d9" d="M-20 1c0-11 8-17 18-17 9 0 13 7 18 8l6-8 1 9 7 3-9 3c-5 5-12 5-19 5z"/><circle cx="-12" cy="-6" r="1.6" fill="#0b1420"/></g><path class="fx-wave" d="M-24 6q6-4 12 0t12 0 12 0 12 0"/>`,
  },
  dolphin: {
    spots: [[-70, 28], [18, 36], [-130, -5], [70, 5], [175, -25], [-35, -5], [140, 20], [-95, 24], [-160, -15], [-155, 28], [165, -8], [-115, 5]],
    draw: () => '<g class="fx-leap"><path fill="#8fd0ff" d="M-14 0c4-9 14-11 22-5l7 1-6 3c-3 4-8 4-11 3l-3 5-1-6c-3 0-6 0-8-1zM0-8l3-7 3 8z"/></g><path class="fx-wave" d="M-22 7q5.5-4 11 0t11 0 11 0 11 0"/>',
  },
};

/** Scenes that travel from one place to another. */
const MOVING = {
  cars: { life: 6500, way: 'fx-road', parts: [[car('#ffcf4d'), 0.12], [car('#5fb4ff'), -0.12]], spots: [[[-112, 38], [-86, 40]], [[2, 49], [20, 52]], [[-55, -14], [-40, -20]], [[122, -26], [144, -31]], [[75, 24], [88, 23]], [[105, 34], [120, 32]], [[18, -32], [31, -26]], [[40, 55], [60, 55]]] },
  train: { life: 8000, way: 'fx-rail', parts: [[loco, 0.09], [wagon('#4fae86'), 0], [wagon('#4d84d6'), -0.09]], spots: [[[40, 56], [80, 55]], [[85, 52], [125, 50]], [[-120, 50], [-95, 50]], [[73, 18], [80, 27]], [[-5, 40], [10, 48]], [[15, -23], [33, -18]]] },
  camel: { life: 7500, parts: [[camel(0), 0.07], [camel(-0.3), -0.09]], spots: [[[0, 24], [14, 23]], [[43, 22], [54, 22]], [[22, 22], [31, 20]], [[60, 40], [70, 41]], [[100, 42], [112, 43]]] },
  birds: { life: 6500, height: () => 1.04, parts: [[flock, 0]], spots: [[[-80, 20], [-60, 45]], [[10, 20], [25, 45]], [[110, -10], [135, 30]], [[-70, -40], [-50, -15]], [[30, -25], [45, 5]], [[-140, 30], [-100, 50]]] },
  plane: { life: 7000, way: 'fx-air', turns: true, height: (t) => 1 + 0.12 * Math.sin(Math.PI * t), parts: [['<path fill="#f4f7fb" stroke="#0b1420" stroke-width=".8" d="M14 0 6-2.2-1-13h-4l3.4 10.6-7.6.8-3-4h-3L-13 0l-2.2 5.6h3l3-4 7.6.8L-5 13h4L6 2.2z"/>', 0]], spots: [[[-74, 41], [-0.5, 51]], [[-47, -23], [-9, 39]], [[55, 25], [101, 3]], [[140, 36], [-155, 20]], [[3, 36], [37, -1]], [[-99, 19], [-58, -35]], [[13, 52], [77, 29]], [[151, -34], [104, 1]], [[-122, 38], [-157, 21]]] },
  satellite: { life: 8000, way: 'fx-orbit', height: () => 1.2, parts: [['<g class="fx-tilt"><path fill="#4d9bff" stroke="#cfe3ff" stroke-width=".8" d="M-18-4h11v8h-11zM7-4h11v8H7z"/><path stroke="#cfe3ff" d="M-7 0h14"/><path fill="#e9ecf0" d="M-5-5H5V5H-5z"/><circle class="fx-blink" cy="-8" r="2" fill="#ff6a5f"/></g>', 0]], spots: [[[-100, -20], [-20, 40]], [[-20, 45], [60, -5]], [[60, -30], [140, 30]], [[140, 40], [-130, -10]], [[-60, -45], [30, 20]]] },
};

const RAD = Math.PI / 180;
const vector = ([lon, lat]) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
/** The point a share `t` of the way along the great circle from a to b. */
function between(a, b, t) {
  const A = vector(a), B = vector(b);
  const w = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]))) || 1e-6;
  const p = [0, 1, 2].map((i) => (Math.sin((1 - t) * w) * A[i] + Math.sin(t * w) * B[i]) / Math.sin(w));
  return [Math.atan2(p[1], p[0]) / RAD, Math.asin(Math.max(-1, Math.min(1, p[2]))) / RAD];
}

const clamp = (v) => Math.max(0, Math.min(1, v));
const middle = (spot) => (Array.isArray(spot[0]) ? between(spot[0], spot[1], 0.5) : spot);
const ground = () => 1;

const MOST = 8; // scenes on the globe at once
const EVERY = 505; // ms between two new ones
const APART = 74; // picture units between the places of two scenes

/**
 * Plays scenes on the globe in `svg`.
 * `project(lon, lat, height)` gives [x, y, depth] in the picture; depth is below zero on the far
 * side. Returns { step(now) }, to be called each frame.
 */
export function globeEffects(svg, project) {
  const make = (parent, markup = '', cls = '') => {
    const g = document.createElementNS(NS, 'g');
    if (cls) g.setAttribute('class', cls);
    g.innerHTML = markup;
    parent.appendChild(g);
    return g;
  };
  const layer = make(svg, '', 'gl-fx');
  layer.setAttribute('aria-hidden', 'true');
  const kinds = [...Object.keys(STILL), ...Object.keys(MOVING)];
  let bag = [], live = [], next = 0, first = true;

  /** Puts an element on a place of the globe; hides it as the place turns away. */
  function put(el, [lon, lat], { fade = 1, height = 1, turn = 0, flip = false } = {}) {
    const [x, y, z] = project(lon, lat, height);
    const k = 0.81 + 0.47 * Math.max(0, z);
    el.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(0)}) scale(${(flip ? -k : k).toFixed(2)} ${k.toFixed(2)})`);
    el.setAttribute('opacity', (fade * clamp((z - 0.1) / 0.28)).toFixed(2));
  }
  /** The visible part of the way from a to b, up to the share `end`, as a path. */
  function track(a, b, end, height) {
    let d = '', pen = false;
    for (let i = 0; i <= 18; i++) {
      const t = (end * i) / 18;
      const [x, y, z] = project(...between(a, b, t), height(t));
      if (z < 0.1) { pen = false; continue; }
      d += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      pen = true;
    }
    return d;
  }

  function scene(kind, spot, now) {
    const el = make(layer, '', `fx fx-${kind}`);
    if (STILL[kind]) {
      const body = make(el, STILL[kind].draw());
      const life = STILL[kind].life || 5200 + Math.random() * 2600;
      return { kind, spot, el, born: now, life, update: (t, fade) => put(body, spot, { fade }) };
    }
    const m = MOVING[kind], [a, b] = spot, height = m.height || ground;
    let way = null;
    if (m.way) {
      way = document.createElementNS(NS, 'path');
      way.setAttribute('class', `fx-way ${m.way}`); // i18n-ignore
      el.appendChild(way);
    }
    const parts = m.parts.map(([markup, lead]) => [make(el, markup), lead]);
    return { kind, spot, el, born: now, life: m.life, update: (t, fade) => {
      const along = 0.1 + 0.8 * t;
      if (way) {
        // a road or track shows whole; an air route or orbit grows behind the traveller
        way.setAttribute('d', track(a, b, m.height ? along : 1, height));
        way.setAttribute('opacity', fade.toFixed(2));
      }
      const flip = !m.turns && project(...b)[0] < project(...a)[0];
      for (const [g, lead] of parts) {
        const s = clamp(along + lead);
        let turn = 0;
        if (m.turns) {
          const [x1, y1] = project(...between(a, b, s), height(s));
          const [x2, y2] = project(...between(a, b, s + 0.02), height(s + 0.02));
          turn = Math.atan2(y2 - y1, x2 - x1) / RAD;
        }
        put(g, between(a, b, s), { fade, height: height(s), turn, flip });
      }
    } };
  }

  /** Starts a scene of a kind not on screen, at a spot facing the viewer and clear of the others. */
  function spawn(now) {
    const places = live.map((s) => project(...middle(s.spot)));
    for (let round = 0; round < 3; round++) {
      if (!bag.length) bag = kinds.map((k) => [Math.random(), k]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
      for (let i = 0; i < bag.length; i++) {
        const kind = bag[i];
        if (round < 2 && live.some((s) => s.kind === kind)) continue;
        const free = (STILL[kind] || MOVING[kind]).spots.filter((spot) => {
          const [x, y, z] = project(...middle(spot));
          return z > 0.5 && places.every(([px, py]) => Math.hypot(x - px, y - py) > APART);
        });
        if (!free.length) continue;
        bag.splice(i, 1);
        live.push(scene(kind, free[Math.floor(Math.random() * free.length)], now));
        return;
      }
      bag = []; // nothing left in this round fits the side facing us
    }
  }

  return {
    step(now) {
      if (first) {
        first = false;
        // start already busy, with the scenes at different ages
        for (let i = 0; i < 5; i++) spawn(now - i * 700);
        next = now + EVERY;
      }
      if (now >= next) { if (live.length < MOST) spawn(now); next = now + EVERY; }
      live = live.filter((s) => {
        const t = (now - s.born) / s.life;
        if (t >= 1) { s.el.remove(); return false; }
        s.update(Math.max(0, t), clamp(Math.min(t * 8, (1 - t) * 6)));
        return true;
      });
    },
  };
}
