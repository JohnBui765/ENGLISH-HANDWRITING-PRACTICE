// The screen: four tabs (Vocab, Grammar = Pick + Ask an AI, Exercises = the worksheet file and the
// word bank's sets, Print), the gallery's preview window, the worksheet tray and the page review.
// Browser only. Builds the DOM with h() (no HTML strings with data).

import { APP_NAME } from './config.js';
import { TYPES, GROUPS, typeById, blockName } from './types.js';
import { readWorksheet, printedExercises, totalMarks, exerciseMarks, hasPrintable } from './format.js';
import { layoutWorksheet, PAGE_W, PAGE_H } from './layout.js';
import { buildPrompt, fixPrompt, LEVELS, suggestedInstruction, targetWords } from './prompt.js';
import { loadState, saveState, copyText, saveFile, safeFileName } from './store.js';
import { loadFonts } from './fonts.js';
import { paintPage } from './paint.js';
import { makePdf } from './pdf-maker.js';
import { loadBank, saveChanges } from './bank.js';
import { readVocabFile, importIntoBank, removeSource, addWords, updateWord, deleteWord, renameSource, sourceWords,
  setsWorksheet, exportSourceText, backupOf, readBackup, mergeBackup, emptyBank, wordKey } from './vocab.js';

const $ = id => document.getElementById(id);
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

const state = loadState();
const texts = { common: '', types: {}, samples: {} };
let fonts = null;          // { bytes, measure, covers }
let sheet = null;          // the worksheet read on Check
let lastPdf = null;        // { blob, name }
let filter = 'all';
let previewType = null;
let previewAnswers = false;
const save = () => saveState(state);
const uid = () => Math.random().toString(36).slice(2, 9);

// ---------------------------------------------------------------- tabs
// state.tab is a panel: vocab, pick, ask, check (3 · Exercises) or print. The Grammar tab shows
// pick or ask, whichever was open last.
const PANELS = ['vocab', 'pick', 'ask', 'check', 'print'];
function showTab(name) {
  if (name === 'grammar') name = state.grammarStep === 'ask' ? 'ask' : 'pick';
  if (!PANELS.includes(name)) name = 'vocab';
  state.tab = name;
  if (name === 'pick' || name === 'ask') state.grammarStep = name;
  save();
  const top = name === 'pick' || name === 'ask' ? 'grammar' : name;
  for (const tab of document.querySelectorAll('[data-tab]')) tab.setAttribute('aria-selected', String(tab.dataset.tab === top));
  for (const b of document.querySelectorAll('[data-step]')) b.classList.toggle('on', b.dataset.step === name);
  for (const id of PANELS) $(`panel-${id}`).hidden = id !== name;
  $('tray').hidden = name !== 'pick';
  document.body.classList.toggle('wide-print', name === 'print');
  if (name === 'vocab') renderVocab();
  if (name === 'ask') renderAsk();
  if (name === 'check') renderCheck();
  if (name === 'print') renderPrint();
}

// ---------------------------------------------------------------- 1 · Pick
function sampleSheet(typeId) {
  return readWorksheet(texts.samples[typeId] || '');
}

function layoutFor(s, extra = {}) {
  return layoutWorksheet(s, { ...state.print, ...extra, measure: fonts.measure, covers: fonts.covers });
}

function renderFilters() {
  const box = $('filters');
  box.replaceChildren(...[{ id: 'all', name: `All ${TYPES.length}` }, ...GROUPS].map(g =>
    h('button', { class: g.id === filter ? 'chip on' : 'chip', text: g.name, onclick: () => { filter = g.id; renderFilters(); renderCards(); } })));
}

function pickedCount(typeId) {
  return state.picked.filter(p => p.type === typeId).length;
}

function renderCards() {
  const box = $('cards');
  const shown = TYPES.filter(t => filter === 'all' || t.group === filter);
  box.replaceChildren(...shown.map(type => {
    const canvas = h('canvas', { class: 'thumb', 'aria-hidden': 'true' });
    const n = pickedCount(type.id);
    const card = h('article', { class: n ? 'card picked-card' : 'card' },
      h('button', { class: 'card-open', 'aria-label': `See a sample of ${type.name}`, onclick: () => openPreview(type.id) }, canvas),
      h('div', { class: 'card-foot' },
        h('div', {}, h('h3', { text: type.name }), h('p', { class: 'hint', text: type.reference ? `${type.count} rules · printed before the exercises` : `${GROUPS.find(g => g.id === type.group).name} · ${type.count} ${type.id === 'cloze' ? 'gaps' : 'items'} · answer key` })),
        h('button', { class: n ? 'add on' : 'add', 'aria-label': n ? `${type.name} is on your worksheet: add another` : `Add ${type.name}`,
          text: n ? `✓ ${n > 1 ? n : ''}`.trim() : '+', onclick: () => addType(type.id) })));
    if (fonts) {
      const s = sampleSheet(type.id);
      const layout = layoutFor(s, { version: 'student', nameLine: false, marks: false, colour: 'colour', edges: 'full', handout: '' });
      const width = Math.min(300, box.clientWidth ? Math.floor(box.clientWidth / Math.max(1, Math.floor(box.clientWidth / 260))) - 24 : 260);
      paintPage(canvas, layout.pages[0], width, 0.36);
    }
    return card;
  }));
}

function addType(typeId, settings = null) {
  const type = typeById(typeId);
  const defaults = Object.fromEntries(type.settings.map(s => [s.key, s.value]));
  state.picked.push({ id: uid(), type: typeId, count: type.count, settings: settings || defaults });
  save();
  renderCards();
  renderTray();
}

function renderTray() {
  $('tray-count').textContent = state.picked.length ? `${state.picked.length} exercise(s)` : 'empty: add exercises with +';
  $('tray-list').replaceChildren(...state.picked.map((p, i) => pickedRow(p, i, true)));
  $('tray-next').disabled = !state.picked.length;
}

