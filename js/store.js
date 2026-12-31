// Saved state, saving files and copying text. Browser only.
// Every localStorage key starts with PREFIX + '.', and nothing else is ever read or deleted:
// all of Two's web apps share one origin (johnbui765.github.io).

import { PREFIX } from './config.js';

const KEY = `${PREFIX}.state`;

export const DEFAULT_STATE = {
  picked: [],                 // [{ id, type, count, settings, words }]
  ask: { title: '', level: 'B1', target: '', topic: '', source: 'nothing', sourceText: '', variety: 'British' },
  file: { name: '', text: '' },
  print: { version: 'student+key', look: 'blueprint', colour: 'colour', edges: 'full', handout: '', nameLine: true, marks: true, badge: 'Worksheet', seed: 1, zoom: 'fit' },
  vocab: { show: 'all', section: '', search: '' },   // 1 · Vocab: the word list's filter (the words are in IndexedDB, js/bank.js)
  bankPick: { sourceId: '', sets: [] },             // 3 · Exercises: the sets ticked for a worksheet
  grammarStep: 'pick',                               // 2 · Grammar shows pick or ask
  tab: 'vocab',
};

export function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!saved || typeof saved !== 'object') return structuredClone(DEFAULT_STATE);
    return {
      ...structuredClone(DEFAULT_STATE), ...saved,
      ask: { ...DEFAULT_STATE.ask, ...(saved.ask || {}) },
      file: { ...DEFAULT_STATE.file, ...(saved.file || {}) },
      print: { ...DEFAULT_STATE.print, ...(saved.print || {}) },
      vocab: { ...DEFAULT_STATE.vocab, ...(saved.vocab || {}) },
      bankPick: { sourceId: String((saved.bankPick || {}).sourceId || ''), sets: Array.isArray((saved.bankPick || {}).sets) ? saved.bankPick.sets.filter(Number.isInteger) : [] },
      picked: Array.isArray(saved.picked) ? saved.picked : [],
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;   // storage full or blocked: the app still works, it just won't remember
  }
}

// Copy text; if the browser refuses, show it in a box for copying by hand.
export function copyText(text, fallbackBox, onCopied) {
  const fallback = () => {
    fallbackBox.querySelector('textarea').value = text;
    fallbackBox.hidden = false;
    fallbackBox.scrollIntoView({ block: 'nearest' });
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(onCopied, fallback);
  else fallback();
}

// On a phone or tablet that can share this file (iPhone: Save to Files, Print, AirDrop).
function canShareFile(file) {
  const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  return Boolean(touch && navigator.canShare && navigator.canShare({ files: [file] }));
}

// Save a file. Must be called directly from a tap: iPhone only allows the Share sheet then.
export function saveFile(blob, fileName) {
  const file = new File([blob], fileName, { type: blob.type });
  if (canShareFile(file)) {
    return navigator.share({ files: [file], title: fileName }).catch(error => {
      if (error && error.name === 'AbortError') return;
      throw error;
    });
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return Promise.resolve();
}

// A file name Windows and iPhone accept.
export function safeFileName(name) {
  return String(name || 'Worksheet').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Worksheet';
}
