// The list of a <select>, drawn by the page: the browser's own one flickers while the page around it changes, and its scrollbar does not
// answer the pointer. The <select> stays what it is (its value, its events, its keys), and a finger still opens the list of the phone.
import { h } from './ui.js';
import { normalize } from './data.js';

let open = null;

function shut(back = false) {
  if (!open) return;
  const { box, select, off } = open;
  open = null;
  off.abort();
  box.remove();
  select.removeAttribute('data-open');
  if (back) select.focus({ preventScroll: true });
}

function show(select) {
  shut();
  const items = [], id = `sl${Math.random().toString(36).slice(2, 8)}`;
  const box = h('div.combo-list.sl-list', { role: 'listbox', id, tabindex: '-1', dir: getComputedStyle(select).direction, 'aria-label': select.getAttribute('aria-label') || '' });
  let active = -1, typed = '', last = 0;
  const add = (o) => {
    if (o.hidden) return;
    const n = items.length, off = o.disabled;
    const el = h('div.combo-opt', { role: 'option', id: `${id}-${n}`, 'aria-selected': 'false', 'aria-disabled': off ? 'true' : null, onpointermove: () => { if (!off && active !== n) mark(n, false); }, onclick: () => { if (!off) take(n); } }, o.art?.(), h('span', o.textContent)); // o.art: makes a small picture of the choice
    if (o.selected) el.classList.add('sl-now');
    items.push({ o, el, off, key: normalize(o.textContent) });
    box.append(el);
  };
  for (const k of select.children) {
    if (k.tagName === 'OPTGROUP') { box.append(h('div.combo-group', k.label)); [...k.children].forEach(add); } else add(k);
  }
  function mark(n, move = true) {
    items[active]?.el.setAttribute('aria-selected', 'false');
    active = n;
    const it = items[n];
    if (!it) return;
    it.el.setAttribute('aria-selected', 'true');
    box.setAttribute('aria-activedescendant', it.el.id);
    if (move) it.el.scrollIntoView({ block: 'nearest' });
  }
  function take(n) {
    const { o } = items[n], fresh = !o.selected;
    shut(true);
    if (!fresh) return;
    o.selected = true;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  /** The next choice that can be taken, `by` steps away. */
  const step = (by) => { let n = active; const way = Math.sign(by); for (let k = 0; k < Math.abs(by); k++) { let q = n + way; while (items[q]?.off) q += way; if (!items[q]) break; n = q; } mark(n); };
  box.addEventListener('keydown', (e) => {
    const moves = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10, Home: -1e4, End: 1e4 };
    if (moves[e.key]) step(moves[e.key]);
    else if (e.key === 'Enter' || (e.key === ' ' && !typed)) { if (active >= 0) take(active); } else if (e.key === 'Escape' || e.key === 'Tab') shut(true);
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      typed = e.timeStamp - last > 900 ? e.key : typed + e.key;
      last = e.timeStamp;
      const n = items.findIndex((it) => !it.off && it.key.startsWith(normalize(typed)));
      if (n >= 0) mark(n);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  const off = new AbortController(), on = (t, name, f, more) => t.addEventListener(name, f, { signal: off.signal, ...more });
  document.body.append(box);
  const r = select.getBoundingClientRect(), below = innerHeight - r.bottom - 12, above = r.top - 12, up = below < Math.min(260, box.scrollHeight) && above > below;
  box.style.minWidth = `${r.width}px`;
  box.style.maxHeight = `${Math.min(440, up ? above : below)}px`;
  box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8))}px`;
  if (up) box.style.bottom = `${innerHeight - r.top + 4}px`; else box.style.top = `${r.bottom + 4}px`;
  open = { box, select, off };
  select.setAttribute('data-open', '');
  on(window, 'resize', () => shut());
  on(document, 'scroll', (e) => { if (!box.contains(e.target)) shut(); }, { capture: true, passive: true });
  on(box, 'focusout', () => setTimeout(() => { if (open?.box === box && !box.contains(document.activeElement)) shut(); }));
  box.focus({ preventScroll: true });
  mark(items.findIndex((it) => it.o.selected));
  items[active]?.el.scrollIntoView({ block: 'center' });
}

/** Gives every `select.select` of the page this list. */
export function selectLists() {
  let finger = false;
  const ours = (e) => { const s = e.target.closest?.('select.select'); return s && !s.multiple && !s.disabled && s.size < 2 ? s : null; };
  document.addEventListener('pointerdown', (e) => { finger = e.pointerType === 'touch'; }, true);
  document.addEventListener('mousedown', (e) => {
    if (open?.box.contains(e.target)) return;
    const s = ours(e), again = open && open.select === s;
    shut();
    if (!s || finger || e.button) return;
    e.preventDefault(); // the browser's own list stays closed
    s.focus({ preventScroll: true });
    if (!again) show(s);
  }, true);
  document.addEventListener('keydown', (e) => {
    const s = ours(e);
    if (!s || !(e.key === 'Enter' || e.key === ' ' || e.key === 'F4' || (e.altKey && /^Arrow(Down|Up)$/.test(e.key)))) return;
    e.preventDefault();
    show(s);
  });
}
