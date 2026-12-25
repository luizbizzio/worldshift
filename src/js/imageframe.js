// What the "save as image" buttons share: how an SVG on the page is copied as it is drawn, the frame that goes
// around every saved picture (title, legend, note, credit, address of the site) and the download itself.
import { h, toast } from './ui.js';
import { tr, stripLanguage } from './i18n.js';

export const WIDTH = 1600; // the width every saved picture is drawn at (all the sizes in the code are in these units)
export const DENSITY = 2; // the pixels of the file for each unit: the saved picture is 3200 pixels across
export const SITE = 'worldshift.org'; // the address printed on the picture, whatever address the page was opened from
export const COLORS = { bg: '#0f141b', panel: '#171e28', text: '#e6e9ef', soft: '#c3cad6', muted: '#98a3b6', line: '#2a3240' };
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

/**
 * An SVG of the page as a picture: styles written in, its own pictures inlined, the parts that `drop` matches left out.
 * Lines and dots with a width in pixels of the screen (vector-effect) grow with the picture, as if it were `across` pixels
 * wide on the screen (by default as wide as it is there), so that they do not shrink to specks.
 */
export async function svgImage(svg, size, drop = 'title', across = 0) {
  const box = svg.getBoundingClientRect();
  const w = size, hh = Math.max(200, Math.round((size * box.height) / box.width));
  const clone = svg.cloneNode(true);
  const grow = Math.max(1, size / (across || box.width));
  const wide = [];
  const from = svg.querySelectorAll('*'), to = clone.querySelectorAll('*');
  from.forEach((node, i) => {
    const cs = getComputedStyle(node);
    if (grow > 1 && cs.vectorEffect === 'non-scaling-stroke') {
      // a large dot grows less: enlarged as much as a speck, those of a crowded map would cover it
      const w = parseFloat(cs.strokeWidth);
      wide.push([to[i], w + (grow - 1) * Math.min(w, 4)]);
    }
    to[i].setAttribute('style', STYLE_PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).filter((s) => !s.endsWith(':')).join(';'));
  });
  for (const [node, w2] of wide) node.style.strokeWidth = `${w2.toFixed(2)}px`;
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

/** The logo and the name, ending at `right` on the baseline `y` (the shapes are those of scripts/lib/site-meta.mjs); returns their width. */
function drawBrand(ctx, right, y, draw = true) {
  const parts = [['World', font(500, 36), COLORS.text], ['Shift', font(750, 36), '#4d9bff']]; // i18n-ignore
  const widths = parts.map(([text, f]) => { ctx.font = f; return ctx.measureText(text).width; });
  const mark = 46, gap = 12, width = widths[0] + widths[1] + gap + mark;
  if (!draw) return width;
  let x = right - width;
  ctx.save();
  ctx.translate(x, y - 36);
  ctx.scale(mark / 32, mark / 32);
  ctx.fillStyle = '#e9ecf0';
  ctx.fill(new Path2D('M8.5 14.5a11 11 0 0 1 22 0z'));
  ctx.fillStyle = '#4d9bff';
  ctx.fill(new Path2D('M1.5 17.5h22a11 11 0 0 1-22 0z'));
  ctx.restore();
  x += mark + gap;
  parts.forEach(([text, f, color], i) => { ctx.font = f; ctx.fillStyle = color; ctx.fillText(text, x, y); x += widths[i]; });
  return width;
}

/** The sentences of a text ("magnitude 6.5" is not the end of one). */
export const sentencesOf = (text) => text.split(/(?<=[.!?।۔])\s+(?!\p{Ll})|(?<=[。！？])\s*/u).filter(Boolean);

/** As many whole sentences of a text as fit in `max` lines (the first one always): the rest is on the page. */
export function sentences(ctx, text, width, max) {
  let kept = [], said = '';
  for (const part of sentencesOf(text)) {
    const next = said ? `${said}${/[。！？]$/.test(said) ? '' : ' '}${part}` : part;
    const lines = wrap(ctx, next, width);
    if (kept.length && lines.length > max) break;
    said = next;
    kept = lines;
  }
  return kept;
}

