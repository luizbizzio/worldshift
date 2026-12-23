// "Save as image" for the 3D views (the Earth, the Moon, Mars, the stars...): the picture of the WebGL canvas as it is on
// screen, the names written over it, and the frame the maps have (title, legend, note, credit, address of the site).
import { h, icon, toast } from './ui.js';
import { tr } from './i18n.js';
import { COLORS, font, savePng, svgImage, allowPicture } from './imageframe.js';
import { readPage, mapPicture, ratioOf, mapFileName } from './mapexport.js';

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
        const rect = canvas.getBoundingClientRect(), ratio = ratioOf(canvas);
        const out = await mapPicture(readPage(page), ratio, (w) => {
          const k = w / rect.width, h2 = Math.round(w * ratio);
          const labels = [...box.querySelectorAll('.td-label:not([hidden])')].map((l) => { const r = l.getBoundingClientRect(); return { text: l.textContent, x: (r.left - rect.left) * k, y: (r.top - rect.top) * k, w: r.width * k, hh: r.height * k }; });
          return { h: h2, draw: (ctx, x, y) => {
            ctx.fillStyle = '#0a1019'; ctx.fillRect(x, y, w, h2);
            ctx.drawImage(canvas, x, y, w, h2);
            ctx.font = font(500, Math.round(11.5 * k));
            for (const l of labels) {
              ctx.fillStyle = 'rgba(10,14,22,0.62)'; ctx.fillRect(x + l.x, y + l.y, l.w, l.hh);
              ctx.fillStyle = '#e8eef8'; ctx.fillText(l.text, x + l.x + 5 * k, y + l.y + l.hh * 0.72);
            }
          } };
        });
        await savePng(out, mapFileName(page));
      } catch (error) {
        console.warn('[worldshift] the view could not be saved as an image', error);
        toast(tr('Could not save the image'));
      } finally { busy = false; }
    },
  });
  allowPicture(button);
  // the scene makes its controls once it is built, after this page is laid out
  const place = () => { const c = box.querySelector('.map-controls'); if (c) c.append(button); return !!c; };
  if (!place()) { const watch = new MutationObserver(() => { if (place()) watch.disconnect(); }); watch.observe(box, { childList: true }); }
}

/** The part the buttons below share: a button in `controls` that saves the picture `make(w)` gives (`ratio()` is its height over its width), inside the frame. */
function pictureButton(controls, page, ratio, make, credit) {
  let busy = false;
  const button = h('button.btn.btn-icon.btn-sm.map-export', {
    type: 'button', title: tr('Save the map as an image'), 'aria-label': tr('Save the map as an image'), html: icon('download'),
    onclick: async () => {
      if (busy) return;
      busy = true;
      toast(tr('Saving the image…'));
      try {
        const out = await mapPicture(readPage(page), ratio(), async (w) => {
          const body = await make(w);
          return { h: body.h, draw: (ctx, x, y) => { ctx.fillStyle = '#0a1019'; ctx.fillRect(x, y, w, body.h); body.draw(ctx, x, y); } };
        }, { credit });
        await savePng(out, mapFileName(page));
      } catch (error) {
        console.warn('[worldshift] the view could not be saved as an image', error);
        toast(tr('Could not save the image'));
      } finally { busy = false; }
    },
  });
  controls.append(button);
  allowPicture(button);
}

/** For a page whose picture is an SVG (the true size map, the layers of the air and of the Earth). */
export function addSvgExport(controls, page, svgOf, { drop = 'title', credit = '' } = {}) {
  pictureButton(controls, page, () => ratioOf(svgOf()), async (width) => {
    const p = await svgImage(svgOf(), width, drop);
    return { h: p.h, draw: (ctx, x, y) => ctx.drawImage(p.image, x, y, p.w, p.h) };
  }, credit);
}

/** For a page whose picture is one or more 2D canvases (`items()` gives [canvas, caption]), side by side. */
export function addCanvasExport(controls, page, items) {
  const shape = () => { const list = items().filter(([c]) => c); return Math.max(...list.map(([c]) => c.height / c.width)) / list.length; };
  pictureButton(controls, page, shape, async (width) => {
    const list = items().filter(([c]) => c);
    const gap = 24, w = (width - gap * (list.length - 1)) / list.length;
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
