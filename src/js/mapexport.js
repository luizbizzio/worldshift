// A button on a map that saves what is on screen as a PNG, with the title, the legend and the credit of the
// source around it. The map is copied as it is drawn (the SVG with its computed styles written in, and its
// pictures as data), so what is saved is what is seen: the part of the world in view, the month, the colours
// the legend shows. Nothing leaves the browser.
import { h, icon, toast } from './ui.js';
import { tr } from './i18n.js';
import { DB } from './data.js';
import { dateLang } from './format.js';
import { COLORS, WIDTH, font, svgImage, frame, savePng, allowPicture, fileName } from './imageframe.js';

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
  const keys = [...page.querySelectorAll('.ml-legend .ml-key')].filter((k) => k.getAttribute('aria-pressed') !== 'false').map((k) => ({
    color: getComputedStyle(k.querySelector('.ml-sw') || k).backgroundColor, label: text(k.children[1]), count: text(k.children[2]),
  }));
  // legends made of plain swatches with a text (the 3D views, the aurora) have no keys to press
  if (!keys.length) for (const k of page.querySelectorAll('.ml-legend .ml-keytext')) keys.push({ color: swatchColor(k.querySelector('.ml-sw') || k.querySelector('i') || k), label: text(k), count: '' });
  // the layers of the Atmosphere and of the inside of the Earth: buttons that switch a layer on or off
  if (!keys.length) for (const k of page.querySelectorAll('.ml-legend .pl-key')) if (k.getAttribute('aria-pressed') !== 'false') keys.push({ color: swatchColor(k.querySelector('.ml-sw') || k), label: text(k), count: '' });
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
  if (!keys.length) for (const k of page.querySelectorAll('.ml-legend .cv-key')) keys.push({ color: swatchColor(k.querySelector('i')), label: text(k), count: '' });
  // the classes of a picture map (the main crops, the land cover) are a row of swatches with a name
  if (!keys.length) for (const k of page.querySelectorAll('.ml-zones > span')) if (k.querySelector('.ml-sw')) keys.push({ color: swatchColor(k.querySelector('.ml-sw')), label: text(k), count: '' });
  const bar = page.querySelector('.mv-bar');
  const scale = bar ? {
    stops: stops(getComputedStyle(bar).backgroundImage || bar.style.background),
    ends: [...page.querySelectorAll('.mv-legend .mv-end')].map(text),
    ticks: [...page.querySelectorAll('.mv-ticks span')].map((s) => ({ at: parseFloat(s.style.left) / 100, label: text(s) })),
    gap: text(page.querySelector('.mv-nodata')),
  } : null;
  const meta = page.querySelector('.ml-meta, .mv-meta, .map-meta')?.cloneNode(true);
  meta?.querySelectorAll('a[href*="sources?s="]').forEach((a) => a.remove());
  const desc = text(page.querySelector('.ml-desc, .mapview > p, .map-desc'));
  // the credit starts at the word "Source:" of the page: what comes before it is the note of the map
  const all = text(meta), at = all.lastIndexOf(tr('Source: ').trim());
  const note = [desc, at > 0 ? all.slice(0, at).trim() : ''].filter(Boolean).join(' ').replace(/\s*[·•]\s*$/, ''), credit = at > 0 ? all.slice(at).trim() : all;
  // what a page lets the visitor choose (a region, a year) belongs in the subtitle
  const chosen = [...page.querySelectorAll('.map-controls-row select, .mapview select, .ml-controls select')].filter((s) => s.value !== '' && !s.classList.contains('mv-ysel')).map((s) => text(s.selectedOptions[0])).filter(Boolean); // the years of two maps are written over each map
  // the date of the data: the years an indicator is from, or what a live map says it shows
  const dated = page.querySelector('[data-dated]')?.dataset.dated;
  const live = text(page.querySelector('.ml-status [role=status]')).split(/(?<=\.)\s/)[0];
  // a map with a time slider left on "all" says how far its data reaches: the end of the slider
  const end = text(page.querySelector('.mv-years .mv-y1')), now = text(page.querySelector('.mv-years .mv-year'));
  const reach = !dated && end && now && end !== now && /^\d{4}s?$/.test(end) ? tr('Data up to {end}', { end }) : '';
  // a map of fixed places or a fixed picture says when its source was read; a live map says what it shows instead
  const key = /[?&]s=([\w-]+)/.exec(page.querySelector('a[href*="sources?s="]')?.getAttribute('href') || '')?.[1];
  const read = DB.sources[key]?.retrieved;
  const stored = read && !page.querySelector('.ml-status, .ml-gate') && !state.length
    ? tr('Source data retrieved on {date}', { date: new Date(`${read}T00:00:00Z`).toLocaleDateString(dateLang(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) }) : '';
  const when = dated || reach || (live.length <= 100 ? live : '') || stored;
  return { title, subtitle: [...new Set([...state, year, ...chosen, when].filter(Boolean))].join(' · '), keys, scale, note, credit: credit || tr('Source: ') + document.title, label: text(page.querySelector('.ml-label')) };
}

