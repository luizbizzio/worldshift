// A button on a map that saves what is on screen as a PNG, with the title, the legend and the credit of the
// source around it. The map is copied as it is drawn (the SVG with its computed styles written in, and its
// pictures as data), so what is saved is what is seen: the part of the world in view, the month, the colours
// the legend shows. Nothing leaves the browser.
import { h, icon, toast } from './ui.js';
import { tr } from './i18n.js';
import { DB } from './data.js';
import { dateLang } from './format.js';
import { COLORS, WIDTH, DENSITY, font, svgImage, frame, savePng, allowPicture, fileName, sentencesOf } from './imageframe.js';

/** The colours of a CSS linear-gradient, as [colour, position 0–1]. */
function stops(gradient) {
  const found = [...gradient.matchAll(/(rgba?\([^)]+\))\s*([\d.]+)?%?/g)];
  return found.map((m, i) => [m[1], m[2] != null && /%/.test(m[0]) ? Number(m[2]) / 100 : i / Math.max(1, found.length - 1)]);
}

/** The colour of a legend swatch: its fill, or the colour of its line when it is drawn as a line (the path of a satellite). */
function swatchColor(el) {
  const cs = getComputedStyle(el);
  return /^(transparent|rgba\(0, 0, 0, 0\))$/.test(cs.backgroundColor) && cs.borderTopStyle !== 'none' ? cs.borderTopColor : cs.backgroundColor;
}

