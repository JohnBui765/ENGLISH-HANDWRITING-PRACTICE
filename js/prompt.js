// Builds the prompt for the AI from prompts/common.txt and prompts/types/<id>.txt.
// Each type's part is written once, however many exercises use it. No browser APIs.
//
//   buildPrompt(texts, request) -> the prompt
//   texts = { common, types: { gapbox: '…', … } }
//   request = { title, level, topic, source: 'nothing' | 'pages' | 'text', sourceText,
//               variety: 'British' | 'American', picked: [{ type, count, settings }] }
//   fixPrompt(fileText, problems) -> a prompt that asks the AI to correct its file

import { typeById } from './types.js';
import { FORMAT_EXAMPLE_MARK } from './format.js';

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five'];

export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'IELTS 5.0–6.0', 'IELTS 6.5–7.5'];

export function settingValue(type, settings, key) {
  const s = type.settings.find(x => x.key === key);
  const v = settings && settings[key] !== undefined ? settings[key] : s ? s.value : '';
  return String(v ?? '');
}

// The instruction the prompt suggests, from the type's settings.
export function suggestedInstruction(typeId, count, settings = {}) {
  const type = typeById(typeId);
  const get = key => settingValue(type, settings, key);
  if (typeId === 'gapbox') {
    const extra = Number(get('extra'));
    return 'Complete the sentences with a word from the box.' + (extra === 1 ? ' There is one extra word.' : extra > 1 ? ` There are ${NUMBER_WORDS[extra] || extra} extra words.` : '');
  }
  if (typeId === 'match') {
    const extra = Number(get('extra'));
    const last = 'abcdefghijklmnop'[Math.max(0, count + extra - 1)];
    return `Match 1–${count} with a–${last}.` + (extra === 1 ? ' There is one extra answer.' : extra > 1 ? ` There are ${NUMBER_WORDS[extra] || extra} extra answers.` : '');
  }
  if (typeId === 'truefalse' && get('notgiven').includes('NG')) return 'Read the text. Are the sentences true (T), false (F) or not given (NG)?';
  if (typeId === 'mcq' && get('options') === '4') return 'Choose the correct answer, A, B, C or D.';
  if (typeId === 'crossword' && !get('style').includes('mystery')) return 'Read the clues and complete the crossword.';
  if (typeId === 'crossword') return 'Read the clues and complete the crossword. What is the mystery word?';
  if (typeId === 'cloze' && get('box').includes('box') && !get('box').startsWith('no')) return 'Complete the text with words from the box.';
  if (typeId === 'correct' && get('right') === '0') return 'Each sentence has a mistake. Correct it.';
  return type.instruction;
}

function fill(text, values) {
  return text.replace(/\{([A-Z_]+)\}/g, (all, key) => (key in values ? values[key] : all));
}

// The words of a target list: one per line, or separated by commas or semicolons.
export function targetWords(text) {
  return String(text || '').split(/\n|[,;]\s*/).map(w => w.trim()).filter(Boolean);
}

function targetLine(words, shared) {
  if (words.length) return `Target for this exercise: ${words.join(', ')}.`;
  if (shared) return 'Target: the target language above.';
  return 'Target: words or structures of the topic that suit the level.';
}

