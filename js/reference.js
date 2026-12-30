// The grammar reference page: rules, contrast boxes, the "Ask yourself" table, "Watch out" and
// small tips, with the AI's drawings (js/drawing.js). Pure: the layout helpers come in ctx.kit
// from layout.js, the fonts are measured with ctx.measure.
//
//   referenceSections(sheet) -> the reference blocks of a worksheet that print
//   referenceBlocks(sections, ctx) -> [[block]]: one list of blocks per section, for paginate

const BODY = 10.6;
const BODY_STEP = 15;

export function referenceSections(sheet) {
  return sheet.exercises.filter(ex => ex.ref && !ex.leftOut);
}

// A drawing scaled into (x, y, w, maxH), centred. Returns { ops, h }.
export function drawingOps(drawing, x, y, w, maxH, ctx) {
  const { MM } = ctx.kit;
  const scale = Math.min(w / drawing.w, maxH / drawing.h);
  const dw = drawing.w * scale;
  const dh = drawing.h * scale;
  const x0 = x + (w - dw) / 2;
  const ops = [];
  const ink = c => (c === '#000000' ? ctx.pal.drawInk : c);
  for (const sh of drawing.shapes) {
    if (sh.kind === 'path') {
      const s = scale * sh.s;
      ops.push({ op: 'path', x: x0 + scale * sh.tx, y: y + scale * sh.ty, s, d: sh.d, stroke: sh.stroke ? ink(sh.stroke) : null,
        fill: sh.fill ? ink(sh.fill) : null, sw: Math.max(0.3, sh.sw * s), dash: sh.dash ? sh.dash.map(n => n * s) : null });
    } else if (sh.kind === 'text') {
      const size = Math.max(6, sh.size * scale);
      const caps = sh.text === sh.text.toUpperCase() && /[A-Z]/.test(sh.text);
      const font = sh.bold ? 'bold' : caps ? 'cond' : 'regular';
      const sp = caps ? Math.max(sh.sp * scale, ctx.bp ? 0.9 : 0.3) : sh.sp * scale;
      const tw = ctx.measure(font, size, sh.text, sp);
      const tx = x0 + scale * sh.x - (sh.anchor === 'middle' ? tw / 2 : sh.anchor === 'end' ? tw : 0);
      ops.push({ op: 'text', x: tx, y: y + scale * sh.y, text: sh.text, font, size, color: ink(sh.color), sp: sp || undefined });
    }
  }
  return { ops, h: dh, w: dw };
}

// A framed drawing with its caption, as tall as it needs.
function framedDrawing(d, x, w, ctx, maxH) {
  const { MM, frameOps, labelOp } = ctx.kit;
  const pad = 4 * MM;
  const drawn = drawingOps(d.drawing, x + pad, pad, w - 2 * pad, maxH, ctx);
  let h = pad + drawn.h + pad;
  const ops = [];
  if (d.caption) {
    ops.push(labelOp(d.caption, x + pad, h, ctx));
    h += 3.5 * MM;
  }
  return { ops: [...frameOps(x, 0, w, h, ctx), ...drawn.ops, ...ops], h };
}

function flow(text, x, w, ctx, options = {}) {
  const { flowBlock, plainTokensWithMarkup } = ctx.kit;
  return flowBlock(plainTokensWithMarkup(text), x, w, ctx, { size: BODY, step: BODY_STEP, ...options });
}

// The width of a text that fits on one line (with mark-up), or Infinity when it wraps.
function oneLineWidth(text, ctx, options = {}) {
  const f = flow(text, 0, 1e6, ctx, options);
  let end = 0;
  for (const o of f.ops) if (o.op === 'text') end = Math.max(end, o.x + ctx.measure(o.font, o.size, o.text));
  return end;
}

function bulletsOps(bullets, x, w, ctx, { dots = true, color = null, size = BODY } = {}) {
  const { MM, moved } = ctx.kit;
  const ops = [];
  let y = 0;
  for (const b of bullets) {
    const indent = dots ? 5 * MM : 0;
    const f = flow(b, x + indent, w - indent, ctx, { size, color: color || ctx.pal.ink });
    if (dots) ops.push({ op: 'circle', cx: x + 1.6 * MM, cy: y + 8, r: 1.5, fill: ctx.pal.ink });
    ops.push(...moved(f.ops, y));
    y += f.h + 2;
  }
  return { ops, h: y };
}