/** The legend of the page, drawn under the map: classes as chips, or a scale with a bar. */
export function drawLegend(ctx, info, x0, y0, inner) {
  let y = y0;
  if (info.keys.length) {
    if (info.label) { ctx.fillStyle = COLORS.muted; ctx.font = font(600, 22); ctx.fillText(info.label, x0, y + 22); y += 36; }
    let x = x0;
    ctx.font = font(500, 24);
    for (const k of info.keys) {
      const wd = 30 + ctx.measureText(`${k.label}  ${k.count}`).width + 34;
      if (x + wd > x0 + inner + 1) { x = x0; y += 40; }
      ctx.fillStyle = k.color;
      ctx.beginPath(); ctx.arc(x + 11, y + 14, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = COLORS.text;
      ctx.fillText(k.label, x + 30, y + 22);
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(k.count, x + 30 + ctx.measureText(`${k.label}  `).width, y + 22);
      x += wd;
    }
  } else if (info.scale) {
    const s = info.scale;
    ctx.font = font(500, 22);
    const left = s.ends[0] ? ctx.measureText(s.ends[0]).width + 16 : 0, right = s.ends[1] ? ctx.measureText(s.ends[1]).width + 16 : 0;
    const bx = x0 + left, bw = inner - left - right, by = y + 6;
    const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    for (const [c, at] of s.stops) grad.addColorStop(Math.min(1, Math.max(0, at)), c);
    ctx.fillStyle = grad;
    ctx.fillRect(bx, by, bw, 24);
    ctx.fillStyle = COLORS.muted;
    if (s.ends[0]) ctx.fillText(s.ends[0], x0, by + 20);
    if (s.ends[1]) { ctx.textAlign = 'right'; ctx.fillText(s.ends[1], x0 + inner, by + 20); ctx.textAlign = 'left'; }
    ctx.textAlign = 'center';
    for (const t of s.ticks) ctx.fillText(t.label, bx + t.at * bw, by + 56);
    ctx.textAlign = 'left';
    y += 96;
    if (s.gap) {
      ctx.fillStyle = '#242c37'; ctx.fillRect(x0, y - 6, 26, 22);
      ctx.save(); ctx.beginPath(); ctx.rect(x0, y - 6, 26, 22); ctx.clip(); ctx.strokeStyle = '#46536a'; ctx.lineWidth = 4; ctx.beginPath();
      for (let i = -22; i < 30; i += 8) { ctx.moveTo(x0 + i, y + 16); ctx.lineTo(x0 + i + 22, y - 6); }
      ctx.stroke(); ctx.restore();
      ctx.fillStyle = COLORS.muted; ctx.fillText(s.gap, x0 + 38, y + 12);
    }
  }
}

/** The height the legend needs, worked out before the canvas is made. */
export function legendHeight(info) {
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = font(500, 24);
  if (info.keys.length) {
    const inner = WIDTH - 80;
    let x = 0, rows = 1;
    for (const k of info.keys) { const wd = 30 + probe.measureText(`${k.label}  ${k.count}`).width + 34; if (x + wd > inner) { rows++; x = 0; } x += wd; }
    return rows * 40 + (info.label ? 36 : 0);
  }
  return info.scale ? 96 + (info.scale.gap ? 36 : 0) : 0;
}

/** The scale bars of the map (km and miles), drawn where the page shows them. */
function drawScale(ctx, mapEl, picture, x0, y0) {
  const k = picture.k;
  for (const bar of mapEl.querySelectorAll('.map-scale .ms-bar')) {
    const r = bar.getBoundingClientRect();
    const x = x0 + (r.left - picture.box.left) * k, y = y0 + (r.top - picture.box.top) * k, w = r.width * k, hh = r.height * k;
    ctx.fillStyle = 'rgba(10,16,25,0.55)';
    ctx.fillRect(x - 4 * k, y - 2 * k, w + 8 * k, hh + 4 * k);
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = Math.max(2, 1.5 * k);
    ctx.beginPath(); ctx.moveTo(x, y + hh - 5 * k); ctx.lineTo(x, y + hh); ctx.lineTo(x + w, y + hh); ctx.lineTo(x + w, y + hh - 5 * k); ctx.stroke();
    ctx.fillStyle = COLORS.text;
    ctx.font = font(500, Math.round(12.5 * k));
    ctx.fillText(bar.textContent.trim(), x + 4 * k, y + hh - 7 * k);
  }
}

async function render(map, page, path) {
  const info = readPage(page);
  const drop = '.ring, .ml-ring, .hover-ring, title';
  // two maps side by side (two years of an indicator): both go on the picture, each under its own heading
  const pair = map.pair?.();
  if (pair) {
    const gap = 24, half = Math.floor((WIDTH - 80 - gap) / 2), top = 42;
    const pics = await Promise.all(pair.map((p) => svgImage(p.svg, half, drop)));
    return frame({
      title: info.title, subtitle: info.subtitle, note: info.note, credit: info.credit, path: path?.(),
      bodyH: top + Math.max(...pics.map((p) => p.h)),
      drawBody: (ctx, x, y) => pics.forEach((p, i) => {
        const px = x + i * (half + gap);
        ctx.fillStyle = COLORS.text;
        ctx.font = font(700, 28);
        ctx.fillText(pair[i].label, px, y + 28);
        ctx.drawImage(p.image, px, y + top, p.w, p.h);
        ctx.strokeStyle = COLORS.line;
        ctx.lineWidth = 2;
        ctx.strokeRect(px + 1, y + top + 1, p.w - 2, p.h - 2);
      }),
      legendH: legendHeight(info),
      drawLegend: (ctx, x, y, inner) => drawLegend(ctx, info, x, y, inner),
    });
  }
  const picture = await svgImage(map.el.querySelector('.map-svg'), WIDTH - 80, drop);
  return frame({
    title: info.title, subtitle: info.subtitle, note: info.note, credit: info.credit, path: path?.(),
    bodyH: picture.h,
    drawBody: (ctx, x, y) => {
      ctx.drawImage(picture.image, x, y, picture.w, picture.h);
      drawScale(ctx, map.el, picture, x, y);
      ctx.strokeStyle = COLORS.line;
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, picture.w - 2, picture.h - 2);
    },
    legendH: legendHeight(info),
    drawLegend: (ctx, x, y, inner) => drawLegend(ctx, info, x, y, inner),
  });
}

