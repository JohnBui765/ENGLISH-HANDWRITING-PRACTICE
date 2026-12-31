// The word bank on this device: IndexedDB, browser only. The data work is in js/vocab.js; this
// file only loads the records and writes the changes vocab.js returns, in one transaction.
//
// All of Two's web apps share one origin (johnbui765.github.io), so they share IndexedDB too:
// this app only ever opens the database named PREFIX + '-bank' and never touches any other.

import { PREFIX } from './config.js';
import { emptyBank } from './vocab.js';

export const DB_NAME = `${PREFIX}-bank`;
const DB_VERSION = 1;
const STORES = ['sources', 'words', 'sentences'];

let opening = null;

// Each version's changes, run in order for a database that is older (docs/VOCAB.md).
function upgrade(db, oldVersion) {
  if (oldVersion < 1) {
    for (const name of STORES) db.createObjectStore(name, { keyPath: 'id' });
  }
}

function open() {
  if (!opening) opening = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('This browser has no IndexedDB')); return; }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = event => upgrade(request.result, event.oldVersion);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();   // a newer version of the app is opening it
      resolve(db);
    };
    request.onerror = () => reject(request.error || new Error('The word bank could not be opened'));
    request.onblocked = () => reject(new Error('Close the app\'s other windows, then open it again'));
  });
  opening.catch(() => { opening = null; });
  return opening;
}

const done = tx => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error || new Error('The word bank could not be saved'));
  tx.onabort = () => reject(tx.error || new Error('The word bank could not be saved (is the device full?)'));
});

export async function loadBank() {
  const db = await open();
  const tx = db.transaction(STORES, 'readonly');
  const bank = emptyBank();
  await Promise.all(STORES.map(name => new Promise((resolve, reject) => {
    const r = tx.objectStore(name).getAll();
    r.onsuccess = () => { bank[name] = r.result || []; resolve(); };
    r.onerror = () => reject(r.error);
  })));
  return bank;
}

export async function saveChanges(changes) {
  const db = await open();
  const tx = db.transaction(STORES, 'readwrite');
  for (const name of STORES) {
    const store = tx.objectStore(name);
    for (const id of changes.del[name]) store.delete(id);
    for (const record of changes.put[name]) store.put(record);
  }
  await done(tx);
}
