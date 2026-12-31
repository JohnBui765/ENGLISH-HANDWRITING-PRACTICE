// A run through the whole app in jsdom (npm install, then npm run smoke): pick exercises,
// copy the prompt, paste the sample, read it, preview and make the PDF. No real browser:
// canvas drawing and the Share sheet are not checked here.
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const root = new URL('../../', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8').replace(/<script type="module"[^>]*><\/script>/, '');
const dom = new JSDOM(html, { url: 'https://johnbui765.github.io/ENGLISH-HANDWRITING-PRACTICE/', pretendToBeVisual: true });
const { window } = dom;
for (const k of ['window', 'document', 'localStorage', 'navigator', 'Node', 'HTMLElement', 'Blob', 'File', 'location', 'confirm']) {
  try { globalThis[k] = window[k]; } catch { Object.defineProperty(globalThis, k, { value: window[k], configurable: true }); }
}
window.confirm = () => true;
globalThis.confirm = () => true;
window.matchMedia = () => ({ matches: false });
let copied = '';
Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async t => { copied = t; } } });
window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
window.URL.createObjectURL = () => 'blob:x';
// A canvas context that only counts what is drawn (jsdom has no canvas).
let drawnTexts = 0;
const noop = () => {};
window.HTMLCanvasElement.prototype.getContext = () => ({
  setTransform: noop, fillRect: noop, beginPath: noop, roundRect: noop, rect: noop, fill: noop, stroke: noop,
  arc: noop, moveTo: noop, lineTo: noop, ellipse: noop, fillText: () => { drawnTexts++; },
});
window.URL.revokeObjectURL = () => {};

// fetch: the app's own files from disk.
globalThis.fetch = async input => {
  const url = new URL(String(input), window.location.href);
  const path = url.protocol === 'file:' ? url : new URL(url.pathname.replace('/ENGLISH-HANDWRITING-PRACTICE/', ''), root);
  const bytes = readFileSync(path);
  return { ok: true, status: 200, text: async () => bytes.toString('utf8'), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
};
// A worker that runs in this process.
const { drawPdf } = await import('../../js/draw.js');
globalThis.Worker = class {
  constructor() { this.fonts = null; }
  postMessage(m) {
    if (m.fontBytes) this.fonts = m.fontBytes;
    drawPdf(m.layout, this.fonts, m.title).then(pdf => this.onmessage({ data: { type: 'done', pdf } }), e => this.onmessage({ data: { type: 'error', message: e.message } }));
  }
};

const errors = [];
window.addEventListener('error', e => errors.push(e.message));
process.on('unhandledRejection', e => errors.push(String(e)));
const $ = id => window.document.getElementById(id);
const wait = ms => new Promise(r => setTimeout(r, ms));
const click = el => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

await import('../../js/app.js');
for (let i = 0; i < 100 && !$('loading').hidden; i++) await wait(50);
assert.ok($('loading').hidden, `fonts did not load: ${$('loading').textContent}`);

// 1 · Vocab: the app opens here. jsdom has no IndexedDB, so the bank is kept in memory only.
assert.equal($('panel-vocab').hidden, false);
for (let i = 0; i < 40 && !/Word bank|word bank is empty|can't keep/.test($('bank-status').textContent); i++) await wait(25);
click($('vocab-import-open'));
click($('vocab-sample'));
assert.match($('vocab-check').textContent, /8 words/);
click([...$('vocab-check').querySelectorAll('button')].find(b => b.textContent === 'Save to the word bank'));
await wait(50);
assert.match($('bank-status').textContent, /Saved "At the market": 8 words, 1 set\./);
assert.equal($('vocab-words').querySelectorAll('.word').length, 8);
console.log(`Vocab: ${$('bank-status').textContent}`);
// 3 · Exercises: the bank's set becomes a worksheet that reads with no problem
click([...$('vocab-sources').querySelectorAll('button')].find(b => b.textContent === 'Print its sets'));
assert.equal($('panel-check').hidden, false);
click([...$('bank-sets').querySelectorAll('button')].find(b => b.textContent === 'Make the worksheet'));
assert.match($('check-result').textContent, /Everything reads well/);
click($('clear-file'));

// 2 · Grammar → Pick exercises: cards, filter, add two, preview one
click($('tab-grammar'));
assert.equal($('panel-pick').hidden, false);
assert.equal($('cards').children.length, 13);
click([...$('filters').children].find(b => b.textContent === 'Gaps'));
assert.equal($('cards').children.length, 4);
click([...$('filters').children].find(b => b.textContent.startsWith('All')));
click($('cards').querySelector('.add'));
click($('cards').children[1].querySelector('.card-open'));
assert.ok($('preview').hasAttribute('open'));
assert.equal($('preview-title').textContent, 'Verb in brackets');
assert.match($('preview-format').textContent, /@ verbs/);
click($('preview-answers'));
click($('preview-add'));
assert.equal($('tray-list').children.length, 2);
assert.ok(drawnTexts > 500, 'the cards and the preview were painted');
console.log('Pick: 13 cards painted, filter, preview, two exercises added');

// 2 · Ask an AI
click(document.querySelector('#panel-pick [data-step="ask"]'));
assert.equal($('panel-ask').hidden, false);
$('ask-topic').value = 'weather';
$('ask-topic').dispatchEvent(new window.Event('input'));
$('ask-target').value = 'humid, freezing, drizzle, gale, drought';
$('ask-target').dispatchEvent(new window.Event('input'));
const wordsBox = $('ask-list').querySelector('.words input');
wordsBox.value = 'humid, freezing, drizzle, gale, drought, mild, flood';
wordsBox.dispatchEvent(new window.Event('input'));
assert.equal($('ask-list').querySelector('.count input').value, '6', 'the item count follows the words');
click($('copy-prompt'));
await wait(20);
assert.match(copied, /@ gapbox \| /);
assert.match(copied, /@ verbs \| /);
assert.match(copied, /Topic: weather/);
assert.match(copied, /Target for this exercise: humid, freezing, drizzle, gale, drought, mild, flood\./);
assert.match(copied, /\(from my course material\)\nhumid, freezing, drizzle, gale, drought/);
assert.match($('ask-status').textContent, /Copied/);
console.log(`Ask an AI: prompt copied (${copied.length} characters)`);

// 3 · Exercises: a file with a problem, then the sample
click($('tab-check'));
$('file-text').value = '# Bad | B1\n@ gapbox | Fill.\n1. No gap here.\n2. A [cat] sat.';
click($('read'));
assert.match($('check-result').textContent, /No \[gap\]/);
click([...$('check-result').querySelectorAll('button')].find(b => b.textContent === 'Copy fix-it prompt'));
await wait(20);
assert.match(copied, /line 3: No \[gap\]/);
click($('try-sample'));
assert.match($('check-result').textContent, /Everything reads well/);
console.log('Check: problems shown, fix-it prompt copied, sample reads well');

// 4 · Print
click($('tab-print'));
assert.equal($('pages').children.length, 3);
$('print-version').value = 'teacher';
$('print-version').dispatchEvent(new window.Event('change'));
assert.equal($('pages').children.length, 2);
click($('make-pdf'));
for (let i = 0; i < 100 && $('save-pdf').hidden; i++) await wait(50);
assert.match($('print-status').textContent, /Done: Weather and the present perfect_teacher\.pdf/);
console.log(`Print: ${$('print-status').textContent}`);

// The state is saved under the app's own key only.
assert.deepEqual(Object.keys(window.localStorage), ['english-handwriting-practice.state']);
assert.deepEqual(errors, []);
console.log('Smoke test passed');
process.exit(0);
