// "Save as image" for the charts of the site: the line chart of the timeline and the list of a ranking. Like the one of the
// maps (mapexport.js) it saves what is on screen, with the title, the legend, the credit of the source and the address of the site.
import { DB } from './data.js';
import { icon } from './ui.js';
import { tr, td } from './i18n.js';
import { COLORS, WIDTH, font, svgImage, loadImage, frame, imageButton, fileName } from './imageframe.js';

const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();

/** The credit line of an indicator: its source and the licence. */
function creditOf(ind) {
  const s = DB.sources[ind.src];
  return `${tr('Source: ')}${td(s.name)}, ${td(s.dataset)} (${td(s.license)}).`;
}

/** The button of the timeline: `state()` gives the indicator on screen and the element that holds its chart. */
export function timelineImageButton(state) {
  return imageButton(icon('image'), async () => {
    const { indId, ids, chartEl, years } = state();
    const ind = DB.ind[indId];
    const svg = chartEl.querySelector('svg.chart-svg');
    if (!svg) throw new Error('no chart');
    const picture = await svgImage(svg, WIDTH - 80, 'title, .cursor');
    const names = [...chartEl.querySelectorAll('.legend span')].map((s) => ({ label: text(s), color: getComputedStyle(s.querySelector('i')).backgroundColor }));
    const subtitle = [ind.unit, years].filter(Boolean).join(' · ');
    const canvas = frame({
      title: ind.label, subtitle, note: [ind.desc, text(chartEl.querySelector('.tl-note'))].filter(Boolean).join(' '), credit: creditOf(ind), path: `/timeline/${indId}/${ids.join(',')}`, // the address always says the indicator and the countries, even when the page opened on its defaults
      bodyH: picture.h + 8,
      drawBody: (ctx, x, y) => {
        ctx.fillStyle = COLORS.panel;
        ctx.fillRect(x, y, picture.w, picture.h + 8);
        ctx.drawImage(picture.image, x, y + 4, picture.w, picture.h);
      },
      legendH: 44,
      drawLegend: (ctx, x, y, inner) => {
        let px = x;
        ctx.font = font(600, 26);
        for (const n of names) {
          const wd = 40 + ctx.measureText(n.label).width + 36;
          if (px + wd > x + inner) break;
          ctx.fillStyle = n.color;
          ctx.fillRect(px, y + 8, 28, 10);
          ctx.fillStyle = COLORS.text;
          ctx.fillText(n.label, px + 40, y + 26);
          px += wd;
        }
      },
    });
    return { canvas, name: fileName(ind.label, ids.map((id) => DB.byId[id]?.name), years) };
  });
}

const TOP = 25; // the rows of a ranking that go on the picture, when the visitor does not choose

/** The button of the ranking: `state()` gives the indicator on screen and the element of the page. */
export function rankingImageButton(state) {
  return imageButton(icon('image'), async () => {
    const { indId, page, top = TOP } = state();
    const ind = DB.ind[indId];
    const all = [...page.querySelectorAll('.rk')];
    if (!all.length) throw new Error('no ranking');
    const shown = top > 0 ? all.slice(0, top) : all; // top = 0: every country of the list
    const rows = await Promise.all(shown.map(async (li) => {
      const bar = li.querySelector('.rk-bar span');
      const flag = li.querySelector('.flag svg');
      return {
        n: text(li.querySelector('.rk-n')), name: text(li.querySelector('.rk-c')), value: text(li.querySelector('.rk-v')), year: text(li.querySelector('.year')),
        width: parseFloat(bar?.style.width) / 100 || 0, color: bar ? getComputedStyle(bar).backgroundColor : COLORS.muted,
        flag: flag ? await loadImage(new XMLSerializer().serializeToString(flag)).catch(() => null) : null,
      };
    }));
    const chosen = [...page.querySelectorAll('.rank-controls select')].map((s) => text(s.selectedOptions[0])).filter(Boolean);
    const total = all.length;
    const subtitle = [...chosen, shown.length < total ? tr('Top {n} of {total}', { n: shown.length, total }) : tr('{n} ranked', { n: total })].join(' · ');
    const ROW = 48;
    const canvas = frame({
      title: ind.label, subtitle, note: text(page.querySelector('.rank-head p')) || ind.desc || '', credit: creditOf(ind), path: `/rankings/${indId}`,
      bodyH: rows.length * ROW + 24,
      drawBody: (ctx, x, y, inner) => {
        ctx.fillStyle = COLORS.panel;
        ctx.fillRect(x, y, inner, rows.length * ROW + 24);
        rows.forEach((r, i) => {
          const ry = y + 12 + i * ROW, mid = ry + ROW / 2;
          ctx.textBaseline = 'middle';
          ctx.fillStyle = COLORS.muted; ctx.font = font(600, 24); ctx.textAlign = 'right';
          ctx.fillText(r.n, x + 70, mid);
          ctx.textAlign = 'left';
          if (r.flag) ctx.drawImage(r.flag, x + 92, mid - 15, 40, 30);
          ctx.fillStyle = COLORS.text; ctx.font = font(600, 26);
          ctx.fillText(r.name.slice(0, 26), x + 148, mid);
          const bx = x + 560, bw = 620;
          ctx.fillStyle = '#1f2835'; ctx.fillRect(bx, mid - 9, bw, 18);
          ctx.fillStyle = r.color; ctx.fillRect(bx, mid - 9, Math.max(3, bw * r.width), 18);
          ctx.fillStyle = COLORS.text; ctx.font = font(600, 26); ctx.textAlign = 'right';
          ctx.fillText(r.value, x + 1390, mid);
          ctx.fillStyle = COLORS.muted; ctx.font = font(500, 22);
          ctx.fillText(r.year, x + inner - 20, mid);
          ctx.textAlign = 'left';
        });
        ctx.textBaseline = 'alphabetic';
      },
    });
    return { canvas, name: fileName(ind.label, chosen, shown.length < total ? `top-${shown.length}` : '') };
  });
}
