// The exercise types: names, groups, settings, and how one item line is read
// and checked. The prompt part of each type is prompts/types/<id>.txt; its gallery sample is
// samples/<id>.txt. No browser APIs, so Node can test it.
//
// parseItem(type, line) reads one item ("1. …" or "example: …") into
//   { …type fields, key: [strings for the answer key], problems: [{ level, message }] }
// level 'red' = the item is left out of the sheet; 'orange' = printed, but check it.

import { parseInline, splitColumns, gapsOf, choicesOf, wordsOf } from './markup.js';
import { gridLetters } from './crossword.js';

export const GROUPS = [
  { id: 'gaps', name: 'Gaps' },
  { id: 'choice', name: 'Choice' },
  { id: 'matching', name: 'Matching' },
  { id: 'sentences', name: 'Sentences' },
  { id: 'puzzles', name: 'Word puzzles' },
  { id: 'reference', name: 'Grammar reference' },
];

// count = how many items the prompt asks for by default.
// settings: shown in the gallery's preview, used by the prompt ({KEY} in the prompt file).
export const TYPES = [
  { id: 'gapbox', name: 'Gap fill with a word box', group: 'gaps', count: 6,
    instruction: 'Complete the sentences with a word from the box.',
    settings: [{ key: 'extra', label: 'Extra words in the box', choices: ['0', '1', '2', '3'], value: '1' }] },
  { id: 'verbs', name: 'Verb in brackets', group: 'gaps', count: 8,
    instruction: 'Put the verb in brackets into the correct form.',
    settings: [{ key: 'tenses', label: 'Tenses or forms', text: true, value: '' }] },
  { id: 'wordform', name: 'Word formation', group: 'gaps', count: 6,
    instruction: 'Use the word in capitals to form a word that fits the gap.', settings: [] },
  { id: 'cloze', name: 'Complete the text', group: 'gaps', count: 8,
    instruction: 'Complete the text.',
    settings: [{ key: 'box', label: 'Words to choose from', choices: ['no box (the students think of the word)', 'a word box'], value: 'no box (the students think of the word)' }] },
  { id: 'letter', name: 'First letter given', group: 'gaps', count: 6,
    instruction: 'Complete the sentences. The first letter of each word is given.', settings: [] },
  { id: 'choose', name: 'Circle the correct word', group: 'choice', count: 6,
    instruction: 'Circle the correct words.', settings: [] },
  { id: 'mcq', name: 'Multiple choice', group: 'choice', count: 6,
    instruction: 'Choose the correct answer, A, B or C.',
    settings: [{ key: 'options', label: 'Options per question', choices: ['3', '4'], value: '3' }] },
  { id: 'tick', name: 'Tick the correct sentence', group: 'choice', count: 5,
    instruction: 'Tick the correct sentence.', settings: [] },
  { id: 'truefalse', name: 'True or false', group: 'choice', count: 6,
    instruction: 'Read the text. Are the sentences true (T) or false (F)?',
    settings: [{ key: 'notgiven', label: 'Answers', choices: ['T / F', 'T / F / NG'], value: 'T / F' }] },
  { id: 'match', name: 'Match the two columns', group: 'matching', count: 5,
    instruction: 'Match 1–5 with a–f. There is one extra answer.',
    settings: [{ key: 'kind', label: 'What to match', choices: ['words and definitions', 'sentence halves', 'questions and answers', 'anything that fits the topic'], value: 'words and definitions' },
      { key: 'extra', label: 'Extra answers on the right', choices: ['0', '1', '2'], value: '1' }] },
  { id: 'order', name: 'Put the words in order', group: 'sentences', count: 6,
    instruction: 'Put the words in order to make sentences.', settings: [] },
  { id: 'correct', name: 'Correct the mistakes', group: 'sentences', count: 6,
    instruction: 'Are these sentences right? Correct the ones that are wrong.',
    settings: [{ key: 'right', label: 'Sentences that are already right', choices: ['0', '1', '2'], value: '1' }] },
  { id: 'questions', name: 'Make questions', group: 'sentences', count: 6,
    instruction: 'Write questions using the words in brackets.', settings: [] },
  { id: 'answer', name: 'Answer the questions', group: 'sentences', count: 6,
    instruction: 'Answer the questions.',
    settings: [{ key: 'length', label: 'Answers', choices: ['one word or a short phrase', 'a full sentence'], value: 'one word or a short phrase' }] },
  { id: 'anagram', name: 'Anagrams', group: 'puzzles', count: 8,
    instruction: 'Put the letters in order to make words.', settings: [] },
  { id: 'crossword', name: 'Crossword', group: 'puzzles', count: 8,
    instruction: 'Read the clues and complete the crossword.',
    settings: [{ key: 'style', label: 'Kind of crossword', choices: ['with a mystery word', 'across and down'], value: 'with a mystery word' }] },
  // Not an exercise: a page of rules before the exercises. Its file has @ rule, @ contrast,
  // @ ask, @ watch and @ tip blocks (REFERENCE below). count = the number of rules.
  { id: 'grammar', name: 'Grammar reference page', group: 'reference', count: 3, unit: 'rules', reference: true, exampleTag: 'rule',
    instruction: 'Rules, boxes, an "Ask yourself" table and "Watch out", with simple drawings.',
    settings: [{ key: 'drawings', label: 'Drawings', choices: ['simple line drawings', 'no drawings'], value: 'simple line drawings' },
      { key: 'ask', label: '"Ask yourself, in this order" table', choices: ['yes', 'no'], value: 'yes' }] },
];

