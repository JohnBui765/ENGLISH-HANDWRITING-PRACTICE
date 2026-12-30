// The screen: four tabs (Pick, Ask an AI, Check, Print), the gallery's preview window and the
// worksheet tray. Browser only. Builds the DOM with h() (no HTML strings with data).

import { APP_NAME } from './config.js';
import { TYPES, GROUPS, typeById, blockName } from './types.js';
import { readWorksheet, printedExercises, totalMarks, exerciseMarks, hasPrintable } from './format.js';
import { layoutWorksheet } from './layout.js';
import { buildPrompt, fixPrompt, LEVELS, suggestedInstruction, targetWords } from './prompt.js';
import { loadState, saveState, copyText, saveFile, safeFileName } from './store.js';
import { loadFonts } from './fonts.js';
import { paintPage } from './paint.js';
import { makePdf } from './pdf-maker.js';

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
function showTab(name) {
  state.tab = name;
  save();
  for (const tab of document.querySelectorAll('[data-tab]')) tab.setAttribute('aria-selected', String(tab.dataset.tab === name));
  for (const id of ['pick', 'ask', 'check', 'print']) $(`panel-${id}`).hidden = id !== name;
  $('tray').hidden = name !== 'pick';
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
    $('ask-status').textContent = `Copied (${Math.round(prompt.length / 100) / 10} KB). Paste it into ChatGPT, Gemini or Claude${state.ask.source === 'pages' ? ' with your pages' : ''}. When the AI answers, copy its whole answer and paste it on 3 · Check.`;
  });
}

// ---------------------------------------------------------------- 3 · Check
function readFile(text, name) {
  state.file = { name: name || state.file.name || '', text };
  $('file-text').value = text;
  save();
  sheet = text.trim() ? readWorksheet(text) : null;
  lastPdf = null;
  renderCheck();
}

function renderCheck() {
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
  const pagesBox = $('pages');
  sheet = state.file.text.trim() ? readWorksheet(state.file.text) : null;
  if (!sheet || sheet.refused || !hasPrintable(sheet)) {
    currentLayout = null;
    pagesBox.replaceChildren();
    $('print-status').textContent = 'Nothing to print yet: paste the AI\'s answer on 3 · Check.';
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
  const width = Math.min(620, (pagesBox.clientWidth || 360) - 4);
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
  for (const id of ['print-version', 'print-look', 'print-handout', 'print-colour', 'print-edges', 'print-badge', 'print-name', 'print-marks']) {
    $(id).addEventListener('change', () => { readPrintFields(); $('save-pdf').hidden = true; renderPrint(); if (id === 'print-look') renderCards(); });
  }
  $('shuffle').addEventListener('click', () => { state.print.seed = (state.print.seed % 9999) + 1; save(); $('save-pdf').hidden = true; renderPrint(); });
  $('make-pdf').addEventListener('click', onMakePdf);
  $('save-pdf').addEventListener('click', () => { if (lastPdf) saveFile(lastPdf.blob, lastPdf.name).catch(err => { $('print-status').textContent = `Could not save: ${err.message}`; }); });
  let resizeTimer = null;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (state.tab === 'pick') renderCards(); if (state.tab === 'print') renderPrint(); }, 250); });
}

async function main() {
  document.title = APP_NAME;
  wire();
  renderFilters();
  renderTray();
  showTab(state.tab || 'pick');
  try {
    await loadTexts();
    fonts = await loadFonts();
    $('loading').hidden = true;
  } catch (error) {
    $('loading').textContent = `Something did not load: ${error.message}. Check the connection once, then the app works offline.`;
    return;
  }
  renderCards();
  showTab(state.tab || 'pick');
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

main();
