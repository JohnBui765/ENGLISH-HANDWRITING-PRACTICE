// The word bank's pure part: reading a vocabulary file, putting it into the bank, writing it
// back out, and turning its sets into a worksheet file. No browser APIs, so Node can test it.
// The bank itself is kept by js/bank.js (IndexedDB); docs/VOCAB.md describes the file.
//
//   readVocabFile(text) -> { title, label, sections, words, sets, problems, notes }
//   importIntoBank(bank, parsed, { replaceId, level, now, id }) -> { bank, changes, report }
//   removeSource(bank, sourceId) -> { bank, changes }
//   addWords(bank, sourceId, lines) -> { bank, changes, problems }
//   updateWord(bank, wordId, fields) / deleteWord(bank, wordId) -> { bank, changes }
//   setsWorksheet(bank, sourceId, setIndexes) -> worksheet text (docs/FORMAT.md)
//   exportSourceText(bank, sourceId) -> the source in the vocabulary file format
//   backupOf(bank, now) / readBackup(text) -> the backup file and back
//
// A bank is { sources: [], words: [], sentences: [] } (plain records, see below). changes =
// { put: { sources, words, sentences }, del: { sources, words, sentences } } (records / ids),
// which js/bank.js writes in one go.

import { core, formScore, wordOfAnswer } from './forms.js';

export const BANK_VERSION = 1;
export const BACKUP_KIND = 'english-handwriting-practice word bank';

// ---------------------------------------------------------------- reading the file
const NUMBERED = /^\s*\(?(\d{1,3})\s*[.)\-]?\s+(.*)$/;
const GAP = /_{3,}|…{2,}|\.{5,}/;
const WORD_REST = /^(.*?)\s*\(([^()]{1,24})\)\s*(?:\/([^/]+)\/)?\s*:\s*(.+)$/;

function partOf(line) {
  const s = line.replace(/^part\s*\d+\s*[–—:.-]?\s*/i, '').toLowerCase();
  if (/key|answers?/.test(s)) return 'key';
  if (/vocab|word list|word bank|glossary/.test(s)) return 'words';
  if (/set|sentence|fill|exercise|practice/.test(s)) return 'sets';
  return null;
}

