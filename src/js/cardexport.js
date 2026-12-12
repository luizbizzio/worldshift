// "Save as image" for the pages that are not a map or a chart: a table of countries (the comparison, the passport
// ranking), the snapshot of a country and a quiz result. Same frame as the maps (imageframe.js): title, subtitle,
// credit of the source and the address of the site.
import { flag } from './ui.js';
import { tr } from './i18n.js';
import { COLORS, WIDTH, SERIF, font, loadImage, svgImage, frame } from './imageframe.js';
import { drawLegend, legendHeight } from './mapexport.js';

/** The flag of a country as a picture, or null when it cannot be drawn. */
export async function flagImage(id) {
  const svg = flag(id).querySelector('svg');
  return svg ? loadImage(new XMLSerializer().serializeToString(svg)).catch(() => null) : null;
}

/** `text` cut so that it fits `width` on the canvas, with an ellipsis. */
export function fit(ctx, text, width) {
  let s = String(text ?? '');
  if (ctx.measureText(s).width <= width) return s;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > width) s = s.slice(0, -1);
  return `${s}…`;
}

const ROW = 46, HEAD = 64, GROUP = 52;

/**
 * A table as a picture. `cols`: [{ label, color, flag }] for the columns after the first; `rows`: [{ group }] for a
 * heading, or [{ label, flag, cells: [text | { text, bold, color }] }]. `first` is the width of the first column.
 */
export function tableCanvas({ title, subtitle, note, credit, path, corner = '', first = 560, cols, rows }) {
  const bodyH = HEAD + rows.reduce((n, r) => n + (r.group ? GROUP : ROW), 0) + 16;
  return frame({
    title, subtitle, note, credit, path, bodyH,
    drawBody: (ctx, x, y, inner) => {
      ctx.fillStyle = COLORS.panel;
      ctx.fillRect(x, y, inner, bodyH);
      const w = (inner - first - 24) / Math.max(1, cols.length);
      const at = (i) => x + first + 12 + i * w;
      ctx.textBaseline = 'middle';
      // header
      ctx.font = font(600, 24);
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(corner, x + 20, y + HEAD / 2);
      cols.forEach((c, i) => {
        let left = at(i);
        if (c.color) { ctx.fillStyle = c.color; ctx.fillRect(left, y + HEAD / 2 - 10, 8, 20); left += 16; }
        if (c.flag) { ctx.drawImage(c.flag, left, y + HEAD / 2 - 12, 32, 24); left += 42; }
        ctx.fillStyle = COLORS.text;
        ctx.font = font(700, 24);
        ctx.fillText(fit(ctx, c.label, w - (left - at(i)) - 12), left, y + HEAD / 2);
      });
      ctx.strokeStyle = COLORS.line;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, y + HEAD); ctx.lineTo(x + inner, y + HEAD); ctx.stroke();
      // rows
      let ry = y + HEAD;
      rows.forEach((r, k) => {
        if (r.group) {
          ctx.fillStyle = '#1d2634';
          ctx.fillRect(x, ry, inner, GROUP);
          ctx.fillStyle = COLORS.text;
          ctx.font = font(700, 24);
          ctx.fillText(fit(ctx, r.group, inner - 40), x + 20, ry + GROUP / 2);
          ry += GROUP;
          return;
        }
        if (k % 2) { ctx.fillStyle = 'rgba(255,255,255,0.025)'; ctx.fillRect(x, ry, inner, ROW); }
        let left = x + 20;
        if (r.flag) { ctx.drawImage(r.flag, left, ry + ROW / 2 - 12, 32, 24); left += 44; }
        ctx.fillStyle = COLORS.text;
        ctx.font = font(500, 25);
        ctx.fillText(fit(ctx, r.label, first - (left - x) - 20), left, ry + ROW / 2);
        r.cells.forEach((cell, i) => {
          const c = typeof cell === 'object' && cell ? cell : { text: cell };
          const none = c.text === null || c.text === undefined || c.text === '';
          ctx.fillStyle = none ? '#566073' : c.color || COLORS.text;
          ctx.font = font(c.bold ? 700 : 500, 25);
          ctx.fillText(fit(ctx, none ? '–' : c.text, w - 16), at(i), ry + ROW / 2);
        });
        ry += ROW;
      });
      ctx.textBaseline = 'alphabetic';
    },
  });
}

/** A map of the page (`svg`) with the legend `info` (as mapexport.js reads it) under it. */
export async function mapCanvas({ title, subtitle, note, credit, path, svg, info }) {
  const picture = await svgImage(svg, WIDTH - 80, '.ring, .ml-ring, .hover-ring, title');
  return frame({
    title, subtitle, note, credit, path, bodyH: picture.h,
    drawBody: (ctx, x, y) => {
      ctx.drawImage(picture.image, x, y, picture.w, picture.h);
      ctx.strokeStyle = COLORS.line;
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, picture.w - 2, picture.h - 2);
    },
    legendH: legendHeight(info),
    drawLegend: (ctx, x, y, inner) => drawLegend(ctx, info, x, y, inner),
  });
}

/** The result of a quiz round: the score, the time, a line about it and one dot for each question. */
export function resultCanvas({ title, subtitle, score, total, results, time, line, path }) {
  const bodyH = 420;
  return frame({
    title, subtitle, credit: tr('Questions are made from open data; each one names its source.'), path, bodyH,
    drawBody: (ctx, x, y, inner) => {
      ctx.fillStyle = COLORS.panel;
      ctx.fillRect(x, y, inner, bodyH);
      ctx.textAlign = 'center';
      const mid = x + inner / 2;
      ctx.fillStyle = COLORS.text;
      ctx.font = font(700, 150, SERIF);
      ctx.fillText(String(score), mid - 70, y + 170);
      ctx.fillStyle = COLORS.muted;
      ctx.font = font(500, 56);
      ctx.fillText(tr('of {total}', { total }), mid + 110, y + 170);
      ctx.font = font(500, 34);
      ctx.fillText([time, line].filter(Boolean).join(' · '), mid, y + 238);
      const gap = Math.min(64, (inner - 160) / Math.max(1, results.length)), start = mid - ((results.length - 1) * gap) / 2;
      results.forEach((ok, i) => {
        ctx.beginPath();
        ctx.arc(start + i * gap, y + 330, 20, 0, Math.PI * 2);
        ctx.fillStyle = ok ? '#4d9bff' : '#222b38';
        ctx.fill();
        if (!ok) { ctx.strokeStyle = '#3a4658'; ctx.lineWidth = 3; ctx.stroke(); }
      });
      ctx.textAlign = 'left';
    },
  });
}

/** "Sources: A, B, C and others." from the names of the sources used. */
export const sourcesCredit = (names, more = 10) => `${tr('Sources: ')}${names.slice(0, more).join(', ')}${names.length > more ? tr(' and others') : ''}.`;