/**
 * The frame around a picture: title and subtitle above; below it a legend, a note, the credit of the source and the
 * address of the site. `drawBody(ctx, x, y, width)` draws the content, `bodyH` is its height; `drawLegend(ctx, x, y, width)`
 * is the same for a legend of `legendH`. Returns the canvas. The pictures are mostly seen on a phone, about 400 pixels
 * across: letters of 40 units are 10 pixels there, and nothing a reader needs is written smaller than 34.
 * `low` keeps what is around the content small, for the maps: there the map is what counts (mapexport.js).
 */
export function frame({ title, subtitle, note = '', credit, path, bodyH, drawBody, legendH = 0, drawLegend, noteMax = 4, low = false }) {
  const width = WIDTH, sub = low ? 32 : 36, line = low ? 34 : 38, small = low ? 25 : 28;
  const pad = 40, inner = width - pad * 2;
  const probe = document.createElement('canvas').getContext('2d');
  const brand = drawBrand(probe, 0, 0, false);
  // a long title takes a smaller letter, then a second line
  let size = low ? 58 : 72;
  const titleLines = () => { probe.font = font(700, size, SERIF); return wrap(probe, title, inner - brand - 40); };
  while (size > (low ? 46 : 54) && titleLines().length > 1) size -= 6;
  const heads = titleLines();
  probe.font = font(500, sub);
  const subLines = subtitle ? wrap(probe, subtitle, inner) : [];
  probe.font = font(400, small);
  let noteLines = note ? sentences(probe, note, inner, noteMax) : [];
  if (low && noteLines.length > noteMax) noteLines = []; // a long sentence stays on the page
  probe.font = font(600, small);
  const creditLines = wrap(probe, credit, inner);
  // the address goes at the right end of the last line of the credit where both fit; under it where they do not
  const address = siteAddress(path), lastWidth = probe.measureText(creditLines.at(-1) || '').width;
  const beside = creditLines.length > 0 && lastWidth + 40 + probe.measureText(address).width <= inner;
  const head = 28 + heads.length * (size + 8) + subLines.length * (sub + 10) + (low ? 14 : 22);
  const above = low ? 20 : 28; // under the content
  const foot = above + (legendH ? legendH + (low ? 12 : 20) : 0) + (noteLines.length ? noteLines.length * line + (low ? 8 : 16) : 0) + (creditLines.length + (beside ? 0 : 1)) * line + (low ? 16 : 22);
  const canvas = document.createElement('canvas');
  canvas.width = width * DENSITY;
  canvas.height = (head + bodyH + foot) * DENSITY;
  const ctx = canvas.getContext('2d');
  ctx.scale(DENSITY, DENSITY);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, width, head + bodyH + foot);
  ctx.textBaseline = 'alphabetic';
  let y = 28;
  ctx.fillStyle = COLORS.text;
  ctx.font = font(700, size, SERIF);
  for (const line of heads) { ctx.fillText(line, pad, y + size * 0.82); y += size + 8; }
  drawBrand(ctx, width - pad, 28 + size * 0.82);
  ctx.fillStyle = COLORS.soft;
  ctx.font = font(500, sub);
  for (const text of subLines) { ctx.fillText(text, pad, y + sub - 2); y += sub + 10; }
  drawBody(ctx, pad, head, inner);
  y = head + bodyH + above;
  if (legendH) { drawLegend(ctx, pad, y, inner); y += legendH + (low ? 12 : 20); }
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(400, small);
  for (const text of noteLines) { ctx.fillText(text, pad, y + small); y += line; }
  if (noteLines.length) y += low ? 8 : 16;
  ctx.fillStyle = COLORS.soft;
  ctx.font = font(600, small);
  for (const text of creditLines) { ctx.fillText(text, pad, y + small); y += line; }
  ctx.fillStyle = '#7db4ff';
  if (beside) { ctx.textAlign = 'right'; ctx.fillText(address, width - pad, y - line + small); ctx.textAlign = 'left'; } else ctx.fillText(address, pad, y + small);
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