// "READING PASSAGE 2: WHY ZOOS ARE GOOD" -> label "Reading Passage 2", title "Why zoos are good".
export function splitTitle(raw) {
  let text = String(raw || '').replace(/^#+\s*/, '').trim();
  const shouting = text.length > 3 && text === text.toUpperCase() && /[A-Z]/.test(text);
  const sentence = s => s.toLowerCase().replace(/^\s*\p{L}/u, c => c.toUpperCase());
  const titleCase = s => s.toLowerCase().replace(/(^|\s)(\p{L})/gu, (all, sp, c) => sp + c.toUpperCase());
  const colon = text.indexOf(':');
  let label = '';
  if (colon > 0 && colon < 40) { label = text.slice(0, colon).trim(); text = text.slice(colon + 1).trim(); }
  if (shouting) { label = titleCase(label); text = sentence(text); }
  return { label, title: text || label || 'Word list' };
}

function splitList(text) {
  const t = String(text || '').trim();
  const parts = t.includes('·') ? t.split('·') : t.includes('•') ? t.split('•') : t.includes(';') ? t.split(';') : t.split(',');
  return parts.map(w => w.trim().replace(/\.$/, '')).filter(Boolean);
}

export function readWordLine(text) {
  const m = WORD_REST.exec(text);
  if (!m) return null;
  const [, head, pos, ipa, rest] = m;
  const bar = rest.split(/\s+\|\s+|\s*\|\s*/);
  const en = (bar[0] || '').trim();
  const vi = bar.slice(1).join(' | ').trim();
  if (!head.trim() || !en) return null;
  return { head: head.trim(), pos: pos.trim(), ipa: (ipa || '').trim(), en, vi };
}

// Answers of one key line: "1 ostracism, 2 drought, 3 spare" (or "1. ostracism; 2. drought").
function keyAnswers(text) {
  const out = [];
  const body = String(text || '').trim().replace(/\.\s*$/, '');
  const pieces = body.split(/[,;]\s*(?=\(?\d{1,3}\s*[.)\-]?\s)/);
  for (const p of pieces) {
    const m = /^\(?(\d{1,3})\s*[.)\-]?\s+(.+)$/.exec(p.trim());
    if (m) out.push({ n: Number(m[1]), answer: m[2].trim() });
  }
  return out;
}

export function readVocabFile(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const problems = [];
  const problem = (line, level, message) => problems.push({ line, level, message });
  const words = [];
  const sets = [];
  const key = new Map();            // set name (lower case) -> { answers, distractors, line }
  let first = '';
  let part = 'words';
  let section = '';
  let skipping = false;              // inside a student version
  let set = null;
  let keySet = null;
  lines.forEach((raw, i) => {
    const number = i + 1;
    const line = raw.replace(/\t/g, ' ').trim();
    if (!line) return;
    if (!first) { first = line; return; }
    const version = /^[A-Z][.)]\s*(teacher|student)('s)?\s+(version|copy)/i.exec(line) || /^(teacher|student)('s)?\s+(version|copy)$/i.exec(line);
    if (version) { skipping = /student/i.test(line); return; }
    if (skipping) return;
    if (/^part\s*\d+/i.test(line) || /^(vocabulary list|answer key|answers)$/i.test(line)) {
      const p = partOf(line);
      if (p) { part = p; set = null; keySet = null; } else problem(number, 'orange', `"${line}": not a part this app knows (read as a heading)`);
      return;
    }
    // A file without PART headings: "Set 1" starts the sets, "Set 1: 1 …" the key.
    if (part === 'words' && /^(set|exercise|practice)\s*\d+\s*$/i.test(line)) part = 'sets';
    if (part === 'sets' && /^(set|exercise|practice)\s*\d+\s*[:.]\s*\(?\d{1,3}\s*[.)\-]?\s+\S/i.test(line) && !GAP.test(line)) { part = 'key'; set = null; }
    if (part === 'words') {
      const m = NUMBERED.exec(line);
      if (!m) {
        if (line.length <= 60) section = line.replace(/:$/, '');
        else problem(number, 'orange', 'a long line that is not a word: skipped');
        return;
      }
      const w = readWordLine(m[2]);
      if (!w) { problem(number, 'red', 'can\'t read this word: it needs "word (part of speech) /IPA/: English | Vietnamese"'); return; }
      if (!w.vi) problem(number, 'orange', `${w.head}: no Vietnamese meaning (after " | ")`);
      if (!w.ipa) problem(number, 'orange', `${w.head}: no IPA`);
      words.push({ ...w, n: Number(m[1]), section, line: number });
      return;
    }
    if (part === 'sets') {
      const head = /^(set|exercise|practice)\s*(\d+)\s*[:.]?\s*(.*)$/i.exec(line);
      if (head && !GAP.test(line)) {
        set = { name: `${head[1][0].toUpperCase()}${head[1].slice(1).toLowerCase()} ${head[2]}`, instruction: head[3] || '', box: [], items: [], line: number };
        sets.push(set);
        return;
      }
      if (!set) { set = { name: `Set ${sets.length + 1}`, instruction: '', box: [], items: [], line: number }; sets.push(set); }
      const m = NUMBERED.exec(line);
      if (m && GAP.test(m[2])) { set.items.push({ n: Number(m[1]), text: m[2].trim(), line: number }); return; }
      if (m) { problem(number, 'orange', 'a numbered line with no gap (______): skipped'); return; }
      const boxTag = /^(words|box|word box)\s*:\s*(.+)$/i.exec(line);
      if (boxTag || /·|•/.test(line)) { set.box = splitList(boxTag ? boxTag[2] : line); return; }
      if (!set.instruction) set.instruction = line;
      else problem(number, 'orange', 'a second instruction line: skipped');
      return;
    }
    // the key
    const head = /^(set|exercise|practice)\s*(\d+)\s*[:.]?\s*(.*)$/i.exec(line);
    let rest = line;
    if (head) {
      const name = `${head[1][0].toUpperCase()}${head[1].slice(1).toLowerCase()} ${head[2]}`;
      keySet = { answers: [], distractors: [], line: number };
      key.set(name.toLowerCase(), keySet);
      rest = head[3];
    }
    if (!keySet) { problem(number, 'orange', 'a key line before any "Set N": skipped'); return; }
    const d = /(?:^|[.;,]?\s*)(distractors?|extra words?|extras?)\s*:\s*(.*)$/i.exec(rest);
    if (d) { keySet.distractors.push(...splitList(d[2])); rest = rest.slice(0, d.index); }
    keySet.answers.push(...keyAnswers(rest));
  });
  if (!words.length) problem(null, 'red', 'no word lines found: each needs "1. word (part of speech) /IPA/: English | Vietnamese"');

  // Link each set's answers to its box words.
  const heads = words.map(w => w.head);
  for (const s of sets) {
    const k = key.get(s.name.toLowerCase());
    s.distractors = k ? k.distractors : [];
    if (!s.items.length) problem(s.line, 'red', `${s.name}: no sentences with a gap (______): left out`);
    if (!s.box.length) problem(s.line, 'orange', `${s.name}: no word box line (words with " · " between them): the box is made from the answers`);
    if (!k) { problem(s.line, 'red', `${s.name}: not in the answer key: left out`); s.items = []; continue; }
    const byN = new Map(k.answers.map(a => [a.n, a.answer]));
    for (const d of s.distractors) if (s.box.length && !s.box.some(b => b.toLowerCase() === d.toLowerCase())) problem(k.line, 'orange', `${s.name}: the extra word "${d}" is not in the box`);
    const free = s.box.filter(b => !s.distractors.some(d => d.toLowerCase() === b.toLowerCase()));
    s.items = s.items.filter(item => {
      const answer = byN.get(item.n);
      if (!answer) { problem(item.line, 'red', `${s.name} sentence ${item.n}: no answer in the key: left out`); return false; }
      item.answer = answer;
      const alternatives = answer.split(/\s+\/\s+/);
      const pool = free.length ? free : heads;
      item.boxWord = wordOfAnswer(alternatives[0], pool) || (free.length ? null : null);
      if (!item.boxWord && free.length) {
        // Not a form of any box word: try the whole list, then leave it unlinked.
        item.boxWord = wordOfAnswer(alternatives[0], heads);
        problem(item.line, 'orange', `${s.name} sentence ${item.n}: "${answer}" is not a form of a word in the box${item.boxWord ? ` (linked to "${item.boxWord}" in the list)` : ''}`);
      }
      const w = item.boxWord ? words.find(x => x.head.toLowerCase() === item.boxWord.toLowerCase() || core(x.head).toLowerCase() === core(item.boxWord).toLowerCase()) : null;
      item.word = w ? w.head : null;
      if (item.boxWord && !w) problem(item.line, 'orange', `${s.name}: "${item.boxWord}" is in the box but not in the word list`);
      if (GAP.test(item.text) && (item.text.match(/_{3,}/g) || []).length > 1) problem(item.line, 'orange', `${s.name} sentence ${item.n}: more than one gap: only the first is used`);
      return true;
    });
    if (k.answers.length > s.items.length + 0 && k.answers.some(a => !s.items.some(it => it.n === a.n))) {
      const extra = k.answers.filter(a => !s.items.some(it => it.n === a.n)).map(a => a.n);
      if (extra.length) problem(k.line, 'orange', `${s.name}: the key has answers for sentences that aren't there (${extra.join(', ')})`);
    }
    const used = s.items.map(it => (it.boxWord || '').toLowerCase());
    const twice = [...new Set(used.filter((u, i) => u && used.indexOf(u) !== i))];
    if (twice.length) problem(s.line, 'orange', `${s.name}: one box word answers two sentences (${twice.join(', ')})`);
  }
  for (const [name, k] of key) if (!sets.some(s => s.name.toLowerCase() === name)) problem(k.line, 'orange', `the key has ${name[0].toUpperCase() + name.slice(1)} but the file has no such set`);

  // Notes: changed forms, words with no sentence.
  const notes = [];
  const changed = sets.flatMap(s => s.items.filter(it => it.boxWord && formScore(it.answer.split(/\s+\/\s+/)[0], it.boxWord) < 1).map(it => `${it.boxWord} → ${it.answer}`));
  if (changed.length) notes.push(`${changed.length} answer(s) change the form: ${changed.join(', ')}`);
  const answered = new Set(sets.flatMap(s => s.items.map(it => (it.word || '').toLowerCase())));
  const without = words.filter(w => !answered.has(w.head.toLowerCase())).map(w => w.head);
  if (sets.length && without.length) notes.push(`${without.length} word(s) with no sentence: ${without.join(', ')}`);
  const { label, title } = splitTitle(first);
  const sections = [...new Set(words.map(w => w.section))];
  return { title, label, rawTitle: first, sections, words, sets: sets.filter(s => s.items.length), problems, notes };
}

