// Reads a worksheet file (docs/FORMAT.md) and checks it. No browser APIs, so Node can test it.
//
//   # Weather and the present perfect | B1 | Unit 6      the title, once
//   @ gapbox | Complete the sentences with a word …      an exercise: type | instruction
//   words: humid, freezing, drizzle                       the word box
//   text:                                                 a passage (until the next tag or item)
//   example: It was so [humid] that …                     item 0, printed filled in (example: none = no example)
//   1. Take a coat. It's [freezing] outside.              the items
//   extra: Wear sunglasses on the beach.                  a distractor (match)
//   note: …                                               a line for the answer key only
//   marks: 2                                              marks per item (default 1)
//   lines: 2                                              answer lines per item (answer, questions)
//   # total: 11                                           items in the file
//   # continue from exercise 4                            the AI's answer is not finished
//   subtitle: / label: / handout:                         the page header (before the first @)
//   @ rule | We use ==just== …   (and contrast, ask, watch, tip): the grammar reference page;
//     lines "- example", "box: title | text", "note:", "caption:" and an <svg> drawing
//   columns: 1 | 2                                        items in one or two columns
//
// readWorksheet(text) -> {
//   title, level, subtitle (the topic), subline, label, handout,
//   exercises: [{ type, instruction, line, words, text, example, items, extra, notes, marks,
//   lines, columns, paragraphs (cloze), problems }  or a reference block { ref: true, type,
//   instruction, bullets, notes, drawings, boxes, rows }], problems: [{ line, level, message,
//   exercise }], total, itemCount, continueFrom, refused }
// refused = a message when the text can't be a worksheet (then nothing is printed).

import { normaliseTypeName, parseItem, typeById, REFERENCE_IDS } from './types.js';
import { gridLetters, mysteryGrid } from './crossword.js';
import { parseInline, splitColumns, gapsOf } from './markup.js';
import { readDrawing } from './drawing.js';
import { isFormOf, formScore } from './forms.js';

const TAG = /^(words|text|example|extra|note|marks|lines|level|mystery|stem|columns|subtitle|label|handout|box|caption|drawing)\s*:\s*(.*)$/i;
const SHEET_TAGS = ['level', 'subtitle', 'label', 'handout'];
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
  const result = { title: '', level: '', subtitle: '', subline: '', label: '', handout: '', exercises: [], problems: [], total: null, itemCount: 0, continueFrom: null, refused: '' };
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
  let drawing = null;   // an <svg> being read: { text, line, target }

  for (const { text: raw, number } of lines) {
    const line = tidy(raw);
    const trimmed = line.trim();
    if (drawing && drawing.waiting) {
      // "drawing:" on its own line: the <svg> must come next
      if (/^<svg[\s>]/i.test(trimmed)) { drawing.waiting = false; drawing.text = line; if (/<\/svg>/i.test(line)) { closeDrawing(drawing, problem); drawing = null; } continue; }
      if (trimmed) { problem(drawing.line, 'orange', '"drawing:" with no <svg> after it: left out'); drawing = null; }
      else continue;
    }
    if (drawing) {
      drawing.text += '\n' + line;
      if (/<\/svg>/i.test(line)) { closeDrawing(drawing, problem); drawing = null; }
      continue;
    }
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
      if (id && REFERENCE_IDS.includes(id)) {
        exercise = { ref: true, type: id, instruction: (m[2] || '').trim(), line: number, bullets: [], notes: [], drawings: [], boxes: [], rows: [], items: [], problems: [] };
        exercise.target = exercise;
        result.exercises.push(exercise);
        continue;
      }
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
      const tm = trimmed.match(TAG);
      if (tm && SHEET_TAGS.includes(tm[1].toLowerCase())) { sheetTag(result, tm[1].toLowerCase(), tm[2].trim()); continue; }
      if (result.exercises.length && result.exercises[result.exercises.length - 1].unknown) continue;   // lines of a left-out exercise
      problem(number, 'orange', 'This line is not inside an exercise (no @ line above it): left out');
      continue;
    }
    if (exercise.ref) {
      const started = refLine(exercise, trimmed, number, problem);
      if (started) drawing = started;
      continue;
    }
    if (/^<svg[\s>]/i.test(trimmed)) {
      problem(number, 'orange', 'A drawing goes on the grammar reference page (under @ rule or a box): left out');
      drawing = { text: line, line: number, target: null };
      if (/<\/svg>/i.test(line)) drawing = null;
      continue;
    }
    if ((m = trimmed.match(TAG))) {
      const tag = m[1].toLowerCase();
      const value = m[2].trim();
      inText = false;
      if (SHEET_TAGS.includes(tag) && tag !== 'level') { sheetTag(result, tag, value); continue; }
      if (['box', 'caption', 'drawing'].includes(tag)) { problem(number, 'orange', `"${tag}:" belongs to the grammar reference page (@ rule, @ contrast): left out`); continue; }
      if (tag === 'columns') {
        const n = Number(value.match(/\d/)?.[0]);
        if (n === 1 || n === 2) exercise.columns = n; else problem(number, 'orange', 'columns: needs 1 or 2');
        continue;
      }
      if (tag === 'words') exercise.words = value.split(/\s*[,;·•]\s*|\s{3,}/).map(w => w.trim()).filter(Boolean);
      else if (tag === 'text') { exercise.text = value; inText = true; }
      else if (tag === 'example' && /^(none|no example|-|—)$/i.test(value)) exercise.noExample = true;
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

  if (drawing) {
    problem(drawing.line, 'red', 'The drawing has no </svg> at its end: left out');
    drawing = null;
  }
  let exerciseNumber = 0;
  for (const ex of result.exercises) {
    if (ex.unknown) continue;
    if (ex.ref) { checkReference(ex, result.problems); continue; }
    exerciseNumber++;
    ex.text = ex.text.replace(/\n{2,}/g, '\n').trim();
    if (ex.type === 'cloze') readCloze(ex, exerciseNumber, result.problems);
    checkExercise(ex, exerciseNumber, result.problems);
  }
  result.itemCount = result.exercises.reduce((n, ex) => n + (ex.items && !ex.ref ? ex.items.length : 0), 0);
  const known = result.exercises.filter(ex => !ex.unknown && !(ex.ref && ex.leftOut));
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
  return result.exercises.reduce((n, ex) => n + (ex.items && !ex.ref ? ex.items.length + ex.dropped : 0), 0);
}