function pickedRow(p, i, compact) {
  const type = typeById(p.type);
  const count = h('input', { type: 'number', min: '1', max: '30', value: String(p.count), 'aria-label': `Items in ${type.name}`,
    onchange: e => { p.count = Math.max(1, Math.min(30, Number(e.target.value) || type.count)); e.target.value = p.count; save(); } });
  const move = d => {
    const j = i + d;
    if (j < 0 || j >= state.picked.length) return;
    [state.picked[i], state.picked[j]] = [state.picked[j], state.picked[i]];
    save(); renderTray(); renderAsk(); renderCards();
  };
  return h('li', {},
    h('span', { class: 'name', text: type.name }),
    h('label', { class: 'count' }, count, ` ${type.unit || (type.id === 'cloze' ? 'gaps' : 'items')}`),
    h('button', { class: 'icon', 'aria-label': 'Move up', text: '↑', onclick: () => move(-1) }),
    h('button', { class: 'icon', 'aria-label': 'Move down', text: '↓', onclick: () => move(1) }),
    h('button', { class: 'icon', 'aria-label': `Remove ${type.name}`, text: '✕', onclick: () => { state.picked.splice(i, 1); save(); renderTray(); renderAsk(); renderCards(); } }));
}

// The preview window: a sample page, Student / Answers, the format, the settings.
const previewSettings = {};
function openPreview(typeId) {
  previewType = typeId;
  previewAnswers = false;
  const type = typeById(typeId);
  for (const s of type.settings) previewSettings[s.key] = s.value;
  $('preview-title').textContent = type.name;
  const sample = (texts.samples[typeId] || '').split('\n').filter(l => /^\s*(@|words:|text:|example:|1\.|2\.|extra:|box:|- )/.test(l)).slice(0, type.reference ? 8 : 5)
    .map(l => (l.length > 90 ? l.slice(0, 88) + ' …' : l));
  $('preview-format').textContent = sample.join('\n');
  const settingsBox = $('preview-settings');
  settingsBox.replaceChildren(...type.settings.map(s => h('label', {}, s.label,
    s.text ? h('input', { type: 'text', value: s.value, placeholder: 'the topic\'s grammar point', oninput: e => { previewSettings[s.key] = e.target.value; } })
      : h('select', { onchange: e => { previewSettings[s.key] = e.target.value; } }, ...s.choices.map(c => h('option', { value: c, text: c, selected: c === s.value }))))));
  settingsBox.hidden = !type.settings.length;
  paintPreview();
  const dialog = $('preview');
  if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
}

function paintPreview() {
  $('preview-student').classList.toggle('on', !previewAnswers);
  $('preview-answers').classList.toggle('on', previewAnswers);
  const box = $('preview-page');
  if (!fonts) return;
  const layout = layoutFor(sampleSheet(previewType), { version: previewAnswers ? 'teacher' : 'student', nameLine: false, marks: false, colour: 'colour', edges: 'full', handout: '' });
  const canvas = h('canvas', { class: 'page' });
  box.replaceChildren(canvas);
  paintPage(canvas, layout.pages[0], Math.min(560, (box.clientWidth || 340)), 0.62);
}

function closePreview() {
  const dialog = $('preview');
  if (dialog.close) dialog.close(); else dialog.removeAttribute('open');
}

// ---------------------------------------------------------------- 2 · Ask an AI
function renderAsk() {
  const a = state.ask;
  $('ask-title').value = a.title;
  $('ask-level').value = a.level;
  $('ask-topic').value = a.topic;
  $('ask-target').value = a.target || '';
  for (const r of document.querySelectorAll('input[name="ask-source"]')) r.checked = r.value === a.source;
  $('ask-text-label').hidden = a.source !== 'text';
  $('ask-text').value = a.sourceText;
  $('ask-variety').value = a.variety;
  $('ask-list').replaceChildren(...state.picked.map((p, i) => {
    const li = pickedRow(p, i, false);
    li.append(h('span', { class: 'hint wide', text: suggestedInstruction(p.type, p.count, p.settings) }));
    li.append(h('label', { class: 'words' }, 'Words for this exercise (optional)',
      h('input', { type: 'text', value: p.words || '', placeholder: 'e.g. comedy, thriller, horror', oninput: e => {
        p.words = e.target.value;
        const n = targetWords(p.words).length;
        if (n && !typeById(p.type).reference) {
          // The example uses one of the words too (match and cloze have no example line).
          p.count = Math.max(1, Math.min(30, ['match', 'cloze'].includes(p.type) ? n : n - 1));
          const count = li.querySelector('.count input');
          if (count) count.value = p.count;
        }
        save();
      } })));
    return li;
  }));
  $('ask-empty').hidden = state.picked.length > 0;
  $('copy-prompt').disabled = !state.picked.length || !texts.common;
}

function readAskFields() {
  const a = state.ask;
  a.title = $('ask-title').value;
  a.level = $('ask-level').value;
  a.topic = $('ask-topic').value;
  a.target = $('ask-target').value;
  a.source = (document.querySelector('input[name="ask-source"]:checked') || {}).value || 'nothing';
  a.sourceText = $('ask-text').value;
  a.variety = $('ask-variety').value;
  $('ask-text-label').hidden = a.source !== 'text';
  save();
}

function copyPrompt() {
  readAskFields();
  const prompt = buildPrompt(texts, { ...state.ask, picked: state.picked });
  $('prompt-fallback').hidden = true;
  copyText(prompt, $('prompt-fallback'), () => {
    $('ask-status').textContent = `Copied (${Math.round(prompt.length / 100) / 10} KB). Paste it into ChatGPT, Gemini or Claude${state.ask.source === 'pages' ? ' with your pages' : ''}. When the AI answers, copy its whole answer and paste it on 3 · Exercises.`;
  });
}