// ---------------------------------------------------------------- the bank
export function emptyBank() {
  return { sources: [], words: [], sentences: [] };
}

const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const posKey = p => norm(p).replace(/[.]/g, '').replace(/^phrasal verb$/, 'phr v').replace(/^phrase$/, 'phr')
  .replace(/^noun$/, 'n').replace(/^verb$/, 'v').replace(/^adjective$/, 'adj').replace(/^adverb$/, 'adv');
export function wordKey(head, pos) {
  return `${norm(core(head))}|${posKey(pos)}`;
}

function newId(prefix, taken) {
  for (;;) {
    const id = prefix + Math.random().toString(36).slice(2, 10);
    if (!taken.has(id)) { taken.add(id); return id; }
  }
}

function noChanges() {
  return { put: { sources: [], words: [], sentences: [] }, del: { sources: [], words: [], sentences: [] } };
}

function clone(bank) {
  return { sources: bank.sources.slice(), words: bank.words.slice(), sentences: bank.sentences.slice() };
}

// Take a source out: its sentences, its places in words, and words that only it had.
export function removeSource(bank, sourceId) {
  const next = clone(bank);
  const changes = noChanges();
  if (!next.sources.some(s => s.id === sourceId)) return { bank: next, changes };
  next.sources = next.sources.filter(s => s.id !== sourceId);
  changes.del.sources.push(sourceId);
  for (const s of next.sentences.filter(x => x.sourceId === sourceId)) changes.del.sentences.push(s.id);
  next.sentences = next.sentences.filter(x => x.sourceId !== sourceId);
  next.words = next.words.flatMap(w => {
    if (!w.refs.some(r => r.sourceId === sourceId)) return [w];
    const refs = w.refs.filter(r => r.sourceId !== sourceId);
    if (!refs.length) { changes.del.words.push(w.id); return []; }
    const senses = (w.senses || []).filter(s => s.sourceId !== sourceId);
    const kept = { ...w, refs, senses };
    changes.put.words.push(kept);
    return [kept];
  });
  return { bank: next, changes };
}