/** The words of a map's legend and credit, read from the page. */
export function readPage(page) {
  const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
  const title = text(document.querySelector('main h1')) || document.title;
  const state = [...page.querySelectorAll('.mv-year, .ml-months output, .ml-time output, .ml-timeline output')].map(text).filter(Boolean);
  const year = page.querySelector('.ml-year')?.value;
  const sizeOf = (el) => el?.getBoundingClientRect().width || 0; // in some legends the size of the dot has a meaning too
  const keys = [...page.querySelectorAll('.ml-legend .ml-key')].filter((k) => k.getAttribute('aria-pressed') !== 'false').map((k) => ({
    color: k.querySelector('.ml-ln') ? getComputedStyle(k.querySelector('.ml-ln')).borderTopColor : k.querySelector('.ml-art') ? getComputedStyle(k.querySelector('.ml-art')).color : getComputedStyle(k.querySelector('.ml-sw') || k).backgroundColor,
    art: k.querySelector('.ml-art path')?.getAttribute('d'), size: sizeOf(k.querySelector('.ml-sw')), line: !!k.querySelector('.ml-ln'), dots: !!k.querySelector('.ml-dots'), label: text(k.children[1]), count: text(k.children[2]),
  }));
  // legends made of plain swatches with a text (the 3D views, the aurora) have no keys to press
  if (!keys.length) for (const k of page.querySelectorAll('.ml-legend .ml-keytext')) keys.push({ color: swatchColor(k.querySelector('.ml-sw') || k.querySelector('i') || k), label: text(k), count: '' });
  // the layers of the Atmosphere and of the inside of the Earth: buttons that open a layer
  if (!keys.length) for (const k of page.querySelectorAll('.ml-legend .pl-key')) keys.push({ color: swatchColor(k.querySelector('.ml-sw') || k), label: text(k), count: '' });
  // the classes of the maps of countries (landlocked, blood types): a swatch, a name and a count; the swatch of "no data" is a hatch
  if (!keys.length) {
    for (const k of page.querySelectorAll('.map-legend .legend > span')) {
      const sw = k.querySelector(':scope > i');
      if (!sw) continue;
      const count = text(k.querySelector('.muted')), label = text(k).replace(new RegExp(`\\s*${count.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '');
      keys.push({ color: sw.classList.contains('hatch-sw') ? '#46536a' : swatchColor(sw), label, count });
    }
  }
  // the sizes of the dots of the COVID-19 map
  if (!keys.length) for (const k of page.querySelectorAll('.ml-legend .cv-key')) keys.push({ color: swatchColor(k.querySelector('i')), size: sizeOf(k.querySelector('i')), label: text(k), count: '' });
  // the classes of a picture map (the main crops, the land cover) are a row of swatches with a name
  // (when one of them is looked at alone, the others are not on the picture)
  const alone = page.querySelector('.ml-zones > [aria-pressed=true]');
  if (!keys.length) for (const k of alone ? [alone] : page.querySelectorAll('.ml-zones > :is(span, button)')) if (k.querySelector('.ml-sw')) {
    // the share of the area, or the code of a climate, stands apart from the name
    const c = k.cloneNode(true), aside = [...c.querySelectorAll('.ml-share, .muted')].map((e) => { e.remove(); return text(e); });
    keys.push({ color: swatchColor(k.querySelector('.ml-sw')), label: text(c), count: aside.filter(Boolean).join('  ') });
  }
  const bar = [...page.querySelectorAll('.mv-bar')].find((b) => !b.closest('[hidden]')); // the scale of the heights is hidden under a photograph
  const scale = bar ? {
    stops: stops(getComputedStyle(bar).backgroundImage || bar.style.background),
    ends: [...page.querySelectorAll('.mv-legend .mv-end')].map(text),
    ticks: [...page.querySelectorAll('.mv-ticks span')].map((s) => ({ at: parseFloat(s.style.left) / 100, label: text(s) })),
    unit: text(page.querySelector('.mv-legend .mv-unit')),
    gap: text(page.querySelector('.mv-nodata')),
    gapColor: page.querySelector('.mv-nodata .ml-sw, .mv-nodata .ml-cap') ? swatchColor(page.querySelector('.mv-nodata .ml-sw, .mv-nodata .ml-cap')) : '',
  } : null;
  const meta = page.querySelector('.ml-meta, .mv-meta, .map-meta')?.cloneNode(true);
  meta?.querySelectorAll('a[href*="sources?s="]').forEach((a) => a.remove());
  // what a moving map shows just now (a country, an animal): it says more than the description, which tells how to use the page
  const about = page.querySelector('.ml-legend[data-about]')?.dataset.about || '';
  const said = page.querySelector('.ml-desc, .mapview > p, .map-desc'), parts = sentencesOf(text(said));
  const desc = about ? '' : parts.slice(0, Math.max(1, parts.length - Number(said?.dataset.how || 0))).join(' ');
  // the credit starts at the word "Source:" of the page: what comes before it is the note of the map
  const all = text(meta), at = all.lastIndexOf(tr('Source: ').trim());
  let note = [desc, at > 0 ? all.slice(0, at).trim() : ''].filter(Boolean).join(' ').replace(/\s*[·•]\s*$/, ''), credit = at > 0 ? all.slice(at).trim() : all;
  // what a page lets the visitor choose (a region, a year) belongs in the subtitle
  const chosen = about ? [] : [...page.querySelectorAll('.map-controls-row select, .mapview select, .ml-controls select')].filter((s) => s.value !== '' && !s.classList.contains('mv-ysel')).map((s) => text(s.selectedOptions[0])).filter(Boolean); // the years of two maps are written over each map
  const species = page.querySelector('.sp-search')?.dataset.chosen;
  if (species) chosen.push(species);
  // the date of the data: the years an indicator is from, or what a live map says it shows
  const dated = page.querySelector('[data-dated]')?.dataset.dated;
  const live = text(page.querySelector('.ml-known')).split(/(?<=\.)\s/)[0];
  // a map with a time slider left on "all" says how far its data reaches: the end of the slider
  const end = text(page.querySelector('.mv-years .mv-y1')), now = text(page.querySelector('.mv-years .mv-year'));
  const reach = !dated && end && now && end !== now && /^\d{4}s?$/.test(end) ? tr('Data up to {end}', { end }) : '';
  // a map of fixed places or a fixed picture says when its source was read; a live map says what it shows instead
  const key = /[?&]s=([\w-]+)/.exec(page.querySelector('a[href*="sources?s="]')?.getAttribute('href') || '')?.[1];
  const read = DB.sources[key]?.retrieved;
  const stored = read && !page.querySelector('.ml-known, .ml-status, .ml-gate') && !state.length
    ? tr('Source data retrieved on {date}', { date: new Date(`${read}T00:00:00Z`).toLocaleDateString(dateLang(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) }) : '';
  const when = dated || reach || (live.length <= 100 ? live : '');
  const facts = [...new Set([about, ...state, year, ...chosen, when].filter(Boolean))];
  const named = [...facts]; // for the name of the file
  // with no year or place to name, the line under the title says what the map shows, and the date goes with the credit
  if (!facts.length && desc) {
    const [first] = parts;
    facts.push(first);
    note = note.slice(first.length).trim();
  }
  // the name of what the colours stand for; where the visitor chooses it ("Colour by"), what was chosen
  const label = page.querySelector('.ml-label'), choice = label?.closest('.ml-controls') ? label.nextElementSibling?.querySelector('[aria-pressed=true], [aria-checked=true]') : label;
  return { title, named, subtitle: facts.join(' · '), keys, scale, note, credit: [credit || tr('Source: ') + document.title, stored].filter(Boolean).join(' '), label: text(choice) };
}

const KEY = 31, ROW = 44, DOT = 13; // letters, line and dot of the legend: small, so that the map takes most of the picture

/** Where each class of the legend goes: rows as wide as the picture. */
function placeKeys(ctx, keys, inner) {
  ctx.font = font(600, KEY);
  let x = 0, row = 0;
  return keys.map((k) => {
    const name = ctx.measureText(k.label).width, count = k.count ? 14 + ctx.measureText(k.count).width : 0;
    const w = DOT * 2 + 14 + name + count;
    if (x && x + w > inner) { x = 0; row++; }
    const at = { x, row, name };
    x += w + 34;
    return at;
  });
}

/** The legend of the page, drawn under the map: classes as chips, or a scale with a bar. */
export function drawLegend(ctx, info, x0, y0, inner) {
  let y = y0;
  const heading = info.label || info.scale?.unit;
  if (heading) { ctx.fillStyle = COLORS.soft; ctx.font = font(600, 29); ctx.fillText(heading, x0, y + 26); y += 40; }
  if (info.keys.length) {
    const largest = Math.max(...info.keys.map((k) => k.size || 0));
    placeKeys(ctx, info.keys, inner).forEach((at, i) => {
      const k = info.keys[i], x = x0 + at.x, ky = y + at.row * ROW;
      ctx.fillStyle = k.color;
      if (k.art) { ctx.save(); ctx.translate(x + DOT, ky + 21); ctx.scale((DOT * 2 + 12) / 32, (DOT * 2 + 12) / 32); ctx.fill(new Path2D(k.art)); ctx.restore(); }
      ctx.beginPath();
      if (k.art) { /* drawn above */ } else if (k.dots) for (let i = 0; i < 3; i++) ctx.rect(x + (i * (DOT * 2 - 6)) / 2, ky + 17, 6, 7); else if (k.line) ctx.rect(x, ky + 17, DOT * 2, 7); else ctx.arc(x + DOT, ky + 20, k.size ? Math.max(5, (DOT * k.size) / largest) : DOT, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COLORS.text;
      ctx.fillText(k.label, x + DOT * 2 + 14, ky + 31);
      if (!k.count) return;
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(k.count, x + DOT * 2 + 28 + at.name, ky + 31);
    });
  } else if (info.scale) {
    const s = info.scale, bar = 28;
    const grad = ctx.createLinearGradient(x0, 0, x0 + inner, 0);
    for (const [c, at] of s.stops) grad.addColorStop(Math.min(1, Math.max(0, at)), c);
    ctx.fillStyle = grad;
    ctx.fillRect(x0, y, inner, bar);
    y += bar;
    ctx.fillStyle = COLORS.text;
    // the figures share the width of the bar: a smaller letter where they would touch
    let size = KEY;
    const wide = () => { ctx.font = font(600, size); return s.ticks.some((t, i) => i && (t.at - s.ticks[i - 1].at) * inner < (ctx.measureText(t.label).width + ctx.measureText(s.ticks[i - 1].label).width) / 2 + 18); };
    while (size > 24 && wide()) size -= 2;
    for (const t of s.ticks) {
      const half = ctx.measureText(t.label).width / 2, x = x0 + Math.min(inner - half, Math.max(half, t.at * inner));
      ctx.fillRect(x0 + t.at * inner - 1.5, y, 3, 10);
      ctx.fillText(t.label, x - half, y + 16 + size * 0.8);
    }
    if (s.ticks.length) y += 50;
    ctx.font = font(600, 28);
    if (s.ends[0]) ctx.fillText(`← ${s.ends[0]}`, x0, y + 32);
    if (s.ends[1]) { ctx.textAlign = 'right'; ctx.fillText(`${s.ends[1]} →`, x0 + inner, y + 32); ctx.textAlign = 'left'; }
    if (s.gap) {
      const wd = 48 + ctx.measureText(s.gap).width, gx = s.ends[0] ? x0 + (inner - wd) / 2 : x0;
      ctx.save(); ctx.beginPath(); ctx.rect(gx, y + 6, 36, 30); ctx.clip();
      ctx.fillStyle = s.gapColor || '#242c37'; ctx.fillRect(gx, y + 6, 36, 30);
      if (!s.gapColor) { ctx.strokeStyle = '#5d6d88'; ctx.lineWidth = 5; ctx.beginPath(); for (let i = -30; i < 40; i += 12) { ctx.moveTo(gx + i, y + 36); ctx.lineTo(gx + i + 30, y + 6); } ctx.stroke(); }
      ctx.restore();
      ctx.fillStyle = COLORS.soft; ctx.fillText(s.gap, gx + 48, y + 32);
    }
  }
}

/** The height the legend needs, worked out before the canvas is made. */
export function legendHeight(info, inner = WIDTH - 80) {
  const s = info.scale, head = info.label || s?.unit ? 40 : 0;
  if (info.keys.length) return head + (placeKeys(document.createElement('canvas').getContext('2d'), info.keys, inner).at(-1).row + 1) * ROW;
  return s ? head + 28 + (s.ticks.length ? 50 : 0) + (s.gap || s.ends.some(Boolean) ? 40 : 0) : 0;
}

/** The scale bars of the map (km and miles), drawn where the page shows them. */
function drawScale(ctx, mapEl, picture, x0, y0) {
  const k = picture.k;
  for (const bar of mapEl.querySelectorAll('.map-scale .ms-bar')) {
    if (!bar.textContent) continue; // not worked out yet
    const r = bar.getBoundingClientRect();
    const x = x0 + (r.left - picture.box.left) * k, y = y0 + (r.top - picture.box.top) * k, w = r.width * k, hh = r.height * k;
    const size = Math.min(38, Math.max(32, Math.round(12.5 * k))), wide = (ctx.font = font(600, size), ctx.measureText(bar.textContent.trim()).width);
    ctx.fillStyle = 'rgba(10,16,25,0.7)';
    ctx.fillRect(x - 8, y + hh - size - 18, Math.max(w, wide) + 24, size + 26);
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = Math.max(2, 1.5 * k);
    ctx.beginPath(); ctx.moveTo(x, y + hh - 5 * k); ctx.lineTo(x, y + hh); ctx.lineTo(x + w, y + hh); ctx.lineTo(x + w, y + hh - 5 * k); ctx.stroke();
    ctx.fillStyle = COLORS.text;
    ctx.fillText(bar.textContent.trim(), x + 8, y + hh - 12);
  }
}

// ── The picture of a map: the map across the whole width, the rest in few and low rows above and below it ──

const TALLEST = 1300; // units: a map upright on a phone is held by its height, and stands in the middle

/**
 * The picture of a map. `ratio` is the height of the map over its width; `make(w)` gives { h, draw(ctx, x, y) }, the map drawn `w` wide.
 */
export async function mapPicture(info, ratio, make, { path, credit } = {}) {
  const w = Math.round(Math.min(WIDTH, TALLEST / ratio)), body = await make(w);
  return frame({ title: info.title, subtitle: info.subtitle, credit: credit || info.credit, path, note: info.note, noteMax: 2, low: true, bodyH: body.h,
    drawBody: (ctx, _, y) => { const x = (WIDTH - w) / 2; body.draw(ctx, x, y); ctx.strokeStyle = COLORS.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WIDTH, y); ctx.moveTo(0, y + body.h); ctx.lineTo(WIDTH, y + body.h); ctx.stroke(); },
    legendH: legendHeight(info), drawLegend: (ctx, x, y, inner) => drawLegend(ctx, info, x, y, inner) });
}

/** The height of an element over its width, as it is on screen. */
export const ratioOf = (el) => { const r = el.getBoundingClientRect(); return Math.max(0.2, r.height / Math.max(1, r.width)); };

// the dots and lines of a picture are as large as on a map this many pixels wide, whatever the screen: large enough to be seen on a phone
export const ACROSS = 720;

/** What moves over the map, drawn again at the size of the picture. */
function drawStages(ctx, map, x, y, w, h) {
  for (const s of map.stages || []) ctx.drawImage(s.snapshot(w * DENSITY, (w * DENSITY) / ACROSS), x, y, w, h);
}

async function render(map, page, path) {
  const info = readPage(page);
  const drop = '.ring, .ml-ring, .hover-ring, title';
  // two years of an indicator: the two maps side by side, each under its own year, and the legend under both
  const pair = map.pair?.();
  if (pair) {
    const top = 52, gap = 12, w = Math.round((WIDTH - gap) / 2);
    const pics = await Promise.all(pair.map((p) => svgImage(p.svg, w, drop, ACROSS)));
    return frame({
      title: info.title, subtitle: info.subtitle, note: info.note, noteMax: 2, low: true, credit: info.credit, path: path?.(),
      bodyH: top + Math.max(...pics.map((p) => p.h)),
      drawBody: (ctx, x, y) => pics.forEach((p, i) => {
        const left = i * (w + gap);
        ctx.fillStyle = COLORS.text;
        ctx.font = font(700, 40);
        ctx.fillText(pair[i].label, left + (i ? 16 : x), y + 36);
        ctx.drawImage(p.image, left, y + top, p.w, p.h);
      }),
      legendH: legendHeight(info),
      drawLegend: (ctx, x, y, inner) => drawLegend(ctx, info, x, y, inner),
    });
  }
  const svg = map.el.querySelector('.map-svg');
  return mapPicture(info, ratioOf(svg), async (w) => {
    const picture = await svgImage(svg, w, drop, ACROSS);
    return { h: picture.h, draw: (ctx, x, y) => { ctx.drawImage(picture.image, x, y, picture.w, picture.h); drawStages(ctx, map, x, y, picture.w, picture.h); drawScale(ctx, map.el, picture, x, y); } };
  }, { path: path?.() });
}

/** The name of a map's picture: its title, what is chosen on it (year, region...) and the picked country. */
export function mapFileName(page, map) {
  const info = readPage(page);
  const picked = new URLSearchParams(location.search).get('country');
  return fileName(info.title, info.named, map?.pair?.()?.map((p) => p.label), DB.byId[picked]?.name);
}

/** The globe as it is on screen (the ball and, over it, its dots), inside the frame the flat maps have. */
async function renderGlobe(map, page) {
  const canvas = map.el.querySelector('canvas.globe-canvas');
  if (!canvas) throw new Error('no globe');
  const ratio = ratioOf(canvas);
  return mapPicture(readPage(page), ratio, (w) => {
    const h = Math.round(w * ratio);
    return { h, draw: (ctx, x, y) => {
      ctx.fillStyle = '#0a1019'; ctx.fillRect(x, y, w, h);
      for (const l of map.globeLayers()) ctx.drawImage(l, x, y, w, h); // in this turn, while the graphics card still holds the picture
      drawStages(ctx, map, x, y, w, h);
    } };
  });
}

/** Puts the "save as image" button with the other controls of a map. `page` is the element that holds the map and its legend. */
export function addExportButton(map, pageOf, pathOf) {
  const controls = map.el.querySelector('.map-controls');
  if (!controls) return;
  let busy = false;
  const button = h('button.btn.btn-icon.btn-sm.map-export', {
    type: 'button', title: tr('Save the map as an image'), 'aria-label': tr('Save the map as an image'), html: icon('download'),
    onclick: async () => {
      if (busy) return;
      busy = true;
      toast(tr('Saving the image…'));
      try {
        const page = pageOf || map.el.closest('main') || document;
        await savePng(map.isGlobe?.() ? await renderGlobe(map, page) : await render(map, page, pathOf), mapFileName(page, map));
      } catch (error) {
        console.warn('[worldshift] the map could not be saved as an image', error);
        toast(tr('Could not save the image'));
      } finally { busy = false; }
    },
  });
  controls.append(button);
  allowPicture(button);
}