// ---------------------------------------------------------------- 3 · Exercises
function readFile(text, name) {
  state.file = { name: name || state.file.name || '', text };
  $('file-text').value = text;
  save();
  sheet = text.trim() ? readWorksheet(text) : null;
  lastPdf = null;
  renderCheck();
}

function renderCheck() {
  renderBankSets();
  const box = $('check-result');
  if ($('file-text').value !== state.file.text) $('file-text').value = state.file.text;
  if (!sheet && state.file.text.trim()) sheet = readWorksheet(state.file.text);
  if (!sheet) { box.replaceChildren(); return; }
  if (sheet.refused) {
    box.replaceChildren(h('p', { class: 'problem red', text: sheet.refused }));
    return;
  }
  const printed = printedExercises(sheet);
  const blocks = sheet.exercises.filter(ex => ex.ref && !ex.leftOut);
  const reds = sheet.problems.filter(p => p.level === 'red');
  const oranges = sheet.problems.filter(p => p.level === 'orange');
  const summary = h('div', { class: 'summary' },
    h('h2', { text: sheet.title }),
    h('p', { text: [sheet.level, sheet.subtitle, blocks.length ? 'a grammar reference page' : '', `${printed.length} exercise(s)`, `${printed.reduce((n, ex) => n + ex.items.length, 0)} items`, `${totalMarks(sheet)} marks`].filter(Boolean).join(' · ') }),
    h('p', { class: reds.length ? 'problem red' : oranges.length ? 'problem orange' : 'problem ok',
      text: reds.length ? `${reds.length} line(s) can't be printed (red) and ${oranges.length} to check (orange).`
        : oranges.length ? `Everything prints. ${oranges.length} thing(s) to check (orange).` : 'Everything reads well. Go to 4 · Print.' }));
  const list = h('ol', { class: 'exercises' }, ...sheet.exercises.map(ex => ex.unknown
    ? h('li', { class: 'left-out', text: `“${ex.unknown}”: not a type this app knows (left out)` })
    : ex.ref ? h('li', { class: ex.leftOut ? 'left-out' : null }, h('strong', { text: `Grammar page: ${blockName(ex.type)}` }), ex.leftOut ? ' (left out)' : '', h('br'), h('span', { class: 'hint', text: ex.instruction }))
      : h('li', {}, h('strong', { text: typeById(ex.type).name }), ` · ${ex.items.length} ${ex.type === 'cloze' ? 'gaps' : 'items'} · ${exerciseMarks(ex)} marks`, h('br'), h('span', { class: 'hint', text: ex.instruction }))));
  const problems = sheet.problems.length ? h('ul', { class: 'problems' }, ...sheet.problems.map(p =>
    h('li', { class: `problem ${p.level}` }, p.line ? h('span', { class: 'line', text: `Line ${p.line}` }) : null, p.message))) : null;
  const actions = h('div', { class: 'actions' },
    sheet.problems.length ? h('button', { text: 'Copy fix-it prompt', onclick: () => {
      $('fix-fallback').hidden = true;
      copyText(fixPrompt(state.file.text, sheet.problems), $('fix-fallback'), () => { $('check-status').textContent = 'Copied. Paste it into the same AI chat, then paste the corrected file here and press Read.'; });
    } }) : null,
    hasPrintable(sheet) ? h('button', { class: 'primary', text: 'Next: Print', onclick: () => showTab('print') }) : null);
  box.replaceChildren(summary, problems || '', list, actions, h('p', { id: 'check-status', class: 'status', role: 'status' }));
}

// ---------------------------------------------------------------- 4 · Print
function readPrintFields() {
  const p = state.print;
  p.version = $('print-version').value;
  p.look = $('print-look').value;
  p.handout = $('print-handout').value;
  p.colour = $('print-colour').value;
  p.edges = $('print-edges').value;
  p.badge = $('print-badge').value;
  p.nameLine = $('print-name').checked;
  p.marks = $('print-marks').checked;
  p.zoom = $('print-zoom').value;
  save();
}

let currentLayout = null;
function renderPrint() {
  const p = state.print;
  $('print-version').value = p.version;
  $('print-look').value = p.look === 'classic' ? 'classic' : 'blueprint';
  $('print-handout').value = p.handout || '';
  $('print-colour-label').hidden = p.look !== 'classic';   // the blueprint look is black and grey only
  $('print-colour').value = p.colour;
  $('print-edges').value = p.edges;
  $('print-badge').value = p.badge;
  $('print-name').checked = p.nameLine;
  $('print-marks').checked = p.marks;
  $('print-zoom').value = ['fit', '1.25', '1.5', '2'].includes(String(p.zoom)) ? String(p.zoom) : 'fit';
  const pagesBox = $('pages');
  sheet = state.file.text.trim() ? readWorksheet(state.file.text) : null;
  if (!sheet || sheet.refused || !hasPrintable(sheet)) {
    currentLayout = null;
    pagesBox.replaceChildren();
    $('print-status').textContent = 'Nothing to print yet: make a worksheet on 3 · Exercises.';
    $('make-pdf').disabled = true;
    return;
  }
  if (!fonts) return;
  // Read again so every layout starts from the file (the layout notes shuffles on items).
  currentLayout = layoutWorksheet(sheet, { ...p, measure: fonts.measure, covers: fonts.covers });
  if (!currentLayout.pages.length) {
    pagesBox.replaceChildren();
    $('print-status').textContent = 'This file has only a grammar page, so it has no answer key: choose Student pages.';
    $('make-pdf').disabled = true;
    currentLayout = null;
    return;
  }
  $('make-pdf').disabled = false;
  $('print-status').textContent = `${currentLayout.pages.length} page(s)${currentLayout.keyStart !== null && currentLayout.studentPages ? `; the answer key starts on page ${currentLayout.keyStart + 1}` : ''}.`;
  const fit = Math.min(1000, Math.max(280, (pagesBox.clientWidth || 360) - 4));
  const zoom = Number(state.print.zoom) || 1;
  const width = Math.round(fit * (state.print.zoom === 'fit' ? 1 : zoom));
  pagesBox.replaceChildren(...currentLayout.pages.map((page, i) => {
    const canvas = h('canvas', { class: 'page', 'aria-label': `Page ${i + 1}` });
    paintPage(canvas, page, width);
    return h('figure', {}, canvas, h('figcaption', { text: `Page ${i + 1} of ${currentLayout.pages.length}` }));
  }));
}

