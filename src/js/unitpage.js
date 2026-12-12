// With imperial units chosen, the metric measures written in the page's texts (sentences, legends, tooltips, chart
// labels) are rewritten as they appear. Numbers the code formats itself are already converted (units.js).
import { LOCALE } from './i18n.js';
import { KINDS, imperial } from './units.js';
import { imperialText } from './unitwords.js';

// left as written: the settings, the map scale (it has its own miles bar), drawings of a country's own road signs
// and thermometers, and what the visitor types
const KEEP = '.set-panel, .map-scale, .thermo, .speedo, script, style, textarea, input, code';
const ATTRS = ['title', 'aria-label', 'data-tip'];

export function watchUnits() {
  const wanted = new Set(Object.keys(KINDS).filter((k) => imperial(k)));
  if (!wanted.size) return;
  const locale = LOCALE === 'en' ? 'en-US' : LOCALE;
  const rewrite = (s) => imperialText(s, locale, (k) => wanted.has(k));
  const text = (node) => {
    if (!node.parentElement || node.parentElement.closest(KEEP)) return;
    const to = rewrite(node.data);
    if (to !== node.data) node.data = to;
  };
  const attrs = (el) => {
    if (el.closest(KEEP)) return;
    for (const a of ATTRS) {
      const from = el.getAttribute(a);
      if (!from) continue;
      const to = rewrite(from);
      if (to !== from) el.setAttribute(a, to);
    }
  };
  const all = (root) => {
    if (root.nodeType === Node.TEXT_NODE) { text(root); return; }
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    attrs(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) { if (n.nodeType === Node.TEXT_NODE) text(n); else attrs(n); }
  };
  all(document.body);
  new MutationObserver((changes) => {
    for (const c of changes) {
      if (c.type === 'childList') c.addedNodes.forEach(all);
      else if (c.type === 'characterData') text(c.target);
      else attrs(c.target);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