// Put one word into the bank: a new word, or a new place (and maybe a new meaning) for one it has.
function placeWord(next, changes, taken, w, sourceId, report) {
  const key = wordKey(w.head, w.pos);
  const ref = { sourceId, section: w.section || '', n: w.n || 0 };
  const i = next.words.findIndex(x => x.key === key);
  if (i < 0) {
    const word = { id: newId('w', taken), key, head: w.head, core: core(w.head), pos: w.pos, ipa: w.ipa || '', en: w.en, vi: w.vi || '',
      senses: [], refs: [ref], tags: [] };
    next.words.push(word);
    changes.put.words.push(word);
    return word;
  }
  const old = next.words[i];
  const word = { ...old, refs: old.refs.filter(r => r.sourceId !== sourceId).concat(ref), senses: (old.senses || []).slice() };
  if (!word.ipa && w.ipa) word.ipa = w.ipa;
  if (!word.vi && w.vi) word.vi = w.vi;
  const sameMeaning = norm(word.en) === norm(w.en) || word.senses.some(s => norm(s.en) === norm(w.en));
  if (!sameMeaning) { word.senses.push({ en: w.en, vi: w.vi || '', sourceId }); report.meanings.push(w.head); } else report.merged.push(w.head);
  next.words[i] = word;
  const at = changes.put.words.findIndex(x => x.id === word.id);
  if (at >= 0) changes.put.words[at] = word; else changes.put.words.push(word);
  return word;
}