function sheetTag(result, tag, value) {
  if (tag === 'level') result.level = value;
  else if (tag === 'subtitle') result.subline = value;
  else if (tag === 'label') result.label = value;
  else if (tag === 'handout') result.handout = value.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
}

// ---------------------------------------------------------------- the grammar reference page
// One line of a reference block. Returns a drawing being read when the line opens an <svg>.
function refLine(block, trimmed, number, problem) {
  let m;
  const target = block.target || block;
  const svgAt = trimmed.search(/<svg[\s>]/i);
  if ((m = trimmed.match(TAG))) {
    const tag = m[1].toLowerCase();
    const value = m[2].trim();
    if (tag === 'box') {
      const parts = splitColumns(value);
      const box = { title: parts[0] || '', dashed: false, text: '', bullets: [], notes: [], drawings: [] };
      const rest = parts.slice(1);
      if (rest.length && /^dashed$/i.test(rest[0])) { box.dashed = true; rest.shift(); }
      box.text = rest.join(' | ');
      if (block.type !== 'contrast') problem(number, 'orange', '"box:" belongs under @ contrast: printed as a line');
      if (block.type !== 'contrast') { block.bullets.push([box.title, box.text].filter(Boolean).join(': ')); return null; }
      block.boxes.push(box);
      block.target = box;
      return null;
    }
    if (tag === 'note') { target.notes.push(value); return null; }
    if (tag === 'caption') {
      const last = target.drawings[target.drawings.length - 1];
      if (last) last.caption = value; else problem(number, 'orange', '"caption:" with no drawing above it: left out');
      return null;
    }
    if (tag === 'drawing') {
      if (svgAt >= 0) return startDrawing(trimmed.slice(svgAt), number, target, problem);
      return { text: '', line: number, target, waiting: true };
    }
    if (tag === 'text') { target.bullets.push(value); return null; }
    problem(number, 'orange', `"${tag}:" is not used on the grammar reference page: left out`);
    return null;
  }
  if (svgAt === 0) return startDrawing(trimmed, number, target, problem);
  if ((m = trimmed.match(/^[-•–]\s+(.*)$/))) { target.bullets.push(m[1]); return null; }
  const item = trimmed.match(ITEM);
  const text = item ? item[1] : trimmed;
  if (block.type === 'ask') {
    const cols = splitColumns(text.replace(/\s\?$/, ''));
    if (cols.length < 2 || !cols[1]) { problem(number, 'red', 'A row of "Ask yourself" needs: question | answer | example: this row is left out'); return null; }
    block.rows.push({ q: cols[0], a: cols[1], ex: cols.slice(2).join(' | '), line: number });
    return null;
  }
  if (block.type === 'watch') {
    const cols = splitColumns(text.replace(/\s\?$/, ''));
    if (cols.length < 2 || !cols[1]) { problem(number, 'red', 'A "Watch out" row needs: wrong | right: this row is left out'); return null; }
    block.rows.push({ wrong: cols[0], right: cols[1], line: number });
    return null;
  }
  // In a rule, a contrast box or a tip, any other line is an example line.
  if (block.type === 'contrast' && !block.target.title && block.target === block && !block.boxes.length) target.bullets.push(text);
  else if (block.type === 'contrast' && target !== block && !target.text && !item && !target.bullets.length) target.text = text;
  else target.bullets.push(text);
  return null;
}