function pdfName() {
  const suffix = { 'student+key': '', student: '_student', key: '_key', teacher: '_teacher' }[state.print.version] || '';
  return `${safeFileName(sheet ? sheet.title : 'Worksheet')}${suffix}.pdf`;
}

async function onMakePdf() {
  if (!currentLayout) renderPrint();
  if (!currentLayout) return;
  $('make-pdf').disabled = true;
  $('save-pdf').hidden = true;
  $('print-status').textContent = 'Making the PDF…';
  try {
    const bytes = await makePdf(currentLayout, sheet.title, fonts.bytes);
    lastPdf = { blob: new Blob([bytes], { type: 'application/pdf' }), name: pdfName() };
    $('print-status').textContent = `Done: ${lastPdf.name}, ${currentLayout.pages.length} page(s). Press Save PDF.`;
    $('save-pdf').hidden = false;
  } catch (error) {
    $('print-status').textContent = `The PDF could not be made: ${error.message}`;
  } finally {
    $('make-pdf').disabled = false;
  }
}

// ---------------------------------------------------------------- 1 · Vocab (the word bank)
let bank = emptyBank();
let bankState = 'loading';     // loading | ready | memory (could not open: nothing is kept)
let bankError = '';
let pendingImport = null;      // { parsed, text, name }
let editingWord = null;
let editingSource = null;

async function openBank() {
  try {
    bank = await loadBank();
    bankState = 'ready';
  } catch (error) {
    bankState = 'memory';
    bankError = error.message;
  }
  if (state.tab === 'vocab') renderVocab();
  if (state.tab === 'check') renderBankSets();
}

// Keep a result of js/vocab.js: in memory at once, on the device when it can.
async function commit(result, message) {
  bank = result.bank;
  let text = message || '';
  if (bankState === 'ready') {
    try { await saveChanges(result.changes); } catch (error) { text = `${text} It could not be saved on this device: ${error.message}`.trim(); }
  }
  renderVocab();
  if (text) $('bank-status').textContent = text;
}

