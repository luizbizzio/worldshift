// "Save as image" for the 3D views (the Earth, the Moon, Mars, the stars...): the picture of the WebGL canvas as it is on
// screen, the names written over it, and the frame the maps have (title, legend, note, credit, address of the site).
import { h, icon, toast } from './ui.js';
import { tr } from './i18n.js';
import { COLORS, WIDTH, font, frame, savePng, svgImage, allowPicture } from './imageframe.js';
import { readPage, drawLegend, legendHeight, mapFileName } from './mapexport.js';

/** Puts the button under the play button of the 3D view (the `.map-controls` the scene makes in `box`); `box` holds the canvas and the labels, `page` the legend and the credit. */
export function addSceneExport(box, page) {
  let busy = false;
  const button = h('button.btn.btn-icon.btn-sm.map-export', {
    type: 'button', title: tr('Save the map as an image'), 'aria-label': tr('Save the map as an image'), html: icon('download'),
    onclick: async () => {
      if (busy) return;
      const canvas = box.querySelector('canvas.td-canvas');
      if (!canvas) { toast(tr('Could not save the image')); return; }
      busy = true;
      toast(tr('Saving the image…'));
      try {
        const info = readPage(page);
        const rect = canvas.getBoundingClientRect(), k = (WIDTH - 80) / rect.width, bodyH = Math.round(rect.height * k);
        const labels = [...box.querySelectorAll('.td-label:not([hidden])')].map((l) => { const r = l.getBoundingClientRect(); return { text: l.textContent, x: (r.left - rect.left) * k, y: (r.top - rect.top) * k, w: r.width * k, hh: r.height * k }; });
        const out = frame({
          title: info.title, subtitle: info.subtitle, note: info.note, credit: info.credit, bodyH,
          drawBody: (ctx, x, y) => {
            ctx.fillStyle = '#0a1019'; ctx.fillRect(x, y, WIDTH - 80, bodyH);
            ctx.drawImage(canvas, x, y, WIDTH - 80, bodyH);
            ctx.font = font(500, Math.round(11.5 * k));
            for (const l of labels) {
              ctx.fillStyle = 'rgba(10,14,22,0.62)'; ctx.fillRect(x + l.x, y + l.y, l.w, l.hh);
              ctx.fillStyle = '#e8eef8'; ctx.fillText(l.text, x + l.x + 5 * k, y + l.y + l.hh * 0.72);
            }
            ctx.strokeStyle = COLORS.line; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, WIDTH - 82, bodyH - 2);
          },
          legendH: legendHeight(info), drawLegend: (ctx, x, y, inner) => drawLegend(ctx, info, x, y, inner),
        });
        await savePng(out, mapFileName(page));
      } catch (error) {
        console.warn('[worldshift] the view could not be saved as an image', error); // eslint-disable-line no-console
        toast(tr('Could not save the image'));
      } finally { busy = false; }
    },
  });
  allowPicture(button);
  // the scene makes its controls once it is built, after this page is laid out
  const place = () => { const c = box.querySelector('.map-controls'); if (c) c.append(button); return !!c; };
  if (!place()) { const watch = new MutationObserver(() => { if (place()) watch.disconnect(); }); watch.observe(box, { childList: true }); }
}

/** The part the buttons below share: a button in `controls` that saves the picture `make(info)` gives, inside the frame. */
function pictureButton(controls, page, make, credit) {
  let busy = false;
  const button = h('button.btn.btn-icon.btn-sm.map-export', {
    type: 'button', title: tr('Save the map as an image'), 'aria-label': tr('Save the map as an image'), html: icon('download'),
    onclick: async () => {
      if (busy) return;
      busy = true;
      toast(tr('Saving the image…'));
      try {
        const info = readPage(page);
        const body = await make(info);
        const out = frame({
          title: info.title, subtitle: info.subtitle, note: info.note, credit: credit || info.credit, bodyH: body.h,
          drawBody: (ctx, x, y) => { ctx.fillStyle = '#0a1019'; ctx.fillRect(x, y, WIDTH - 80, body.h); body.draw(ctx, x, y); ctx.strokeStyle = COLORS.line; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, WIDTH - 82, body.h - 2); },
          legendH: legendHeight(info), drawLegend: (ctx, x, y, inner) => drawLegend(ctx, info, x, y, inner),
        });
        await savePng(out, mapFileName(page));
      } catch (error) {
        console.warn('[worldshift] the view could not be saved as an image', error); // eslint-disable-line no-console
        toast(tr('Could not save the image'));
      } finally { busy = false; }
    },
  });
  controls.append(button);
  allowPicture(button);
}

/** For a page whose picture is an SVG (the true size map, the layers of the air and of the Earth). */
export function addSvgExport(controls, page, svgOf, { drop = 'title', credit = '' } = {}) {
  pictureButton(controls, page, async () => {
    const svg = svgOf();
    if (!svg) throw new Error('no picture');
    const p = await svgImage(svg, WIDTH - 80, drop);
    return { h: p.h, draw: (ctx, x, y) => ctx.drawImage(p.image, x, y, p.w, p.h) };
  }, credit);
}

/** For a page whose picture is one or more 2D canvases (`items()` gives [canvas, caption]), side by side. */
export function addCanvasExport(controls, page, items) {
  pictureButton(controls, page, async () => {
    const list = items().filter(([c]) => c);
    const gap = 24, w = (WIDTH - 80 - gap * (list.length - 1)) / list.length;
    const cap = list.some(([, t]) => t) ? 44 : 0;
    const hh = Math.round(Math.max(...list.map(([c]) => (c.height * w) / c.width))) + cap;
    return {
      h: hh,
      draw: (ctx, x, y) => list.forEach(([c, text], i) => {
        const ch = (c.height * w) / c.width, left = x + i * (w + gap);
        ctx.drawImage(c, left, y, w, ch);
        if (text) { ctx.fillStyle = COLORS.muted; ctx.font = font(600, 26); ctx.textAlign = 'center'; ctx.fillText(text, left + w / 2, y + ch + 32); ctx.textAlign = 'left'; }
      }),
    };
  });
}
