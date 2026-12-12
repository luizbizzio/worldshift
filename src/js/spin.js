// The play button of every globe: while on, the globe turns the way the Earth does (west to east).
// Dragging or zooming stops it; four seconds after the hand lets go it turns again.
import { h, icon } from './ui.js';
import { tr } from './i18n.js';

const SPEED = 4; // degrees a second: the real Earth (a turn a day) would seem to stand still
const REST = 4000; // ms without a touch before turning again
let wanted = false; // chosen by the reader, kept from one globe to the next

/**
 * spinner(turn) → { button, grab(), release(), hold(), spinning(), stop() }.
 * `turn(degrees)` adds to the longitude in the middle of the globe and draws it.
 */
export function spinner(turn) {
  let held = false, until = 0, last = 0, frame = 0, gone = false;
  const button = h('button.btn.btn-icon.btn-sm.globe-spin', { type: 'button', onclick: () => { wanted = !wanted; until = 0; paint(); run(); } });
  function paint() {
    const label = wanted ? tr('Stop turning the globe') : tr('Turn the globe like the Earth');
    button.setAttribute('aria-pressed', String(wanted));
    button.setAttribute('aria-label', label);
    button.title = label;
    button.innerHTML = icon(wanted ? 'pause' : 'play');
  }
  const resting = () => held || performance.now() < until;
  function loop(now) {
    frame = 0;
    if (gone || !wanted) return;
    const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
    last = now;
    // seen from space the ground moves to the right, so the middle of the view moves west
    if (!resting()) turn(-SPEED * dt);
    frame = requestAnimationFrame(loop);
  }
  function run() { if (wanted && !frame && !gone) { last = performance.now(); frame = requestAnimationFrame(loop); } }
  paint();
  run();
  return {
    button,
    grab() { held = true; },
    release() { held = false; until = performance.now() + REST; },
    hold() { until = performance.now() + REST; },
    spinning: () => wanted && !resting(),
    stop() { gone = true; cancelAnimationFrame(frame); button.remove(); },
  };
}
