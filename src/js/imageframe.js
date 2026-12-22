// What the "save as image" buttons share: how an SVG on the page is copied as it is drawn, the frame that goes
// around every saved picture (title, legend, note, credit, address of the site) and the download itself.
import { h, toast } from './ui.js';
import { tr, stripLanguage } from './i18n.js';

export const WIDTH = 1600; // the width every saved picture is drawn at (all the sizes in the code are in these units)
export const DENSITY = 2; // the pixels of the file for each unit: the saved picture is 3200 pixels across
export const SITE = 'worldshift.org'; // the address printed on the picture, whatever address the page was opened from
export const COLORS = { bg: '#0f141b', panel: '#171e28', text: '#e6e9ef', muted: '#8a94a6', line: '#2a3240' };
const SANS = 'system-ui, sans-serif'; // i18n-ignore
const SERIF = 'Georgia, "Times New Roman", serif'; // i18n-ignore
export const font = (weight, size, family = SANS) => `${weight} ${size}px ${family}`;
export { SERIF };
const STYLE_PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-linejoin', 'stroke-linecap', 'opacity', 'display', 'visibility', 'vector-effect', 'image-rendering', 'mix-blend-mode', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'paint-order'];
const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK = 'http://www.w3.org/1999/xlink';

const blobToDataUrl = (blob) => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = fail; r.readAsDataURL(blob); });

/** A picture of another site as data, drawn on a canvas (needs the site to allow it, as NASA's and GBIF's do). */
const remoteDataUrl = (url) => new Promise((ok, fail) => {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    try { ok(c.toDataURL('image/png')); } catch (e) { fail(e); }
  };
  img.onerror = () => fail(new Error('the picture could not be read'));
  img.src = url;
});

/** An SVG of the page as a picture: styles written in, its own pictures inlined, the parts that `drop` matches left out. */
export async function svgImage(svg, size, drop = 'title') {
  const box = svg.getBoundingClientRect();
  const w = size, hh = Math.max(200, Math.round((size * box.height) / box.width));
  const clone = svg.cloneNode(true);
  const from = svg.querySelectorAll('*'), to = clone.querySelectorAll('*');
  from.forEach((node, i) => {
    const cs = getComputedStyle(node);
    to[i].setAttribute('style', STYLE_PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).filter((s) => !s.endsWith(':')).join(';'));
  });
  clone.querySelectorAll(drop).forEach((n) => n.remove());
  // the pictures inside the SVG go in as data: an SVG drawn as an image loads nothing else
  const hrefOf = (img) => img.getAttribute('href') || img.getAttributeNS(XLINK, 'href');
  const pictures = new Map();
  for (const img of clone.querySelectorAll('image')) {
    const url = hrefOf(img);
    if (!url || url.startsWith('data:')) continue;
    // pictures of another site, and those made on the page (blob:), are read as pictures (the page may show them, not request them: the policy does not let it connect to a blob:); those of this site are fetched
    if (!pictures.has(url)) pictures.set(url, url.startsWith('blob:') || new URL(url, location.href).origin !== location.origin ? remoteDataUrl(url) : fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))).then(blobToDataUrl));
  }
  const data = new Map(await Promise.all([...pictures].map(async ([url, p]) => [url, await p])));
  for (const img of clone.querySelectorAll('image')) {
    const url = hrefOf(img);
    if (data.has(url)) { img.setAttribute('href', data.get(url)); img.removeAttributeNS(XLINK, 'href'); }
  }
  clone.setAttribute('xmlns', SVG_NS);
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(hh));
  clone.removeAttribute('class');
  clone.setAttribute('style', 'background:#0a1019');
  return { image: await loadImage(new XMLSerializer().serializeToString(clone)), w, h: hh, k: w / box.width, box };
}

/** An SVG written as text, loaded as an image. */
export async function loadImage(svgText) {
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }));
  const image = new Image();
  try {
    await new Promise((ok, fail) => { image.onload = ok; image.onerror = () => fail(new Error('the picture could not be drawn')); image.src = url; });
  } finally { URL.revokeObjectURL(url); }
  return image;
}