const sourceById = id => bank.sources.find(s => s.id === id);
const shortDate = iso => { try { return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };

function bankSummary() {
  if (bankState === 'loading') return 'Opening your word bank…';
  const n = bank.words.length;
  const base = n ? `Word bank: ${n} word${n === 1 ? '' : 's'} in ${bank.sources.length} source${bank.sources.length === 1 ? '' : 's'}.` : 'Your word bank is empty: import a word list or add words.';
  if (bankState === 'memory') return `${base} This browser can't keep a word bank (${bankError}), so it is lost when you close the app: back it up.`;
  return base;
}

function renderVocab() {
  if ($('panel-vocab').hidden) return;
  if (!$('bank-status').dataset.keep) $('bank-status').textContent = bankSummary();
  delete $('bank-status').dataset.keep;
  $('bank-backup').disabled = !bank.words.length;
  renderSources();
  renderWordFilter();
  renderWords();
  const pick = $('vocab-add-source');
  const keep = pick.value;
  pick.replaceChildren(h('option', { value: '', text: 'My words (a new source)' }), ...bank.sources.map(s => h('option', { value: s.id, text: s.title })));
  if ([...pick.options].some(o => o.value === keep)) pick.value = keep;
}

function sentencesBySource(id) {
  return bank.sentences.filter(t => t.sourceId === id).length;
}

function renderSources() {
  $('vocab-sources').replaceChildren(...bank.sources.slice().sort((a, b) => String(b.importedAt).localeCompare(String(a.importedAt))).map(s => {
    const n = s.wordOrder.length;
    const sets = s.sets.length;
    const info = [`${n} word${n === 1 ? '' : 's'}`, s.sections.filter(Boolean).length ? `${s.sections.filter(Boolean).length} headings` : '',
      sets ? `${sets} set${sets === 1 ? '' : 's'} (${sentencesBySource(s.id)} sentences)` : '', shortDate(s.importedAt)].filter(Boolean).join(' · ');
    if (editingSource === s.id) {
      const title = h('input', { type: 'text', value: s.title, 'aria-label': 'Title' });
      const label = h('input', { type: 'text', value: s.label || '', placeholder: 'e.g. Reading Passage 2', 'aria-label': 'Label' });
      const level = h('select', { 'aria-label': 'Level' }, h('option', { value: '', text: 'No level' }), ...LEVELS.map(l => h('option', { value: l, text: l, selected: l === s.level })));
      return h('div', { class: 'source on' }, h('div', { class: 'source-edit' },
        h('label', {}, 'Title', title), h('label', {}, 'Label (printed under the title)', label), h('label', {}, 'Level', level)),
        h('div', { class: 'actions' },
          h('button', { class: 'primary', text: 'Save', onclick: () => { editingSource = null; commit(renameSource(bank, s.id, { title: title.value, label: label.value, level: level.value })); } }),
          h('button', { text: 'Cancel', onclick: () => { editingSource = null; renderVocab(); } })));
    }
    return h('div', { class: `source${state.vocab.show === s.id ? ' on' : ''}` },
      h('h3', { text: s.title }),
      h('span', { class: 'hint', text: [s.label, s.level].filter(Boolean).join(' · ') }),
      h('span', { class: 'hint', text: info }),
      h('div', { class: 'actions' },
        h('button', { text: state.vocab.show === s.id ? 'Show all words' : 'Show its words', onclick: () => { state.vocab.show = state.vocab.show === s.id ? 'all' : s.id; state.vocab.section = ''; save(); renderVocab(); } }),
        sets ? h('button', { text: 'Print its sets', onclick: () => { state.bankPick = { sourceId: s.id, sets: s.sets.map((x, i) => i) }; save(); showTab('check'); } }) : null,
        h('button', { text: 'Edit', onclick: () => { editingSource = s.id; renderVocab(); } }),
        h('button', { text: 'Save as text', onclick: () => saveFile(new Blob([exportSourceText(bank, s.id)], { type: 'text/plain;charset=utf-8' }), `${safeFileName(s.title)}.txt`) }),
        h('button', { class: 'quiet', text: 'Delete', onclick: () => {
          if (!confirm(`Delete "${s.title}" from the word bank? Its ${n} word(s) and ${sentencesBySource(s.id)} sentence(s) go too (words that other sources also have stay).`)) return;
          if (state.vocab.show === s.id) state.vocab.show = 'all';
          commit(removeSource(bank, s.id), `Deleted "${s.title}".`);
        } })));
  }));
}

function renderWordFilter() {
  const show = $('vocab-show');
  if (state.vocab.show !== 'all' && !sourceById(state.vocab.show)) state.vocab.show = 'all';
  show.replaceChildren(h('option', { value: 'all', text: 'All sources' }), ...bank.sources.map(s => h('option', { value: s.id, text: s.title })));
  show.value = state.vocab.show;
  if ($('vocab-search').value !== state.vocab.search) $('vocab-search').value = state.vocab.search;
  const source = sourceById(state.vocab.show);
  const sections = source ? source.sections.filter(Boolean) : [];
  if (!sections.includes(state.vocab.section)) state.vocab.section = '';
  $('vocab-sections').replaceChildren(...(sections.length > 1 ? [h('button', { class: `chip${state.vocab.section ? '' : ' on'}`, text: 'All', onclick: () => { state.vocab.section = ''; save(); renderVocab(); } }),
    ...sections.map(sec => h('button', { class: `chip${state.vocab.section === sec ? ' on' : ''}`, text: sec, onclick: () => { state.vocab.section = sec; save(); renderVocab(); } }))] : []));
}

const MAX_WORDS = 400;
function renderWords() {
  const box = $('vocab-words');
  const counts = new Map();
  for (const t of bank.sentences) if (t.wordId) counts.set(t.wordId, (counts.get(t.wordId) || 0) + 1);
  const q = state.vocab.search.trim().toLowerCase();
  const match = w => !q || [w.head, w.en, w.vi, ...(w.senses || []).flatMap(x => [x.en, x.vi])].some(t => String(t || '').toLowerCase().includes(q));
  const groups = [];
  const sources = state.vocab.show === 'all' ? bank.sources : [sourceById(state.vocab.show)].filter(Boolean);
  const seen = new Set();
  for (const s of sources) {
    for (const w of sourceWords(bank, s.id)) {
      if (state.vocab.show === 'all' && seen.has(w.id)) continue;
      if (state.vocab.section && w.section !== state.vocab.section) continue;
      if (!match(w)) continue;
      seen.add(w.id);
      const name = state.vocab.show === 'all' && bank.sources.length > 1 ? [s.title, w.section].filter(Boolean).join(' · ') : w.section;
      let g = groups[groups.length - 1];
      if (!g || g.name !== name) { g = { name, words: [] }; groups.push(g); }
      g.words.push(w);
    }
  }
  let shown = 0;
  const out = [];
  for (const g of groups) {
    if (shown >= MAX_WORDS) break;
    if (g.name) out.push(h('h3', { text: `${g.name} · ${g.words.length}` }));
    for (const w of g.words) {
      if (shown++ >= MAX_WORDS) break;
      out.push(editingWord === w.id ? wordEditor(w) : h('button', { class: 'word', onclick: () => { editingWord = w.id; renderWords(); } },
        counts.get(w.id) ? h('span', { class: 'count', text: `${counts.get(w.id)} sentence${counts.get(w.id) === 1 ? '' : 's'}` }) : null,
        h('span', { class: 'head', text: w.head }), ' ', h('span', { class: 'pos', text: `(${w.pos})` }), w.ipa ? h('span', { class: 'ipa', text: ` /${w.ipa}/` }) : null,
        h('span', { class: 'en', text: w.en }), w.vi ? h('span', { class: 'vi', text: w.vi }) : null,
        ...(w.senses || []).map(x => h('span', { class: 'en', text: `also: ${x.en}${x.vi ? ` | ${x.vi}` : ''}` }))));
    }
  }
  const total = groups.reduce((n, g) => n + g.words.length, 0);
  if (total > MAX_WORDS) out.push(h('p', { class: 'hint', text: `Showing ${MAX_WORDS} of ${total} words: choose a source or search to see the rest.` }));
  if (!total && bank.words.length) out.push(h('p', { class: 'hint', text: 'No word matches.' }));
  box.replaceChildren(...out);
}

function wordEditor(w) {
  const field = (label, value) => { const input = h('input', { type: 'text', value: value || '' }); return [h('label', {}, label, input), input]; };
  const [l1, head] = field('Word', w.head);
  const [l2, pos] = field('Part of speech', w.pos);
  const [l3, ipa] = field('IPA', w.ipa);
  const [l4, en] = field('English', w.en);
  const [l5, vi] = field('Vietnamese', w.vi);
  return h('div', { class: 'word-edit' }, l1, l2, l3, l4, l5, h('div', { class: 'actions' },
    h('button', { class: 'primary', text: 'Save', onclick: () => {
      const key = wordKey(head.value, pos.value);
      if (key !== w.key && bank.words.some(x => x.key === key && x.id !== w.id) && !confirm('Another word in the bank has this word and part of speech. Keep both?')) return;
      editingWord = null;
      commit(updateWord(bank, w.id, { head: head.value, pos: pos.value, ipa: ipa.value, en: en.value, vi: vi.value }));
    } }),
    h('button', { text: 'Cancel', onclick: () => { editingWord = null; renderWords(); } }),
    h('button', { class: 'quiet', text: 'Delete word', onclick: () => {
      if (!confirm(`Delete "${w.head}" from the word bank? Its sentences stay in their sets.`)) return;
      editingWord = null;
      commit(deleteWord(bank, w.id), `Deleted "${w.head}".`);
    } })));
}

// Import: read, show what was read, then save.
function readVocab(text, name = '') {
  pendingImport = text.trim() ? { parsed: readVocabFile(text), text, name } : null;
  renderVocabCheck();
}

function renderVocabCheck() {
  const box = $('vocab-check');
  if (!pendingImport) { box.replaceChildren(); return; }
  const { parsed } = pendingImport;
  const reds = parsed.problems.filter(p => p.level === 'red');
  const oranges = parsed.problems.filter(p => p.level === 'orange');
  const title = h('input', { type: 'text', value: parsed.title });
  const label = h('input', { type: 'text', value: parsed.label || '', placeholder: 'e.g. Reading Passage 2' });
  const level = h('select', {}, h('option', { value: '', text: 'No level' }), ...LEVELS.map(l => h('option', { value: l, text: l })));
  const sentences = parsed.sets.reduce((n, s) => n + s.items.length, 0);
  const known = parsed.words.filter(w => bank.words.some(x => x.key === wordKey(w.head, w.pos))).length;
  const same = () => bank.sources.find(s => s.title.trim().toLowerCase() === title.value.trim().toLowerCase());
  const sameNote = h('p', { class: 'hint' });
  const save = h('button', { class: 'primary', text: 'Save to the word bank', disabled: !parsed.words.length });
  const saveNew = h('button', { text: 'Save as a new source', hidden: true });
  const refresh = () => {
    const s = same();
    sameNote.textContent = s ? `"${s.title}" is already in your word bank: Save replaces it with this file.` : '';
    saveNew.hidden = !s;
  };
  title.addEventListener('input', refresh);
  const store = replace => {
    const s = replace ? same() : null;
    const result = importIntoBank(bank, { ...parsed, title: title.value.trim() || parsed.title, label: label.value.trim() }, { replaceId: s ? s.id : null, level: level.value, text: pendingImport.text });
    pendingImport = null;
    $('vocab-text').value = '';
    $('vocab-import').hidden = true;
    state.vocab.show = result.sourceId;
    state.vocab.section = '';
    save_();
    const extra = [result.report.merged.length ? `${result.report.merged.length} word(s) were already in the bank and were joined to it` : '',
      result.report.meanings.length ? `${result.report.meanings.length} of them with a second meaning kept: ${result.report.meanings.join(', ')}` : ''].filter(Boolean).join('; ');
    $('bank-status').dataset.keep = '1';
    commit(result, `Saved "${title.value.trim() || parsed.title}": ${parsed.words.length} words, ${parsed.sets.length} set${parsed.sets.length === 1 ? '' : 's'}.${extra ? ` ${extra}.` : ''}`);
  };
  save.addEventListener('click', () => store(true));
  saveNew.addEventListener('click', () => store(false));
  refresh();
  box.replaceChildren(
    h('div', { class: 'summary' },
      h('p', { text: [`${parsed.words.length} words`, parsed.sections.filter(Boolean).length ? `under ${parsed.sections.filter(Boolean).length} headings` : '',
        parsed.sets.length ? `${parsed.sets.length} sets with ${sentences} sentences and their answers` : 'no sets of sentences',
        known ? `${known} already in your bank` : ''].filter(Boolean).join(' · ') }),
      h('p', { class: reds.length ? 'problem red' : oranges.length ? 'problem orange' : 'problem ok',
        text: reds.length ? `${reds.length} line(s) can't be read (red) and ${oranges.length} to check (orange).`
          : oranges.length ? `Everything is read. ${oranges.length} thing(s) to check (orange).` : 'Everything reads well.' })),
    parsed.problems.length ? h('ul', { class: 'problems' }, ...parsed.problems.map(p => h('li', { class: `problem ${p.level}` }, p.line ? h('span', { class: 'line', text: `Line ${p.line}` }) : null, p.message))) : '',
    parsed.notes.length ? h('ul', { class: 'notes' }, ...parsed.notes.map(n => h('li', { text: n }))) : '',
    h('div', { class: 'form' }, h('label', {}, 'Title', title), h('label', {}, 'Label (printed under the title)', label), h('label', {}, 'Level', level)),
    sameNote,
    h('div', { class: 'actions' }, save, saveNew));
}
const save_ = () => saveState(state);

function addTypedWords() {
  const text = $('vocab-add-text').value;
  if (!text.trim()) return;
  const result = addWords(bank, $('vocab-add-source').value || null, text, { section: $('vocab-add-section').value.trim() });
  const bad = result.problems.map(p => p.message).join(' ');
  $('vocab-add-status').textContent = `${result.added} word(s) added.${bad ? ` ${bad}` : ''}`;
  if (!result.added) return;
  $('vocab-add-text').value = '';
  $('vocab-add-source').value = result.sourceId;
  commit(result);
}

async function restoreBackup(file) {
  let backup;
  try { backup = readBackup(await file.text()); } catch (error) { $('bank-status').textContent = error.message; return; }
  const titles = backup.sources.map(s => s.title).join(', ');
  if (!confirm(`Add ${backup.sources.length} source(s) and ${backup.words.length} word(s) from this backup (${titles})? A source that is already in the bank is replaced by the backup's copy.`)) return;
  $('bank-status').dataset.keep = '1';
  commit(mergeBackup(bank, backup), `Restored ${backup.sources.length} source(s).`);
}

// ---------------------------------------------------------------- 3 · Exercises: sets from the bank
function renderBankSets() {
  const box = $('bank-sets');
  const withSets = bank.sources.filter(s => s.sets.length);
  if (bankState === 'loading') { box.replaceChildren(h('p', { class: 'hint', text: 'Opening your word bank…' })); return; }
  if (!withSets.length) {
    box.replaceChildren(h('h2', { text: 'From your word bank' }), h('p', { class: 'hint', text: 'No sets of sentences yet: import a word list with sets on 1 · Vocab, and they appear here ready to print.' }));
    return;
  }
  const pick = state.bankPick;
  if (!withSets.some(s => s.id === pick.sourceId)) { pick.sourceId = ''; pick.sets = []; }
  const make = h('button', { class: 'primary', text: 'Make the worksheet', disabled: !pick.sets.length, onclick: makeBankWorksheet });
  box.replaceChildren(h('h2', { text: 'From your word bank' }),
    h('p', { class: 'hint', text: 'Tick the sets for one worksheet. They print as written: your sentences, your word box and your answers.' }),
    ...withSets.map(s => h('div', { class: 'bank-source' },
      h('h3', { text: s.title }),
      ...s.sets.map((set, i) => {
        const input = h('input', { type: 'checkbox', checked: pick.sourceId === s.id && pick.sets.includes(i), onchange: e => {
          if (pick.sourceId !== s.id) { pick.sourceId = s.id; pick.sets = []; }
          pick.sets = e.target.checked ? [...new Set([...pick.sets, i])].sort((a, b) => a - b) : pick.sets.filter(x => x !== i);
          save();
          renderBankSets();
        } });
        return h('label', { class: 'set-row' }, input, h('span', {}, `${set.name} · ${set.sentenceIds.length} sentences`, h('span', { class: 'hint', text: set.box.join(' · ') })));
      }),
      h('button', { text: 'Tick all', onclick: () => { state.bankPick = { sourceId: s.id, sets: s.sets.map((x, i) => i) }; save(); renderBankSets(); } }))),
    h('div', { class: 'actions' }, make));
}

function makeBankWorksheet() {
  const pick = state.bankPick;
  const source = sourceById(pick.sourceId);
  if (!source || !pick.sets.length) return;
  const text = setsWorksheet(bank, source.id, pick.sets);
  if (state.file.text.trim() && state.file.text !== text && !confirm('This replaces the worksheet file below. Go on?')) return;
  readFile(text, source.title);
  $('check-result').scrollIntoView({ block: 'start', behavior: 'smooth' });
}

// ---------------------------------------------------------------- 4 · Print: page review
let reviewIndex = 0;
function openReview(index = 0) {
  if (!currentLayout) renderPrint();
  if (!currentLayout || !fonts) return;
  reviewIndex = Math.max(0, Math.min(index, currentLayout.pages.length - 1));
  $('review').hidden = false;
  document.body.style.overflow = 'hidden';
  paintReview();
  $('review-close').focus();
}
function closeReview() {
  $('review').hidden = true;
  document.body.style.overflow = '';
}
function paintReview() {
  if ($('review').hidden || !currentLayout) return;
  const pages = currentLayout.pages;
  reviewIndex = Math.max(0, Math.min(reviewIndex, pages.length - 1));
  const area = $('review-page');
  const w = (area.clientWidth || window.innerWidth) - 24;
  const hgt = (area.clientHeight || window.innerHeight - 70) - 24;
  const width = Math.max(240, Math.floor(Math.min(w, hgt * PAGE_W / PAGE_H)));
  const canvas = h('canvas', { 'aria-label': `Page ${reviewIndex + 1}` });
  paintPage(canvas, pages[reviewIndex], width);
  area.replaceChildren(canvas);
  const isKey = currentLayout.keyStart !== null && reviewIndex >= currentLayout.keyStart;
  $('review-count').textContent = `Page ${reviewIndex + 1} of ${pages.length}${isKey ? ' · answer key' : ''}`;
  $('review-prev').disabled = reviewIndex === 0;
  $('review-next').disabled = reviewIndex >= pages.length - 1;
  $('review-key').hidden = currentLayout.keyStart === null || !currentLayout.studentPages;
  $('review-key').textContent = isKey ? 'First page' : 'Answer key';
}
function reviewStep(d) { reviewIndex += d; paintReview(); }

// ---------------------------------------------------------------- start
async function loadTexts() {
  const get = async path => {
    const r = await fetch(path);
    if (!r.ok) throw new Error(`Could not load ${path}`);
    return r.text();
  };
  texts.common = await get('prompts/common.txt');
  await Promise.all(TYPES.map(async t => {
    texts.types[t.id] = await get(`prompts/types/${t.id}.txt`);
    texts.samples[t.id] = await get(`samples/${t.id}.txt`);
  }));
  texts.samples.demo = await get('samples/demo.txt');
  texts.samples.vocab = await get('samples/vocab/word-list.txt');
}

function wire() {
  for (const tab of document.querySelectorAll('[data-tab]')) tab.addEventListener('click', () => showTab(tab.dataset.tab));
  $('ask-level').replaceChildren(...LEVELS.map(l => h('option', { value: l, text: l })));
  for (const id of ['ask-title', 'ask-topic', 'ask-target', 'ask-text']) $(id).addEventListener('input', readAskFields);
  for (const id of ['ask-level', 'ask-variety']) $(id).addEventListener('change', readAskFields);
  for (const r of document.querySelectorAll('input[name="ask-source"]')) r.addEventListener('change', readAskFields);
  $('copy-prompt').addEventListener('click', copyPrompt);
  for (const b of document.querySelectorAll('.select-all')) b.addEventListener('click', () => { const t = b.parentElement.querySelector('textarea'); t.focus(); t.select(); });
  $('tray-next').addEventListener('click', () => showTab('ask'));
  $('preview-close').addEventListener('click', closePreview);
  $('preview-student').addEventListener('click', () => { previewAnswers = false; paintPreview(); });
  $('preview-answers').addEventListener('click', () => { previewAnswers = true; paintPreview(); });
  $('preview-add').addEventListener('click', () => { addType(previewType, { ...previewSettings }); closePreview(); });
  $('read').addEventListener('click', () => readFile($('file-text').value));
  $('file-text').addEventListener('input', () => { state.file.text = $('file-text').value; save(); });
  $('open-file').addEventListener('click', () => $('file-input').click());
  $('file-input').addEventListener('change', async e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    readFile(await file.text(), file.name.replace(/\.[^.]+$/, ''));
    e.target.value = '';
  });
  $('save-file').addEventListener('click', () => {
    const text = $('file-text').value;
    if (!text.trim()) return;
    const title = (readWorksheet(text).title || 'Worksheet');
    saveFile(new Blob([text], { type: 'text/plain;charset=utf-8' }), `${safeFileName(title)}.txt`);
  });
  $('try-sample').addEventListener('click', () => readFile(texts.samples.demo, 'Sample'));
  $('clear-file').addEventListener('click', () => { if (!state.file.text || confirm('Clear the pasted file?')) { sheet = null; readFile(''); } });
  for (const id of ['print-version', 'print-look', 'print-handout', 'print-colour', 'print-edges', 'print-badge', 'print-name', 'print-marks', 'print-zoom']) {
    $(id).addEventListener('change', () => { readPrintFields(); $('save-pdf').hidden = true; renderPrint(); if (id === 'print-look') renderCards(); });
  }
  $('shuffle').addEventListener('click', () => { state.print.seed = (state.print.seed % 9999) + 1; save(); $('save-pdf').hidden = true; renderPrint(); });
  $('make-pdf').addEventListener('click', onMakePdf);
  $('save-pdf').addEventListener('click', () => { if (lastPdf) saveFile(lastPdf.blob, lastPdf.name).catch(err => { $('print-status').textContent = `Could not save: ${err.message}`; }); });
  // 1 · Vocab
  $('vocab-import-open').addEventListener('click', () => { $('vocab-import').hidden = false; $('vocab-add').hidden = true; $('vocab-text').focus(); });
  $('vocab-import-close').addEventListener('click', () => { $('vocab-import').hidden = true; pendingImport = null; renderVocabCheck(); });
  $('vocab-read').addEventListener('click', () => readVocab($('vocab-text').value));
  $('vocab-open').addEventListener('click', () => $('vocab-file').click());
  $('vocab-file').addEventListener('change', async e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const text = await file.text();
    $('vocab-text').value = text;
    readVocab(text, file.name);
    e.target.value = '';
  });
  $('vocab-sample').addEventListener('click', () => { $('vocab-text').value = texts.samples.vocab || ''; readVocab($('vocab-text').value, 'Sample'); });
  $('vocab-add-open').addEventListener('click', () => { $('vocab-add').hidden = false; $('vocab-import').hidden = true; $('vocab-add-text').focus(); });
  $('vocab-add-close').addEventListener('click', () => { $('vocab-add').hidden = true; });
  $('vocab-add-save').addEventListener('click', addTypedWords);
  $('vocab-show').addEventListener('change', e => { state.vocab.show = e.target.value; state.vocab.section = ''; save(); renderVocab(); });
  $('vocab-search').addEventListener('input', e => { state.vocab.search = e.target.value; save(); renderWords(); });
  $('bank-backup').addEventListener('click', () => {
    const day = new Date().toISOString().slice(0, 10);
    saveFile(new Blob([backupOf(bank)], { type: 'application/json' }), `Word bank ${day}.json`).catch(err => { $('bank-status').textContent = `Could not save: ${err.message}`; });
  });
  $('bank-restore').addEventListener('click', () => $('bank-restore-input').click());
  $('bank-restore-input').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; if (f) restoreBackup(f); e.target.value = ''; });
  // 2 · Grammar: its two steps
  for (const b of document.querySelectorAll('[data-step]')) b.addEventListener('click', () => showTab(b.dataset.step));
  // 4 · Print: review
  $('review-open').addEventListener('click', () => openReview(0));
  $('review-close').addEventListener('click', closeReview);
  $('review-prev').addEventListener('click', () => reviewStep(-1));
  $('review-next').addEventListener('click', () => reviewStep(1));
  $('review-key').addEventListener('click', () => { reviewIndex = reviewIndex >= currentLayout.keyStart ? 0 : currentLayout.keyStart; paintReview(); });
  document.addEventListener('keydown', e => {
    if ($('review').hidden) return;
    if (e.key === 'Escape') closeReview();
    else if (e.key === 'ArrowRight' || e.key === 'PageDown') reviewStep(1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') reviewStep(-1);
  });
  let touch = null;
  $('review-page').addEventListener('touchstart', e => { touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  $('review-page').addEventListener('touchend', e => {
    if (!touch || e.changedTouches.length !== 1 || (window.visualViewport && window.visualViewport.scale > 1.05)) { touch = null; return; }
    const dx = e.changedTouches[0].clientX - touch.x;
    const dy = e.changedTouches[0].clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) reviewStep(dx < 0 ? 1 : -1);
  });
  let resizeTimer = null;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (state.tab === 'pick') renderCards(); if (state.tab === 'print') renderPrint(); paintReview(); }, 250); });
}

async function main() {
  document.title = APP_NAME;
  wire();
  renderFilters();
  renderTray();
  showTab(state.tab || 'vocab');
  openBank();
  try {
    await loadTexts();
    fonts = await loadFonts();
    $('loading').hidden = true;
  } catch (error) {
    $('loading').textContent = `Something did not load: ${error.message}. Check the connection once, then the app works offline.`;
    return;
  }
  renderCards();
  showTab(state.tab || 'vocab');
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

main();
