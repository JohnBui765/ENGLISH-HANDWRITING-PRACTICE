import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { makePdf, loadFonts } from '../tools/make-pdf.mjs';
import { readWorksheet } from '../js/format.js';
import { layoutWorksheet, PAGE_H, PAGE_W, MM, jumble, random } from '../js/layout.js';
import { TYPES } from '../js/types.js';

const sample = name => readFileSync(new URL(`../samples/${name}.txt`, import.meta.url), 'utf8');
const { measure, covers } = loadFonts();
const lay = (text, o = {}) => layoutWorksheet(readWorksheet(text), { measure, covers, ...o });

function inside(layout, edges = { left: 7, right: 7, top: 6 }) {
  for (const [i, page] of layout.pages.entries()) {
    for (const o of page.ops) {
      if (o.op === 'text') {
        const w = measure(o.font, o.size, o.text) + (o.sp || 0) * Math.max(0, [...o.text].length - 1);
        assert.ok(o.x >= edges.left * MM - 0.5 && o.x + w <= PAGE_W - edges.right * MM + 0.5, `page ${i + 1}: "${o.text}" goes past the side edge`);
        assert.ok(o.y <= PAGE_H - 5 * MM && o.y >= edges.top * MM, `page ${i + 1}: "${o.text}" is off the page`);
      }
    }
  }
}

test('every sample lays out inside the printer-safe edges, in every version', () => {
  for (const t of TYPES) {
    for (const version of ['student+key', 'student', 'key', 'teacher']) {
      const l = lay(sample(t.id), { version });
      assert.ok(l.pages.length >= (t.reference && version === 'key' ? 0 : 1), t.id);
      inside(l);
    }
    inside(lay(sample(t.id), { edges: 'classic' }), { left: 15, right: 15, top: 12 });
  }
});

test('the answer key starts on its own page and the footer says where', () => {
  const l = lay(sample('demo'));
  assert.equal(l.studentPages, 2);
  assert.equal(l.keyStart, 2);
  assert.equal(l.pages.length, 3);
  const footer = l.pages[0].ops.filter(o => o.op === 'text' && /Page 1 of 3/.test(o.text));
  assert.match(footer[0].text, /Answers on page 3/);
  const keyText = l.pages[2].ops.filter(o => o.op === 'text').map(o => o.text).join(' ');
  for (const a of ['freezing', 'drizzle', 'has been raining', 'reality show', 'snowed']) assert.ok(keyText.includes(a.replace(/ /g, '\u00a0')) || keyText.includes(a), a);
});

test('an exercise is not split when it fits on one page', () => {
  const l = lay(sample('demo'), { version: 'student' });
  const firstPage = l.pages[0].ops.filter(o => o.op === 'text').map(o => o.text);
  const second = l.pages[1].ops.filter(o => o.op === 'text').map(o => o.text);
  assert.ok(second.includes('Put'), 'the anagram instruction starts page 2');
  assert.ok(!firstPage.some(t => /^hatc|^teh$/.test(t)));
});

test('teacher copy writes the answers; student copy only the example', () => {
  const hand = v => lay(sample('gapbox'), { version: v }).pages[0].ops.filter(o => o.op === 'text' && (o.font === 'hand' || o.font === 'italic') && o.color !== '#666666').map(o => o.text);
  assert.deepEqual(hand('student'), ['humid']);
  assert.deepEqual(hand('teacher'), ['humid', 'freezing', 'drizzle', 'drought', 'gale', 'mild']);
});

test('the same seed gives the same sheet; another seed shuffles again', () => {
  const words = s => lay(sample('anagram'), { seed: s, version: 'student' }).pages[0].ops.filter(o => o.font === 'bold' && o.color === '#1f2a44').map(o => o.text).join(',');
  assert.equal(words(1), words(1));
  assert.notEqual(words(1), words(2));
  const j = jumble('chat show', random(3));
  assert.notEqual(j, 'chat show');
  assert.equal([...j.replace(' ', '')].sort().join(''), [...'chatshow'].sort().join(''));
});

test('black and white uses no colour', () => {
  const l = lay(sample('demo'), { colour: 'bw' });
  for (const p of l.pages) for (const o of p.ops) for (const c of [o.color, o.fill, o.stroke].filter(Boolean)) {
    const n = parseInt(c.slice(1), 16);
    assert.ok(((n >> 16) & 255) === ((n >> 8) & 255) && ((n >> 8) & 255) === (n & 255), `${c} is not grey`);
  }
});

test('Vietnamese letters in an answer fall back from the handwriting font', () => {
  const ops = lay(sample('order'), { version: 'teacher' }).pages[0].ops;
  const hn = ops.find(o => o.op === 'text' && /Hà Nội/.test(o.text));
  assert.equal(hn.font, 'italic');
});

test('the PDF: A4, every page, fonts embedded as subsets, text readable', async () => {
  const { pdf, layout } = await makePdf(sample('demo'));
  mkdirSync(new URL('./output/', import.meta.url), { recursive: true });
  const path = new URL('./output/demo.pdf', import.meta.url);
  writeFileSync(path, pdf);
  let info, text, fonts;
  try {
    info = execFileSync('pdfinfo', [path.pathname]).toString();
    text = execFileSync('pdftotext', ['-layout', path.pathname, '-']).toString();
    fonts = execFileSync('pdffonts', [path.pathname]).toString();
  } catch {
    return;   // poppler not installed: skip the PDF checks
  }
  assert.match(info, new RegExp(`Pages:\\s+${layout.pages.length}`));
  assert.match(info, /595\.\d+ x 841\.\d+ pts \(A4\)/);
  assert.match(text, /Complete the sentences with a word from the box/);
  assert.match(text, /Answer key|ANSWER KEY/);
  assert.match(fonts, /SourceSans3-Regular/);
  assert.match(fonts, /Caveat/);
  // Embedded (pdf-lib does not mark its subsets with "ABCDEF+", so check the size instead:
  // the five full fonts are 2 MB).
  for (const line of fonts.split('\n').slice(2).filter(Boolean)) assert.match(line, /Identity-H\s+yes/, `not embedded: ${line}`);
  assert.ok(pdf.length < 300_000, `the PDF is ${pdf.length} bytes: the fonts are not subset`);
});

test('typographic apostrophes and quotes', async () => {
  const { pretty } = await import('../js/layout.js');
  assert.equal(pretty("it's"), 'it\u2019s');
  assert.equal(pretty("'s been raining"), '\u2019s been raining');
  assert.equal(pretty("'Quick!' she said"), '\u2018Quick!\u2019 she said');
  assert.equal(pretty('"Yes"'), '\u201cYes\u201d');
});