export function importIntoBank(bank, parsed, options = {}) {
  let start = { bank: clone(bank), changes: noChanges() };
  if (options.replaceId) start = removeSource(bank, options.replaceId);
  const next = start.bank;
  const changes = start.changes;
  const taken = new Set([...next.sources, ...next.words, ...next.sentences].map(r => r.id));
  const report = { merged: [], meanings: [] };
  const sourceId = options.replaceId || options.id || newId('s', taken);
  taken.add(sourceId);
  // A removed source's id is used again: it is put, not deleted.
  changes.del.sources = changes.del.sources.filter(id => id !== sourceId);
  const byHead = new Map();
  for (const w of parsed.words) {
    const word = placeWord(next, changes, taken, w, sourceId, report);
    byHead.set(w.head.toLowerCase(), word);
    byHead.set(core(w.head).toLowerCase(), word);
  }
  // Words of this source that were deleted with the old copy but come back are puts, not deletes.
  changes.del.words = changes.del.words.filter(id => !next.words.some(w => w.id === id));
  const sets = parsed.sets.map((s, si) => {
    const sentenceIds = s.items.map(item => {
      const word = item.word ? byHead.get(item.word.toLowerCase()) : item.boxWord ? byHead.get(core(item.boxWord).toLowerCase()) : null;
      const sentence = { id: newId('t', taken), sourceId, set: si, n: item.n, text: item.text, answer: item.answer,
        boxWord: item.boxWord || '', wordId: word ? word.id : null };
      next.sentences.push(sentence);
      changes.put.sentences.push(sentence);
      return sentence.id;
    });
    return { name: s.name, instruction: s.instruction, box: s.box.slice(), distractors: (s.distractors || []).slice(), sentenceIds };
  });
  const old = bank.sources.find(s => s.id === options.replaceId);
  const source = { id: sourceId, title: parsed.title, label: parsed.label || '', level: options.level ?? (old ? old.level : ''),
    sections: parsed.sections.slice(), wordOrder: parsed.words.map(w => byHead.get(w.head.toLowerCase()).id), sets,
    importedAt: options.now || new Date().toISOString(), text: options.text || '' };
  next.sources = next.sources.filter(s => s.id !== sourceId).concat(source);
  changes.put.sources.push(source);
  return { bank: next, changes, report, sourceId };
}

// Words typed or pasted on the Vocab tab, in the file's word-line format, into a source.
export function addWords(bank, sourceId, text, options = {}) {
  const next = clone(bank);
  const changes = noChanges();
  const problems = [];
  const taken = new Set([...next.sources, ...next.words, ...next.sentences].map(r => r.id));
  let source = next.sources.find(s => s.id === sourceId);
  if (!source) {
    source = { id: sourceId || newId('s', taken), title: options.title || 'My words', label: '', level: '', sections: [], wordOrder: [], sets: [],
      importedAt: options.now || new Date().toISOString(), text: '' };
    next.sources.push(source);
  } else source = { ...source, wordOrder: source.wordOrder.slice(), sections: source.sections.slice() };
  const report = { merged: [], meanings: [] };
  let added = 0;
  String(text || '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.replace(/\t/g, ' ').trim();
    if (!line) return;
    const m = NUMBERED.exec(line);
    const w = readWordLine(m ? m[2] : line);
    if (!w) { problems.push({ line: i + 1, level: 'red', message: `can't read "${line.slice(0, 40)}": write "word (part of speech) /IPA/: English | Vietnamese"` }); return; }
    const section = options.section || '';
    const word = placeWord(next, changes, taken, { ...w, section, n: source.wordOrder.length + 1 }, source.id, report);
    if (!source.wordOrder.includes(word.id)) source.wordOrder.push(word.id);
    if (section && !source.sections.includes(section)) source.sections.push(section);
    added++;
  });
  next.sources = next.sources.map(s => (s.id === source.id ? source : s));
  if (added) changes.put.sources.push(source);
  return { bank: next, changes, problems, report, sourceId: source.id, added };
}