// The blocks of a grammar reference page (written in the file as @ rule, @ contrast, …).
export const REFERENCE = [
  { id: 'rule', name: 'Rule' },
  { id: 'contrast', name: 'Two boxes side by side' },
  { id: 'ask', name: 'Ask yourself, in this order' },
  { id: 'watch', name: 'Watch out' },
  { id: 'tip', name: 'Tip' },
];
export const REFERENCE_IDS = REFERENCE.map(r => r.id);
export function blockName(id) {
  const t = TYPES.find(x => x.id === id) || REFERENCE.find(x => x.id === id);
  return t ? t.name : id;
}

export const TYPE_IDS = TYPES.filter(t => !t.reference).map(t => t.id);
export function typeById(id) {
  return TYPES.find(t => t.id === id) || null;
}

// Other names an AI may write for a type.
const ALIASES = {
  'gap fill': 'gapbox', gapfill: 'gapbox', 'gap-fill': 'gapbox', box: 'gapbox', wordbox: 'gapbox',
  verb: 'verbs', brackets: 'verbs', tense: 'verbs', tenses: 'verbs',
  'word formation': 'wordform', wordformation: 'wordform',
  firstletter: 'letter', 'first letter': 'letter', letters: 'letter',
  circle: 'choose', choice: 'choose',
  'multiple choice': 'mcq', multiplechoice: 'mcq', abc: 'mcq',
  tf: 'truefalse', 'true false': 'truefalse', 'true/false': 'truefalse', truefalsenotgiven: 'truefalse', tfng: 'truefalse',
  matching: 'match', halves: 'match',
  reorder: 'order', 'word order': 'order', wordorder: 'order',
  question: 'questions', 'make questions': 'questions',
  answers: 'answer', 'answer questions': 'answer', 'short answer': 'answer',
  anagrams: 'anagram', jumbled: 'anagram',
  crosswords: 'crossword', 'cross word': 'crossword', puzzle: 'crossword',
  'open cloze': 'cloze', 'complete the text': 'cloze', text: 'cloze', 'gapped text': 'cloze',
  'tick the correct sentence': 'tick', ticks: 'tick', 'correct sentence': 'tick',
  'correct the mistakes': 'correct', 'error correction': 'correct', errors: 'correct', mistakes: 'correct', corrections: 'correct',
  // the reference page's blocks
  rules: 'rule', grammar: 'rule', reference: 'rule', compare: 'contrast', boxes: 'contrast', 'two boxes': 'contrast',
  'ask yourself': 'ask', decision: 'ask', 'decision table': 'ask', 'watch out': 'watch', watchout: 'watch', warning: 'watch',
  tips: 'tip', remember: 'tip',
};

// A type id, a reference block id, or null.
export function normaliseTypeName(name) {
  const n = String(name || '').trim().toLowerCase();
  if (TYPE_IDS.includes(n) || REFERENCE_IDS.includes(n)) return n;
  return ALIASES[n] || ALIASES[n.replace(/[\s_-]+/g, '')] || null;
}

function red(message) { return { level: 'red', message }; }
function orange(message) { return { level: 'orange', message }; }

