// The page layout: turns a worksheet (from format.js) into pages of drawing operations, in
// points, measured from the TOP-LEFT corner of an A4 page. draw.js turns them into a PDF,
// paint.js onto a canvas (previews). No browser APIs and no PDF library, so Node can test it.
//
//   layoutWorksheet(sheet, options) -> { pages: [{ ops }], studentPages, keyStart, title }
//   options = { measure(font, size, text) -> width in points,
//               version: 'student+key' | 'student' | 'key' | 'teacher',
//               look: 'classic' | 'blueprint', colour: 'colour' | 'bw' (classic only),
//               edges: 'full' | 'classic', nameLine: true, marks: true, badge: 'Worksheet',
//               handout: '' | 'A' … (exercise numbers A1, A2 …), seed: 1 }
//
// Operations (y is a text's baseline, or a shape's top):
//   { op: 'text', x, y, text, font, size, color, sp }      font: a key of FONT_FILES; sp = letter spacing
//   { op: 'rect', x, y, w, h, r, fill, stroke, sw, dash }   dash = [on, off] in points
//   { op: 'circle', cx, cy, r, fill }
//   { op: 'line', x1, y1, x2, y2, w, color, dash }
//   { op: 'path', x, y, s, d, stroke, sw, fill, dash }      an SVG path: its (px, py) is at (x + s·px, y + s·py)
//   { op: 'dots', x1, x2, y, color }                       a dotted write-on line
//   { op: 'oval', x, y, w, h, color, sw }                  a circled answer (teacher copy)
//
// Two looks: Classic (navy and red, Source Sans 3 and Caveat) and Blueprint (an engineering-
// drawing look for black-and-white printing: black and greys only, the Barlow fonts, thin boxes
// with crosshair marks at their corners). The layout works with the logical fonts regular, bold,
// semibold, italic, hand, head (headings), headM and cond (small spaced capitals); LOOK_FONTS
// turns them into the look's font files.
//
// The rules (Two's decisions, December 2026): A4 portrait; Full page edges 7 mm at the sides
// and 6 mm at the top (the printer-safe edges of Hanzi Grid), Classic 15 mm; an exercise never
// splits when it fits on one page; its instruction stays with its first item; the answer key
// starts on a page of its own.

import { exerciseMarks, totalMarks, printedExercises } from './format.js';
import { typeById } from './types.js';
import { parseInline } from './markup.js';
import { mysteryGrid, classicGrid, numberGrid, gridLetters } from './crossword.js';
import { referenceSections, referenceBlocks } from './reference.js';

export const MM = 72 / 25.4;
export const PAGE_W = 210 * MM;
export const PAGE_H = 297 * MM;

export const EDGES = {
  full: { left: 7, right: 7, top: 6, bottom: 282, footer: 288.5 },
  classic: { left: 15, right: 15, top: 12, bottom: 279, footer: 288 },
};

export const PALETTES = {
  colour: { navy: '#1f2a44', red: '#c0392b', ink: '#1a1a1a', grey: '#666666', soft: '#f3efe8', panel: '#eef1f6',
    line: '#9a9a9a', hand: '#2a5b8c', bandText: '#c9d1e3', dots: '#7a7a7a', white: '#ffffff',
    accent: '#c0392b', box: '#b9c2d3', cross: '#1f2a44', label: '#5d6b85', faint: '#d6d6d6', shade: '#f6d9d5', drawInk: '#1f2a44' },
  bw: { navy: '#262626', red: '#454545', ink: '#000000', grey: '#555555', soft: '#eeeeee', panel: '#f2f2f2',
    line: '#888888', hand: '#333333', bandText: '#dddddd', dots: '#666666', white: '#ffffff',
    accent: '#454545', box: '#a0a0a0', cross: '#333333', label: '#555555', faint: '#d0d0d0', shade: '#dddddd', drawInk: '#000000' },
  // Blueprint: black and greys only (Two, 30 Dec 2026: made for black-and-white printing).
  blueprint: { navy: '#262626', red: '#666666', ink: '#1c1c1c', grey: '#5e5e5e', soft: '#f0f0f0', panel: '#f5f5f5',
    line: '#8a8a8a', hand: '#5a5a5a', bandText: '#dddddd', dots: '#8a8a8a', white: '#ffffff',
    accent: '#5c5c5c', box: '#9c9c9c', cross: '#3a3a3a', label: '#666666', faint: '#d2d2d2', shade: '#e2e2e2', drawInk: '#1c1c1c' },
};

// The logical fonts of each look; a key that is not listed is a font file of its own.
export const LOOK_FONTS = {
  classic: { head: 'bold', headM: 'semibold', cond: 'regular' },
  blueprint: { regular: 'bpRegular', bold: 'bpSemibold', semibold: 'bpSemibold', italic: 'bpItalic', hand: 'bpItalic',
    head: 'bpHead', headM: 'bpHeadMedium', cond: 'bpCond' },
};

const SIZE = { body: 11, instruction: 11.5, hand: 16, small: 9, title: 22, subtitle: 10.5, key: 10 };
const STEP = 16.5;          // points from one body line to the next