function startDrawing(text, number, target, problem) {
  const d = { text, line: number, target };
  if (/<\/svg>/i.test(text)) { closeDrawing(d, problem); return null; }
  return d;
}

function closeDrawing(d, problem) {
  if (!d.target) return;
  const drawing = readDrawing(d.text);
  for (const p of drawing.problems) problem(d.line, p.level, p.message);
  if (drawing.problems.some(p => p.level === 'red')) return;
  d.target.drawings.push({ drawing, caption: '' });
}

function checkReference(block, problems) {
  const add = (level, message) => problems.push({ line: block.line, level, message: `${block.type}: ${message}`, exercise: 0 });
  delete block.target;
  for (const t of [block, ...block.boxes]) {
    for (const text of [...t.bullets, ...t.notes, t.text || '', t.title || '']) {
      for (const p of parseInline(text).problems) problems.push({ line: block.line, level: 'orange', message: `${block.type}: ${p}`, exercise: 0 });
      if (gapsOf(parseInline(text).tokens).length) problems.push({ line: block.line, level: 'orange', message: `${block.type}: [ ] makes a gap; on the reference page use ==word== for the words a rule is about`, exercise: 0 });
    }
  }
  if (['rule', 'contrast'].includes(block.type) && !block.instruction) add('orange', 'no rule after " | ": printed without one');
  if (block.type === 'contrast' && block.boxes.length < 2) add('orange', 'two boxes are expected ("box: title | text" twice)');
  const empty = block.type === 'ask' || block.type === 'watch' ? !block.rows.length
    : block.type === 'tip' ? !block.bullets.length && !block.notes.length
      : !block.instruction && !block.bullets.length && !block.drawings.length && !block.boxes.length;
  if (empty) { block.leftOut = true; add('red', 'nothing to print: left out'); }
}

// A cloze: the gaps of its text are its items.
function readCloze(ex, n, problems) {
  const add = (level, message) => problems.push({ line: ex.line, level, message: `Exercise ${n}: ${message}`, exercise: n });
  const paragraphs = [];
  for (const para of ex.text.split('\n').map(p => p.trim()).filter(Boolean)) {
    const parsed = parseInline(para);
    for (const p of parsed.problems) add('orange', p);
    paragraphs.push(parsed.tokens);
  }
  // Numbered lines under a cloze are more of its text.
  for (const item of ex.items) paragraphs.push(parseInline(item.source).tokens);
  ex.paragraphs = paragraphs;
  const gaps = paragraphs.flatMap(p => gapsOf(p));
  if (gaps.some(g => !g.answers.length)) add('red', 'a gap in the text has no answer inside [ ]');
  ex.items = gaps.filter(g => g.answers.length).map((g, i) => ({ tokens: [], key: [g.answers.join(' / ')], source: `gap ${i + 1}`, line: ex.line, problems: [] }));
  ex.dropped = 0;
  if (!ex.text && !paragraphs.length) add('red', 'no "text:" with [gaps]');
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
      // An answer may be a form of a box word (boost -> boosted) when the instruction allows it.
      const forms = /form|change/i.test(ex.instruction || '');
      const box = ex.words.map(w => w.toLowerCase());
      const inBox = a => box.includes(a.toLowerCase()) || ex.words.some(w => formScore(a, w) === 1 || (forms && isFormOf(a, w)));
      const missing = answers.filter(list => !list.some(inBox)).map(list => list[0]);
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
  if (!ex.example && !ex.noExample && ['gapbox', 'verbs', 'wordform', 'letter', 'choose', 'anagram', 'order', 'questions', 'tick', 'correct'].includes(ex.type)) {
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
  return sheet.exercises.filter(ex => !ex.unknown && !ex.ref && ex.items.length);
}
// Whether anything prints: an exercise or a block of the reference page.
export function hasPrintable(sheet) {
  return printedExercises(sheet).length > 0 || sheet.exercises.some(ex => ex.ref && !ex.leftOut);
}
