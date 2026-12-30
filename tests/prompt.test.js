import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPrompt, fixPrompt, suggestedInstruction } from '../js/prompt.js';
import { readWorksheet } from '../js/format.js';
import { TYPES } from '../js/types.js';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const texts = { common: read('prompts/common.txt'), types: Object.fromEntries(TYPES.map(t => [t.id, read(`prompts/types/${t.id}.txt`)])) };

test('a prompt with every type has no placeholder left and names every exercise', () => {
  const picked = TYPES.map(t => ({ type: t.id, count: t.count, settings: {} }));
  const p = buildPrompt(texts, { title: 'Weather', level: 'B1', topic: 'weather', source: 'nothing', picked });
  assert.doesNotMatch(p, /\{[A-Z_]+\}/);
  for (const t of TYPES) assert.ok(p.includes(`@ ${t.exampleTag || t.id} | `), t.id);
  assert.ok(p.includes('Level of the students: B1'));
  assert.ok(p.length < 24000, `prompt is ${p.length} characters`);
});

test('settings change the prompt and the suggested instruction', () => {
  assert.equal(suggestedInstruction('gapbox', 6, { extra: '2' }), 'Complete the sentences with a word from the box. There are two extra words.');
  assert.equal(suggestedInstruction('match', 5, { extra: '1' }), 'Match 1–5 with a–f. There is one extra answer.');
  assert.match(suggestedInstruction('truefalse', 6, { notgiven: 'T / F / NG' }), /not given/);
  const p = buildPrompt(texts, { level: 'A2', picked: [{ type: 'truefalse', count: 4, settings: { notgiven: 'T / F / NG' } }], source: 'text', sourceText: 'My text here.' });
  assert.match(p, /\| NG/);
  assert.match(p, /MY TEXT\nMy text here\./);
});

test('pasting the prompt back is refused', () => {
  const p = buildPrompt(texts, { picked: [{ type: 'mcq', count: 3 }] });
  assert.match(readWorksheet(p).refused, /prompt itself/);
});

test('the fix-it prompt lists the problems and the file', () => {
  const file = '# T\n@ gapbox | x\n1. No gap.';
  const f = fixPrompt(file, readWorksheet(file).problems);
  assert.match(f, /line 3: No \[gap\]/);
  assert.ok(f.includes(file));
});

test('each type prompt\'s own example reads as a file with no red line', () => {
  for (const t of TYPES) {
    const part = buildPrompt(texts, { picked: [{ type: t.id, count: 3 }] });
    const block = part.split('\n');
    const start = block.findIndex(l => l.trim().startsWith(`@ ${t.exampleTag || t.id} | `));
    const lines = [];
    for (let i = start; i < block.length && block[i].startsWith('    '); i++) lines.push(block[i].trim());
    const r = readWorksheet(`# Example | B1\n${lines.join('\n')}`);
    assert.equal(r.refused, '', t.id);
    assert.deepEqual(r.problems.filter(p => p.level === 'red'), [], t.id);
    assert.ok(t.reference ? r.exercises.every(e => e.ref) : r.exercises[0].items.length >= 1, t.id);
  }
});

test('target words: the shared list and an exercise\'s own words go into the prompt', () => {
  const p = buildPrompt(texts, { target: 'humid, freezing, drizzle', picked: [
    { type: 'gapbox', count: 2 }, { type: 'crossword', count: 4, words: 'comedy\nthriller\naction\nromance\ndocumentary', settings: { style: 'with a mystery word' } }] });
  assert.match(p, /THE TARGET LANGUAGE \(from my course material\)\nhumid, freezing, drizzle/);
  assert.match(p, /Exercise 1, gapbox[\s\S]*Target: the target language above\./);
  assert.match(p, /Exercise 2, crossword[\s\S]*Target for this exercise: comedy, thriller, action, romance, documentary\./);
  assert.match(p, /mystery word of exactly 5 letters/);
});