// A small seeded random number generator (mulberry32), so Make PDF twice gives the same sheet.
export function random(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle(list, rnd) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
// Shuffle until the order differs from the original (when it can).
function shuffleAway(list, rnd, same = (a, b) => a.join('\u0000') === b.join('\u0000')) {
  let out = shuffle(list, rnd);
  for (let k = 0; k < 30 && list.length > 1 && same(out, list); k++) out = shuffle(list, rnd);
  return out;
}

// The letters of each word jumbled (spaces stay), never the word itself.
export function jumble(answer, rnd) {
  const words = String(answer).toLowerCase().split(/\s+/).filter(Boolean);
  const out = words.map(w => {
    const letters = w.split('');
    if (new Set(letters).size < 2) return w;
    let j = shuffle(letters, rnd).join('');
    for (let k = 0; k < 30 && j === w; k++) j = shuffle(letters, rnd).join('');
    return j;
  });
  return out.join(' ');
}

// Typographic apostrophes and quotes for print: it's -> it’s, 'Quick!' -> ‘Quick!’.
export function pretty(text) {
  return String(text)
    .replace(/(\w)'(\w)/g, '$1\u2019$2')
    .replace(/'(?=(s|ve|ll|d|re|m|t|em|cause|til)\b)/gi, '\u2019')   // 's been, 've, 'til: apostrophes
    .replace(/(^|[\s([{\u2014-])'/g, '$1\u2018')
    .replace(/'/g, '\u2019')
    .replace(/(^|[\s([{\u2014-])"/g, '$1\u201c')
    .replace(/"/g, '\u201d');
}

// ---------------------------------------------------------------- the page builder
class Page {
  constructor() { this.ops = []; }
  add(op) { this.ops.push(op); }
}

// A block: a height and its operations, with y measured from the block's top.
function block(h, ops, keepNext = false) {
  return { h, ops, keepNext };
}
function moved(ops, dy) {
  return ops.map(o => {
    const c = { ...o };
    if ('y' in c) c.y += dy;
    if ('y1' in c) { c.y1 += dy; c.y2 += dy; }
    if ('cy' in c) c.cy += dy;
    return c;
  });
}

// ---------------------------------------------------------------- flowing text with gaps
// Atoms: { kind: 'word', text, font, size, color } | { kind: 'gap', w, answer, letter }
//        | { kind: 'choice', options, showRight } ; each with spaceBefore.
function atomsOf(tokens, ctx, options = {}) {
  const atoms = [];
  let pendingSpace = false;
  const color = options.color || ctx.pal.ink;
  for (const t of tokens) {
    if (t.t === 'text') {
      const font = t.style === 'bold' ? (options.boldFont || 'bold') : t.style === 'italic' ? 'italic'
        : t.style === 'accent' ? (options.accentFont || options.boldFont || 'bold') : (options.font || 'regular');
      const wordColor = t.style === 'accent' ? ctx.pal.accent : t.style === 'bold' && options.boldColor ? options.boldColor : color;
      // Break only at ordinary spaces: a no-break space (\u00a0) stays inside its word.
      const parts = t.text.match(/[ \t\n]+|[^ \t\n]+/g) || [];
      for (const p of parts) {
        if (/^[ \t\n]+$/.test(p)) { pendingSpace = true; continue; }
        atoms.push({ kind: 'word', text: pretty(p), font, size: options.size || SIZE.body, color: wordColor, spaceBefore: pendingSpace });
        pendingSpace = false;
      }
    } else if (t.t === 'gap' || t.t === 'blank') {
      const answer = t.t === 'gap' && options.answers ? (t.answers[0] || '') : '';
      atoms.push({ kind: 'gap', w: t.t === 'blank' ? 16 * MM : ctx.gapW, answer, letter: t.firstLetter && t.answers[0] ? t.answers[0][0] : '', number: t.number || 0, spaceBefore: pendingSpace });
      pendingSpace = false;
    } else if (t.t === 'choice') {
      atoms.push({ kind: 'choice', options: t.options, showRight: !!options.answers, spaceBefore: pendingSpace });
      pendingSpace = false;
    }
  }
  return atoms;
}

function atomWidth(a, ctx) {
  const m = ctx.measure;
  if (a.kind === 'word') return m(a.font, a.size, a.text);
  if (a.kind === 'gap') return (a.letter ? m('regular', SIZE.body, a.letter) + 1 : 0) + (a.number ? m('bold', SIZE.small, String(a.number)) + 1.5 : 0) + a.w;
  if (a.kind === 'choice') {
    const sep = m('regular', SIZE.body, '/') + 5.2 * MM;
    return 6 + a.options.reduce((s, o) => s + m('regular', SIZE.body, o.text), 0) + sep * (a.options.length - 1);
  }
  return 0;
}

// Break atoms into lines of at most `width` points. Atoms with no space before them stick to
// the atom before (a gap and its comma never part). Returns [[{ atom, x }]] (x from the left).
function breakLines(atoms, width, ctx) {
  const space = ctx.measure('regular', SIZE.body, ' ');
  const chunks = [];
  for (const a of atoms) {
    if (!chunks.length || a.spaceBefore) chunks.push({ atoms: [a], w: 0 });
    else chunks[chunks.length - 1].atoms.push(a);
  }
  for (const c of chunks) c.w = c.atoms.reduce((s, a) => s + atomWidth(a, ctx), 0);
  const lines = [];
  let line = [];
  let x = 0;
  for (const c of chunks) {
    const start = line.length ? x + space : 0;
    if (line.length && start + c.w > width) {
      lines.push(line);
      line = [];
      x = 0;
    }
    let cx = line.length ? x + space : 0;
    for (const a of c.atoms) {
      line.push({ atom: a, x: cx });
      cx += atomWidth(a, ctx);
    }
    x = cx;
  }
  if (line.length) lines.push(line);
  return lines;
}

// Draw placed atoms of one line at (x0, baseline).
function drawLine(ops, line, x0, baseline, ctx) {
  const m = ctx.measure;
  for (const { atom: a, x } of line) {
    const ax = x0 + x;
    if (a.kind === 'word') {
      ops.push({ op: 'text', x: ax, y: baseline, text: a.text, font: a.font, size: a.size, color: a.color });
    } else if (a.kind === 'gap') {
      let gx = ax;
      if (a.number) {
        const label = String(a.number);
        ops.push({ op: 'text', x: gx, y: baseline - 1, text: label, font: 'bold', size: SIZE.small, color: ctx.pal.grey });
        gx += m('bold', SIZE.small, label) + 1.5;
      }
      if (a.letter) {
        ops.push({ op: 'text', x: ax, y: baseline, text: a.letter, font: 'regular', size: SIZE.body, color: ctx.pal.ink });
        gx += m('regular', SIZE.body, a.letter) + 1;
      }
      ops.push({ op: 'dots', x1: gx + 1, x2: gx + a.w - 1, y: baseline + 2.2, color: ctx.pal.dots });
      if (a.answer) {
        const shown = a.letter ? a.answer.slice(1) : a.answer;
        handText(ops, shown, gx + (a.letter ? 0.5 : 2.5), baseline - 0.8, a.w - 4, ctx);
      }
    } else if (a.kind === 'choice') {
      let cx = ax + 3;
      a.options.forEach((o, i) => {
        const w = m('regular', SIZE.body, o.text);
        ops.push({ op: 'text', x: cx, y: baseline, text: o.text, font: 'regular', size: SIZE.body, color: ctx.pal.ink });
        if (a.showRight && o.right) ops.push({ op: 'oval', x: cx - 3, y: baseline - 10.5, w: w + 6, h: 14.5, color: ctx.pal.hand, sw: 1.1 });
        cx += w;
        if (i < a.options.length - 1) {
          cx += 2.6 * MM;
          ops.push({ op: 'text', x: cx, y: baseline, text: '/', font: 'regular', size: SIZE.body, color: ctx.pal.grey });
          cx += m('regular', SIZE.body, '/') + 2.6 * MM;
        }
      });
    }
  }
}

// An answer in the handwriting font, made smaller when it is wider than its space.
// The handwriting font has no Vietnamese letters (Hà Nội): such an answer is written in italics.
function handText(ops, rawText, x, y, maxW, ctx) {
  const text = pretty(rawText);
  const font = ctx.covers('hand', text) ? 'hand' : 'italic';
  let size = font === 'hand' ? ctx.handSize : SIZE.body + 0.5;
  const w = ctx.measure(font, size, text);
  if (maxW > 0 && w > maxW) size = Math.max(7, size * maxW / w);
  ops.push({ op: 'text', x, y, text, font, size, color: ctx.pal.hand });
}

// Text with mark-up in `width`, as a block of lines. Returns { ops, h, lines }.
function flowBlock(tokens, x, width, ctx, options = {}) {
  const atoms = atomsOf(tokens, ctx, options);
  const lines = breakLines(atoms, width, ctx);
  const ops = [];
  const step = options.step || STEP;
  lines.forEach((line, i) => drawLine(ops, line, x, 11.5 + i * step, ctx));
  return { ops, h: Math.max(1, lines.length) * step, lines: lines.length };
}

function plainTokens(text, style = 'regular') {
  return [{ t: 'text', text: String(text), style }];
}

// ---------------------------------------------------------------- exercises
function numberOp(ops, n, xRight, baseline, ctx) {
  if (ctx.bp) {
    const text = `${n}.`;
    const w = ctx.measure('regular', SIZE.body, text);
    ops.push({ op: 'text', x: xRight - w + 2, y: baseline, text, font: 'regular', size: SIZE.body, color: n === 0 ? ctx.pal.grey : ctx.pal.ink });
    return;
  }
  const text = String(n);
  const w = ctx.measure('bold', SIZE.body, text);
  ops.push({ op: 'text', x: xRight - w, y: baseline, text, font: 'bold', size: SIZE.body, color: n === 0 ? ctx.pal.red : ctx.pal.ink });
}

// The exercise's number as printed: 3, or B3 with a handout letter.
function exerciseLabel(n, ctx) {
  return `${ctx.handout || ''}${n}`;
}

// A thin box; in the blueprint look with crosshair marks at its corners.
export function frameOps(x, y, w, h, ctx, { dash = null, fill = null, stroke = null, cross = true, r = 0 } = {}) {
  const ops = [{ op: 'rect', x, y, w, h, r, fill, stroke: stroke || ctx.pal.box, sw: 0.7, dash }];
  if (cross && ctx.bp) {
    const e = 2.6 * MM;
    for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
      ops.push({ op: 'line', x1: cx - e, y1: cy, x2: cx + e, y2: cy, w: 0.45, color: ctx.pal.cross });
      ops.push({ op: 'line', x1: cx, y1: cy - e, x2: cx, y2: cy + e, w: 0.45, color: ctx.pal.cross });
    }
  }
  return ops;
}

// A small label in spaced capitals (blueprint) or small semibold capitals (classic).
export function labelOp(text, x, y, ctx, { color = null, align = 'left', size = 7.6 } = {}) {
  const t = String(text).toUpperCase();
  const font = ctx.bp ? 'cond' : 'semibold';
  const sp = ctx.bp ? 1.25 : 0.5;
  const w = labelWidth(text, ctx, size);
  const x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  return { op: 'text', x: x0, y, text: t, font, size, color: color || ctx.pal.label, sp };
}
export function labelWidth(text, ctx, size = 7.6) {
  return ctx.measure(ctx.bp ? 'cond' : 'semibold', size, String(text).toUpperCase(), ctx.bp ? 1.25 : 0.5);
}

// The widest answer of an exercise decides its gap width.
function gapWidth(ex, ctx, width) {
  const all = ex.items.concat(ex.example ? [ex.example] : []);
  let widest = 0;
  for (const item of all) {
    for (const t of item.tokens || []) {
      if (t.t !== 'gap') continue;
      for (const a of t.answers) widest = Math.max(widest, ctx.measure('hand', ctx.handSize, t.firstLetter ? a.slice(1) : a));
    }
    if (ex.type === 'answer' && item.answer) widest = Math.max(widest, ctx.measure('hand', ctx.handSize, item.answer));
  }
  return Math.min(Math.max(widest + 9, 24 * MM), width * 0.6);
}

function headerBlock(ex, n, ctx) {
  const { left, right } = ctx;
  const ops = [];
  if (ctx.bp) {
    const label = exerciseLabel(n, ctx);
    const size = SIZE.instruction + 0.5;
    const lw = ctx.measure('head', size, label);
    ops.push({ op: 'text', x: left, y: 11.5, text: label, font: 'head', size, color: ctx.pal.accent });
    let marksW = 0;
    if (ctx.options.marks) {
      const marks = `/ ${exerciseMarks(ex)}`;
      marksW = ctx.measure('regular', SIZE.small, marks) + 4 * MM;
      ops.push({ op: 'text', x: right - ctx.measure('regular', SIZE.small, marks), y: 11.5, text: marks, font: 'regular', size: SIZE.small, color: ctx.pal.grey });
    }
    const x = left + Math.max(lw + 1.8 * MM, 9 * MM);
    const flow = flowBlock(plainTokensWithMarkup(ex.instruction), x, right - marksW - x, ctx, { font: 'head', boldFont: 'head', size, step: 15 });
    ops.push(...flow.ops);
    return block(flow.h + 2.5 * MM, ops, true);
  }
  const r = 3.3 * MM;
  ops.push({ op: 'circle', cx: left + r, cy: r + 0.5, r, fill: ctx.pal.red });
  const label = String(n);
  const lw = ctx.measure('bold', 11, label);
  ops.push({ op: 'text', x: left + r - lw / 2, y: r + 4.3, text: label, font: 'bold', size: 11, color: ctx.pal.white });
  let marksW = 0;
  if (ctx.options.marks) {
    const marks = `/ ${exerciseMarks(ex)}`;
    marksW = ctx.measure('regular', SIZE.small, marks) + 4 * MM;
    ops.push({ op: 'text', x: right - ctx.measure('regular', SIZE.small, marks), y: 12.5, text: marks, font: 'regular', size: SIZE.small, color: ctx.pal.grey });
  }
  const x = left + 9 * MM;
  const flow = flowBlock(plainTokensWithMarkup(ex.instruction), x, right - marksW - x, ctx, { font: 'bold', size: SIZE.instruction, step: 15 });
  ops.push(...flow.ops);
  return block(Math.max(flow.h, 2 * r) + 3 * MM, ops, true);
}

function wordBox(ex, ctx) {
  const { left, right } = ctx;
  let words = ex.words && ex.words.length ? ex.words.slice() : [];
  if (!words.length) {
    const answers = ex.items.concat(ex.example ? [ex.example] : []).flatMap(it => it.tokens.filter(t => t.t === 'gap').map(g => g.answers[0]));
    words = [...new Set(answers.concat(ex.extra))];
  }
  words = shuffle(words, ctx.rnd);
  const x = left + 9 * MM;
  const pad = 4 * MM;
  const width = right - x - 2 * pad;
  const gap = 7 * MM;
  const lines = [[]];
  let lx = 0;
  for (const w of words) {
    const ww = ctx.measure('bold', SIZE.body, w);
    if (lines[lines.length - 1].length && lx + gap + ww > width) { lines.push([]); lx = 0; }
    const cur = lines[lines.length - 1];
    const at = cur.length ? lx + gap : 0;
    cur.push({ w, x: at });
    lx = at + ww;
  }
  const h = lines.length * 15 + 2 * 2.6 * MM;
  const ops = ctx.bp ? frameOps(x, 0, right - x, h, ctx) : [{ op: 'rect', x, y: 0, w: right - x, h, r: 2 * MM, fill: ctx.pal.soft }];
  lines.forEach((line, i) => line.forEach(p => ops.push({ op: 'text', x: x + pad + p.x, y: 2.6 * MM + 11 + i * 15, text: p.w, font: 'bold', size: SIZE.body, color: ctx.pal.navy })));
  return block(h + (ctx.bp ? 5 : 3.5) * MM, ops, true);
}

function textPanel(ex, ctx) {
  const { left, right } = ctx;
  const x = left + 9 * MM;
  const pad = 4 * MM;
  const ops = [];
  let y = pad - 1;
  for (const para of ex.text.split('\n').filter(p => p.trim())) {
    const flow = flowBlock(plainTokensWithMarkup(para), x + pad, right - x - 2 * pad, ctx, { step: 15.5 });
    ops.push(...moved(flow.ops, y));
    y += flow.h + 2;
  }
  const h = y + pad - 3;
  const panel = ctx.bp ? frameOps(x, 0, right - x, h, ctx, { cross: false }) : [{ op: 'rect', x, y: 0, w: right - x, h, r: 2 * MM, fill: ctx.pal.panel }];
  return block(h + 3.5 * MM, [...panel, ...ops], true);
}

function plainTokensWithMarkup(text) {
  return parseInline(text).tokens;
}

// One flowed item: number, content, and an optional right column (word formation's root).
function flowItem(item, n, ctx, ex, showAnswers) {
  const { left, right } = ctx;
  const numRight = left + 12 * MM;
  const x = left + 15 * MM;
  let rightW = 0;
  const ops = [];
  if (ex.type === 'wordform') {
    rightW = ctx.rootW + 5 * MM;
    ops.push({ op: 'text', x: right - ctx.measure('bold', SIZE.body, item.root), y: 11.5, text: item.root, font: 'bold', size: SIZE.body, color: ctx.pal.navy });
  }
  const flow = flowBlock(item.tokens, x, right - x - rightW, ctx, { answers: showAnswers });
  numberOp(ops, n, numRight, 11.5, ctx);
  ops.push(...flow.ops);
  return block(flow.h + 1.2 * MM, ops);
}

function writeLines(count, x, right, y0, ctx, answer) {
  const ops = [];
  for (let i = 0; i < count; i++) {
    const base = y0 + (i + 1) * 8 * MM;
    ops.push({ op: 'dots', x1: x, x2: right, y: base, color: ctx.pal.dots });
    if (i === 0 && answer) handText(ops, answer, x + 2, base - 2.5, right - x - 4, ctx);
  }
  return { ops, h: count * 8 * MM };
}

const LAYOUTS = {
  gapbox: (ex, ctx, item, n, show) => flowItem(item, n, ctx, ex, show),
  verbs: (ex, ctx, item, n, show) => flowItem(item, n, ctx, ex, show),
  wordform: (ex, ctx, item, n, show) => flowItem(item, n, ctx, ex, show),
  letter: (ex, ctx, item, n, show) => flowItem(item, n, ctx, ex, show),
  choose: (ex, ctx, item, n, show) => flowItem(item, n, ctx, ex, show),

  mcq(ex, ctx, item, n, show) {
    const { left, right } = ctx;
    const x = left + 15 * MM;
    const ops = [];
    numberOp(ops, n, left + 12 * MM, 11.5, ctx);
    const q = flowBlock(item.tokens, x, right - x, ctx, {});
    ops.push(...q.ops);
    let y = q.h;
    const letterW = 5 * MM;
    const widths = item.options.map(o => letterW + ctx.measure('regular', SIZE.body, o.text));
    const colW = Math.min((right - x) / item.options.length, 48 * MM);
    const inRow = widths.every(w => w < colW - 3 * MM);
    item.options.forEach((o, i) => {
      const ox = inRow ? x + i * colW : x;
      const oy = inRow ? y : y + i * STEP;
      ops.push({ op: 'text', x: ox, y: oy + 11.5, text: 'ABCDEF'[i], font: 'bold', size: SIZE.body, color: ctx.pal.navy });
      ops.push({ op: 'text', x: ox + letterW, y: oy + 11.5, text: o.text, font: 'regular', size: SIZE.body, color: ctx.pal.ink });
      if (show && o.right) ops.push({ op: 'oval', x: ox - 3, y: oy + 1, w: widths[i] + 6, h: 14.5, color: ctx.pal.hand, sw: 1.1 });
    });
    y += inRow ? STEP : item.options.length * STEP;
    return block(y + 2 * MM, ops);
  },

  truefalse(ex, ctx, item, n, show) {
    const { left, right } = ctx;
    const x = left + 15 * MM;
    const choices = ctx.notGiven ? ['T', 'F', 'NG'] : ['T', 'F'];
    const boxW = 8 * MM;
    const boxesW = choices.length * (boxW + 2 * MM);
    const ops = [];
    numberOp(ops, n, left + 12 * MM, 11.5, ctx);
    const flow = flowBlock(item.tokens, x, right - x - boxesW - 4 * MM, ctx, {});
    ops.push(...flow.ops);
    choices.forEach((c, i) => {
      const bx = right - boxesW + i * (boxW + 2 * MM) + 2 * MM;
      ops.push({ op: 'rect', x: bx, y: 1.2, w: boxW, h: 13.5, r: ctx.bp ? 0 : 1.2 * MM, stroke: ctx.pal.line, sw: ctx.bp ? 0.6 : 0.8 });
      const cw = ctx.measure('bold', SIZE.small + 0.5, c);
      ops.push({ op: 'text', x: bx + (boxW - cw) / 2, y: 11.2, text: c, font: 'bold', size: SIZE.small + 0.5, color: ctx.pal.navy });
      if (show && item.answer === c) ops.push({ op: 'oval', x: bx - 2, y: -0.8, w: boxW + 4, h: 17.5, color: ctx.pal.hand, sw: 1.3 });
    });
    return block(Math.max(flow.h, STEP) + 1.2 * MM, ops);
  },

  order(ex, ctx, item, n, show) {
    const { left, right } = ctx;
    const x = left + 15 * MM;
    const ops = [];
    numberOp(ops, n, left + 12 * MM, 11.5, ctx);
    const chunks = item.shuffled || item.chunks;
    const tokens = [];
    chunks.forEach((c, i) => {
      if (i) tokens.push({ t: 'text', text: ' / ', style: 'regular' });
      tokens.push({ t: 'text', text: c, style: 'bold' });
    });
    const flow = flowBlock(tokens, x, right - x, ctx, { boldColor: ctx.pal.navy });
    ops.push(...flow.ops);
    const lines = writeLines(1, x, right, flow.h - 3 * MM, ctx, show ? item.answer : '');
    ops.push(...lines.ops);
    return block(flow.h - 3 * MM + lines.h + 3 * MM, ops);
  },

  questions(ex, ctx, item, n, show) {
    const { left, right } = ctx;
    const x = left + 15 * MM;
    const ops = [];
    numberOp(ops, n, left + 12 * MM, 11.5, ctx);
    const flow = flowBlock(item.tokens, x, right - x, ctx, {});
    ops.push(...flow.ops);
    const lines = writeLines(ex.lines ?? 1, x, right, flow.h - 3 * MM, ctx, show ? item.answer : '');
    ops.push(...lines.ops);
    return block(flow.h - 3 * MM + lines.h + 3 * MM, ops);
  },

  // Tick the correct sentence: a) [ ] … b) [ ] …, on one line when they fit.
  tick(ex, ctx, item, n, show) {
    const { left, right } = ctx;
    const x = left + 15 * MM;
    const ops = [];
    numberOp(ops, n, left + 12 * MM, 11.5, ctx);
    const box = 3.4 * MM;
    const parts = item.shown.map((o, i) => {
      const letter = `${'abcdef'[i]})`;
      const lw = ctx.measure('regular', SIZE.body, letter) + 1.5 * MM;
      const f = flowBlock(o.tokens, 0, 1e6, ctx, {});
      let tw = 0;
      for (const op of f.ops) if (op.op === 'text') tw = Math.max(tw, op.x + ctx.measure(op.font, op.size, op.text));
      return { o, letter, lw, tw, w: lw + box + 2 * MM + tw };
    });
    const inRow = parts.reduce((s2, p) => s2 + p.w, 0) + 7 * MM * (parts.length - 1) <= right - x;
    let px = x;
    let py = 0;
    for (const p of parts) {
      ops.push({ op: 'text', x: px, y: py + 11.5, text: p.letter, font: 'regular', size: SIZE.body, color: ctx.pal.ink });
      const bx = px + p.lw;
      ops.push({ op: 'rect', x: bx, y: py + 2.2, w: box, h: box, r: ctx.bp ? 0 : 0.6 * MM, stroke: ctx.pal.line, sw: 0.7 });
      if ((show || n === 0) && p.o.right) ops.push(tickOps(bx + 0.8, py + 2.6, ctx));
      const tx = bx + box + 2 * MM;
      const f = flowBlock(p.o.tokens, tx, right - tx, ctx, {});
      ops.push(...moved(f.ops, py));
      if (inRow) px = tx + p.tw + 7 * MM;
      else py += f.h;
    }
    return block((inRow ? STEP : py) + 1.2 * MM, ops);
  },

  // Is the sentence right? A write-on line after it (or under it) for the correction.
  correct(ex, ctx, item, n, show) {
    const { left, right } = ctx;
    const x = left + 15 * MM;
    const ops = [];
    numberOp(ops, n, left + 12 * MM, 11.5, ctx);
    const flow = flowBlock(item.tokens, x, right - x, ctx, {});
    ops.push(...flow.ops);
    const lastY = 11.5 + (flow.lines - 1) * STEP;
    let end = x;
    for (const o of flow.ops) if (o.op === 'text' && Math.abs(o.y - lastY) < 0.1) end = Math.max(end, o.x + ctx.measure(o.font, o.size, o.text));
    let lineX = end + 2.5 * MM;
    let lineY = lastY;
    let h = flow.h;
    if (right - lineX < 50 * MM) { lineX = x; lineY = lastY + 8 * MM; h = flow.h + 8 * MM - 3 * MM; }
    ops.push({ op: 'dots', x1: lineX, x2: right, y: lineY + 2.2, color: ctx.pal.dots });
    if (show || n === 0) {
      if (item.ok) ops.push(tickOps(lineX + 2, lineY - 8.5, ctx));
      else handText(ops, item.answer, lineX + 2, lineY - 0.8, right - lineX - 4, ctx);
    }
    return block(h + 1.2 * MM, ops);
  },

  answer(ex, ctx, item, n, show) {
    const { left, right } = ctx;
    const x = left + 15 * MM;
    const longAnswers = ctx.longAnswers;
    if (!longAnswers) {
      const tokens = item.tokens.concat([{ t: 'text', text: ' ', style: 'regular' }, { t: 'gap', answers: item.answer ? [item.answer] : [] }]);
      const ops = [];
      numberOp(ops, n, left + 12 * MM, 11.5, ctx);
      const flow = flowBlock(tokens, x, right - x, ctx, { answers: show });
      ops.push(...flow.ops);
      return block(flow.h + 1.2 * MM, ops);
    }
    const ops = [];
    numberOp(ops, n, left + 12 * MM, 11.5, ctx);
    const flow = flowBlock(item.tokens, x, right - x, ctx, {});
    ops.push(...flow.ops);
    const lines = writeLines(ex.lines ?? 1, x, right, flow.h - 3 * MM, ctx, show ? item.answer : '');
    ops.push(...lines.ops);
    return block(flow.h - 3 * MM + lines.h + 3 * MM, ops);
  },
};

// Matching: one block for the two columns and the answer boxes.
function matchBlocks(ex, ctx, show) {
  const { left, right } = ctx;
  const pairs = (ex.example ? [{ item: ex.example, n: 0 }] : []).concat(ex.items.map((item, i) => ({ item, n: i + 1 })));
  const rights = pairs.map(p => ({ tokens: p.item.right, pair: p })).concat(ex.extra.map(e => ({ tokens: plainTokensWithMarkup(e), pair: null })));
  let order = shuffleAway(rights.map((_, i) => i), ctx.rnd);
  for (let k = 0; k < 30 && order.some((r, i) => rights[r].pair && rights[r].pair === pairs[i]); k++) order = shuffle(rights.map((_, i) => i), ctx.rnd);
  const lettered = order.map((ri, i) => ({ ...rights[ri], letter: 'abcdefghijklmnop'[i] }));
  for (const p of pairs) {
    const found = lettered.find(r => r.pair === p);
    p.item.key = [found ? found.letter : '?'];
  }
  const x1 = left + 15 * MM;
  const mid = left + (right - left) * 0.52;
  const x2 = mid + 6 * MM;
  const rows = Math.max(pairs.length, lettered.length);
  const ops = [];
  let y = 0;
  for (let i = 0; i < rows; i++) {
    let h = STEP;
    if (pairs[i]) {
      numberOp(ops, pairs[i].n, left + 12 * MM, y + 11.5, ctx);
      const f = flowBlock(pairs[i].item.tokens, x1, mid - x1 - 3 * MM, ctx, {});
      ops.push(...moved(f.ops, y));
      h = Math.max(h, f.h);
    }
    if (lettered[i]) {
      ops.push({ op: 'text', x: mid, y: y + 11.5, text: lettered[i].letter, font: 'bold', size: SIZE.body, color: ctx.pal.ink });
      const f = flowBlock(lettered[i].tokens, x2, right - x2, ctx, {});
      ops.push(...moved(f.ops, y));
      h = Math.max(h, f.h);
    }
    y += h + 1.2 * MM;
  }
  // The answer boxes: 1 [ ]  2 [ ] …
  y += 2 * MM;
  let bx = x1;
  for (const p of pairs) {
    const label = String(p.n);
    const lw = ctx.measure('bold', SIZE.body, label);
    if (bx + lw + 12 * MM > right) { bx = x1; y += 9 * MM; }
    ops.push({ op: 'text', x: bx, y: y + 11, text: label, font: ctx.bp ? 'regular' : 'bold', size: SIZE.body, color: p.n === 0 ? ctx.pal.red : ctx.pal.ink });
    const boxX = bx + lw + 1.5 * MM;
    ops.push({ op: 'rect', x: boxX, y: 0.5 + y, w: 7.5 * MM, h: 15, r: ctx.bp ? 0 : 1.2 * MM, stroke: ctx.pal.line, sw: ctx.bp ? 0.6 : 0.8 });
    if (show || p.n === 0) handText(ops, p.item.key[0], boxX + 2.3 * MM, y + 12, 6 * MM, ctx);
    bx = boxX + 7.5 * MM + 7 * MM;
  }
  y += 15 + 2 * MM;
  return [block(y, ops)];
}

// Anagrams: two columns of jumbled words with a gap.
function anagramBlocks(ex, ctx, show) {
  const { left, right } = ctx;
  const all = (ex.example ? [{ item: ex.example, n: 0 }] : []).concat(ex.items.map((item, i) => ({ item, n: i + 1 })));
  for (const { item } of all) item.jumbled = item.given || jumble(item.answer, ctx.rnd);
  const x0 = left + 9 * MM;
  const colW = (right - x0) / 2;
  const jumbleW = Math.max(...all.map(a => ctx.measure('bold', SIZE.body, a.item.jumbled))) + 5 * MM;
  const answerW = Math.max(...all.map(a => ctx.measure('hand', ctx.handSize, a.item.answer))) + 8;
  const gapW = Math.min(Math.max(answerW, 25 * MM), colW - jumbleW - 9 * MM);
  const twoCols = jumbleW + gapW + 9 * MM <= colW;
  const blocks = [];
  const perRow = twoCols ? 2 : 1;
  for (let i = 0; i < all.length; i += perRow) {
    const ops = [];
    for (let k = 0; k < perRow && all[i + k]; k++) {
      const { item, n } = all[i + k];
      const cx = x0 + k * colW;
      numberOp(ops, n, cx + 3 * MM, 11.5, ctx);
      ops.push({ op: 'text', x: cx + 6 * MM, y: 11.5, text: item.jumbled, font: 'bold', size: SIZE.body, color: ctx.pal.navy });
      const gx = cx + 6 * MM + jumbleW;
      const w = twoCols ? gapW : Math.min(gapW * 1.6, right - gx);
      ops.push({ op: 'dots', x1: gx, x2: gx + w, y: 13.7, color: ctx.pal.dots });
      if (show || n === 0) handText(ops, item.answer, gx + 2.5, 10.7, w - 4, ctx);
    }
    blocks.push(block(STEP + 1.2 * MM, ops));
  }
  return blocks;
}

// Crossword: the clues and the grid side by side when the grid is small, else one under the other.
function crosswordBlocks(ex, ctx, show) {
  const { left, right } = ctx;
  const all = (ex.example ? [{ item: ex.example, n: 0 }] : []).concat(ex.items.map((item, i) => ({ item, n: i + 1 })));
  const words = all.map(a => ({ index: a.n, word: a.item.word, item: a.item }));
  const mg = ex.mystery ? mysteryGrid(words, gridLetters(ex.mystery)) : null;
  const x0 = left + 9 * MM;
  const width = right - x0;
  const ops = [];
  const shade = ctx.pal.shade;
  const maxCell = 8.5 * MM;
  const letterIn = (cx, cy, cell, letter) => {
    const size = Math.min(SIZE.hand + 1, cell * 0.95);
    const w = ctx.measure('hand', size, letter);
    ops.push({ op: 'text', x: cx + (cell - w) / 2, y: cy + cell * 0.74, text: letter, font: 'hand', size, color: ctx.pal.hand });
  };
  // The clue list: [{ number, tokens, heading }]
  let clues;
  let gridCols;
  let gridRows;
  let drawGrid;
  const keyLines = [];
  if (mg) {
    const startAt = mg.rows[0].index === 0 && ex.example ? 0 : 1;
    mg.rows.forEach((r, i) => { r.number = i + startAt; });
    clues = mg.rows.map(r => ({ number: r.number, tokens: r.item.tokens, example: r.index === 0 }));
    gridCols = mg.width + 1;   // + the number column
    gridRows = mg.rows.length;
    drawGrid = (gx, gy, cell) => {
      mg.rows.forEach((r, i) => {
        const y = gy + i * cell;
        const label = String(r.number);
        ops.push({ op: 'text', x: gx + (r.offset + 1) * cell - 1.5 * MM - ctx.measure('bold', 9, label), y: y + cell * 0.68, text: label, font: 'bold', size: 9, color: r.number === 0 ? ctx.pal.red : ctx.pal.ink });
        for (let k = 0; k < r.word.length; k++) {
          const cx = gx + (r.offset + 1 + k) * cell;
          const inColumn = r.offset + k === mg.column;
          ops.push({ op: 'rect', x: cx, y, w: cell, h: cell, fill: inColumn ? shade : '#ffffff', stroke: ctx.pal.line, sw: 0.8 });
          if (show || r.index === 0) letterIn(cx, y, cell, r.word[k]);
        }
      });
    };
    keyLines.push(mg.rows.filter(r => r.index !== 0).map(r => `${r.number}\u00a0${r.word}`).join('\u00a0\u00a0\u00a0\u00a0 '));
    keyLines.push(`Mystery word: ${mg.mystery}`);
  } else {
    const g = classicGrid(words, ctx.rnd);
    const numbered = numberGrid(g.placed);
    const across = numbered.filter(p => p.across);
    const down = numbered.filter(p => !p.across);
    clues = [{ heading: 'Across' }, ...across.map(p => ({ number: p.number, tokens: p.item.tokens, example: p.index === 0 })),
      { heading: 'Down' }, ...down.map(p => ({ number: p.number, tokens: p.item.tokens, example: p.index === 0 }))];
    gridCols = g.width;
    gridRows = g.height;
    const exampleCells = new Set();
    for (const p of g.placed) if (p.index === 0) for (let i = 0; i < p.word.length; i++) exampleCells.add(`${p.row + (p.across ? 0 : i)},${p.col + (p.across ? i : 0)}`);
    drawGrid = (gx, gy, cell) => {
      for (const [k, letter] of g.cells) {
        const [r, c] = k.split(',').map(Number);
        ops.push({ op: 'rect', x: gx + c * cell, y: gy + r * cell, w: cell, h: cell, fill: '#ffffff', stroke: ctx.pal.line, sw: 0.8 });
        if (show || exampleCells.has(k)) letterIn(gx + c * cell, gy + r * cell, cell, letter);
      }
      const starts = new Map();
      for (const p of numbered) starts.set(`${p.row},${p.col}`, p.number);
      for (const [k, n] of starts) {
        const [r, c] = k.split(',').map(Number);
        ops.push({ op: 'text', x: gx + c * cell + 1.2, y: gy + r * cell + 6.2, text: String(n), font: 'regular', size: 5.8, color: ctx.pal.ink });
      }
    };
    keyLines.push('Across:\u00a0\u00a0' + across.filter(p => p.index !== 0).map(p => `${p.number}\u00a0${p.word}`).join('\u00a0\u00a0\u00a0\u00a0 '));
    keyLines.push('Down:\u00a0\u00a0' + down.filter(p => p.index !== 0).map(p => `${p.number}\u00a0${p.word}`).join('\u00a0\u00a0\u00a0\u00a0 '));
    if (g.left.length) keyLines.push(`Not in the grid (no letter to cross): ${g.left.map(w => w.word).join(', ')}`);
  }
  ex.keyLines = keyLines;
  // Side by side when the grid fits in about half the width with cells of 6.5 mm or more.
  const half = width * 0.5;
  let cell = Math.min(maxCell, half / gridCols);
  const side = cell >= 6.5 * MM;
  if (!side) cell = Math.min(maxCell, width / gridCols);
  const clueX = x0;
  const clueW = side ? width - half - 5 * MM : width;
  // The clues
  let cy = 0;
  if (ex.stem) {
    const f = flowBlock(plainTokensWithMarkup(ex.stem), clueX, clueW, ctx, { step: 15 });
    ops.push(...moved(f.ops, cy));
    cy += f.h + 1;
  }
  for (const c of clues) {
    if (c.heading) {
      ops.push({ op: 'text', x: clueX, y: cy + 11.5, text: c.heading, font: 'bold', size: SIZE.body, color: ctx.pal.navy });
      cy += STEP;
      continue;
    }
    numberOp(ops, c.number, clueX + 4.5 * MM, cy + 11.5, ctx);
    const f = flowBlock(c.tokens, clueX + 6.5 * MM, clueW - 6.5 * MM, ctx, { step: 14.5 });
    ops.push(...moved(f.ops, cy));
    cy += f.h + 1;
  }
  // The grid
  const gridW = gridCols * cell;
  const gridH = gridRows * cell;
  const gx = side ? right - gridW : x0 + (width - gridW) / 2;
  const gy = side ? 2 : cy + 4 * MM;
  drawGrid(gx, gy, cell);
  let bottom = Math.max(cy, gy + gridH);
  if (mg) {
    const ly = gy + gridH + 7 * MM;
    ops.push({ op: 'text', x: gx, y: ly, text: 'Mystery word:', font: 'semibold', size: SIZE.body, color: ctx.pal.ink });
    const lx = gx + ctx.measure('semibold', SIZE.body, 'Mystery word:') + 2 * MM;
    ops.push({ op: 'dots', x1: lx, x2: Math.min(right, lx + 40 * MM), y: ly + 2.2, color: ctx.pal.dots });
    if (show) handText(ops, mg.mystery, lx + 2.5, ly - 0.8, 38 * MM, ctx);
    bottom = Math.max(bottom, ly + 3 * MM);
  }
  return [block(bottom + 3 * MM, ops)];
}

function prepareExercise(ex, ctx) {
  ctx.gapW = gapWidth(ex, ctx, ctx.right - ctx.left - 15 * MM);
  ctx.rootW = Math.max(0, ...ex.items.concat(ex.example ? [ex.example] : []).map(it => it.root ? ctx.measure('bold', SIZE.body, it.root) : 0));
  ctx.notGiven = ex.items.some(it => it.answer === 'NG') || /not given|\bNG\b/i.test(ex.instruction);
  ctx.longAnswers = ex.type === 'answer' && (ex.lines > 0 || ex.items.some(it => (it.answer || '').length > 32) || ex.items.some(it => !it.answer));
  if (ex.type === 'tick') {
    // The options in a new order, so the right one is not always a); the key letter follows.
    for (const item of ex.items.concat(ex.example ? [ex.example] : [])) {
      item.shown = shuffle(item.options, ctx.rnd);
      item.key = ['abcdef'[item.shown.findIndex(o => o.right)] || '?'];
    }
  }
  if (ex.type === 'cloze') {
    let widest = 0;
    let n = 0;
    for (const para of ex.paragraphs || []) for (const t of para) if (t.t === 'gap') {
      t.number = ++n;
      for (const a of t.answers) widest = Math.max(widest, ctx.measure('hand', ctx.handSize, a));
    }
    ctx.gapW = Math.min(Math.max(widest + 9, 20 * MM), 48 * MM);
  }
  if (ex.type === 'order') {
    for (const item of ex.items.concat(ex.example ? [ex.example] : [])) {
      item.shuffled = shuffleAway(item.chunks, ctx.rnd, (a) => a.join(' ').toLowerCase() === item.answer.toLowerCase().replace(/[.?!]$/, ''));
    }
  }
}

// The blocks of one exercise; the first ones keep with the next, so the instruction, the box,
// the text and the first item stay together.
function exerciseBlocks(ex, n, ctx, show) {
  ctx.rnd = random(ctx.options.seed * 1000 + n);
  prepareExercise(ex, ctx);
  const blocks = [headerBlock(ex, n, ctx)];
  if (ex.type === 'gapbox' || (ex.type === 'cloze' && ex.words && ex.words.length)) blocks.push(wordBox(ex, ctx));
  if (ex.text && ex.type !== 'cloze') blocks.push(textPanel(ex, ctx));
  if (ex.type === 'match') blocks.push(...matchBlocks(ex, ctx, show));
  else if (ex.type === 'anagram') blocks.push(...anagramBlocks(ex, ctx, show));
  else if (ex.type === 'crossword') blocks.push(...crosswordBlocks(ex, ctx, show));
  else if (ex.type === 'cloze') blocks.push(...clozeBlocks(ex, ctx, show));
  else {
    const lay = LAYOUTS[ex.type];
    const columns = columnBlocks(ex, ctx, show, lay);
    if (columns) blocks.push(...columns);
    else {
      if (ex.example) blocks.push(lay(ex, ctx, ex.example, 0, true));
      ex.items.forEach((item, i) => blocks.push(lay(ex, ctx, item, i + 1, show)));
    }
  }
  // The header blocks keep with the first item; an example also keeps with the item after it.
  const firstContent = blocks.findIndex(b => !b.keepNext);
  if (firstContent > 0 && ex.example && !['match', 'anagram', 'crossword', 'cloze'].includes(ex.type) && !ex.inColumns && blocks[firstContent + 1]) blocks[firstContent].keepNext = true;
  return blocks;
}

// Short items in two columns (1–5 on the left, 6–10 on the right), as in a coursebook: in the
// blueprint look when every item fits on one line of half the page, or with "columns: 2".
const COLUMN_TYPES = ['gapbox', 'verbs', 'letter', 'choose', 'wordform'];
function columnBlocks(ex, ctx, show, lay) {
  ex.inColumns = false;
  if (!COLUMN_TYPES.includes(ex.type) || ex.columns === 1 || !(ctx.bp || ex.columns === 2)) return null;
  const all = (ex.example ? [{ item: ex.example, n: 0, show: true }] : []).concat(ex.items.map((item, i) => ({ item, n: i + 1, show })));
  if (all.length < 4) return null;
  const mid = ctx.left + (ctx.right - ctx.left) / 2;
  const sides = [{ ...ctx, right: mid - 4 * MM }, { ...ctx, left: mid - 2 * MM }];
  const colW = sides[0].right - sides[0].left - 15 * MM;
  for (const c of sides) c.gapW = Math.min(ctx.gapW, Math.max(20 * MM, colW * 0.42));
  const single = STEP + 1.2 * MM + 0.01;
  const half = Math.ceil(all.length / 2);
  const placed = all.map((a, i) => lay(ex, sides[i < half ? 0 : 1], a.item, a.n, a.show));
  if (placed.some(b => b.h > single)) return null;
  ex.inColumns = true;
  const rows = [];
  for (let r = 0; r < half; r++) {
    const left = placed[r];
    const right = placed[r + half];
    rows.push(block(Math.max(left.h, right ? right.h : 0), [...left.ops, ...(right ? right.ops : [])]));
  }
  return rows;
}

// A text with numbered gaps (open cloze), paragraph by paragraph, with room to write.
function clozeBlocks(ex, ctx, show) {
  const { left, right } = ctx;
  const x = left + (ctx.bp ? 0 : 9 * MM);
  const blocks = [];
  for (const para of ex.paragraphs || []) {
    const f = flowBlock(para, x, right - x, ctx, { answers: show, step: 21 });
    blocks.push(block(f.h + 1.5 * MM, moved(f.ops, 2)));
  }
  return blocks;
}

function tickOps(x, y, ctx) {
  return { op: 'path', x, y, s: 1, d: 'M 1.2 5.2 L 4 8.4 L 10 0.6', stroke: ctx.pal.hand, sw: 1.4, fill: null };
}

// ---------------------------------------------------------------- pages
// A line of text with mark-up (**bold**, ==accent==) on one line, made smaller to fit `width`.
export function richLine(ops, text, x, y, ctx, { font = 'head', size = 22, min = 13, width = 1e9, color = null } = {}) {
  const tokens = parseInline(text).tokens.filter(t => t.t === 'text');
  const plain = tokens.map(t => t.text).join('');
  const fitted = fitSize(ctx, font, size, plain, width, min);
  let cx = x;
  for (const t of tokens) {
    const f = t.style === 'italic' ? 'italic' : font;
    const c = t.style === 'accent' ? ctx.pal.accent : (color || ctx.pal.ink);
    const shown = pretty(t.text);
    ops.push({ op: 'text', x: cx, y, text: shown, font: f, size: fitted, color: c });
    cx += ctx.measure(f, fitted, shown);
  }
  return cx - x;
}
// Mark-up taken out (for the Classic band and the footer).
export function plainOf(text) {
  return parseInline(text).tokens.filter(t => t.t === 'text').map(t => t.text).join('');
}

// The blueprint header: a small label line, the title, a subtitle, two lines at the right, a rule.
function bpHeader(page, ctx, { label = '', title = '', subtitle = '', rightLines = [], titleSize = 22 }) {
  const { left, right, top } = ctx;
  let y = top * MM + 6 * MM;
  const ops = [];
  if (label) ops.push(labelOp(label, left, y, ctx));
  const rightW = Math.max(0, ...rightLines.map(t => labelWidth(t, ctx)));
  y += 9.5 * MM;
  richLine(ops, title, left, y, ctx, { font: 'head', size: titleSize, width: right - left - rightW - 6 * MM });
  rightLines.forEach((t, i) => ops.push(labelOp(t, right, y - 6.5 * MM + i * 4 * MM, ctx, { align: 'right', color: ctx.pal.grey })));
  if (subtitle) {
    y += 6 * MM;
    const f = flowBlock(plainTokensWithMarkup(subtitle), left, right - left - rightW - 6 * MM, ctx, { size: 10.5, color: ctx.pal.grey, step: 14 });
    ops.push(...moved(f.ops, y - 11.5));
    y += f.h - 14;
  }
  y += 4 * MM;
  ops.push({ op: 'line', x1: left, y1: y, x2: right, y2: y, w: 0.9, color: ctx.pal.ink });
  for (const o of ops) page.add(o);
  return y;
}

function sheetLabel(sheet, ctx, kind) {
  const handout = ctx.handout ? `Handout ${ctx.handout}` : '';
  if (kind === 'reference') return sheet.label || [sheet.subtitle, 'Grammar reference', handout].filter(Boolean).join(' · ');
  if (kind === 'key') return [sheet.subtitle, 'Answer key'].filter(Boolean).join(' · ');
  const badge = ctx.version === 'teacher' ? 'Teacher copy' : ctx.options.badge || 'Worksheet';
  return [sheet.subtitle, handout, badge].filter(Boolean).join(' · ');
}

// The top of a first page, in either look. kind: 'sheet' | 'reference' | 'exercises' | 'key'.
function pageTop(page, sheet, ctx, kind) {
  if (!ctx.bp) {
    const y = band(page, sheet, kind === 'key' ? { ...ctx, version: 'key' } : ctx);
    if ((kind === 'sheet' || kind === 'exercises') && ctx.options.nameLine) { nameLine(page, y + 8 * MM, ctx); return y + 13 * MM; }
    return y + 7 * MM;
  }
  const marks = ctx.options.marks && kind !== 'key' && kind !== 'reference' && totalMarks(sheet) ? `${totalMarks(sheet)} marks` : '';
  if (kind === 'exercises') {
    const right = [ctx.handout ? `Handout ${ctx.handout}` : '', sheet.subtitle].filter(Boolean).join(' · ');
    return bpHeader(page, ctx, { title: 'Exercises', rightLines: [right, marks].filter(Boolean), titleSize: 20 }) + 6 * MM;
  }
  const rightLines = [sheet.level, kind === 'reference' ? '' : marks].filter(Boolean);
  return bpHeader(page, ctx, { label: sheetLabel(sheet, ctx, kind), title: sheet.title, subtitle: kind === 'key' ? '' : sheet.subline, rightLines }) + 7 * MM;
}

function band(page, sheet, ctx) {
  const { left, right, top } = ctx;
  const y0 = top * MM;
  const h = 23 * MM;
  page.add({ op: 'rect', x: left, y: y0, w: right - left, h, r: 3 * MM, fill: ctx.pal.navy });
  const title = plainOf(sheet.title);
  const titleSize = fitSize(ctx, 'bold', SIZE.title, title, right - left - 50 * MM, 14);
  page.add({ op: 'text', x: left + 6 * MM, y: y0 + 10.5 * MM, text: pretty(title), font: 'bold', size: titleSize, color: ctx.pal.white });
  const parts = [sheet.level, sheet.subtitle].filter(Boolean);
  if (ctx.options.marks && ctx.version !== 'key' && totalMarks(sheet)) parts.push(`${totalMarks(sheet)} marks`);
  const sub = parts.join('  ·  ');
  if (sub) page.add({ op: 'text', x: left + 6 * MM, y: y0 + 17.5 * MM, text: sub, font: 'regular', size: SIZE.subtitle, color: ctx.pal.bandText });
  const badge = (ctx.version === 'key' ? 'Answer key' : ctx.version === 'teacher' ? 'Teacher copy' : ctx.options.badge || 'Worksheet').toUpperCase();
  const bw = ctx.measure('bold', 8, badge);
  const bx = right - 6 * MM - bw - 5 * MM;
  page.add({ op: 'rect', x: bx, y: y0 + 4 * MM, w: bw + 5 * MM, h: 5.5 * MM, r: 2.75 * MM, fill: ctx.pal.red });
  page.add({ op: 'text', x: bx + 2.5 * MM, y: y0 + 4 * MM + 3.95 * MM, text: badge, font: 'bold', size: 8, color: ctx.pal.white });
  return (top + 23) * MM;
}

function fitSize(ctx, font, size, text, width, min) {
  const w = ctx.measure(font, size, text);
  return w > width ? Math.max(min, size * width / w) : size;
}

function nameLine(page, y, ctx) {
  const { left, right } = ctx;
  const width = right - left;
  const fields = [['Name', 0, 0.55], ['Class', 0.58, 0.78], ['Date', 0.81, 1]];
  for (const [label, a, b] of fields) {
    const x0 = left + a * width;
    page.add({ op: 'text', x: x0, y, text: label, font: 'regular', size: 9.5, color: ctx.pal.grey });
    const lw = ctx.measure('regular', 9.5, label);
    page.add({ op: 'line', x1: x0 + lw + 2 * MM, y1: y + 1.5, x2: left + b * width, y2: y + 1.5, w: 0.6, color: ctx.pal.line });
  }
}

// Place blocks on pages: an exercise that fits on one page never splits.
function paginate(exercises, ctx, firstTop, startNewPage) {
  const pages = [];
  const bottom = ctx.bottom;
  const contentTop = ctx.top * MM + 4 * MM;
  let page = startNewPage();
  pages.push(page);
  let y = firstTop;
  const newPage = () => {
    page = startNewPage();
    pages.push(page);
    y = contentTop;
  };
  exercises.forEach((blocks, index) => {
    const gapBefore = y > contentTop + 1 ? 5 * MM : 0;
    const total = blocks.reduce((s, b) => s + b.h, 0);
    // Units: blocks that keep with the next one, joined.
    const units = [];
    let unit = [];
    for (const b of blocks) {
      unit.push(b);
      if (!b.keepNext) { units.push(unit); unit = []; }
    }
    if (unit.length) units.push(unit);
    if (y + gapBefore + total > bottom && total <= bottom - contentTop && y > contentTop + 1) newPage();
    else y += gapBefore;
    for (const u of units) {
      const h = u.reduce((s, b) => s + b.h, 0);
      if (y + h > bottom && y > contentTop + 1) newPage();
      for (const b of u) {
        for (const op of moved(b.ops, y)) page.add(op);
        y += b.h;
      }
    }
  });
  return pages;
}

// ---------------------------------------------------------------- the answer key
function keyBlocks(ex, n, ctx) {
  const { left, right } = ctx;
  const blocks = [];
  const ops = [];
  const r = 2.6 * MM;
  if (ctx.bp) {
    ops.push({ op: 'text', x: left, y: 10, text: exerciseLabel(n, ctx), font: 'head', size: 10.5, color: ctx.pal.accent });
  } else {
    ops.push({ op: 'circle', cx: left + r, cy: r + 0.5, r, fill: ctx.pal.red });
    const lw = ctx.measure('bold', 9, String(n));
    ops.push({ op: 'text', x: left + r - lw / 2, y: r + 3.6, text: String(n), font: 'bold', size: 9, color: ctx.pal.white });
  }
  const type = typeById(ex.type);
  const head = `${type ? type.name : ex.type}: ${plainOf(ex.instruction)}`;
  const size = fitSize(ctx, 'semibold', 10, head, right - left - 9 * MM, 7.5);
  ops.push({ op: 'text', x: left + 7.5 * MM, y: 10, text: head, font: 'semibold', size, color: ctx.pal.grey });
  blocks.push(block(6.5 * MM, ops, true));
  const answers = ex.items.map((item, i) => ({ n: i + 1, text: item.key.join('; ') }));
  const long = answers.some(a => a.text.length > 26);
  const x = left + 7.5 * MM;
  if (ex.keyLines) {
    for (const line of ex.keyLines) {
      const f = flowBlock(plainTokens(line), x, right - x, ctx, { size: SIZE.key, step: 14 });
      blocks.push(block(f.h, f.ops));
    }
  } else if (long) {
    for (const a of answers) {
      const tokens = [{ t: 'text', text: `${a.n}  `, style: 'bold' }, { t: 'text', text: a.text, style: 'regular' }];
      const f = flowBlock(tokens, x, right - x, ctx, { size: SIZE.key, step: 13.5 });
      blocks.push(block(f.h, f.ops));
    }
  } else {
    const tokens = [];
    answers.forEach(a => {
      tokens.push({ t: 'text', text: `${a.n}\u00a0`, style: 'bold' });
      tokens.push({ t: 'text', text: a.text.replace(/ /g, '\u00a0') + '\u00a0\u00a0\u00a0\u00a0 ', style: 'regular' });
    });
    const f = flowBlock(tokens, x, right - x, ctx, { size: SIZE.key, step: 14 });
    blocks.push(block(f.h, f.ops));
  }
  for (const note of ex.notes) {
    const f = flowBlock(plainTokens(note, 'italic'), x, right - x, ctx, { size: SIZE.key - 0.5, step: 13 });
    blocks.push(block(f.h, f.ops));
  }
  blocks[blocks.length - 1].h += 1.5 * MM;
  return blocks;
}

// ---------------------------------------------------------------- the whole sheet
export function layoutWorksheet(sheet, options = {}) {
  const opts = { look: 'classic', version: 'student+key', colour: 'colour', edges: 'full', nameLine: true, marks: true, badge: 'Worksheet', handout: '', seed: 1, ...options };
  if (typeof opts.measure !== 'function') throw new Error('layoutWorksheet needs a measure function');
  const e = EDGES[opts.edges] || EDGES.full;
  const bp = opts.look === 'blueprint';
  const fontMap = LOOK_FONTS[bp ? 'blueprint' : 'classic'];
  const font = f => fontMap[f] || f;
  const baseMeasure = opts.measure;
  const baseCovers = opts.covers || (() => true);
  // Barlow has no IPA letters (ɪ ʊ ɒ ɜ θ ʃ ˈ …): a Blueprint text that needs one is set in the
  // Source Sans 3 file of the same role, which has them.
  const fontFor = (f, text) => {
    const file = font(f);
    if (!bp || baseCovers(file, text)) return file;
    return f === 'hand' ? 'italic' : (LOOK_FONTS.classic[f] || f);
  };
  const ctx = {
    options: opts, version: opts.version, bp,
    measure: (f, size, text, sp = 0) => baseMeasure(fontFor(f, text), size, text) + (sp ? sp * Math.max(0, [...String(text)].length - 1) : 0),
    covers: (f, text) => baseCovers(font(f), text),
    pal: bp ? PALETTES.blueprint : (PALETTES[opts.colour] || PALETTES.colour),
    handSize: bp ? SIZE.body + 0.5 : SIZE.hand,
    handout: String(opts.handout || sheet.handout || '').trim().slice(0, 2).toUpperCase(),
    left: e.left * MM, right: PAGE_W - e.right * MM, top: e.top, bottom: e.bottom * MM,
    kit: { MM, SIZE, STEP, block, moved, flowBlock, plainTokensWithMarkup, frameOps, labelOp, labelWidth },
  };
  const exercises = printedExercises(sheet);
  const sections = referenceSections(sheet);
  const pages = [];
  const studentWanted = opts.version !== 'key';
  const keyWanted = (opts.version === 'student+key' || opts.version === 'key') && exercises.length > 0;
  // Lay out blocks on pages; the first page starts with the top of its kind.
  const run = (blocks, kind) => {
    const first = new Page();
    const top = pageTop(first, sheet, ctx, kind);
    let used = false;
    return paginate(blocks, ctx, top, () => {
      if (!used) { used = true; return first; }
      return new Page();
    });
  };
  let studentPages = 0;
  if (studentWanted) {
    const show = opts.version === 'teacher';
    if (sections.length) pages.push(...run(referenceBlocks(sections, ctx), 'reference'));
    if (exercises.length) {
      const blocks = exercises.map((ex, i) => exerciseBlocks(ex, i + 1, ctx, show));
      pages.push(...run(blocks, sections.length ? 'exercises' : 'sheet'));
    }
    studentPages = pages.length;
  } else {
    // The key alone still needs the shuffles (match letters) the student sheet would have.
    exercises.forEach((ex, i) => exerciseBlocks(ex, i + 1, ctx, false));
  }
  let keyStart = null;
  if (keyWanted) {
    keyStart = pages.length;
    pages.push(...run(exercises.map((ex, i) => keyBlocks(ex, i + 1, ctx)), 'key'));
  }
  // Footers
  const total = pages.length;
  const title = plainOf(sheet.title);
  pages.forEach((p, i) => {
    const y = e.footer * MM;
    const isKey = keyStart !== null && i >= keyStart;
    if (bp) {
      p.add({ op: 'line', x1: ctx.left, y1: y - 4 * MM, x2: ctx.right, y2: y - 4 * MM, w: 0.5, color: ctx.pal.faint });
      const name = ctx.handout ? `Handout ${ctx.handout}` : title;
      let rightText = `${isKey ? 'Answer key' : name} · page ${i + 1} of ${total}`;
      const size = fitSize(ctx, 'headM', 9, rightText, (ctx.right - ctx.left) * 0.4, 7);
      const rw = ctx.measure('headM', size, rightText);
      p.add({ op: 'text', x: ctx.right - rw, y, text: rightText, font: 'headM', size, color: ctx.pal.grey });
      if (!isKey && opts.nameLine && opts.version !== 'teacher') {
        const nameW = ctx.measure('headM', 9, 'Name:');
        p.add({ op: 'text', x: ctx.left, y, text: 'Name:', font: 'headM', size: 9, color: ctx.pal.grey });
        const classX = ctx.right - rw - 52 * MM;
        p.add({ op: 'dots', x1: ctx.left + nameW + 2 * MM, x2: classX - 8 * MM, y: y + 1, color: ctx.pal.dots });
        const classW = ctx.measure('headM', 9, 'Class:');
        p.add({ op: 'text', x: classX, y, text: 'Class:', font: 'headM', size: 9, color: ctx.pal.grey });
        p.add({ op: 'dots', x1: classX + classW + 2 * MM, x2: ctx.right - rw - 6 * MM, y: y + 1, color: ctx.pal.dots });
      } else {
        const leftText = [title, sheet.level].filter(Boolean).join('  ·  ');
        p.add({ op: 'text', x: ctx.left, y, text: leftText, font: 'headM', size: fitSize(ctx, 'headM', 9, leftText, (ctx.right - ctx.left) * 0.5, 7), color: ctx.pal.grey });
      }
      return;
    }
    p.add({ op: 'line', x1: ctx.left, y1: y - 3.2 * MM, x2: ctx.right, y2: y - 3.2 * MM, w: 0.4, color: '#d0d0d0' });
    const leftText = [title, sheet.level].filter(Boolean).join('  ·  ');
    p.add({ op: 'text', x: ctx.left, y, text: leftText, font: 'regular', size: 8, color: ctx.pal.grey });
    let rightText = `Page ${i + 1} of ${total}`;
    if (keyStart !== null && studentPages && i < keyStart) rightText = `Answers on page ${keyStart + 1}  ·  ${rightText}`;
    p.add({ op: 'text', x: ctx.right - ctx.measure('regular', 8, rightText), y, text: rightText, font: 'regular', size: 8, color: ctx.pal.grey });
  });
  // The logical fonts become the look's font files.
  for (const p of pages) for (const o of p.ops) if (o.op === 'text') o.font = fontFor(o.font, o.text);
  return { pages: pages.map(p => ({ ops: p.ops })), studentPages, keyStart, title, look: bp ? 'blueprint' : 'classic' };
}

// Whether a fontkit font has every character of a text.
export function fontkitCovers(fonts) {
  return (font, text) => [...String(text)].every(ch => /\s/.test(ch) || fonts[font].hasGlyphForCodePoint(ch.codePointAt(0)));
}

// A measure function from fontkit fonts: { regular, bold, semibold, italic, hand }.
export function fontkitMeasure(fonts) {
  const cache = new Map();
  return (font, size, text) => {
    const k = font + '\u0000' + text;
    let units = cache.get(k);
    if (units === undefined) {
      const f = fonts[font];
      // The sum of the glyphs' own widths, without kerning: a PDF draws the glyphs of a text
      // at their own widths (pdf-lib applies no kerning), so measuring with kerning makes a
      // word look shorter than it prints ("Takea coat").
      units = f.layout(String(text)).glyphs.reduce((sum, g) => sum + g.advanceWidth, 0) / f.unitsPerEm;
      cache.set(k, units);
    }
    return units * size;
  };
}

export const FONT_FILES = {
  regular: 'fonts/SourceSans3-Regular.ttf',
  bold: 'fonts/SourceSans3-Bold.ttf',
  semibold: 'fonts/SourceSans3-Semibold.ttf',
  italic: 'fonts/SourceSans3-It.ttf',
  hand: 'fonts/Caveat.ttf',
  bpRegular: 'fonts/Barlow-Regular.ttf',
  bpSemibold: 'fonts/Barlow-SemiBold.ttf',
  bpItalic: 'fonts/Barlow-Italic.ttf',
  bpHead: 'fonts/BarlowSemiCondensed-SemiBold.ttf',
  bpHeadMedium: 'fonts/BarlowSemiCondensed-Medium.ttf',
  bpCond: 'fonts/BarlowCondensed-Regular.ttf',
};
