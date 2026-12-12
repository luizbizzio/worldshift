// Embedding: a map or chart of the site in the page of another site, as a frame of /embed/...
// The same pages under /embed (src/js/router.js), without the menus and with a credit line that leads back to the
// site. The headers of /embed let any site frame it; the rest of the site cannot be framed (scripts/build.mjs).
import { h, icon, copyLink } from './ui.js';
import { tr, LOCALE, stripLanguage } from './i18n.js';
import { EMBED } from './router.js';

const ORIGIN = 'https://worldshift.org';

/** The address of the view on screen as a frame of /embed, in the language of the page. */
export function embedAddress() {
  const query = new URLSearchParams(location.search);
  query.delete('lang');
  if (LOCALE !== 'en') query.set('lang', LOCALE);
  const rest = stripLanguage(location.pathname);
  return `${ORIGIN}/embed${rest === '/' ? '' : rest}${query.toString() ? `?${query}` : ''}`;
}

const escapeAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The code to paste into another page. */
export function embedCode() {
  // a table needs more room than a map
  const tall = /^\/(rankings|compare|passports|timeline)(\/|$)/.test(stripLanguage(location.pathname));
  return `<iframe src="${escapeAttr(embedAddress())}" width="100%" height="${tall ? 700 : 560}" style="border:0" loading="lazy" allowfullscreen title="WorldShift"></iframe>`;
}

/** The button that opens the code of the view on screen; `before` runs first so the address holds the view. */
export function embedButton(before, { text = false } = {}) {
  if (EMBED) return null;
  let panel = null;
  const close = () => { panel?.remove(); panel = null; };
  const open = (btn) => {
    before?.();
    if (panel) return close();
    const code = h('textarea.embed-code', { readonly: true, rows: 3, 'aria-label': tr('Embed code'), onfocus: (e) => e.target.select() }, embedCode());
    panel = h('div.embed-panel', { role: 'dialog', 'aria-label': tr('Embed this view') },
      h('b', tr('Embed this view')),
      h('p', tr('Paste this code into a page of your own. The view shown here is the one that will appear.')),
      code,
      h('div.embed-row',
        h('button.btn.btn-sm', { type: 'button', onclick: () => copyLink(code.value, tr('Code copied to clipboard')) }, tr('Copy code')),
        h('button.btn.btn-sm', { type: 'button', onclick: close }, tr('Close'))));
    (btn.closest('.map-controls') || btn.closest('.sec-head') || btn).after(panel);
    code.select();
  };
  const btn = text
    ? h('button.btn.btn-sm.map-embed', { type: 'button', title: tr('Embed this view'), html: `${icon('embed')}<span>${tr('Embed')}</span>`, onclick: () => open(btn) })
    : h('button.btn.btn-icon.btn-sm.map-embed', { type: 'button', title: tr('Embed this view'), 'aria-label': tr('Embed this view'), html: icon('embed'), onclick: () => open(btn) });
  return btn;
}

/** In a frame: the credit line, and the page marked so the menus are hidden. */
export function startEmbed() {
  if (!EMBED) return;
  document.documentElement.dataset.embed = '';
  const here = new URL(location.href);
  here.pathname = here.pathname.replace(/^\/embed/, '') || '/';
  document.body.appendChild(h('a.embed-credit', { href: here.pathname + here.search, target: '_blank', rel: 'noopener', title: tr('Open on WorldShift') }, 'WorldShift'));
}
