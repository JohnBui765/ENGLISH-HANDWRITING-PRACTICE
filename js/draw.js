// Turns a layout (from layout.js) into PDF bytes with pdf-lib. Runs in the worker
// (js/sheet-worker.js) and in Node tests.
//
//   drawPdf(layout, fontBytes, title) -> Uint8Array
//   fontBytes = { regular, bold, semibold, italic, hand } (ArrayBuffer or Uint8Array)

import * as fontkitModule from '../vendor/fontkit.esm.min.js';
import { PDFDocument, rgb, LineCapStyle } from '../vendor/pdf-lib.esm.min.js';
import { PAGE_W, PAGE_H } from './layout.js';
import { APP_NAME } from './config.js';

const fontkit = fontkitModule.default ?? fontkitModule;

function colour(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

// A rounded rectangle as an SVG path from its top-left corner (pdf-lib turns it the right way up).
function roundedPath(w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  return `M ${r} 0 H ${w - r} Q ${w} 0 ${w} ${r} V ${h - r} Q ${w} ${h} ${w - r} ${h} H ${r} Q 0 ${h} 0 ${h - r} V ${r} Q 0 0 ${r} 0 Z`;
}

export async function drawPdf(layout, fontBytes, title = APP_NAME) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(title);
  pdf.setCreator(APP_NAME);
  const fonts = {};
  for (const key of ['regular', 'bold', 'semibold', 'italic', 'hand']) fonts[key] = await pdf.embedFont(fontBytes[key], { subset: true });

  for (const p of layout.pages) {
    const page = pdf.addPage([PAGE_W, PAGE_H]);
    for (const o of p.ops) {
      if (o.op === 'text') {
        if (!o.text) continue;
        page.drawText(o.text, { x: o.x, y: PAGE_H - o.y, size: o.size, font: fonts[o.font] || fonts.regular, color: colour(o.color) });
      } else if (o.op === 'rect') {
        const options = {};
        if (o.fill) options.color = colour(o.fill);
        if (o.stroke) { options.borderColor = colour(o.stroke); options.borderWidth = o.sw ?? 0.8; }
        if (o.r) page.drawSvgPath(roundedPath(o.w, o.h, o.r), { x: o.x, y: PAGE_H - o.y, ...options });
        else page.drawRectangle({ x: o.x, y: PAGE_H - o.y - o.h, width: o.w, height: o.h, ...options });
      } else if (o.op === 'circle') {
        page.drawCircle({ x: o.cx, y: PAGE_H - o.cy, size: o.r, color: colour(o.fill) });
      } else if (o.op === 'line') {
        page.drawLine({ start: { x: o.x1, y: PAGE_H - o.y1 }, end: { x: o.x2, y: PAGE_H - o.y2 }, thickness: o.w ?? 0.6, color: colour(o.color) });
      } else if (o.op === 'dots') {
        // Round dots: a dash of almost no length with a round cap.
        page.drawLine({ start: { x: o.x1, y: PAGE_H - o.y }, end: { x: o.x2, y: PAGE_H - o.y }, thickness: 0.9,
          color: colour(o.color), dashArray: [0.01, 2.6], dashPhase: 0, lineCap: LineCapStyle.Round });
      } else if (o.op === 'oval') {
        page.drawEllipse({ x: o.x + o.w / 2, y: PAGE_H - o.y - o.h / 2, xScale: o.w / 2, yScale: o.h / 2,
          borderColor: colour(o.color), borderWidth: o.sw ?? 1 });
      }
    }
  }
  return await pdf.save();
}