export function updateWord(bank, wordId, fields) {
  const next = clone(bank);
  const changes = noChanges();
  next.words = next.words.map(w => {
    if (w.id !== wordId) return w;
    const head = (fields.head ?? w.head).trim() || w.head;
    const pos = (fields.pos ?? w.pos).trim();
    const word = { ...w, head, core: core(head), pos, key: wordKey(head, pos), ipa: (fields.ipa ?? w.ipa).trim().replace(/^\/|\/$/g, ''),
      en: (fields.en ?? w.en).trim() || w.en, vi: (fields.vi ?? w.vi).trim() };
    changes.put.words.push(word);
    return word;
  });
  return { bank: next, changes };
}

export function deleteWord(bank, wordId) {
  const next = clone(bank);
  const changes = noChanges();
  next.words = next.words.filter(w => w.id !== wordId);
  changes.del.words.push(wordId);
  next.sources = next.sources.map(s => {
    if (!s.wordOrder.includes(wordId)) return s;
    const kept = { ...s, wordOrder: s.wordOrder.filter(id => id !== wordId) };
    changes.put.sources.push(kept);
    return kept;
  });
  // Its sentences stay (they still print in their set), unlinked.
  next.sentences = next.sentences.map(t => {
    if (t.wordId !== wordId) return t;
    const kept = { ...t, wordId: null };
    changes.put.sentences.push(kept);
    return kept;
  });
  return { bank: next, changes };
}

export function renameSource(bank, sourceId, fields) {
  const next = clone(bank);
  const changes = noChanges();
  next.sources = next.sources.map(s => {
    if (s.id !== sourceId) return s;
    const kept = { ...s, title: (fields.title ?? s.title).trim() || s.title, label: (fields.label ?? s.label).trim(), level: (fields.level ?? s.level).trim() };
    changes.put.sources.push(kept);
    return kept;
  });
  return { bank: next, changes };
}

// The words of a source, in its order, each with the section it has there.
export function sourceWords(bank, sourceId) {
  const source = bank.sources.find(s => s.id === sourceId);
  if (!source) return [];
  const byId = new Map(bank.words.map(w => [w.id, w]));
  return source.wordOrder.map(id => byId.get(id)).filter(Boolean).map(w => {
    const ref = w.refs.find(r => r.sourceId === sourceId) || {};
    return { ...w, section: ref.section || '', n: ref.n || 0 };
  });
}

// ---------------------------------------------------------------- out of the bank
// Characters that are mark-up in a worksheet file become plain ones.
function plainText(text) {
  return String(text || '').replace(/\[/g, '(').replace(/\]/g, ')').replace(/\{/g, '(').replace(/\}/g, ')')
    .replace(/\s\|\s/g, ' / ').replace(/\*\*/g, '*').replace(/==/g, '=').replace(/(^|\s)_(?=\p{L})/gu, '$1');
}

export function setsWorksheet(bank, sourceId, setIndexes) {
  const source = bank.sources.find(s => s.id === sourceId);
  if (!source) return '';
  const byId = new Map(bank.sentences.map(t => [t.id, t]));
  const head = [plainText(source.title).replace(/\|/g, '/'), plainText(source.level).replace(/\|/g, '/'), plainText(source.label).replace(/\|/g, '/')];
  while (head.length > 1 && !head[head.length - 1]) head.pop();
  const chosen = setIndexes.filter(i => source.sets[i]);
  const out = [`# ${head.join(' | ')}`];
  if (chosen.length) out.push(`subtitle: Vocabulary · ${chosen.map(i => source.sets[i].name).join(', ')}`);
  for (const i of chosen) {
    const set = source.sets[i];
    const sentences = set.sentenceIds.map(id => byId.get(id)).filter(Boolean);
    if (!sentences.length) continue;
    out.push('', `@ gapbox | ${plainText(set.instruction || 'Complete the sentences with words from the box.')}`);
    const box = set.box.length ? set.box : sentences.map(t => t.boxWord || t.answer);
    out.push(`words: ${box.map(w => plainText(w).replace(/,/g, ' ')).join(', ')}`);
    out.push('example: none');
    sentences.forEach((t, k) => {
      const answer = plainText(t.answer).replace(/\]/g, '');
      const text = plainText(t.text).replace(/_{3,}|…{2,}|\.{5,}/, `[${answer}]`);
      out.push(`${k + 1}. ${text}`);
    });
  }
  return out.join('\n') + '\n';
}