/** The name of a map's picture: its title, what is chosen on it (year, region...) and the picked country. */
export function mapFileName(page, map) {
  const info = readPage(page);
  const picked = new URLSearchParams(location.search).get('country');
  return fileName(info.title, info.subtitle.split(' · '), map?.pair?.()?.map((p) => p.label), DB.byId[picked]?.name);
}

/** The globe as it is on screen (the ball and, over it, its dots), inside the frame the flat maps have. */
async function renderGlobe(map, page) {
  const canvas = map.el.querySelector('canvas.globe-canvas');
  if (!canvas) throw new Error('no globe');
  const info = readPage(page);
  const rect = canvas.getBoundingClientRect(), k = (WIDTH - 80) / rect.width, bodyH = Math.round(rect.height * k);
  return frame({
    title: info.title, subtitle: info.subtitle, note: info.note, credit: info.credit, bodyH,
    drawBody: (ctx, x, y) => {
      ctx.fillStyle = '#0a1019'; ctx.fillRect(x, y, WIDTH - 80, bodyH);
      for (const l of map.globeLayers()) ctx.drawImage(l, x, y, WIDTH - 80, bodyH); // in this turn, while the graphics card still holds the picture
      ctx.strokeStyle = COLORS.line; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, WIDTH - 82, bodyH - 2);
    },
    legendH: legendHeight(info), drawLegend: (ctx, x, y, inner) => drawLegend(ctx, info, x, y, inner),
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
