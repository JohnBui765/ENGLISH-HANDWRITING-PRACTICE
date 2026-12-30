// Reads a worksheet file (docs/FORMAT.md) and checks it. No browser APIs, so Node can test it.
//
//   # Weather and the present perfect | B1 | Unit 6      the title, once
//   @ gapbox | Complete the sentences with a word …      an exercise: type | instruction
//   words: humid, freezing, drizzle                       the word box
//   text:                                                 a passage (until the next tag or item)
//   example: It was so [humid] that …                     item 0, printed filled in
//   1. Take a coat. It's [freezing] outside.              the items
//   extra: Wear sunglasses on the beach.                  a distractor (match)
//   note: …                                               a line for the answer key only
//   marks: 2                                              marks per item (default 1)
//   lines: 2                                              answer lines per item (answer, questions)
//   # total: 11                                           items in the file
//   # continue from exercise 4                            the AI's answer is not finished
//
// readWorksheet(text) -> {
//   title, level, subtitle, exercises: [{ type, instruction, line, words, text, example, items,
//   extra, notes, marks, lines, problems }], problems: [{ line, level, message, exercise }],
//   total, itemCount, continueFrom, refused }
// refused = a message when the text can't be a worksheet (then nothing is printed).

import { normaliseTypeName, parseItem, typeById } from './types.js';
import { gridLetters, mysteryGrid } from './crossword.js';

const TAG = /^(words|text|example|extra|note|marks|lines|level|mystery|stem)\s*:\s*(.*)$/i;
const ITEM = /^\s*(?:\(?\d{1,3}[.)]|\d{1,3}\s*[-–])\s+(.*)$/;

export const FORMAT_EXAMPLE_MARK = 'FORMAT EXAMPLE (made-up, not the answer)';

