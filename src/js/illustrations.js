// Custom SVG illustrations of practical differences. All drawings are generated from data
// (driving side, socket type, clock cycle, first weekday, paper size, units…).
import { esc } from './ui.js';
import { WEEKDAYS } from './format.js';
import { tr } from './i18n.js';

const svg = (vb, body, cls = '', label = '') => `<svg class="illu ${cls}" viewBox="${vb}" role="img" aria-label="${esc(label)}">${body}</svg>`;

/** Top-down road. Right-hand traffic: you travel → in the lower lane. */
export function road(side, color = 'var(--brass)') {
  const own = side === 'left' ? 34 : 66; // y of your lane
  const other = side === 'left' ? 66 : 34;
  const car = (y, dir, fill, cls) => `<g class="car ${cls}" style="--y:${y}px"><g transform="translate(0 ${y}) ${dir < 0 ? 'scale(-1 1)' : ''}"><rect x="-17" y="-9" width="34" height="18" rx="5" fill="${fill}"/><rect x="4" y="-7" width="7" height="14" rx="2" fill="rgba(0,0,0,.45)"/><rect x="-13" y="-7" width="5" height="14" rx="2" fill="rgba(0,0,0,.3)"/><path d="M17 -6 l4 2 v8 l-4 2" fill="#fff8" /></g></g>`;
  return svg('0 0 240 100', `
    <rect x="0" y="12" width="240" height="76" rx="4" class="road-asphalt"/>
    <line x1="0" y1="16" x2="240" y2="16" class="road-edge"/><line x1="0" y1="84" x2="240" y2="84" class="road-edge"/>
    <line x1="0" y1="50" x2="240" y2="50" class="road-mid"/>
    <g class="lane-fwd">${car(own, 1, color, 'fwd')}</g>
    <g class="lane-back">${car(other, -1, 'var(--line-3)', 'back')}</g>
    <path d="M206 ${own} h18 m-6 -5 l6 5 -6 5" class="road-arrow"/>`, `road ${side}`, tr('Traffic drives on the {side}', { side: side === 'left' ? tr('left') : tr('right') })); // i18n-ignore
}

