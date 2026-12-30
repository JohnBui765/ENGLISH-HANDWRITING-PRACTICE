// Draws one page of a layout onto a canvas, for the gallery and the print preview.
// The layout's positions come from the real fonts (fontkit), so the preview matches the PDF.
import { PAGE_W, PAGE_H } from './layout.js';
import { CSS_FAMILIES } from './fonts.js';

// width = the canvas width in CSS pixels; crop = how much of the page height to show (0–1).
export function paintPage(canvas, page, width, crop = 1) {
  const ratio = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  const scale = width / PAGE_W;
  const height = Math.round(PAGE_H * crop * scale);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const g = canvas.getContext && canvas.getContext('2d');
  if (!g) return;
  g.setTransform(scale * ratio, 0, 0, scale * ratio, 0, 0);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, PAGE_W, PAGE_H);
  g.textBaseline = 'alphabetic';
  g.fontKerning = 'none';   // as in the PDF
  g.lineCap = 'round';
  for (const o of page.ops) {
    g.setLineDash && g.setLineDash(o.dash || []);
    if (o.op === 'text') {
      g.font = `${o.size}px "${CSS_FAMILIES[o.font] || CSS_FAMILIES.regular}"`;
      g.fillStyle = o.color;
      if (!o.sp) g.fillText(o.text, o.x, o.y);
      else if ('letterSpacing' in g) {
        g.letterSpacing = `${o.sp}px`;
        g.fillText(o.text, o.x, o.y);
        g.letterSpacing = '0px';
      } else {
        // Older Safari: one letter at a time.
        let x = o.x;
        for (const ch of o.text) { g.fillText(ch, x, o.y); x += g.measureText(ch).width + o.sp; }
      }
    } else if (o.op === 'path') {
      if (typeof Path2D === 'undefined') continue;
      const s = o.s || 1;
      g.save();
      g.translate(o.x, o.y);
      g.scale(s, s);
      const path = new Path2D(o.d);
      if (o.fill) { g.fillStyle = o.fill; g.fill(path); }
      if (o.stroke) {
        g.strokeStyle = o.stroke;
        g.lineWidth = (o.sw ?? 0.8) / s;
        g.lineCap = 'round';
        g.setLineDash && g.setLineDash(o.dash ? o.dash.map(n => n / s) : []);
        g.stroke(path);
      }
      g.restore();
    } else if (o.op === 'rect') {
      g.beginPath();
      if (g.roundRect && o.r) g.roundRect(o.x, o.y, o.w, o.h, o.r); else g.rect(o.x, o.y, o.w, o.h);
      if (o.fill) { g.fillStyle = o.fill; g.fill(); }
      if (o.stroke) { g.strokeStyle = o.stroke; g.lineWidth = o.sw ?? 0.8; g.stroke(); }
    } else if (o.op === 'circle') {
      g.beginPath();
      g.arc(o.cx, o.cy, o.r, 0, Math.PI * 2);
      g.fillStyle = o.fill;
      g.fill();
    } else if (o.op === 'line') {
      g.beginPath();
      g.moveTo(o.x1, o.y1);
      g.lineTo(o.x2, o.y2);
      g.strokeStyle = o.color;
      g.lineWidth = o.w ?? 0.6;
      g.stroke();
      g.setLineDash && g.setLineDash([]);
    } else if (o.op === 'dots') {
      g.fillStyle = o.color;
      for (let x = o.x1; x <= o.x2; x += 2.6) {
        g.beginPath();
        g.arc(x, o.y, 0.45, 0, Math.PI * 2);
        g.fill();
      }
    } else if (o.op === 'oval') {
      g.beginPath();
      g.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, 0, 0, Math.PI * 2);
      g.strokeStyle = o.color;
      g.lineWidth = o.sw ?? 1;
      g.stroke();
    }
  }
}
