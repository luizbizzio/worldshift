// On a screen with room the choices of a map stand on the map itself: beside the switch between flat map and globe at the
// upper left, the time line after them. On phones, on upright tablets and with two maps side by side they stay above the map,
// where they do not cover it.
import { h } from '../ui.js';

const ROOM = matchMedia('(min-width: 901px) and (not ((max-height: 500px) and (max-width: 1000px) and (orientation: landscape)))');
const BOX = ':scope > :is(.map-wrap, .ts-map, .au-box):not(.mv-second)';

/** Keeps the rows of choices of every map drawn in `body` on the map, or back above it. */
export function mapHud(body) {
  const huds = new WeakMap(); // the frame of a map → its holder, and where each row came from

  function lift(page, box) {
    const hud = { top: h('div.map-hud'), rows: [] };
    // the room they take, for the cards and buttons that share the map
    hud.size = new ResizeObserver(() => box.style.setProperty('--hud-top', `${hud.top.offsetHeight}px`));
    hud.size.observe(hud.top);
    box.append(hud.top);
    box.classList.add('has-hud');
    huds.set(page, Object.assign(hud, { box }));
    return hud;
  }
  function drop(page) {
    const hud = huds.get(page);
    if (!hud) return;
    huds.delete(page);
    hud.size.disconnect();
    const views = hud.top.querySelector(':scope > .map-views');
    if (views) hud.box.append(views);
    // each row goes back above the map, in the order they stood
    for (const row of hud.rows) if (hud.box.contains(row)) hud.box.before(row);
    hud.top.remove();
    hud.box.classList.remove('has-hud');
  }
  function place() {
    for (const page of body.querySelectorAll(':scope > .mapview')) {
      const box = page.querySelector(BOX);
      let hud = huds.get(page);
      if (hud && (hud.box !== box || !box.contains(hud.top))) { drop(page); hud = null; }
      if (!box || !ROOM.matches || page.classList.contains('mv-two')) { drop(page); continue; }
      const rows = [...page.querySelectorAll(':scope > :is(.ml-controls, .mv-controls, .ml-timeline)')];
      const views = box.querySelector(':scope > .map-views');
      if (!rows.length && !views) continue;
      hud ||= lift(page, box);
      if (views) hud.top.prepend(views);
      for (const row of rows) { hud.rows.push(row); hud.top.append(row); }
    }
  }
  new MutationObserver(place).observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  const change = () => { if (body.isConnected) place(); else ROOM.removeEventListener('change', change); };
  ROOM.addEventListener('change', change);
  place();
}
