import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { core, formScore, isWordForm, wordOfAnswer } from '../js/forms.js';
import * as V from '../js/vocab.js';
import { readWorksheet } from '../js/format.js';
import { layoutWorksheet, fontkitMeasure, fontkitCovers, FONT_FILES } from '../js/layout.js';
import { DB_NAME } from '../js/bank.js';
import * as fontkitModule from '../vendor/fontkit.esm.min.js';

const sample = readFileSync(new URL('../samples/vocab/word-list.txt', import.meta.url), 'utf8');

test('word forms: changed forms of a headword, and what is not one', () => {
  assert.equal(core('spare sb sth'), 'spare');
  assert.equal(core('make the case for sth'), 'make the case for');
  const yes = [['boosted', 'boost'], ['made the case for', 'make the case for sth'], ['dying out', 'die out'], ['excels at', 'excel at sth'],
    ['undertaking', 'undertake'], ['restoring', 'restore'], ['effected', 'effect'], ['parasites', 'parasite'], ['specimens', 'specimen'],
    ['breeds', 'breed'], ['bolstered', 'bolster'], ['took everyone by surprise', 'take sb by surprise'], ['excelled', 'excel'],
    ['studies', 'study'], ['analyses', 'analysis'], ['children', 'child'], ['undertook', 'undertake'], ['queuing up', 'queue up']];
  for (const [a, b] of yes) assert.ok(formScore(a, b) > 0, `${a} is a form of ${b}`);
  for (const [a, b] of [['restoring', 'restricted'], ['parasite', 'transmit'], ['dose', 'drought'], ['boost', 'boots'], ['made', 'make the case']]) {
    assert.equal(formScore(a, b), 0, `${a} is not a form of ${b}`);
  }
  assert.equal(formScore('spare', 'spare sb sth'), 1);
  assert.ok(isWordForm('stopped', 'stop'));
  assert.equal(wordOfAnswer('reintroduced', ['absorb', 'reintroduce', 'reservoir']), 'reintroduce');
});

test('reading a word list: words under headings, sets, the key and changed forms', () => {
  const p = V.readVocabFile(sample);
  assert.deepEqual(p.problems, []);
  assert.equal(p.label, 'Unit 3');
  assert.equal(p.title, 'At the market');
  assert.deepEqual(p.sections, ['Paragraph A', 'Paragraph B']);
  assert.equal(p.words.length, 8);
  assert.deepEqual(p.words[1], { head: 'bargain', pos: 'v', ipa: 'ˈbɑːɡɪn', en: 'to talk with a seller to agree a lower price', vi: 'mặc cả, trả giá', n: 2, section: 'Paragraph A', line: 6 });
  assert.equal(p.sets.length, 1);
  const set = p.sets[0];
  assert.equal(set.box.length, 8);
  assert.deepEqual(set.distractors, ['fragile', 'vendor']);
  assert.deepEqual(set.items.map(i => i.word), ['ripe', 'sell out', 'bargain', 'queue up', 'take sb by surprise', 'stall']);
  assert.equal(set.items[3].answer, 'queuing up / queueing up');
  assert.match(p.notes.join(' '), /4 answer\(s\) change the form/);
  assert.match(p.notes.join(' '), /2 word\(s\) with no sentence: fragile, vendor/);
});

