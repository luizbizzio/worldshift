// The pages about the site itself (texts in ../sitepages.js).
import { h } from '../ui.js';
import { PAGES, inline, mailbox } from '../sitepages.js';
import { setTitle } from './common.js';
import { tocSpy } from '../toc.js';
import { tr } from '../i18n.js';
import { remembered, forget } from '../live.js';

/** The address appears only after a real click or key press. */
function mailButton() {
  const button = h('button.sp-mail', { type: 'button', onclick: (e) => {
    if (!e.isTrusted) return;
    const address = mailbox();
    const link = h('a', { href: `mailto:${address}` }, address);
    button.replaceWith(link);
    link.focus();
  } }, tr('show the address'));
  return button;
}
const rich = (text) => inline(text).map((x) => {
  if (typeof x === 'string') return x;
  if (x.mail) return mailButton();
  return h('a', x.href.startsWith('/') ? { href: `#${x.href}` } : { href: x.href, target: '_blank', rel: 'noopener noreferrer' }, x.text);
});
const block = (b) => (Array.isArray(b) ? h('ul.doc-list', b.map((t) => h('li', rich(t)))) : h('p', rich(b)));

/** The setting of the live maps: whether this browser loads them without asking, and the way to undo it. */
function liveChoice() {
  const state = h('span', { role: 'status' });
  const button = h('button.btn.btn-sm', { type: 'button', onclick: () => { forget(); sync(); } }, tr('Forget my choice'));
  const sync = () => {
    const on = remembered();
    state.textContent = on ? tr('Live maps load without asking in this browser.') : tr('Live maps ask before loading in this browser.');
    button.disabled = !on;
  };
  sync();
  return h('p.doc-setting', button, ' ', state);
}

export const sitePage = (id) => (main, route) => {
  const p = PAGES[id];
  setTitle(p.title);
  const links = p.sections.map(([key, title]) => h('a', { href: `#/${id}?s=${key}`, dataset: { sec: key } }, title));
  const content = h('div.doc-content', p.sections.map(([key, title, blocks]) => h('section.doc-sec', { id: `sec-${key}` }, h('h2', title), blocks.map(block), id === 'privacy' && key === 'live' ? liveChoice() : null)));
  main.appendChild(h('div.doc.sp',
    h('header.page.sp-head', h('h1', p.title), h('p.doc-lead', rich(p.lead)), p.updated ? h('p.doc-small', tr('Last changed on {updated}', { updated: p.updated })) : null),
    h('div.page.doc-body', h('nav.doc-toc', { 'aria-label': tr('On this page') }, h('p.toc-h', tr('On this page')), h('ul', links.map((a) => h('li', a)))), content)));

  const at = p.sections.find(([key]) => key === route.query.s);
  const stop = tocSpy(links, [...content.querySelectorAll('.doc-sec')], at?.[0]);
  if (at) setTimeout(() => document.getElementById(`sec-${at[0]}`)?.scrollIntoView({ block: 'start' }), 50);
  return stop;
};
