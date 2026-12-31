import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { readWorksheet, totalMarks, FORMAT_EXAMPLE_MARK } from '../js/format.js';
import { parseInline, splitColumns } from '../js/markup.js';
import { TYPES } from '../js/types.js';

const sample = name => readFileSync(new URL(`../samples/${name}.txt`, import.meta.url), 'utf8');

test('every type has a sample that reads with no problem', () => {
  for (const t of TYPES) {
    const r = readWorksheet(sample(t.id));
    assert.equal(r.refused, '', t.id);
    assert.deepEqual(r.problems, [], t.id);
    if (t.reference) {
      assert.ok(r.exercises.length >= 3 && r.exercises.every(e => e.ref), t.id);
      continue;
    }
    assert.equal(r.exercises.length, 1, t.id);
    assert.equal(r.exercises[0].type, t.id);
    assert.ok(r.exercises[0].items.length >= 4, t.id);
  }
  assert.equal(readdirSync(new URL('../samples/', import.meta.url)).filter(n => n.endsWith('.txt')).length, TYPES.length + 1);
});

test('the demo worksheet: five exercises, total matches', () => {
  const r = readWorksheet(sample('demo'));
  assert.deepEqual(r.exercises.map(e => e.type), ['gapbox', 'verbs', 'match', 'anagram', 'choose']);
  assert.equal(r.total, 28);
  assert.deepEqual(r.problems, []);
  assert.equal(totalMarks(r), 28);
  assert.equal(r.title, 'Weather and the present perfect');
  assert.equal(r.level, 'B1');
});

test('mark-up: gaps, several answers, choices, bold, italic, blanks', () => {
  const { tokens, problems } = parseInline('She [has gone / \'s gone] **home** _now_ and {is* | are} ___ here.');
  assert.deepEqual(problems, []);
  const gap = tokens.find(t => t.t === 'gap');
  assert.deepEqual(gap.answers, ['has gone', "'s gone"]);
  assert.ok(tokens.some(t => t.t === 'text' && t.style === 'bold' && t.text === 'home'));
  assert.ok(tokens.some(t => t.t === 'text' && t.style === 'italic' && t.text === 'now'));
  assert.deepEqual(tokens.find(t => t.t === 'choice').options, [{ text: 'is', right: true }, { text: 'are', right: false }]);
  assert.ok(tokens.some(t => t.t === 'blank'));
  assert.deepEqual(splitColumns('a [x | y] b | c {d | e} | f'), ['a [x | y] b', 'c {d | e}', 'f']);
  assert.match(parseInline('a [b').problems[0], /no \]/);
});

test('a fenced reply with text around it, numbering forms, full-width pipes', () => {
  const r = readWorksheet('Sure! Here is your file:\n```text\n# Test ｜ A2 ｜ Food\n@ mcq ｜ Choose.\n1) I ___ rice. | eat* | eats | eating\n2 - She ___ tea. | like | likes* | liking\n```\nHope it helps!');
  assert.equal(r.title, 'Test');
  assert.equal(r.exercises[0].items.length, 2);
  assert.deepEqual(r.exercises[0].items.map(i => i.key[0]), ['A', 'B']);
});

test('red lines are left out, orange lines still print', () => {
  const r = readWorksheet('# T | B1\n@ gapbox | Fill.\nwords: cat, dog\n1. A [cat] sat.\n2. No gap here.\n3. A [bird] sang. ?\n@ choose | Circle.\n1. I {am | is} here.\n2. He {is* | are} here.\n@ wordsearch | Do it.\n1. x\n# total: 9');
  const [gap, choose, unknown] = r.exercises;
  assert.equal(gap.items.length, 2);
  assert.equal(choose.items.length, 1);
  assert.ok(unknown.unknown);
  const messages = r.problems.map(p => `${p.level} ${p.line} ${p.message}`).join('\n');
  assert.match(messages, /red 5 No \[gap\]/);
  assert.match(messages, /orange 6 The AI was not sure/);
  assert.match(messages, /answers not in the word box: bird/);
  assert.match(messages, /red 8 A choice \{…\} has no \*/);
  assert.match(messages, /wordsearch/);
  assert.match(messages, /# total: 9/);
});

test('refused: no exercise, the prompt pasted back, an unfinished answer is flagged', () => {
  assert.match(readWorksheet('hello there').refused, /no exercise/);
  assert.match(readWorksheet(`${FORMAT_EXAMPLE_MARK}\n@ gapbox | x`).refused, /prompt itself/);
  const r = readWorksheet('# T\n@ letter | Go.\n1. I am [happy].\n# continue from exercise 2');
  assert.equal(r.continueFrom, 2);
  assert.ok(r.problems.some(p => /not finished/.test(p.message)));
});

test('an answer key written by the AI is skipped, not read as items', () => {
  const r = readWorksheet('# T\n@ letter | Go.\n1. I am [happy].\n2. You are [sad].\nAnswer key:\n1. happy\n2. sad');
  assert.equal(r.exercises[0].items.length, 2);
  assert.ok(r.problems.some(p => /its own answer key/.test(p.message)));
});

test('type checks: order words, anagram letters, true/false answers, word formation root', () => {
  const r = readWorksheet('# T\n@ order | Order.\n1. you / are / how | How are you?\n2. you / are | How are you?\n@ anagram | Ana.\n1. tac | cat\n2. xyz | cat\n@ truefalse | TF.\n1. A sentence. | maybe\n2. Another. | not given\n@ wordform | WF.\n1. He is [kind].');
  const m = r.problems.map(p => `${p.level} ${p.line} ${p.message}`).join('\n');
  assert.match(m, /orange 4 The answer does not use exactly the words/);
  assert.match(m, /orange 7 The jumbled letters do not match/);
  assert.match(m, /red 9 No answer T, F or NG/);
  assert.equal(r.exercises[2].items[0].answer, 'NG');
  assert.match(m, /red 12 No word in capitals/);
});
