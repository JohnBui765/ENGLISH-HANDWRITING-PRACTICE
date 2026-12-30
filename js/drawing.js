// The pictures on a grammar reference page: the AI writes a small SVG drawing; this file reads
// a safe part of SVG into shapes the app draws itself (paths and texts). The SVG is never put
// into the page as HTML, so a script, a link or a picture inside it can do nothing: anything
// this file doesn't know is left out. No browser APIs, so Node and the PDF worker can use it.
//
//   readDrawing(svgText) -> { w, h, shapes, problems: [{ level, message }] }
//   shapes: { kind: 'path', d, tx, ty, s, stroke, fill, sw, dash }   (d in the drawing's units;
//             the point (x, y) of d is at (tx + s·x, ty + s·y) in the drawing's viewBox)
//           { kind: 'text', x, y, text, size, anchor: 'start'|'middle'|'end', bold, sp }
//   Colours are turned into greys (the drawings print in black and white).
// level 'red' = the drawing can't be read (it is left out); 'orange' = printed, but check it.

const MAX_LENGTH = 40000;
const MAX_SHAPES = 400;
const SHAPES = new Set(['path', 'line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse', 'text']);
const CONTAINERS = new Set(['svg', 'g']);
const QUIET = new Set(['title', 'desc', 'defs', 'metadata', 'tspan', 'style']);   // left out without a note (tspan: read with its text)
const INHERITED = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'font-size', 'text-anchor', 'font-weight', 'letter-spacing'];

const NAMED = {
  black: '#000000', white: '#ffffff', gray: '#808080', grey: '#808080', silver: '#c0c0c0', lightgray: '#d3d3d3', lightgrey: '#d3d3d3',
  darkgray: '#a9a9a9', darkgrey: '#a9a9a9', dimgray: '#696969', dimgrey: '#696969', gainsboro: '#dcdcdc', whitesmoke: '#f5f5f5',
  red: '#ff0000', green: '#008000', blue: '#0000ff', navy: '#000080', yellow: '#ffff00', orange: '#ffa500', purple: '#800080',
  steelblue: '#4682b4', lightblue: '#add8e6', skyblue: '#87ceeb', brown: '#a52a2a', pink: '#ffc0cb', teal: '#008080',
};

function decode(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&');
}