export function typeValues(typeId, count, settings = {}, words = [], shared = '') {
  const type = typeById(typeId);
  const get = key => settingValue(type, settings, key);
  const ng = get('notgiven').includes('NG');
  const mystery = get('style').includes('mystery');
  return {
    TARGET_LINE: targetLine(words, shared),
    STYLE: mystery ? 'with a mystery word' : 'an across-and-down crossword',
    MYSTERY_RULE: mystery
      ? `This crossword has a mystery word of exactly ${count + 1} letters (one for each answer: the ${count} clues and the example), linked to the topic, for example a word of the target language that is not an answer. Every letter of the mystery word must appear in a different answer; you don't need to order them: the app puts each answer in its row. The instruction says what the mystery word is (What is the mystery type of film?).`
      : 'The app crosses the answers with each other, so choose answers that share some letters.',
    MYSTERY_LINES: mystery ? '"mystery: " and the mystery word; ' : '',
    MYSTERY_EXAMPLE: mystery ? '    mystery: DRAMA\n    stem: This type of film …\n' : '    stem: This type of film …\n',
    COUNT: String(count),
    INSTRUCTION: suggestedInstruction(typeId, count, settings),
    EXTRA: get('extra') || '0',
    TENSES: get('tenses').trim() || 'those of the topic or grammar point above',
    OPTIONS: get('options') || '3',
    NOTGIVEN: ng ? 'T, F or NG' : 'T or F',
    NG_RULE: ng ? ', or " | NG" when the text does not say' : '',
    KIND: get('kind') || 'words and definitions',
    LENGTH: get('length') || 'one word or a short phrase',
    RIGHT: get('right') || '1',
    WORDS: `${count * 11} to ${count * 15}`,
    BOX: get('box').startsWith('no') || !get('box') ? 'no word box' : 'with a word box',
    BOX_RULE: get('box').startsWith('no') || !get('box') ? '' : ' Every answer is also in the "words: " line (one extra word too).',
    BOX_LINE: get('box').startsWith('no') || !get('box') ? '' : '"words: " and the answers, comma-separated, plus one extra word; ',
    ASK_RULE: get('ask') === 'no' ? 'No "@ ask" block.'
      : '- "@ ask | Ask yourself, in this order" and two or three numbered lines: a yes/no question a student asks, in order | the form to use when the answer is yes | a short example. Put it after the rules.',
    DRAWING_RULE: get('drawings') === 'no drawings' ? 'No drawings.'
      : 'Drawings: give each @ rule (and each box of a @ contrast, if it helps) ONE simple picture that shows the idea: a timeline, people talking, the objects of the examples. Write "drawing:" on its own line, then the SVG on the lines after it, from <svg viewBox="0 0 600 H"> (H from 100 to 240; in a box use viewBox="0 0 300 H") to </svg>, then an optional "caption: Fig. 1 — …" line. Draw it like a technical drawing, for black-and-white printing: black lines (stroke="#000" stroke-width="2"), fill="none" or fill="#fff" (a pale grey #ddd at most), no colours. Use only line, polyline, polygon, rect, circle, ellipse, path and text: short labels with font-size 13 to 18, CAPITALS with letter-spacing="2" for labels like NOW. No images, no style, no script, no transform but translate. Keep 20 units free at every edge, and keep the text inside the picture. Stick figures, speech bubbles, arrows and timelines are enough.',
  };
}

export function buildPrompt(texts, request) {
  const picked = (request.picked || []).filter(p => typeById(p.type));
  const shared = (request.target || '').trim();
  const list = picked.map((p, i) => `  ${i + 1}. ${p.type}: ${typeById(p.type).name}, ${p.count} ${typeById(p.type).unit || (p.type === 'cloze' ? 'gaps' : 'items')}`).join('\n');
  // One part per exercise: two exercises of the same type each get their own count and words.
  const parts = picked.map((p, i) => `Exercise ${i + 1}, ${fill(texts.types[p.type], typeValues(p.type, p.count, p.settings, targetWords(p.words), shared))}`);
  const source = request.source === 'pages'
    ? 'I will attach pages (a textbook text, my notes or a word list). Use their topic, words and grammar, but write new sentences.'
    : request.source === 'text'
      ? 'Use the words and ideas of my text at the end of this prompt (after the line MY TEXT), but write new sentences.'
      : 'Write everything yourself, on the topic or grammar point above.';
  const hasReference = picked.some(p => typeById(p.type).reference);
  let prompt = fill(texts.common, {
    SUBTITLE_LINE: hasReference ? '\n- Line 2:  subtitle: <one short line under the title that says what the grammar page explains>' : '',
    TITLE: (request.title || '').trim() || 'a short, clear title of your own',
    LEVEL: request.level || 'B1',
    TOPIC: (request.topic || '').trim() || (shared ? 'the topic of the target language below' : 'one everyday topic of your choice'),
    TARGET: shared || (picked.some(p => (p.words || '').trim()) ? '(none for the whole sheet: each exercise below gives its own)' : '(none given: choose words and structures of the topic that suit the level)'),
    SOURCE: source,
    LIST: list || '  (none chosen)',
    VARIETY: request.variety === 'American' ? 'American' : 'British',
    TYPES: parts.join('\n\n'),
    EXAMPLE_MARK: FORMAT_EXAMPLE_MARK,
  });
  if (request.source === 'text' && (request.sourceText || '').trim()) prompt += `\n\nMY TEXT\n${request.sourceText.trim()}\n`;
  return prompt;
}

export function fixPrompt(fileText, problems) {
  const lines = problems.map(p => `- ${p.line ? `line ${p.line}: ` : ''}${p.message}`).join('\n');
  return 'The app "English Worksheets" found these problems in your worksheet file. Line numbers count every line of the file below, from 1.\n\n' +
    `${lines}\n\nCorrect them and send the whole file again, in the same format, inside one code block, with nothing before or after it. Change nothing else.\n\n` +
    `THE FILE\n${String(fileText).replace(/\s+$/, "")}\n`;
}
