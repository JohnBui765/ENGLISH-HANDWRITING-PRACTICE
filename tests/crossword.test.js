import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mysteryGrid, classicGrid, numberGrid, gridLetters } from '../js/crossword.js';
import { readWorksheet } from '../js/format.js';
import { layoutWorksheet, random } from '../js/layout.js';
import { loadFonts } from '../tools/make-pdf.mjs';

const words = list => list.map((w, i) => ({ index: i, word: gridLetters(w) }));

test('letters only, upper case, accents and spaces dropped', () => {
  assert.equal(gridLetters('chat show'), 'CHATSHOW');
  assert.equal(gridLetters('sci-fi'), 'SCIFI');
  assert.equal(gridLetters('café'), 'CAFE');
});

test('mystery word: every row gives its letter, in one column, the example first', () => {
  const g = mysteryGrid(words(['comedy', 'thriller', 'action', 'romance', 'documentary']), 'DRAMA');
  assert.equal(g.mystery, 'DRAMA');
  assert.equal(g.rows[0].index, 0);
  g.rows.forEach((r, i) => assert.equal(r.word[g.column - r.offset], 'DRAMA'[i]));
  assert.equal(mysteryGrid(words(['comedy', 'thriller']), 'DRAMA'), null, 'wrong length');
  assert.equal(mysteryGrid(words(['comedy', 'thriller', 'action', 'horror', 'cartoon']), 'ROBOT'), null, 'no B anywhere');
});

test('classic grid: every word reads right, nothing touches side by side, numbers in order', () => {
  const list = words(['action', 'comedy', 'thriller', 'horror', 'documentary', 'cartoon', 'romance', 'western']);
  const g = classicGrid(list, random(4));
  assert.equal(g.left.length, 0);
  for (const p of g.placed) {
    let read = '';
    for (let i = 0; i < p.word.length; i++) read += g.cells.get(`${p.row + (p.across ? 0 : i)},${p.col + (p.across ? i : 0)}`);
    assert.equal(read, p.word);
    assert.ok(!g.cells.get(`${p.row - (p.across ? 0 : 1)},${p.col - (p.across ? 1 : 0)}`), `${p.word} has a letter before it`);
  }
  // Every run of letters of two or more, across or down, is one of the words.
  const all = new Set(g.placed.map(p => p.word));
  for (let r = 0; r < g.height; r++) {
    let run = '';
    for (let c = 0; c <= g.width; c++) {
      const l = g.cells.get(`${r},${c}`);
      if (l) run += l; else { if (run.length > 1) assert.ok(all.has(run), `stray word ${run}`); run = ''; }
    }
  }
  for (let c = 0; c < g.width; c++) {
    let run = '';
    for (let r = 0; r <= g.height; r++) {
      const l = g.cells.get(`${r},${c}`);
      if (l) run += l; else { if (run.length > 1) assert.ok(all.has(run), `stray word ${run}`); run = ''; }
    }
  }
  const numbered = numberGrid(g.placed);
  assert.equal(numbered.length, list.length);
  assert.ok(numbered.every(p => p.number >= 1));
});

test('the crossword sample prints with its grid, its mystery word and a key', () => {
  const { measure, covers } = loadFonts();
  const text = readFileSync(new URL('../samples/crossword.txt', import.meta.url), 'utf8');
  const teacher = layoutWorksheet(readWorksheet(text), { measure, covers, version: 'teacher' });
  const handLetters = teacher.pages[0].ops.filter(o => o.op === 'text' && o.font === 'hand').map(o => o.text).join('');
  for (const ch of 'COMEDYTHRILLERACTIONROMANCEDOCUMENTARY') assert.ok(handLetters.includes(ch));
  assert.ok(handLetters.includes('DRAMA'));
  const student = layoutWorksheet(readWorksheet(text), { measure, covers, version: 'student+key' });
  const cells = student.pages[0].ops.filter(o => o.op === 'rect' && o.w < 30 && o.h === o.w);
  assert.equal(cells.length, 'COMEDYTHRILLERACTIONROMANCEDOCUMENTARY'.length);
  const key = student.pages[student.keyStart].ops.filter(o => o.op === 'text').map(o => o.text).join(' ');
  assert.match(key, /Mystery word: DRAMA/);
  // Without its mystery word it becomes an across-and-down crossword with the same answers.
  const classic = layoutWorksheet(readWorksheet(text.replace(/^mystery:.*$/m, '')), { measure, covers, version: 'student+key' });
  const ckey = classic.pages[classic.keyStart].ops.filter(o => o.op === 'text').map(o => o.text).join(' ');
  assert.match(ckey, /Across:/);
  assert.match(ckey, /Down:/);
});

test('a mystery word that does not fit gives an orange note and still prints', () => {
  const r = readWorksheet('# T\n@ crossword | Do it.\nmystery: ROBOT\nexample: funny film | comedy\n1. scary film | horror\n2. exciting film | thriller\n3. fights | action\n4. drawn film | cartoon');
  assert.ok(r.problems.some(p => p.level === 'orange' && /can't each give one letter/.test(p.message)));
  assert.equal(r.exercises[0].items.length, 4);
});