function headingBlock(section, marker, ctx) {
  const { MM, block } = ctx.kit;
  const { left, right } = ctx;
  const T = left + 10 * MM;
  const ops = [];
  if (marker) ops.push({ op: 'text', x: left + 1, y: 13, text: marker, font: 'cond', size: 14.5, color: ctx.pal.accent });
  const f = flow(section.instruction, T, right - T, ctx, { font: 'head', boldFont: 'head', accentFont: 'head', size: 13.2, step: 17 });
  ops.push(...f.ops.map(o => ({ ...o, y: o.y + 1.5 })));
  return block(f.h + 3 * MM, ops, true);
}

function ruleBlocks(section, n, ctx) {
  const { MM, block, moved } = ctx.kit;
  const { left, right } = ctx;
  const T = left + 10 * MM;
  const blocks = [headingBlock(section, String(n), ctx)];
  for (const d of section.drawings) {
    const fd = framedDrawing(d, T, right - T, ctx, 36 * MM);
    blocks.push(block(fd.h + 5 * MM, moved(fd.ops, 1.5 * MM)));
  }
  if (section.bullets.length) {
    const b = bulletsOps(section.bullets, T, right - T, ctx);
    blocks.push(block(b.h + 2 * MM, b.ops));
  }
  for (const note of section.notes) {
    const f = flow(note, T, right - T, ctx, { size: 10, color: ctx.pal.grey, step: 14 });
    blocks.push(block(f.h + 2 * MM, f.ops));
  }
  return blocks;
}

function boxContent(box, x, w, ctx) {
  const { MM, moved } = ctx.kit;
  const ops = [];
  let y = 5 * MM;
  if (box.title) {
    const f = flow(box.title, x, w, ctx, { font: 'headM', boldFont: 'head', accentFont: 'head', size: 15, step: 18 });
    ops.push(...moved(f.ops, y - 11.5 + 4));
    y += f.h - 2;
  }
  if (box.text) {
    const f = flow(box.text, x, w, ctx);
    ops.push(...moved(f.ops, y));
    y += f.h + 2 * MM;
  }
  for (const d of box.drawings) {
    const drawn = drawingOps(d.drawing, x, y, w, 34 * MM, ctx);
    ops.push(...drawn.ops);
    y += drawn.h + 1.5 * MM;
    if (d.caption) {
      ops.push(ctx.kit.labelOp(d.caption, x, y + 2 * MM, ctx));
      y += 4.5 * MM;
    }
    y += 1.5 * MM;
  }
  if (box.bullets.length) {
    const b = bulletsOps(box.bullets, x, w, ctx, { dots: false });
    ops.push(...moved(b.ops, y));
    y += b.h;
  }
  for (const note of box.notes) {
    const f = flow(note, x, w, ctx, { size: 10, color: ctx.pal.grey, step: 14 });
    ops.push(...moved(f.ops, y));
    y += f.h;
  }
  return { ops, h: y + 3 * MM };
}

function contrastBlocks(section, n, ctx) {
  const { MM, block, frameOps, moved } = ctx.kit;
  const { left, right } = ctx;
  const T = left + 10 * MM;
  const blocks = [headingBlock(section, String(n), ctx)];
  const gap = 3 * MM;
  for (let i = 0; i < section.boxes.length; i += 3) {
    const row = section.boxes.slice(i, i + 3);
    const per = row.length === 1 ? 1 : row.length;
    const w = (right - T - gap * (per - 1)) / per;
    const contents = row.map((box, k) => ({ box, x: T + k * (w + gap), c: boxContent(box, T + k * (w + gap) + 5 * MM, w - 10 * MM, ctx) }));
    const h = Math.max(...contents.map(c => c.c.h));
    const ops = [];
    for (const { box, x, c } of contents) {
      ops.push(...frameOps(x, 0, w, h, ctx, { dash: box.dashed ? [3, 2.2] : null }));
      ops.push(...c.ops);
    }
    blocks.push(block(h + 5 * MM, moved(ops, 1.5 * MM)));
  }
  if (section.bullets.length) {
    const b = bulletsOps(section.bullets, T, right - T, ctx);
    blocks.push(block(b.h + 2 * MM, b.ops));
  }
  for (const note of section.notes) {
    const f = flow(note, T, right - T, ctx, { size: 10, color: ctx.pal.grey, step: 14 });
    blocks.push(block(f.h + 2 * MM, f.ops));
  }
  return blocks;
}