export function exportSourceText(bank, sourceId) {
  const source = bank.sources.find(s => s.id === sourceId);
  if (!source) return '';
  const out = [source.label ? `${source.label}: ${source.title}` : source.title, 'PART 1 – VOCABULARY LIST'];
  let section = null;
  sourceWords(bank, sourceId).forEach((w, i) => {
    if (w.section !== section) { section = w.section; if (section) out.push(section); }
    out.push(`${i + 1}.\t${w.head} (${w.pos})${w.ipa ? ` /${w.ipa}/` : ''}: ${w.en}${w.vi ? ` | ${w.vi}` : ''}`);
  });
  if (source.sets.length) {
    const byId = new Map(bank.sentences.map(t => [t.id, t]));
    out.push('PART 2 – SETS OF SENTENCES');
    for (const set of source.sets) {
      out.push(set.name);
      if (set.instruction) out.push(set.instruction);
      if (set.box.length) out.push(set.box.join(' · '));
      set.sentenceIds.map(id => byId.get(id)).filter(Boolean).forEach((t, k) => out.push(`${k + 1}.\t${t.text}`));
    }
    out.push('PART 3 – ANSWER KEY');
    for (const set of source.sets) {
      const answers = set.sentenceIds.map(id => byId.get(id)).filter(Boolean).map((t, k) => `${k + 1} ${t.answer}`).join(', ');
      out.push(`${set.name}: ${answers}.${set.distractors.length ? ` Distractors: ${set.distractors.join(', ')}` : ''}`);
    }
  }
  return out.join('\n') + '\n';
}

export function backupOf(bank, now = new Date().toISOString()) {
  return JSON.stringify({ kind: BACKUP_KIND, version: BANK_VERSION, savedAt: now, sources: bank.sources, words: bank.words, sentences: bank.sentences });
}

// A backup file back into records; throws with a plain message when it is not one.
export function readBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This is not a word bank backup (it is not a JSON file).'); }
  if (!data || data.kind !== BACKUP_KIND) throw new Error('This is not a word bank backup from this app.');
  if (!(data.version >= 1)) throw new Error('This backup has no version number.');
  if (data.version > BANK_VERSION) throw new Error('This backup comes from a newer version of the app: update the app first.');
  const list = x => (Array.isArray(x) ? x.filter(r => r && typeof r.id === 'string') : []);
  const bank = { sources: list(data.sources), words: list(data.words), sentences: list(data.sentences) };
  for (const s of bank.sources) { s.sets = Array.isArray(s.sets) ? s.sets : []; s.wordOrder = Array.isArray(s.wordOrder) ? s.wordOrder : []; s.sections = Array.isArray(s.sections) ? s.sections : []; }
  for (const w of bank.words) { w.refs = Array.isArray(w.refs) ? w.refs : []; w.senses = Array.isArray(w.senses) ? w.senses : []; w.key = w.key || wordKey(w.head, w.pos); }
  return bank;
}

// Restore: the backup's records are added; a record with the same id is replaced.
export function mergeBackup(bank, backup) {
  const next = clone(bank);
  const changes = noChanges();
  for (const store of ['sources', 'words', 'sentences']) {
    const ids = new Set(backup[store].map(r => r.id));
    next[store] = next[store].filter(r => !ids.has(r.id)).concat(backup[store]);
    changes.put[store].push(...backup[store]);
  }
  return { bank: next, changes };
}