// The lines to read: when the text has code fences and the fences hold an exercise, only the
// lines inside them (an AI may write words before or after its block).
function linesToRead(text) {
  const all = String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map((t, i) => ({ text: t, number: i + 1 }));
  const fence = /^\s*(```|~~~)\s*[\w-]*\s*$/;
  if (!all.some(l => fence.test(l.text))) return all;
  const inside = [];
  let open = false;
  for (const l of all) {
    if (fence.test(l.text)) { open = !open; continue; }
    if (open) inside.push(l);
  }
  return inside.some(l => /^\s*@/.test(l.text)) ? inside : all;
}

function tidy(line) {
  return line
    .replace(/｜/g, '|')
    .replace(/\t/g, ' ')
    .replace(/[\u200b\ufeff]/g, '')
    .replace(/\s+$/, '');
}

export function readWorksheet(source) {
  const result = { title: '', level: '', subtitle: '', exercises: [], problems: [], total: null, itemCount: 0, continueFrom: null, refused: '' };
  const text = String(source ?? '');
  if (text.includes(FORMAT_EXAMPLE_MARK)) {
    result.refused = 'This is the prompt itself. Paste it into the AI chat, then paste the AI\'s answer here.';
    return result;
  }
  const lines = linesToRead(text);
  let exercise = null;
  let inText = false;
  let skipping = false;   // inside an answer key the AI wrote on its own
  const problem = (number, level, message) => result.problems.push({ line: number, level, message, exercise: exercise ? result.exercises.length : 0 });

  for (const { text: raw, number } of lines) {
    const line = tidy(raw);
    const trimmed = line.trim();
    if (!trimmed) {
      if (inText && exercise) exercise.text += '\n';
      continue;
    }
    let m;
    if (/^(\*\*)?(answers?|answer key|key)(\*\*)?\s*:?$/i.test(trimmed)) {
      skipping = true;
      problem(number, 'orange', 'The AI wrote its own answer key: left out (the app makes the key from the [answers])');
      continue;
    }
    if (skipping && !/^[@#]/.test(trimmed)) continue;
    skipping = false;
    // # lines: title, total, continue
    if ((m = trimmed.match(/^#\s*total\s*:?\s*(\d+)/i))) { result.total = Number(m[1]); inText = false; continue; }
    if ((m = trimmed.match(/^#\s*continue(?:\s+from\s+exercise\s*(\d+))?/i))) { result.continueFrom = m[1] ? Number(m[1]) : (result.exercises.length + 1); inText = false; continue; }
    if (/^#(?!#)/.test(trimmed)) {
      const parts = trimmed.replace(/^#+\s*/, '').split('|').map(p => p.trim());
      if (!result.title) {
        result.title = parts[0] || '';
        result.level = parts[1] || '';
        result.subtitle = parts.slice(2).join(' · ');
      }
      inText = false;
      continue;
    }
    if (/^##/.test(trimmed)) { problem(number, 'orange', 'A ## line is not part of the format: left out'); continue; }
    // @ type | instruction
    if ((m = trimmed.match(/^@\s*([^|]+?)\s*(?:\|\s*(.*))?$/))) {
      inText = false;
      const id = normaliseTypeName(m[1]);
      if (!id) {
        exercise = null;
        result.exercises.push({ unknown: m[1].trim(), line: number, items: [], problems: [] });
        problem(number, 'red', `The exercise type "${m[1].trim()}" is not one this app knows: that exercise is left out`);
        exercise = null;
        continue;
      }
      const type = typeById(id);
      exercise = { type: id, instruction: (m[2] || '').trim() || type.instruction, line: number, words: null, text: '', example: null,
        items: [], extra: [], notes: [], marks: 1, lines: null, mystery: '', stem: '', problems: [] };
      if (!(m[2] || '').trim()) problem(number, 'orange', 'No instruction after " | ": the usual one is printed');
      result.exercises.push(exercise);
      continue;
    }
    if (!exercise) {
      if (TAG.test(trimmed) && /^level/i.test(trimmed)) { result.level = trimmed.replace(TAG, '$2').trim(); continue; }
      if (result.exercises.length && result.exercises[result.exercises.length - 1].unknown) continue;   // lines of a left-out exercise
      problem(number, 'orange', 'This line is not inside an exercise (no @ line above it): left out');
      continue;
    }
    if ((m = trimmed.match(TAG))) {
      const tag = m[1].toLowerCase();
      const value = m[2].trim();
      inText = false;
      if (tag === 'words') exercise.words = value.split(/\s*[,;·•]\s*|\s{3,}/).map(w => w.trim()).filter(Boolean);
      else if (tag === 'text') { exercise.text = value; inText = true; }
      else if (tag === 'example') addItem(exercise, value, number, true, problem);
      else if (tag === 'extra') exercise.extra.push(...value.split(/\s*\|\s*/).filter(Boolean));
      else if (tag === 'note') exercise.notes.push(value);
      else if (tag === 'marks') {
        const n = Number(value.match(/\d+(\.\d+)?/)?.[0]);
        if (n > 0) exercise.marks = n; else problem(number, 'orange', 'marks: needs a number');
      } else if (tag === 'lines') {
        const n = Number(value.match(/\d+/)?.[0]);
        if (n >= 0 && n <= 6) exercise.lines = n; else problem(number, 'orange', 'lines: needs a number from 0 to 6');
      } else if (tag === 'level') result.level = value;
      else if (tag === 'mystery') exercise.mystery = value;
      else if (tag === 'stem') exercise.stem = value;
      continue;
    }
    if ((m = trimmed.match(ITEM))) {
      inText = false;
      addItem(exercise, m[1], number, false, problem);
      continue;
    }
    if (inText) {
      exercise.text += (exercise.text && !exercise.text.endsWith('\n') ? ' ' : '') + trimmed;
      continue;
    }
    if (/^\w+\s*:/.test(trimmed) && !/^(https?):/i.test(trimmed) && trimmed.indexOf(':') < 14 && !/[\[{|]/.test(trimmed.split(':')[0])) {
      problem(number, 'orange', `"${trimmed.split(':')[0]}:" is not a tag this app knows: left out`);
      continue;
    }
    // A line without a number inside an exercise: read as an item.
    addItem(exercise, trimmed, number, false, problem);
  }

  for (const [index, ex] of result.exercises.entries()) {
    if (ex.unknown) continue;
    ex.text = ex.text.replace(/\n{2,}/g, '\n').trim();
    checkExercise(ex, index + 1, result.problems);
  }
  result.itemCount = result.exercises.reduce((n, ex) => n + (ex.items ? ex.items.length : 0), 0);
  const known = result.exercises.filter(ex => !ex.unknown);
  if (!result.exercises.length) {
    result.refused = 'This text has no exercise in it (no line starting with @). Paste the AI\'s whole answer.';
  } else if (!known.length) {
    result.refused = 'None of the exercise types in this text is one the app knows.';
  }
  if (!result.refused && result.total !== null && result.total !== countAllItems(result)) {
    result.problems.push({ line: 0, level: 'orange', message: `The file says "# total: ${result.total}" but has ${countAllItems(result)} items: some may be missing`, exercise: 0 });
  }
  if (!result.refused && result.continueFrom !== null) {
    result.problems.push({ line: 0, level: 'orange', message: `The AI's answer is not finished ("continue from exercise ${result.continueFrom}"): type "continue" in the AI chat, paste the next part under this one and read again`, exercise: 0 });
  }
  if (!result.title) result.title = 'Worksheet';
  result.problems.sort((a, b) => (a.line || 0) - (b.line || 0));
  return result;
}

