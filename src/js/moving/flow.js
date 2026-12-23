// Little lines that run with the wind or the water, over a map that shows how fast it goes.
import { h, icon } from '../ui.js';
import { loadLayer } from '../maplayers.js';
import { stage, calm, Field } from './stage.js';

const RAD = Math.PI / 180, TAIL = 16, LIFE = 3.4; // points of a line, and the seconds it lives

/**
 * Lays the moving lines over `map` and puts their switch into `legend`. `file` is the field (flow-wind, flow-sea), `pace` the pixels a second
 * for each metre a second, `frame()` the month shown.
 */
export function flowLines(map, legend, { file, pace, frame = () => 0, label, slow = 0.02, colour = '255, 255, 255' }) {
  let field = null, layer = null, off = false, gone = false, list = [];
  const key = h('button.ml-key.ml-run', { type: 'button', 'aria-pressed': 'true', onclick: () => { off = !off; dress(); } }, h('i.ml-run-ic'), h('span', label));
  function dress() {
    key.classList.toggle('off', off);
    key.setAttribute('aria-pressed', String(!off));
    key.firstChild.innerHTML = icon(off ? 'play' : 'pause');
    if (off) { layer?.stop(); layer = null; } else if (field) run();
  }
  /** The next point of a line: its place, the same on a ball of radius 1 and on the flat map, so that drawing it again needs no more than a few products. */
  function put(lens, p, lon, lat) {
    const i = p.at * 7, v = p.pts, a = lat * RAD, o = lon * RAD, c = Math.cos(a), [X, Y] = lens.flatOf(lon, lat);
    v[i] = lon; v[i + 1] = lat;
    v[i + 2] = c * Math.cos(o); v[i + 3] = c * Math.sin(o); v[i + 4] = Math.sin(a);
    v[i + 5] = X; v[i + 6] = Y;
  }
  /** A new line somewhere in what is on screen. */
  function born(lens, p, young) {
    for (let k = 0; k < 6; k++) {
      if (!lens.where(lens.left + Math.random() * lens.w, lens.top + Math.random() * lens.h) || !field.at(lens.lon, lens.lat, frame())) continue;
      if (Math.hypot(field.u, field.v) < slow) continue;
      p.n = 1; p.at = 0;
      put(lens, p, lens.lon, lens.lat);
      p.age = young ? 0 : Math.random() * LIFE;
      p.life = LIFE * (0.6 + 0.8 * Math.random());
      return;
    }
    p.n = 0; p.age = 0; p.life = 0.2;
  }
  function move(lens, dt) {
    const want = Math.round(Math.min(2600, Math.max(260, (lens.w * lens.h) / 330)));
    while (list.length < want) list.push({ pts: new Float64Array(TAIL * 7), n: 0, at: 0, age: 9, life: 0 });
    list.length = want;
    const f = frame();
    for (const p of list) {
      p.age += dt;
      if (p.age > p.life || !p.n) { born(lens, p, p.life > 0); continue; }
      const lon = p.pts[p.at * 7], lat = p.pts[p.at * 7 + 1];
      if (!field.at(lon, lat, f)) { p.age = 99; continue; }
      const c = Math.max(0.08, Math.cos(lat * RAD));
      // the flat map stretches towards the poles: a line keeps its pace on the screen, so it goes fewer degrees there
      const k = (pace * dt) / lens.per * (lens.globe ? 1 : c);
      const y = lat + field.v * k;
      if (Math.abs(y) > 88) { p.age = 99; continue; }
      p.at = (p.at + 1) % TAIL;
      p.n = Math.min(TAIL, p.n + 1);
      put(lens, p, ((lon + (field.u * k) / c + 540) % 360) - 180, y);
    }
  }
  function draw(ctx, lens, size) {
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.25 * size;
    const { globe, s0, c0, cx, cy, r, ox, oy, k } = lens, wide = globe ? Infinity : (lens.W * k) / 2;
    const cl = globe ? Math.cos(lens.lon0 * RAD) : 0, sl = globe ? Math.sin(lens.lon0 * RAD) : 0;
    // four strengths: each line fades towards its tail
    for (let part = 0; part < 4; part++) {
      ctx.strokeStyle = `rgba(${colour}, ${0.14 + part * 0.2})`;
      ctx.beginPath();
      for (const p of list) {
        const a = Math.floor((p.n * part) / 4), b = Math.floor((p.n * (part + 1)) / 4);
        let on = false, x0 = 0;
        for (let i = a; i <= Math.min(b, p.n - 1); i++) {
          const j = ((p.at - p.n + 1 + i + TAIL * 2) % TAIL) * 7, v = p.pts;
          let x, y;
          if (globe) {
            const f = v[j + 2] * cl + v[j + 3] * sl;
            if (v[j + 4] * s0 + f * c0 < 0) { on = false; continue; } // behind the ball
            x = cx + r * (v[j + 3] * cl - v[j + 2] * sl); y = cy - r * (v[j + 4] * c0 - f * s0);
          } else { x = ox + v[j + 5] * k; y = oy + v[j + 6] * k; }
          if (on && Math.abs(x - x0) < wide) ctx.lineTo(x, y); else ctx.moveTo(x, y);
          on = true; x0 = x;
        }
      }
      ctx.stroke();
    }
  }
  function run() {
    if (layer || gone) return;
    let started = false;
    layer = stage(map, { draw, step: (dt) => {
      const { lens } = layer;
      if (!lens.w) return false;
      // where motion is not wanted, the lines are drawn once, whole, and stay
      if (calm()) { if (started) return false; for (let i = 0; i < 60; i++) move(lens, 0.05); }
      if (!started) { started = true; for (let i = 0; i < 24; i++) move(lens, 0.05); }
      move(lens, dt);
      return true;
    } });
  }
  legend.append(key);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) off = true;
  dress();
  loadLayer(file).then((d) => { if (gone) return; field = new Field(d); if (!off) run(); }).catch(() => key.remove());
  return { key, restart() { list = []; }, stop() { gone = true; layer?.stop(); } };
}
