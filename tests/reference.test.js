import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readDrawing, greyOf } from '../js/drawing.js';
import { readWorksheet, hasPrintable, printedExercises } from '../js/format.js';
import { layoutWorksheet, PALETTES } from '../js/layout.js';
import { loadFonts } from '../tools/make-pdf.mjs';

const sample = name => readFileSync(new URL(`../samples/${name}.txt`, import.meta.url), 'utf8');
const { measure, covers } = loadFonts();
const lay = (text, o = {}) => layoutWorksheet(readWorksheet(text), { measure, covers, ...o });

test('a drawing: shapes become paths, colours become greys, a transform moves them', () => {
  const d = readDrawing('<svg viewBox="0 0 200 100"><g transform="translate(10,20) scale(2)"><circle cx="5" cy="5" r="4" fill="none" stroke="blue"/></g><text x="100" y="90" font-size="14" text-anchor="middle">NOW</text></svg>');
  assert.deepEqual(d.problems, []);
  assert.equal(d.w, 200);
  assert.equal(d.shapes.length, 2);
  const [c, t] = d.shapes;
  assert.equal(c.kind, 'path');
  assert.equal(c.fill, null);
  assert.match(c.stroke, /^#([0-9a-f]{2})\1\1$/);   // a grey
  assert.deepEqual([c.s, c.tx, c.ty], [2, 10, 20]);
  assert.equal(t.text, 'NOW');
  assert.equal(t.anchor, 'middle');
  assert.equal(greyOf('#ffffff'), '#ffffff');
  assert.equal(greyOf('none'), null);
});

test('a drawing: scripts, images, links and styles are left out, never drawn', () => {
  const d = readDrawing('<svg viewBox="0 0 100 100"><script>alert(1)</script><image href="http://x/y.png"/><a href="http://x"><rect x="1" y="1" width="5" height="5"/></a><foreignObject><div>hi</div></foreignObject><style>*{}</style><line x1="0" y1="0" x2="50" y2="50" stroke="#000"/></svg>');
  assert.equal(d.shapes.length, 1);
  assert.equal(d.shapes[0].d, 'M 0 0 L 50 50');
  assert.ok(d.problems.some(p => p.level === 'orange' && /script/.test(p.message)));
  assert.ok(!JSON.stringify(d.shapes).includes('alert'));
});

test('a drawing with no size, no end or nothing to draw is red', () => {
  assert.equal(readDrawing('<svg><line x1="0" y1="0" x2="5" y2="5" stroke="#000"/></svg>').problems[0].level, 'red');
  assert.equal(readDrawing('<svg viewBox="0 0 10 10"><line/>').problems[0].level, 'red');
  assert.equal(readDrawing('<svg viewBox="0 0 10 10"><path d="M 0 0 L javascript"/></svg>').problems.at(-1).level, 'red');
});

test('the grammar sample: five blocks, a drawing, rows and boxes', () => {
  const r = readWorksheet(sample('grammar'));
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.exercises.map(e => e.type), ['rule', 'contrast', 'ask', 'tip', 'watch']);
  assert.equal(r.subline, 'Present perfect: **when** it happened, and **whether we expected it**');
  const [rule, contrast, ask, , watch] = r.exercises;
  assert.equal(rule.drawings.length, 1);
  assert.match(rule.drawings[0].caption, /^Fig\. 1/);
  assert.equal(rule.bullets.length, 2);
  assert.equal(contrast.boxes.length, 2);
  assert.equal(contrast.boxes[1].dashed, true);
  assert.equal(ask.rows.length, 3);
  assert.equal(watch.rows[1].right, 'I\'ve **just** eaten.');
  assert.equal(printedExercises(r).length, 0);
  assert.ok(hasPrintable(r));
  assert.equal(r.itemCount, 0);
});

test('a reference page comes first, the exercises start on their own page, the key has no rules', () => {
  const text = `${sample('grammar')}\n${sample('correct').split('\n').slice(1).join('\n')}`;
  const l = lay(text, { look: 'blueprint', handout: 'B' });
  assert.equal(l.studentPages, 2);
  assert.equal(l.keyStart, 2);
  const words = p => l.pages[p].ops.filter(o => o.op === 'text').map(o => o.text).join(' ');
  assert.match(words(0), /Fig\. 1|FIG\. 1/);
  assert.match(words(1), /^Exercises/);
  assert.match(words(1), /B1/);
  assert.doesNotMatch(words(2), /Watch|WATCH/);
});

test('the blueprint look uses only black, white and greys, and the Barlow fonts', () => {
  for (const name of ['demo', 'grammar', 'crossword', 'truefalse', 'match']) {
    for (const version of ['student+key', 'teacher']) {
      const l = lay(sample(name), { look: 'blueprint', version });
      for (const page of l.pages) for (const o of page.ops) {
        for (const c of [o.color, o.fill, o.stroke].filter(Boolean)) assert.match(c, /^#([0-9a-f]{2})\1\1$/i, `${name}: ${c}`);
        if (o.op === 'text') assert.match(o.font, /^bp/, `${name}: ${o.font}`);
      }
    }
  }
  for (const c of Object.values(PALETTES.blueprint)) assert.match(c, /^#([0-9a-f]{2})\1\1$/i);
});

test('new types: tick, correct and cloze read and print with their keys', () => {
  const tick = readWorksheet(sample('tick'));
  assert.equal(tick.exercises[0].items.length, 5);
  const l = layoutWorksheet(tick, { measure, covers });
  assert.ok(tick.exercises[0].items.every(it => /^[ab]$/.test(it.key[0])));
  assert.ok(new Set(tick.exercises[0].items.map(it => it.key[0])).size === 2, 'the right sentence is not always a)');
  assert.ok(l.pages.length >= 2);
  const correct = readWorksheet(sample('correct'));
  assert.deepEqual(correct.exercises[0].items.map(it => it.ok), [true, false, false, false, false]);
  assert.equal(correct.exercises[0].items[0].key[0], 'correct');
  const cloze = readWorksheet(sample('cloze'));
  assert.equal(cloze.exercises[0].items.length, 8);
  assert.deepEqual(cloze.exercises[0].items.map(it => it.key[0]).slice(0, 4), ['an', 'a', 'the', '—']);
  assert.equal(readWorksheet('# T\n@ tick | x\n1. A one. | Another one.').problems.some(p => p.level === 'red' && /this item is left out/.test(p.message)), true);
  assert.equal(readWorksheet('# T\n@ correct | x\n1. A sentence.').problems.some(p => p.level === 'red' && /this item is left out/.test(p.message)), true);
});

test('short items go in two columns in the blueprint look', () => {
  const text = "# T | B1\n@ gapbox | Complete.\nwords: a, an, the\nexample: I saw [a] cat.\n1. It's [an] egg.\n2. Close [the] door.\n3. I've got [a] pen.\n4. She's [an] actor.\n5. Look at [the] sky.";
  const one = lay(text, { look: 'classic', version: 'student' });
  const two = lay(text, { look: 'blueprint', version: 'student' });
  const numbersX = l => l.pages[0].ops.filter(o => o.op === 'text' && /^\d\.?$/.test(o.text)).map(o => Math.round(o.x));
  assert.equal(new Set(numbersX(one)).size <= 2, true);
  assert.ok(Math.max(...numbersX(two)) > 250, 'some numbers are in the right-hand column');
});