function countAllItems(result) {
  return result.exercises.reduce((n, ex) => n + (ex.items ? ex.items.length + ex.dropped : 0), 0);
}

function addItem(exercise, text, number, isExample, problem) {
  const item = parseItem(exercise.type, text);
  item.line = number;
  item.source = text;
  for (const p of item.problems) problem(number, p.level, p.message + (p.level === 'red' ? (isExample ? ': the example is left out' : ': this item is left out') : ''));
  if (item.problems.some(p => p.level === 'red')) {
    exercise.dropped = (exercise.dropped || 0) + (isExample ? 0 : 1);
    return;
  }
  if (isExample) {
    if (exercise.example) problem(number, 'orange', 'A second example: read as an item');
    else { exercise.example = item; return; }
  }
  exercise.items.push(item);
}

function checkExercise(ex, n, problems) {
  ex.dropped = ex.dropped || 0;
  const add = (level, message) => problems.push({ line: ex.line, level, message: `Exercise ${n}: ${message}`, exercise: n });
  if (!ex.items.length) add('red', 'no item could be read, so it is left out');
  if (ex.type === 'gapbox' && ex.items.length) {
    const answers = ex.items.concat(ex.example ? [ex.example] : []).flatMap(it => it.tokens.filter(t => t.t === 'gap').map(g => g.answers));
    if (!ex.words || !ex.words.length) {
      add('orange', 'no "words:" line: the box is made from the answers');
    } else {
      const box = ex.words.map(w => w.toLowerCase());
      const missing = answers.filter(list => !list.some(a => box.includes(a.toLowerCase()))).map(list => list[0]);
      if (missing.length) add('orange', `answers not in the word box: ${missing.join(', ')}`);
    }
  }
  if (ex.type === 'crossword' && ex.items.length) {
    const words = (ex.example ? [{ index: 0, word: ex.example.word }] : []).concat(ex.items.map((it, i) => ({ index: i + 1, word: it.word })));
    if (ex.mystery) {
      const letters = gridLetters(ex.mystery);
      if (letters.length !== words.length) add('orange', `the mystery word ${letters} has ${letters.length} letters but there are ${words.length} answers: printed as an across-and-down crossword`);
      else if (!mysteryGrid(words, letters)) add('orange', `the answers can't each give one letter of ${letters}: printed as an across-and-down crossword`);
    }
    if (ex.items.length < 3) add('orange', 'a crossword needs three answers or more');
  }
  if (ex.type === 'truefalse' && !ex.text) add('orange', 'no "text:" passage: the sentences are printed on their own');
  if (ex.type === 'match' && ex.items.length < 2) add('red', 'needs two pairs or more');
  if (!ex.example && ['gapbox', 'verbs', 'wordform', 'letter', 'choose', 'anagram', 'order', 'questions'].includes(ex.type)) {
    add('orange', 'no "example:" line: printed without an example');
  }
  // The same item twice
  const seen = new Set();
  for (const item of ex.items) {
    const k = item.source.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(k)) problems.push({ line: item.line, level: 'orange', message: `Exercise ${n}: this item is there twice`, exercise: n });
    seen.add(k);
  }
}

// Marks of an exercise and of the sheet.
export function exerciseMarks(ex) {
  return ex.items.length * (ex.marks || 1);
}
export function totalMarks(sheet) {
  return sheet.exercises.filter(ex => !ex.unknown && ex.items.length).reduce((n, ex) => n + exerciseMarks(ex), 0);
}

// The exercises that print (known type, at least one item).
export function printedExercises(sheet) {
  return sheet.exercises.filter(ex => !ex.unknown && ex.items.length);
}