function arrowOps(x1, x2, y, color) {
  return [
    { op: 'line', x1, y1: y, x2, y2: y, w: 0.8, color },
    { op: 'line', x1: x2 - 4, y1: y - 2.8, x2, y2: y, w: 0.8, color },
    { op: 'line', x1: x2 - 4, y1: y + 2.8, x2, y2: y, w: 0.8, color },
  ];
}

function askBlocks(section, ctx) {
  const { MM, block, frameOps, labelOp, moved } = ctx.kit;
  const { left, right } = ctx;
  const T = left + 10 * MM;
  const x = T;
  const w = right - T;
  const inner = w - 8 * MM;
  const qW = inner * 0.44;
  const aW = inner * 0.22;
  const exW = inner - qW - aW;
  const rows = [];
  let y = 10 * MM;
  for (const [i, row] of section.rows.entries()) {
    const rx = x + 4 * MM;
    const q = flow(row.q, rx + 10 * MM, qW - 12 * MM, ctx, { size: 10.2, step: 14 });
    const aX = rx + qW + 3 * MM;
    const yesW = ctx.measure(ctx.bp ? 'headM' : 'semibold', 10, 'YES', 0.5) + 8 * MM;
    const a = flow(row.a, aX + yesW, aW - yesW - 2 * MM, ctx, { font: 'bold', boldFont: 'bold', size: 11, step: 14, color: ctx.pal.accent });
    const exX = rx + qW + aW + 4 * MM;
    const e = flow(row.ex, exX, exW - 6 * MM, ctx, { size: 9.8, step: 14, color: ctx.pal.grey });
    const lines = Math.max(q.lines, a.lines, e.lines);
    const rh = lines * 14 + 3.2 * MM;
    const top = (rh - lines * 14) / 2 - 1.5;
    const ops = [...frameOps(rx, 0, inner, rh, ctx, { cross: false })];
    ops.push({ op: 'text', x: rx + 4 * MM, y: top + 11.5, text: String(i + 1), font: 'cond', size: 11.5, color: ctx.pal.accent });
    ops.push(...moved(q.ops, top + (lines - q.lines) * 7));
    ops.push({ op: 'line', x1: aX - 2 * MM, y1: 2 * MM, x2: aX - 2 * MM, y2: rh - 2 * MM, w: 0.6, color: ctx.pal.box });
    const ay = top + (lines - a.lines) * 7;
    ops.push({ op: 'text', x: aX, y: ay + 11.5, text: 'YES', font: ctx.bp ? 'headM' : 'semibold', size: 10, color: ctx.pal.ink, sp: 0.5 });
    ops.push(...arrowOps(aX + yesW - 6.5 * MM, aX + yesW - 2 * MM, ay + 8, ctx.pal.ink));
    ops.push(...moved(a.ops, ay));
    ops.push({ op: 'line', x1: exX - 3 * MM, y1: 2 * MM, x2: exX - 3 * MM, y2: rh - 2 * MM, w: 0.6, color: ctx.pal.faint });
    ops.push(...moved(e.ops, top + (lines - e.lines) * 7));
    rows.push({ ops, y, h: rh });
    y += rh + 1.6 * MM;
  }
  const h = y + 2 * MM;
  const ops = [...frameOps(x, 0, w, h, ctx), labelOp(section.instruction || 'Ask yourself, in this order', x + 4 * MM, 6 * MM, ctx)];
  for (const r of rows) ops.push(...moved(r.ops, r.y));
  const marker = { op: 'text', x: left + 1, y: 6 * MM + 3, text: '?', font: 'cond', size: 14.5, color: ctx.pal.accent };
  return [block(h + 3.5 * MM, moved([marker, ...ops], 1.5 * MM))];
}

function crossOps(x, y, s, color) {
  return [
    { op: 'line', x1: x - s, y1: y - s, x2: x + s, y2: y + s, w: 1.1, color },
    { op: 'line', x1: x - s, y1: y + s, x2: x + s, y2: y - s, w: 1.1, color },
  ];
}