// Socket faces for IEC plug types A–O as seen from the front (simplified, not to scale):
// the shape of the recessed face, then the holes. Checked against photos and the standards'
// drawings on Wikimedia Commons.
const RECESS = {
  circle: '<circle cx="30" cy="30" r="21" class="recess"/>',
  square: '<rect x="9" y="9" width="42" height="42" rx="4" class="recess"/>',
  nema: '<path d="M13 19.5A20 20 0 0 1 47 19.5V40.5A20 20 0 0 1 13 40.5z" class="recess"/>', // a circle cut flat on both sides
  shield: '<path d="M17 10h26a4 4 0 0 1 4 4v15c0 10-7 18-17 18S13 39 13 29V14a4 4 0 0 1 4-4z" class="recess"/>',
  bar: '<rect x="11" y="22" width="38" height="16" rx="2" class="recess"/>',
  hex: '<path d="M15 18.5h30l7 11.5-7 11.5H15L8 30z" class="recess"/>', // Swiss SN 441011: about twice as wide as high
  flathex: '<path d="M15 20h30l7 10-7 10H15L8 30z" class="recess"/>', // IEC 60906-1: lower still
};
const slot = (x, y, w, h, deg = 0) => `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="1"${deg ? ` transform="rotate(${deg} ${x} ${y})"` : ''}/>`;
const hole = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
const SOCKETS = {
  A: ['nema', slot(23.5, 28, 3.4, 11) + slot(36.5, 28, 3.4, 12.5)],
  B: ['nema', slot(23.5, 24, 3.4, 11) + slot(36.5, 24, 3.4, 12.5) + '<path d="M27.5 39a2.5 2.5 0 0 1 5 0v4h-5z"/>'],
  C: ['circle', hole(21, 30, 3) + hole(39, 30, 3)],
  D: ['square', hole(21, 37, 3.4) + hole(39, 37, 3.4) + hole(30, 20, 4.4)],
  E: ['circle', hole(21, 32, 3) + hole(39, 32, 3) + '<circle cx="30" cy="17" r="3" class="pin"/>'],
  F: ['circle', hole(21, 30, 3) + hole(39, 30, 3) + '<rect x="27" y="7.5" width="6" height="4" rx="1" class="pin"/><rect x="27" y="48.5" width="6" height="4" rx="1" class="pin"/>'],
  G: ['square', slot(30, 19, 3.6, 10) + slot(20.5, 38, 10, 3.6) + slot(39.5, 38, 10, 3.6)],
  // Israel SI 32: line and neutral above, earth below, each a round hole with a slot for the old flat pins
  H: ['circle', hole(22, 26, 2.4) + slot(22, 26, 1.4, 7.5, -45) + hole(38, 26, 2.4) + slot(38, 26, 1.4, 7.5, 45) + hole(30, 38, 2.4) + slot(30, 38, 1.4, 7.5)],
  // AS/NZS 3112: two slots in an inverted V, the earth slot below in a slight dip of its own
  I: ['shield', slot(23.5, 21.5, 3.2, 10, 30) + slot(36.5, 21.5, 3.2, 10, -30) + '<rect x="25.5" y="30.5" width="9" height="13" rx="3" class="recess soft"/>' + slot(30, 37, 3.2, 9)],
  J: ['hex', hole(19, 28, 2.6) + hole(41, 28, 2.6) + hole(30, 34, 2.6)],
  // Denmark: the earth hole is a small half round below
  K: ['circle', hole(21, 27, 3) + hole(39, 27, 3) + '<path d="M27 36.5h6v1.5a3 3 0 0 1-6 0z"/>'],
  L: ['bar', hole(19, 30, 2.4) + hole(30, 30, 2.4) + hole(41, 30, 2.4)],
  M: ['square', hole(20, 38, 4.2) + hole(40, 38, 4.2) + hole(30, 20, 5.2)],
  N: ['flathex', hole(19, 29, 2.6) + hole(41, 29, 2.6) + hole(30, 32.5, 2.6)],
  O: ['square', hole(22, 36, 2.4) + hole(38, 36, 2.4) + hole(30, 24, 2.4)],
};

export function socket(type, highlight = false) {
  const [face, holes] = SOCKETS[type] || ['square', ''];
  return svg('0 0 60 60', `<rect x="1" y="1" width="58" height="58" rx="12" class="plate${highlight ? ' hl' : ''}"/>${RECESS[face]}<g class="holes">${holes}</g>`, 'socket', tr('Socket type {type}', { type }));
}

/** Analogue clock at 15:45 plus the local digital reading. */
export function clock(example, cycle) {
  const hAng = ((3 + 45 / 60) / 12) * 360, mAng = (45 / 60) * 360;
  return svg('0 0 120 120', `
    <circle cx="60" cy="52" r="40" class="clock-face"/>
    ${Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return `<line x1="${60 + Math.sin(a) * 34}" y1="${52 - Math.cos(a) * 34}" x2="${60 + Math.sin(a) * 38}" y2="${52 - Math.cos(a) * 38}" class="tick"/>`; }).join('')}
    <line x1="60" y1="52" x2="60" y2="30" class="hand-h" transform="rotate(${hAng} 60 52)"/>
    <line x1="60" y1="52" x2="60" y2="20" class="hand-m" transform="rotate(${mAng} 60 52)"/>
    <circle cx="60" cy="52" r="2.5" class="hub"/>
    <text x="60" y="112" class="clock-digital" text-anchor="middle">${esc(example)}</text>`, 'clock', tr('{cycle}-hour clock: {example}', { cycle, example }));
}