// A colour as a grey (#rrggbb), or null for none. Unknown colours print black.
export function greyOf(value, fallback = '#000000') {
  const v = String(value ?? '').trim().toLowerCase();
  if (!v) return fallback;
  if (v === 'none' || v === 'transparent') return null;
  let r, g, b;
  let m;
  if ((m = v.match(/^#([0-9a-f]{3})$/))) [r, g, b] = m[1].split('').map(c => parseInt(c + c, 16));
  else if ((m = v.match(/^#([0-9a-f]{6})/))) [r, g, b] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
  else if ((m = v.match(/^rgba?\(\s*([\d.]+)%?\s*[, ]\s*([\d.]+)%?\s*[, ]\s*([\d.]+)%?/))) [r, g, b] = [m[1], m[2], m[3]].map(Number);
  else if (NAMED[v]) return greyOf(NAMED[v]);
  else if (v === 'currentcolor') return '#000000';
  else return fallback;
  const y = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  const hex = Math.max(0, Math.min(255, y)).toString(16).padStart(2, '0');
  return `#${hex}${hex}${hex}`;
}

function num(v, fallback = 0) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
}

// "translate(10, 20) scale(2)" -> { s, tx, ty } (only moves and even scaling).
function readTransform(text, problems) {
  let t = { s: 1, tx: 0, ty: 0 };
  if (!text) return t;
  const re = /(\w+)\s*\(([^)]*)\)/g;
  let m;
  const parts = [];
  while ((m = re.exec(text))) parts.push([m[1].toLowerCase(), m[2].split(/[\s,]+/).filter(Boolean).map(Number)]);
  for (const [name, args] of parts) {
    let u;
    if (name === 'translate') u = { s: 1, tx: args[0] || 0, ty: args[1] || 0 };
    else if (name === 'scale') {
      const sx = args[0] ?? 1;
      const sy = args[1] ?? sx;
      if (Math.abs(sx - sy) > 1e-6) problems.push({ level: 'orange', message: 'The drawing stretches a part more one way than the other: drawn evenly' });
      u = { s: (sx + sy) / 2, tx: 0, ty: 0 };
    } else {
      problems.push({ level: 'orange', message: `The drawing turns or slants a part (${name}): drawn without it` });
      continue;
    }
    t = compose(t, u);
  }
  return t;
}
// outer after inner: p -> outer(inner(p))
function compose(outer, inner) {
  return { s: outer.s * inner.s, tx: outer.s * inner.tx + outer.tx, ty: outer.s * inner.ty + outer.ty };
}

function readStyle(text) {
  const out = {};
  for (const part of String(text || '').split(';')) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    const k = part.slice(0, i).trim().toLowerCase();
    if (INHERITED.includes(k)) out[k] = part.slice(i + 1).trim();
  }
  return out;
}

function readAttributes(text) {
  const attrs = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(text))) attrs[m[1].toLowerCase()] = decode(m[3] ?? m[4] ?? '');
  return attrs;
}

const PATH_OK = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]*$/;

function pointsPath(points, close) {
  const n = String(points || '').trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
  if (n.length < 4) return '';
  let d = `M ${n[0]} ${n[1]}`;
  for (let i = 2; i + 1 < n.length; i += 2) d += ` L ${n[i]} ${n[i + 1]}`;
  return close ? d + ' Z' : d;
}
function ellipsePath(cx, cy, rx, ry) {
  if (!(rx > 0 && ry > 0)) return '';
  return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`;
}
function rectPath(x, y, w, h, rx, ry) {
  if (!(w > 0 && h > 0)) return '';
  rx = Math.min(rx || ry || 0, w / 2);
  ry = Math.min(ry || rx || 0, h / 2);
  if (!rx) return `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`;
  return `M ${x + rx} ${y} H ${x + w - rx} A ${rx} ${ry} 0 0 1 ${x + w} ${y + ry} V ${y + h - ry} A ${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h} H ${x + rx} A ${rx} ${ry} 0 0 1 ${x} ${y + h - ry} V ${y + ry} A ${rx} ${ry} 0 0 1 ${x + rx} ${y} Z`;
}

export function readDrawing(source) {
  const problems = [];
  const fail = message => ({ w: 0, h: 0, shapes: [], problems: [{ level: 'red', message }] });
  let text = String(source ?? '');
  if (text.length > MAX_LENGTH) return fail(`The drawing is too long (${text.length} characters; ${MAX_LENGTH} at most): left out`);
  text = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<!DOCTYPE[^>]*>/gi, '');
  const start = text.search(/<svg[\s>]/i);
  if (start < 0) return fail('No <svg> drawing: left out');
  const end = text.toLowerCase().lastIndexOf('</svg>');
  if (end < 0) return fail('The drawing has no </svg> at its end: left out');
  text = text.slice(start, end + 6);

  const shapes = [];
  const skipped = new Set();
  // A stack of open elements: { name, t, style }
  const stack = [];
  let w = 0;
  let h = 0;
  let viewX = 0;
  let viewY = 0;
  let openText = null;   // the text element being read
  let depthSkip = 0;     // inside an element that is left out with all it holds
  let tooMany = false;
  const tagRe = /<(\/?)([A-Za-z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = tagRe.exec(text))) {
    if (m[5] !== undefined) {
      if (openText && !depthSkip) openText.text += decode(m[5]);
      continue;
    }
    const closing = m[1] === '/';
    const name = m[2].toLowerCase().replace(/^svg:/, '');
    const selfClosing = m[4] === '/';
    if (closing) {
      if (depthSkip) { depthSkip--; continue; }
      if (name === 'text' && openText) {
        const t = openText;
        openText = null;
        const value = t.text.replace(/\s+/g, ' ').trim();
        if (value) shapes.push({ ...t, text: value });
      }
      if (name === 'tspan') continue;
      if (stack.length && stack[stack.length - 1].name === name) stack.pop();
      continue;
    }
    if (depthSkip) { if (!selfClosing) depthSkip++; continue; }
    const attrs = readAttributes(m[3]);
    const parent = stack.length ? stack[stack.length - 1] : { t: { s: 1, tx: 0, ty: 0 }, style: {} };
    const own = {};
    for (const k of INHERITED) if (attrs[k] !== undefined) own[k] = attrs[k];
    Object.assign(own, readStyle(attrs.style));
    const style = { ...parent.style, ...own };
    const t = compose(parent.t, readTransform(attrs.transform, problems));

    if (name === 'svg' && !stack.length) {
      const vb = String(attrs.viewbox || '').trim().split(/[\s,]+/).map(Number);
      if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) [viewX, viewY, w, h] = vb;
      else { w = num(attrs.width); h = num(attrs.height); }
      if (!(w > 0 && h > 0)) return fail('The drawing has no size (viewBox="0 0 width height"): left out');
      if (!selfClosing) stack.push({ name, t: { s: 1, tx: -viewX, ty: -viewY }, style });
      continue;
    }
    if (!stack.length) continue;
    if (CONTAINERS.has(name)) {
      if (!selfClosing) stack.push({ name, t, style });
      continue;
    }
    if (name === 'tspan') continue;   // its words belong to the text around it
    if (QUIET.has(name)) { if (!selfClosing) depthSkip = 1; continue; }
    if (!SHAPES.has(name)) {
      skipped.add(name);
      if (!selfClosing) depthSkip = 1;
      continue;
    }
    if (shapes.length >= MAX_SHAPES) { tooMany = true; continue; }
    if (name === 'text') {
      const size = num(style['font-size'], 16);
      const anchor = ['middle', 'end'].includes(style['text-anchor']) ? style['text-anchor'] : 'start';
      const bold = /bold|[6-9]00/.test(String(style['font-weight'] || ''));
      const fillGrey = greyOf(style.fill, '#000000') || '#000000';
      const shape = { kind: 'text', x: t.tx + t.s * num(attrs.x), y: t.ty + t.s * num(attrs.y), text: '', size: size * t.s, anchor, bold, sp: num(style['letter-spacing']) * t.s, color: fillGrey };
      if (selfClosing) continue;
      openText = shape;
      continue;
    }
    let d = '';
    let fillable = true;
    const a = k => num(attrs[k]);
    if (name === 'path') {
      d = String(attrs.d || '');
      if (!PATH_OK.test(d)) { problems.push({ level: 'orange', message: 'A path in the drawing has letters that are not path commands: left out' }); d = ''; }
    } else if (name === 'line') { d = `M ${a('x1')} ${a('y1')} L ${a('x2')} ${a('y2')}`; fillable = false; }
    else if (name === 'polyline') d = pointsPath(attrs.points, false);
    else if (name === 'polygon') d = pointsPath(attrs.points, true);
    else if (name === 'rect') d = rectPath(a('x'), a('y'), a('width'), a('height'), a('rx'), a('ry'));
    else if (name === 'circle') d = ellipsePath(a('cx'), a('cy'), a('r'), a('r'));
    else if (name === 'ellipse') d = ellipsePath(a('cx'), a('cy'), a('rx'), a('ry'));
    if (!d.trim()) continue;
    const fill = fillable ? greyOf(style.fill, '#000000') : null;
    const stroke = style.stroke === undefined ? null : greyOf(style.stroke, '#000000');
    const sw = num(style['stroke-width'], 1);
    const dashList = String(style['stroke-dasharray'] || '').split(/[\s,]+/).map(Number).filter(n => Number.isFinite(n) && n >= 0);
    const dash = dashList.length && dashList.some(n => n > 0) ? (dashList.length % 2 ? dashList.concat(dashList) : dashList) : null;
    if (!fill && !stroke) continue;   // nothing to see
    shapes.push({ kind: 'path', d, tx: t.tx, ty: t.ty, s: t.s, fill, stroke, sw, dash });
  }
  if (tooMany) problems.push({ level: 'orange', message: `The drawing has more than ${MAX_SHAPES} shapes: the rest are left out` });
  if (skipped.size) problems.push({ level: 'orange', message: `The drawing has parts this app does not draw (${[...skipped].map(n => `<${n}>`).join(', ')}): left out` });
  if (!shapes.length) return { w, h, shapes, problems: problems.concat([{ level: 'red', message: 'The drawing has nothing the app can draw: left out' }]) };
  return { w, h, shapes, problems };
}
