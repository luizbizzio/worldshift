// Parts shared by the live maps: the notice before contacting a source, the status line, the timer.
import { h, icon } from '../ui.js';
import { hasAgreed, agree, preconnect } from '../live.js';
import { tr } from '../i18n.js';

/** Shortcuts of a time line ("Jump to…") as one list: items [[value, text]]; calls `pick(value)`. */
export function jumpSelect(label, items, pick) {
  const el = h('select.select.ml-jump', { 'aria-label': label, onchange: () => { const i = el.selectedIndex - 1; el.selectedIndex = 0; if (i >= 0) pick(items[i][0]); } },
    h('option', { value: '' }, label), items.map(([, text]) => h('option', { value: text }, text)));
  return el;
}

/** Covers `box` until the visitor agrees to contact the source; then calls `start` once. */
export function gate(box, m, start) {
  if (hasAgreed(m.host)) {
    // a visitor who asked to be remembered gets a way back to the choice
    box.after(h('p.ml-manage', h('a', { href: '#/privacy?s=live' }, tr('Live data is on · Manage'))));
    start();
    return;
  }
  const keep = h('input', { type: 'checkbox', id: 'ml-remember' });
  const ready = () => preconnect(m.host); // the connection opens while the visitor is about to press
  const button = h('button.btn.btn-primary', { type: 'button', onmouseenter: ready, onfocus: ready, ontouchstart: ready,
    onclick: () => { agree(m.host, keep.checked); el.remove(); start(); } }, tr('Load live data'));
  const el = h('div.ml-gate', h('div',
    h('p', h('b', tr('This map is live. ')), tr('Your browser will ask {host} for the latest data, so that server sees your internet address. Nothing is sent until you choose to load it.', { host: m.host })),
    button,
    h('label.ml-remember', { for: 'ml-remember' }, keep, tr('Remember my choice')),
    h('p.ml-remember-note', tr('You can undo it any time in the '), h('a', { href: '#/privacy?s=live' }, tr('privacy policy')), '.')));
  box.appendChild(el);
}

/**
 * "Updated …" line, with a Refresh button only for data that changes while the page is open
 * (no `onRefresh`: a chosen day, a species, a picture that stays the same).
 */
export function statusBar(onRefresh) {
  const text = h('span', { role: 'status' });
  const button = onRefresh ? h('button.btn.btn-sm', { type: 'button', disabled: true, onclick: onRefresh }, h('span', { html: icon('reset') }), tr('Refresh')) : null;
  return { el: h('div.ml-status', button, text), set(t, ready = true) { text.textContent = t; if (ready && button) button.disabled = false; } };
}

/** Runs `fn` every `minutes` while the tab is visible; returns the stopper. */
export function every(minutes, fn) {
  const t = setInterval(() => { if (!document.hidden) fn(); }, minutes * 60000);
  return () => clearInterval(t);
}