// Watch out: ✗ wrong → right, in a pale box. Returns { ops, h } in (x, w).
function watchContent(section, x, w, ctx) {
  const { MM, frameOps, labelOp, moved } = ctx.kit;
  const innerX = x + 4 * MM;
  const innerW = w - 8 * MM;
  const ops = [];
  let y = 8 * MM;
  for (const row of section.rows) {
    const textX = innerX + 5 * MM;
    const textW = innerW - 5 * MM;
    ops.push(...crossOps(innerX + 1.6 * MM, y + 7.8, 2.4, ctx.pal.accent));
    const wrongW = oneLineWidth(row.wrong, ctx, { size: 10 });
    const rightW = oneLineWidth(row.right, ctx, { size: 10 });
    const arrowW = 9 * MM;
    if (wrongW + arrowW + rightW <= textW) {
      const a = flow(row.wrong, textX, textW, ctx, { size: 10, step: 14 });
      ops.push(...moved(a.ops, y));
      ops.push(...arrowOps(textX + wrongW + 2.5 * MM, textX + wrongW + arrowW - 2.5 * MM, y + 8, ctx.pal.ink));
      const b = flow(row.right, textX + wrongW + arrowW, textW - wrongW - arrowW, ctx, { size: 10, step: 14 });
      ops.push(...moved(b.ops, y));
      y += 14 + 2;
    } else {
      const a = flow(row.wrong, textX, textW, ctx, { size: 10, step: 14 });
      ops.push(...moved(a.ops, y));
      y += a.h;
      ops.push(...arrowOps(textX, textX + arrowW - 3 * MM, y + 8, ctx.pal.ink));
      const b = flow(row.right, textX + arrowW, textW - arrowW, ctx, { size: 10, step: 14 });
      ops.push(...moved(b.ops, y));
      y += b.h + 2;
    }
  }
  const h = y + 2 * MM;
  return { ops: [...frameOps(x, 0, w, h, ctx, { cross: false, fill: ctx.pal.soft, stroke: ctx.pal.grey }), labelOp(section.instruction || 'Watch out', innerX, 6 * MM, ctx, { color: ctx.pal.grey }), ...ops], h };
}

function tipContent(section, x, w, ctx) {
  const { MM, labelOp, moved } = ctx.kit;
  const ops = [labelOp(section.instruction || 'Remember', x, 4 * MM, ctx)];
  const b = bulletsOps(section.bullets, x, w, ctx, { dots: false });
  ops.push(...moved(b.ops, 5.5 * MM));
  let y = 5.5 * MM + b.h;
  for (const note of section.notes) {
    const f = flow(note, x, w, ctx, { size: 10, color: ctx.pal.grey, step: 14 });
    ops.push(...moved(f.ops, y));
    y += f.h;
  }
  return { ops, h: y + 2 * MM };
}

export function referenceBlocks(sections, ctx) {
  const { MM, block, moved } = ctx.kit;
  const { left, right } = ctx;
  const T = left + 10 * MM;
  const out = [];
  let n = 0;
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    if (s.type === 'rule') out.push(ruleBlocks(s, ++n, ctx));
    else if (s.type === 'contrast') out.push(contrastBlocks(s, ++n, ctx));
    else if (s.type === 'ask') out.push(askBlocks(s, ctx));
    else if (s.type === 'watch' || s.type === 'tip') {
      const next = sections[i + 1];
      const pair = next && ((s.type === 'tip' && next.type === 'watch') || (s.type === 'watch' && next.type === 'tip'));
      if (pair) {
        const tip = s.type === 'tip' ? s : next;
        const watch = s.type === 'watch' ? s : next;
        const gap = 6 * MM;
        const tipW = (right - T - gap) * 0.42;
        const t = tipContent(tip, T, tipW, ctx);
        const wc = watchContent(watch, T + tipW + gap, right - T - tipW - gap, ctx);
        out.push([block(Math.max(t.h + 2 * MM, wc.h) + 2 * MM, moved([...moved(t.ops, 2 * MM), ...wc.ops], 1 * MM))]);
        i++;
      } else if (s.type === 'watch') {
        const wc = watchContent(s, T, right - T, ctx);
        out.push([block(wc.h + 4 * MM, moved(wc.ops, 1 * MM))]);
      } else {
        const t = tipContent(s, T, right - T, ctx);
        out.push([block(t.h + 3 * MM, t.ops)]);
      }
    }
  }
  return out;
}