test('reading a word list: the problems it reports', () => {
  const bad = [
    'MY LIST', 'PART 1 – VOCABULARY LIST',
    '1. drought (n) /draʊt/: a long period with little or no rain',
    '2. this line has no part of speech',
    'PART 2 – SETS', 'Set 1', 'Complete the sentences.', 'drought · flood',
    '1. The ______ lasted a year.', '2. A sentence with no answer ______.',
    'Set 2', '1. A set that the key does not have ______.',
    'PART 3 – ANSWER KEY', 'Set 1: 1 droughts. Distractors: rain',
  ].join('\n');
  const p = V.readVocabFile(bad);
  const messages = p.problems.map(x => `${x.level}: ${x.message}`);
  assert.ok(messages.some(m => /^orange: drought: no Vietnamese/.test(m)));
  assert.ok(messages.some(m => /^red: can't read this word/.test(m)));
  assert.ok(messages.some(m => /^red: Set 1 sentence 2: no answer in the key/.test(m)));
  assert.ok(messages.some(m => /^red: Set 2: not in the answer key/.test(m)));
  assert.ok(messages.some(m => /extra word "rain" is not in the box/.test(m)));
  assert.equal(p.sets.length, 1);
  assert.equal(p.sets[0].items.length, 1);
});

test('the student version of a file is skipped', () => {
  const text = sample.replace('A. TEACHER VERSION', 'A. TEACHER VERSION') + '\nB. STUDENT VERSION\nPART 1 – VOCABULARY LIST\n1. extra (n) /ˈekstrə/: one more | thêm\n';
  assert.equal(V.readVocabFile(text).words.length, 8);
});

test('the bank: import, the same word from two sources, replace and delete a source', () => {
  const p = V.readVocabFile(sample);
  const a = V.importIntoBank(V.emptyBank(), p, { level: 'B1', now: '2026-12-31' });
  assert.equal(a.bank.words.length, 8);
  assert.equal(a.bank.sentences.length, 6);
  assert.equal(a.bank.sentences.filter(t => !t.wordId).length, 0);
  assert.equal(a.changes.put.words.length, 8);
  // A second list with one word that is already there (another meaning) and one new word.
  const other = V.readVocabFile('UNIT 4: SHOPS\nPART 1 – VOCABULARY LIST\n1. stall (n) /stɔːl/: a small room for one horse or cow | chuồng (ngựa, bò)\n2. receipt (n) /rɪˈsiːt/: a paper that shows you paid | hoá đơn\n');
  const b = V.importIntoBank(a.bank, other, {});
  assert.equal(b.bank.words.length, 9);
  const stall = b.bank.words.find(w => w.head === 'stall');
  assert.equal(stall.refs.length, 2);
  assert.equal(stall.senses.length, 1);
  assert.deepEqual(b.report.meanings, ['stall']);
  // Import the first file again: it replaces its source, and nothing is doubled.
  const c = V.importIntoBank(b.bank, p, { replaceId: a.sourceId });
  assert.equal(c.bank.sources.length, 2);
  assert.equal(c.bank.words.length, 9);
  assert.equal(c.bank.sentences.length, 6);
  assert.equal(c.sourceId, a.sourceId);
  assert.equal(c.bank.sources.find(s => s.id === a.sourceId).level, 'B1', 'the level is kept');
  // Delete it: its own words go, the shared word stays with the other source only.
  const d = V.removeSource(c.bank, a.sourceId);
  assert.equal(d.bank.words.length, 2);
  assert.equal(d.bank.sentences.length, 0);
  assert.equal(d.bank.words.find(w => w.head === 'stall').refs.length, 1);
  assert.equal(d.changes.del.words.length, 7);
});

test('the changes a step returns rebuild the same bank (what bank.js writes)', () => {
  const replay = (bank, changes) => {
    const out = {};
    for (const store of ['sources', 'words', 'sentences']) {
      const map = new Map(bank[store].map(r => [r.id, r]));
      for (const id of changes.del[store]) map.delete(id);
      for (const r of changes.put[store]) map.set(r.id, r);
      out[store] = [...map.values()].sort((x, y) => x.id.localeCompare(y.id));
    }
    return out;
  };
  const sorted = bank => Object.fromEntries(['sources', 'words', 'sentences'].map(s => [s, bank[s].slice().sort((x, y) => x.id.localeCompare(y.id))]));
  const p = V.readVocabFile(sample);
  let disk = V.emptyBank();
  let mem = V.emptyBank();
  const steps = [
    bank => V.importIntoBank(bank, p, {}),
    bank => V.addWords(bank, null, 'receipt (n) /rɪˈsiːt/: a paper that shows you paid | hoá đơn\nnot a word line'),
    bank => V.importIntoBank(bank, p, { replaceId: bank.sources[0].id }),
    bank => V.updateWord(bank, bank.words[0].id, { en: 'a new meaning' }),
    bank => V.deleteWord(bank, bank.words[1].id),
    bank => V.renameSource(bank, bank.sources[0].id, { title: 'Renamed', level: 'A2' }),
    bank => V.removeSource(bank, bank.sources[1].id),
  ];
  for (const step of steps) {
    const r = step(mem);
    disk = replay(disk, r.changes);
    mem = r.bank;
    assert.deepEqual(disk, sorted(mem));
  }
});

test('adding words by hand: one per line, numbered or not', () => {
  const r = V.addWords(V.emptyBank(), null, '1. receipt (n) /rɪˈsiːt/: a paper that shows you paid | hoá đơn\ncashier (n): a person who takes the money in a shop | thu ngân\nnonsense', { section: 'Extra' });
  assert.equal(r.added, 2);
  assert.equal(r.problems.length, 1);
  assert.equal(r.bank.sources[0].title, 'My words');
  assert.deepEqual(r.bank.sources[0].sections, ['Extra']);
  assert.equal(V.sourceWords(r.bank, r.sourceId)[1].head, 'cashier');
});

test('a source\'s sets become a worksheet file that reads with no problem', () => {
  const a = V.importIntoBank(V.emptyBank(), V.readVocabFile(sample), { level: 'B1' });
  const text = V.setsWorksheet(a.bank, a.sourceId, [0]);
  const sheet = readWorksheet(text);
  assert.deepEqual(sheet.problems, []);
  assert.equal(sheet.title, 'At the market');
  assert.equal(sheet.level, 'B1');
  const ex = sheet.exercises[0];
  assert.equal(ex.type, 'gapbox');
  assert.equal(ex.items.length, 6);
  assert.equal(ex.example, null);
  assert.deepEqual(ex.words, ['bargain', 'fragile', 'queue up', 'ripe', 'sell out', 'stall', 'take sb by surprise', 'vendor']);
  assert.match(text, /\[took everyone by surprise\]/);
  assert.match(text, /\[queuing up \/ queueing up\]/);
});

test('mark-up characters in a sentence are printed as plain text', () => {
  const file = 'X\nPART 1 – VOCABULARY LIST\n1. gap (n) /ɡæp/: a space | khoảng trống\nPART 2 – SETS\nSet 1\nFill.\ngap · hole\n1. A [rare] {case} | with **marks** and _odd_ ______.\nPART 3 – ANSWER KEY\nSet 1: 1 gap. Distractors: hole\n';
  const a = V.importIntoBank(V.emptyBank(), V.readVocabFile(file), {});
  const sheet = readWorksheet(V.setsWorksheet(a.bank, a.sourceId, [0]));
  assert.deepEqual(sheet.problems, []);
  assert.deepEqual(sheet.exercises[0].items[0].key, ['gap']);
});

test('export as text and read it back gives the same words and sets', () => {
  const p = V.readVocabFile(sample);
  const a = V.importIntoBank(V.emptyBank(), p, {});
  const back = V.readVocabFile(V.exportSourceText(a.bank, a.sourceId));
  assert.deepEqual(back.problems, []);
  const pick = list => list.map(w => [w.head, w.pos, w.ipa, w.en, w.vi, w.section]);
  assert.deepEqual(pick(back.words), pick(p.words));
  assert.deepEqual(back.sets.map(s => s.items.map(i => [i.text, i.answer])), p.sets.map(s => s.items.map(i => [i.text, i.answer])));
  assert.deepEqual(back.sets[0].distractors, p.sets[0].distractors);
});

test('backup and restore', () => {
  const a = V.importIntoBank(V.emptyBank(), V.readVocabFile(sample), {});
  const file = V.backupOf(a.bank, '2026-12-31');
  const back = V.readBackup(file);
  assert.deepEqual(back, JSON.parse(JSON.stringify(a.bank)));
  const merged = V.mergeBackup(a.bank, back);
  assert.equal(merged.bank.words.length, 8, 'restoring the same backup doubles nothing');
  assert.throws(() => V.readBackup('{"kind":"something else"}'), /not a word bank backup/);
  assert.throws(() => V.readBackup('not json'), /not a word bank backup/);
  assert.throws(() => V.readBackup(JSON.stringify({ kind: V.BACKUP_KIND, version: 99 })), /newer version/);
});

test('the bank\'s database has the app\'s own name', () => {
  assert.equal(DB_NAME, 'english-handwriting-practice-bank');
});

test('IPA prints in Source Sans 3 in the Blueprint look (Barlow has no IPA letters)', () => {
  const fontkit = fontkitModule.default ?? fontkitModule;
  const fonts = {};
  for (const [key, path] of Object.entries(FONT_FILES)) fonts[key] = fontkit.create(readFileSync(new URL(`../${path}`, import.meta.url)));
  const sheet = readWorksheet('# IPA | B1\n@ match | Match the words with how they sound.\nexample: drought | /draʊt/\n1. ostracism | /ˈɒstrəsɪzəm/\n2. thereby | /ðeəˈbaɪ/\n');
  const layout = layoutWorksheet(sheet, { look: 'blueprint', measure: fontkitMeasure(fonts), covers: fontkitCovers(fonts) });
  const texts = layout.pages.flatMap(p => p.ops.filter(o => o.op === 'text'));
  const ipa = texts.filter(o => /[ɒɪʊθʃˈ]/.test(o.text));
  assert.ok(ipa.length >= 2);
  for (const o of ipa) assert.ok(!o.font.startsWith('bp'), `${o.text} is set in ${o.font}`);
  assert.ok(texts.some(o => o.font.startsWith('bp')), 'the rest stays in Barlow');
  for (const o of texts) assert.ok(fontkitCovers(fonts)(o.font, o.text), `${o.font} has every letter of ${o.text}`);
});

test('a file without PART headings still finds its sets and key', () => {
  const text = sample.split('\n').filter(l => !/^PART|VERSION/.test(l)).join('\n');
  const p = V.readVocabFile(text);
  assert.deepEqual(p.problems, []);
  assert.equal(p.words.length, 8);
  assert.equal(p.sets.length, 1);
  assert.equal(p.sets[0].items.length, 6);
});