// Text tokens of the first column, with its mark-up problems.
function inline(text, problems) {
  const parsed = parseInline(text);
  for (const p of parsed.problems) problems.push(orange(p));
  return parsed.tokens;
}

function gapAnswers(tokens) {
  return gapsOf(tokens).map(g => g.answers.join(' / ') || '(open)');
}

const T_F = { t: 'T', true: 'T', f: 'F', false: 'F', ng: 'NG', 'not given': 'NG', notgiven: 'NG', 'n/g': 'NG' };

// Remove "A)", "a.", "(B)" in front of an option.
function stripOptionLetter(text) {
  return text.replace(/^\(?[A-Da-d][).:]\s+/, '').trim();
}

const PARSERS = {
  crossword(cols, problems) {
    const tokens = inline(cols[0], problems);
    const answer = (cols[1] || '').trim();
    const word = gridLetters(answer);
    if (!cols[1]) problems.push(red('No answer after " | "'));
    else if (word.length < 2) problems.push(red('The answer needs two letters or more'));
    else if (/[^A-Za-z\s'’-]/.test(answer.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) problems.push(orange(`The grid has letters only: "${answer}" goes in as ${word}`));
    if (!cols[0].trim()) problems.push(red('No clue before " | "'));
    return { tokens, answer, word, key: [word] };
  },
  gapbox(cols, problems) {
    const tokens = inline(cols[0], problems);
    if (!gapsOf(tokens).length) problems.push(red('No [gap] in this sentence'));
    else if (gapsOf(tokens).some(g => !g.answers.length)) problems.push(red('A gap has no answer inside [ ]'));
    return { tokens, key: gapAnswers(tokens) };
  },
  verbs(cols, problems) {
    const tokens = inline(cols[0], problems);
    if (!gapsOf(tokens).length) problems.push(red('No [gap] in this sentence'));
    else if (gapsOf(tokens).some(g => !g.answers.length)) problems.push(red('A gap has no answer inside [ ]'));
    if (!/\([^)]+\)/.test(cols[0])) problems.push(orange('No verb in (round brackets)'));
    return { tokens, key: gapAnswers(tokens) };
  },
  wordform(cols, problems) {
    const tokens = inline(cols[0], problems);
    if (!gapsOf(tokens).length) problems.push(red('No [gap] in this sentence'));
    const root = (cols[1] || '').replace(/[^A-Za-z' -]/g, '').trim().toUpperCase();
    if (!root) problems.push(red('No word in capitals after " | "'));
    return { tokens, root, key: gapAnswers(tokens) };
  },
  letter(cols, problems) {
    const tokens = inline(cols[0], problems);
    const gaps = gapsOf(tokens);
    if (!gaps.length) problems.push(red('No [gap] in this sentence'));
    else if (gaps.some(g => !g.answers.length || !/^[A-Za-z]/.test(g.answers[0]))) problems.push(red('A gap has no word inside [ ]'));
    for (const g of gaps) g.firstLetter = true;
    return { tokens, key: gapAnswers(tokens) };
  },
  choose(cols, problems) {
    const parsed = parseInline(cols[0]);
    const tokens = parsed.tokens;
    if (!choicesOf(tokens).length) problems.push(red('No {choice | choice} in this sentence'));
    for (const p of parsed.problems) problems.push(/choice/.test(p) ? red(p) : orange(p));
    return { tokens, key: choicesOf(tokens).map(c => (c.options.find(o => o.right) || {}).text || '?') };
  },
  mcq(cols, problems) {
    const tokens = inline(cols[0], problems);
    const options = cols.slice(1).filter(Boolean).map(part => {
      const right = /\*$/.test(part.trim());
      return { text: stripOptionLetter(part.trim().replace(/\*+$/, '').trim()), right };
    });
    if (options.length < 2) problems.push(red('A question needs two options or more after " | "'));
    if (options.length > 4) problems.push(orange('More than four options'));
    const rights = options.filter(o => o.right).length;
    if (options.length >= 2 && rights !== 1) problems.push(red(rights ? 'More than one option has a *' : 'No option has a * (the right answer)'));
    const index = options.findIndex(o => o.right);
    return { tokens, options, key: [index >= 0 ? 'ABCDEF'[index] : '?'] };
  },
  truefalse(cols, problems) {
    const tokens = inline(cols[0], problems);
    const answer = T_F[(cols[1] || '').trim().toLowerCase().replace(/\.$/, '')];
    if (!answer) problems.push(red('No answer T, F or NG after " | "'));
    return { tokens, answer: answer || '', key: [answer || '?'] };
  },
  match(cols, problems) {
    const left = inline(cols[0], problems);
    const right = cols[1] ? inline(cols[1], problems) : [];
    if (!cols[1]) problems.push(red('No right-hand side after " | "'));
    return { tokens: left, right, key: [] };   // the key letter is set once the right column is shuffled
  },
  order(cols, problems) {
    const chunks = cols[0].split('/').map(c => c.trim()).filter(Boolean);
    const answer = (cols[1] || '').trim();
    if (chunks.length < 2) problems.push(red('Write the words with / between them'));
    if (!answer) problems.push(red('No answer sentence after " | "'));
    else if (chunks.length >= 2 && !sameWords(wordsOf(chunks.join(' ')), wordsOf(answer))) problems.push(orange('The answer does not use exactly the words given'));
    return { chunks, answer, key: [answer] };
  },
  questions(cols, problems) {
    const tokens = inline(cols[0], problems);
    const answer = (cols[1] || '').trim();
    if (!answer) problems.push(red('No answer question after " | "'));
    else if (!/\?["'’”]?$/.test(answer)) problems.push(orange('The answer does not end with ?'));
    return { tokens, answer, key: [answer] };
  },
  answer(cols, problems) {
    const tokens = inline(cols[0], problems);
    const answer = (cols[1] || '').trim();
    return { tokens, answer, key: [answer || '(open)'] };
  },
  cloze(cols, problems) {
    // A numbered line under a cloze is more of its text (js/format.js reads the gaps).
    const tokens = inline(cols.join(' | '), problems);
    return { tokens, key: gapAnswers(tokens) };
  },
  tick(cols, problems) {
    const options = cols.filter(Boolean).map(part => {
      const right = /\*$/.test(part.trim());
      const text = stripOptionLetter(part.trim().replace(/\*+$/, '').trim());
      return { text, right, tokens: inline(text, problems) };
    });
    if (options.length < 2) problems.push(red('Write two sentences or more with " | " between them'));
    if (options.length > 3) problems.push(orange('More than three sentences'));
    const rights = options.filter(o => o.right).length;
    if (options.length >= 2 && rights !== 1) problems.push(red(rights ? 'More than one sentence has a *' : 'No sentence has a * (the correct one)'));
    return { options, tokens: [], key: ['?'] };   // the key letter is set once the options are shuffled
  },
  correct(cols, problems) {
    const tokens = inline(cols[0], problems);
    const answer = (cols[1] || '').trim();
    const ok = /^(ok|okay|correct|right|✓|✔|no mistakes?|nothing wrong)\.?$/i.test(answer);
    if (!cols[1] || !answer) problems.push(red('No correction (or "OK") after " | "'));
    else if (!ok && wordsOf(answer).join(' ') === wordsOf(cols[0]).join(' ')) problems.push(orange('The correction is the same as the sentence: if it is right, write " | OK"'));
    return { tokens, answer: ok ? '' : answer, ok, key: [ok ? 'correct' : answer] };
  },
  anagram(cols, problems) {
    const answer = (cols.length > 1 ? cols[1] : cols[0]).trim();
    const given = cols.length > 1 ? cols[0].trim() : '';
    if (!/[A-Za-z]/.test(answer)) problems.push(red('No word to make an anagram of'));
    if (given && letters(given) !== letters(answer)) problems.push(orange('The jumbled letters do not match the answer: the app jumbles it again'));
    return { answer, given: given && letters(given) === letters(answer) ? given : '', key: [answer] };
  },
};

function sameWords(a, b) {
  return [...a].sort().join(' ') === [...b].sort().join(' ');
}
function letters(text) {
  return String(text).toLowerCase().replace(/[^a-z]/g, '').split('').sort().join('');
}

export function parseItem(typeId, line) {
  const problems = [];
  let text = String(line).trim();
  let unsure = false;
  if (/\s\?$/.test(text)) {
    unsure = true;
    text = text.replace(/\s\?$/, '').trim();
    problems.push(orange('The AI was not sure about this line'));
  }
  const cols = splitColumns(text);
  const item = PARSERS[typeId](cols, problems);
  return { ...item, unsure, problems };
}