const SHORT = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
/** One week as the local calendar shows it: first column = first day, weekend highlighted. */
export function week(firstDay, weekend, color = 'var(--brass)') {
  const days = Array.from({ length: 7 }, (_, i) => (firstDay + i) % 7);
  // the first and last day off: never more than two, and not always side by side (Friday and Sunday)
  const isWeekend = (d) => weekend.includes(d);
  const w = 30;
  return svg(`0 0 ${7 * w + 2} 46`, days.map((d, i) => `<g transform="translate(${1 + i * w} 1)"><rect width="${w - 3}" height="42" rx="5" class="day${isWeekend(d) ? ' we' : ''}" style="${isWeekend(d) ? `fill:${color};fill-opacity:.18;stroke:${color}` : ''}"/><text x="${(w - 3) / 2}" y="17" text-anchor="middle" class="day-n">${SHORT[d]}</text><text x="${(w - 3) / 2}" y="33" text-anchor="middle" class="day-d">${i + 1}</text></g>`).join(''), 'week', tr('Week starts on {firstDay}', { firstDay: WEEKDAYS[firstDay] }));
}

/** A4 and US Letter outlines at the same scale; the local size is highlighted. */
export function paper(size, color = 'var(--brass)') {
  const s = 0.33;
  const a4 = [210 * s, 297 * s], lt = [215.9 * s, 279.4 * s];
  const isA4 = size === 'A4';
  return svg('0 0 125 122', `
    <rect x="18" y="6" width="${lt[0]}" height="${lt[1]}" class="sheet${!isA4 ? ' on' : ''}" style="${!isA4 ? `stroke:${color}` : ''}"/>
    <rect x="18" y="6" width="${a4[0]}" height="${a4[1]}" class="sheet${isA4 ? ' on' : ''}" style="${isA4 ? `stroke:${color}` : ''}"/>
    <text x="${18 + lt[0] + 3}" y="16" class="sheet-l${!isA4 ? ' on' : ''}">Letter</text>
    <text x="18" y="${6 + a4[1] + 11}" class="sheet-l${isA4 ? ' on' : ''}">A4</text>`, 'paper', tr('Standard paper size {size}', { size: size === 'A4' ? 'A4 (210 × 297 mm)' : tr('US Letter (8.5 × 11 in)') }));
}

export function thermometer(unit, color = 'var(--brass)') {
  const f = unit === 'fahrenheit';
  return svg('0 0 80 110', `
    <rect x="30" y="8" width="16" height="72" rx="8" class="thermo"/>
    <circle cx="38" cy="88" r="14" class="thermo"/>
    <rect x="34" y="40" width="8" height="46" rx="4" style="fill:${color}"/>
    <circle cx="38" cy="88" r="9" style="fill:${color}"/>
    <text x="52" y="44" class="thermo-t">${f ? '68 °F' : '20 °C'}</text>`, 'thermo', f ? tr('Temperatures in degrees Fahrenheit') : tr('Temperatures in degrees Celsius'));
}

/** Speedometer dial in km/h or mph. */
export function speedo(unit, color = 'var(--brass)') {
  const mph = unit === 'mile-per-hour';
  const max = mph ? 80 : 140;
  const ticks = mph ? [0, 20, 40, 60, 80] : [0, 35, 70, 105, 140];
  const ang = (v) => Math.PI * (1 - v / max);
  const val = mph ? 30 : 50;
  return svg('0 0 140 104', `
    <path d="M14 76 A56 56 0 0 1 126 76" class="dial"/>
    ${ticks.map((v) => { const a = ang(v); return `<text x="${70 + Math.cos(a) * 44}" y="${76 - Math.sin(a) * 44 + 3}" text-anchor="middle" class="dial-t">${v}</text>`; }).join('')}
    <line x1="70" y1="76" x2="${70 + Math.cos(ang(val)) * 50}" y2="${76 - Math.sin(ang(val)) * 50}" class="needle" style="stroke:${color}"/>
    <circle cx="70" cy="76" r="4" style="fill:${color}"/>
    <text x="70" y="100" text-anchor="middle" class="dial-u">${mph ? 'mph' : 'km/h'}</text>`, 'speedo', mph ? tr('Road speeds in miles per hour') : tr('Road speeds in kilometres per hour'));
}

