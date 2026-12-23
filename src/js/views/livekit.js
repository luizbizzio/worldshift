// Parts shared by the live maps: the notice before contacting a source, the status line, the timer.
import { h } from '../ui.js';
import { hasAgreed, agree, preconnect } from '../live.js';
import { dateLang } from '../format.js';
import { tr } from '../i18n.js';

/** Shortcuts of a time line ("Jump to…") as one list: items [[value, text]]; calls `pick(value)`. */
export function jumpSelect(label, items, pick) {
  const el = h('select.select.ml-jump', { 'aria-label': label, onchange: () => { const i = el.selectedIndex - 1; el.selectedIndex = 0; if (i >= 0) pick(items[i][0]); } },
    h('option', { value: '' }, label), items.map(([, text]) => h('option', { value: text }, text)));
  return el;
}

/**
 * Covers `box` until the visitor agrees to contact the source (m.host, and m.hosts where a map has several); then
 * calls `start` once. "Just once" is for this visit, "Always" for every live map from now on.
 */
export function gate(box, m, start) {
  const hosts = [...new Set([m.host, ...(m.hosts || [])])];
  if (hosts.every(hasAgreed)) {
    start();
    return;
  }
  const ready = () => hosts.forEach(preconnect); // the connection opens while the visitor is about to press
  const choice = (cls, text, always) => h(`button.btn${cls}`, { type: 'button', onmouseenter: ready, onfocus: ready, ontouchstart: ready,
    onclick: () => { for (const host of hosts) agree(host, always); el.remove(); start(); } }, text);
  const names = new Intl.ListFormat(dateLang(), { type: 'conjunction' }).format(hosts); // i18n-ignore
  const el = h('div.ml-gate', h('div',
    h('p', h('b', tr('This map is live. ')), tr('Your browser will ask {host} for the latest data, so that server sees your internet address. Nothing is sent until you choose to load it.', { host: names })),
    h('div.ml-gate-row', choice('', tr('Just once'), false), choice('.btn-primary', tr('Always'), true)),
    h('p.ml-gate-note', tr('“Always” loads every live map without asking. You can change it at any time in the settings (the gear at the top).'))));
  box.appendChild(el);
}

/**
 * What a live map says over itself: that it is asking, or that no answer came. Once the data is
 * there nothing covers the map, and what is known of it (its hour, how many) opens the line of the
 * source below. A map asks again by itself, a few times; after that the notice stays, with a button to try again.
 *   over(box) puts it on the map · ask(text) · done(text) · fail(text, again)
 */
export function statusBar() {
  const text = h('span', { role: 'status' });
  let retry = null;
  const again = h('button.btn.btn-sm', { type: 'button', hidden: true, onclick: () => { again.hidden = true; retry?.(); } }, tr('Try again'));
  const el = h('div.ml-status', { hidden: true }, text, again);
  const known = h('span.ml-known');
  let have = false; // an answer is on the map
  const say = (t, state, fn = null) => { text.textContent = t; el.hidden = !t; el.dataset.state = state; retry = fn; again.hidden = !fn; };
  return {
    over(box) { box.append(el); },
    ask(t) { have = false; say(t, 'asking'); },
    done(t = '') {
      have = true;
      say('', '');
      known.textContent = t ? `${t}${/[.。।؟!?]$/.test(t) ? '' : '.'} ` : '';
      if (!known.isConnected) el.closest('.mapview')?.querySelector(':scope > .ml-meta')?.prepend(known);
    },
    // the data already on the map is worth more than the news that a newer one did not come
    fail(t, fn = null) { if (!have) { say(t, 'failed', fn); known.textContent = ''; } },
  };
}

/** Tries `get()` (→ whether it worked) up to five times, waiting longer each time, while `wanted()`. */
export async function persist(get, wanted = () => true, tries = 5) {
  for (let i = 1; ; i++) {
    const ok = await get();
    if (ok || i >= tries || !wanted()) return ok;
    await new Promise((go) => { setTimeout(go, 500 * 2 ** i); });
    if (!wanted()) return false;
  }
}

/** Runs `fn` every `minutes` while the tab is visible; returns the stopper. */
export function every(minutes, fn) {
  const t = setInterval(() => { if (!document.hidden) fn(); }, minutes * 60000);
  return () => clearInterval(t);
}