/** Breaks a text into lines no wider than `width` for the font set on `ctx`. */
export function wrap(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** The address of the page without the language of the visitor: whoever opens the link gets their own. */
export function siteAddress(path = stripLanguage(location.pathname)) {
  if (path.includes('?')) return `${SITE}${path}`.slice(0, 110); // a path that already says all of it
  const query = new URLSearchParams(location.search);
  query.delete('lang');
  return `${SITE}${path}${query.toString() ? `?${query}` : ''}`.slice(0, 110);
}

/** The logo and the name, ending at `right` on the baseline `y` (the shapes are those of scripts/lib/site-meta.mjs). */
function drawBrand(ctx, right, y) {
  const parts = [['World', font(500, 28), COLORS.text], ['Shift', font(750, 28), '#4d9bff']]; // i18n-ignore
  const widths = parts.map(([text, f]) => { ctx.font = f; return ctx.measureText(text).width; });
  const mark = 36, gap = 10;
  let x = right - widths[0] - widths[1] - gap - mark;
  ctx.save();
  ctx.translate(x, y - 28);
  ctx.scale(mark / 32, mark / 32);
  ctx.fillStyle = '#e9ecf0';
  ctx.fill(new Path2D('M8.5 14.5a11 11 0 0 1 22 0z'));
  ctx.fillStyle = '#4d9bff';
  ctx.fill(new Path2D('M1.5 17.5h22a11 11 0 0 1-22 0z'));
  ctx.restore();
  x += mark + gap;
  parts.forEach(([text, f, color], i) => { ctx.font = f; ctx.fillStyle = color; ctx.fillText(text, x, y); x += widths[i]; });
}

/**
 * The frame around a picture: title and subtitle above; below it a legend, a note, the credit of the source and the
 * address of the site. `drawBody(ctx, x, y, width)` draws the content, `bodyH` is its height; `drawLegend(ctx, x, y, width)`
 * is the same for a legend of `legendH`. Returns the canvas.
 */
export function frame({ title, subtitle, note = '', credit, path, bodyH, drawBody, legendH = 0, drawLegend }) {
  const pad = 40, inner = WIDTH - pad * 2;
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = font(400, 20);
  const noteLines = note ? wrap(probe, note, inner) : [];
  probe.font = font(600, 22);
  const creditLines = wrap(probe, credit, inner);
  // the address goes at the right end of the last line of the credit where both fit; under it where they do not
  const address = siteAddress(path), lastWidth = probe.measureText(creditLines.at(-1) || '').width;
  probe.font = font(600, 20);
  const beside = creditLines.length > 0 && lastWidth + 40 + probe.measureText(address).width <= inner;
  const head = 118;
  const foot = (legendH ? legendH + 24 : 0) + noteLines.length * 28 + (noteLines.length ? 14 : 0) + creditLines.length * 30 + 24 + (beside ? 34 : 66);
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * DENSITY;
  canvas.height = (head + bodyH + foot) * DENSITY;
  const ctx = canvas.getContext('2d');
  ctx.scale(DENSITY, DENSITY);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, WIDTH, head + bodyH + foot);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = COLORS.text;
  ctx.font = font(700, 46, SERIF);
  ctx.fillText(title, pad, 62);
  if (subtitle) { ctx.fillStyle = COLORS.muted; ctx.font = font(500, 26); ctx.fillText(subtitle, pad, 100); }
  drawBrand(ctx, WIDTH - pad, 62);
  drawBody(ctx, pad, head, inner);
  let y = head + bodyH + 24;
  if (legendH) { drawLegend(ctx, pad, y, inner); y += legendH + 8; }
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(400, 20);
  for (const line of noteLines) { ctx.fillText(line, pad, y + 20); y += 28; }
  if (noteLines.length) y += 14;
  ctx.fillStyle = COLORS.text;
  ctx.font = font(600, 22);
  for (const line of creditLines) { ctx.fillText(line, pad, y + 22); y += 30; }
  y += 8;
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(600, 20);
  if (beside) { ctx.textAlign = 'right'; ctx.fillText(address, WIDTH - pad, y - 16); ctx.textAlign = 'left'; }
  else ctx.fillText(address, pad, y + 32);
  return canvas;
}

/**
 * The name of a saved picture, from what it shows: "worldshift-life-expectancy-1990-brazil.png", in the language of
 * the page. Letters of every script stay; long parts (the sentence a live map says) are left out.
 */
export function fileName(...parts) {
  const words = parts.flat().filter((p) => p && String(p).length <= 40)
    .map((p) => String(p).normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, ''))
    .filter(Boolean);
  return `worldshift-${[...new Set(words)].join('-').slice(0, 120) || 'image'}.png`;
}

/** Saves a canvas as a PNG file, with the notices the buttons give. */
export async function savePng(canvas, name) {
  const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast(tr('Image saved'));
}

/** A button that makes a picture when pressed: `make()` returns the canvas and the file name; it says what went wrong. */
export function imageButton(icon, make) {
  let busy = false;
  return h('button.btn.btn-sm.img-export', {
    type: 'button',
    html: `${icon}<span>${tr('Save as image')}</span>`,
    onclick: async () => {
      if (busy) return;
      busy = true;
      toast(tr('Saving the image…'));
      try {
        const { canvas, name } = await make();
        await savePng(canvas, name);
      } catch (error) {
        console.warn('[worldshift] the picture could not be saved', error);
        toast(tr('Could not save the image'));
      } finally { busy = false; }
    },
  });
}

/** Whether the map on screen is under a non-commercial licence (the page marks it): such a picture is not offered. */
export const held = () => !!document.querySelector('.mx-bar .nc-badge, .mx-main .nc-text');

/** Keeps `button` off while the map on screen is under a non-commercial licence, as the download buttons are. */
export function allowPicture(button) {
  const sync = () => {
    button.disabled = held();
    if (button.disabled) button.title = tr('Non-commercial data is not offered for download. Get it from its publisher.');
    else if (button.dataset.title) button.title = button.dataset.title;
  };
  button.dataset.title = button.title || '';
  sync();
  const watch = new MutationObserver(() => { if (!button.isConnected) watch.disconnect(); else sync(); });
  watch.observe(document.body, { childList: true, subtree: true });
}