/** Coloured date segments: order DMY / MDY / YMD. */
export function dateParts(short, order) {
  const parts = short.split(/([^\d٠-٩۰-۹०-९]+)/).filter((x) => x !== '');
  const names = { D: 'day', M: 'month', Y: 'year' };
  let k = 0;
  return parts.map((p) => {
    if (/^[^\d٠-٩۰-۹०-९]+$/.test(p)) return `<span class="dp-sep">${esc(p)}</span>`;
    const role = order[k++] || '';
    return `<span class="dp dp-${role}" title="${names[role] || ''}">${esc(p)}</span>`;
  }).join('');
}

const ADDR = { N: tr('Name'), O: tr('Organisation'), A: tr('Street address'), D: tr('District'), X: tr('Sorting code') };
/** Renders the postal address layout from the address-format template (%N%n%O…). */
export function addressLines(a) {
  if (!a) return [];
  const names = {
    ...ADDR,
    C: { post_town: tr('Post town'), suburb: tr('Suburb'), district: tr('District'), city: tr('City') }[a.localityName] || tr('City'),
    S: { state: tr('State'), province: tr('Province'), prefecture: tr('Prefecture'), county: tr('County'), parish: tr('Parish'), island: tr('Island'), area: tr('Area'), department: tr('Department'), district: tr('District'), do_si: tr('Province'), emirate: tr('Emirate'), oblast: tr('Region'), canton: tr('Canton') }[a.stateName] || tr('Province'),
    Z: { zip: tr('ZIP code'), pin: tr('PIN code'), eircode: tr('Eircode'), postal: tr('Postal code') }[a.zipName] || tr('Postal code'),
  };
  return a.fmt.split('%n').map((line) => {
    const out = [];
    const re = /%([NOADCSZX])|([^%]+)/g;
    let m;
    while ((m = re.exec(line))) {
      if (m[1]) {
        const k = m[1];
        if (k === 'O' || k === 'D' || k === 'X') continue; // optional fields omitted from the sample
        if (k === 'S' && !a.require.includes('S') && !a.fmt.includes('%S')) continue;
        let label = names[k];
        if (k === 'Z' && a.zipex) label = a.zipex;
        out.push({ k, text: a.upper.includes(k) && k !== 'Z' ? label.toUpperCase() : label, field: true });
      } else out.push({ text: m[2], field: false });
    }
    return out;
  }).filter((l) => l.some((p) => p.field));
}

export function addressCard(a) {
  const lines = addressLines(a);
  return `<div class="addr">${lines.map((l) => `<div class="addr-line">${l.map((p, i) => (p.field && l[i - 1]?.field ? '<span class="al"> </span>' : '') + (p.field ? `<span class="af af-${p.k}">${esc(p.text)}</span>` : `<span class="al">${esc(p.text)}</span>`)).join('')}</div>`).join('')}</div>`;
}

export function phoneDial(phone) {
  if (!phone) return '';
  const intl = phone.mobile?.international || `+${phone.cc}`;
  const rest = intl.replace(`+${phone.cc}`, '').trim();
  return `<div class="dial-seq"><span class="ds ds-p" title="${esc(tr('International call prefix used inside this country'))}">${esc(phone.intlPrefix || '00')}</span><span class="ds ds-c" title="${esc(tr('Country calling code'))}">+${esc(phone.cc)}</span><span class="ds ds-n" title="${esc(tr('Example mobile number'))}">${esc(rest)}</span></div>`;
}

export function bolt(volts, freqs) {
  return svg('0 0 60 60', `<circle cx="30" cy="30" r="27" class="plate"/><path d="M33 9 17 34h12l-3 17 17-26H31z" class="bolt"/>`, 'bolt', `${volts} V ${freqs} Hz`);
}
