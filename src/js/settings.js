// The settings panel, behind the gear beside the language menu.
import { h, icon } from './ui.js';
import { tr } from './i18n.js';
import { KINDS, unitPrefs, saveUnitPrefs, imperial } from './units.js';
import { remembered, agree, forget } from './live.js';
import { hidingNC, setHidingNC } from './nc.js';

export function renderSettings() {
  const lang = document.getElementById('lang');
  if (!lang) return;
  const btn = h('button.lang-btn.set-btn', { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', title: tr('Settings'), 'aria-label': tr('Settings'), html: icon('gear') });
  const panel = h('div.lang-menu.set-panel', { role: 'dialog', 'aria-label': tr('Settings'), hidden: true });
  const box = h('div.settings', btn, panel);
  const chosen = () => JSON.stringify([unitPrefs(), hidingNC(), remembered()]);
  const before = chosen();

  const row = (label, options, current, pick) => h('div.set-row', h('span', label),
    h('div.set-seg', { role: 'group', 'aria-label': label }, options.map(([value, text]) =>
      h('button', { type: 'button', 'aria-pressed': String(value === current), onclick: () => { pick(value); draw(); } }, text))));

  function draw() {
    const p = unitPrefs();
    const names = { temp: tr('Temperature'), dist: tr('Distance and height'), speed: tr('Speed'), area: tr('Area'), weight: tr('Weight') };
    // a kind chosen by hand means no system is the chosen one
    const custom = Object.keys(KINDS).some((k) => p[k] !== undefined);
    panel.replaceChildren(
      h('p.set-title', tr('Units')),
      row(tr('System'), [['auto', tr('Automatic')], ['metric', tr('Metric')], ['imperial', tr('Imperial')]], custom ? null : p.sys, (sys) => saveUnitPrefs({ sys })),
      ...Object.entries(KINDS).map(([k, [m, i]]) => row(names[k], [[0, m], [1, i]], imperial(k, p) ? 1 : 0, (v) => saveUnitPrefs({ ...p, [k]: v }))),
      h('p.set-title', tr('Data')),
      row(tr('Load live data automatically'), [[false, tr('Off')], [true, tr('On')]], remembered(), (on) => (on ? agree('', true) : forget())),
      h('p.set-help', tr('Live maps get their data from outside services, which then see your IP address.')),
      row(tr('Non-commercial data'), [[false, tr('Show')], [true, tr('Hide')]], hidingNC(), setHidingNC),
      h('p.lang-note', tr('Saved in this browser.')));
  }

  // pages write their numbers when drawn, so a change takes effect by loading the page again, once the panel is closed
  const close = () => {
    if (panel.hidden) return;
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (chosen() !== before) location.reload();
  };
  btn.addEventListener('click', () => {
    if (!panel.hidden) { close(); return; }
    draw();
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
  });
  // composedPath, because a click redraws the panel and the clicked button is gone by now
  document.addEventListener('click', (e) => { if (!e.composedPath().includes(box)) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  lang.after(box);
}
