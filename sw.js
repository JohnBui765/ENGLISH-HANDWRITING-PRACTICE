// The service worker: keeps a copy of every app file, so the app works with no connection.
//
// All of Two's web apps live on one web address (johnbui765.github.io), so they share the
// browser's cache storage. This app only ever opens or deletes caches whose names start with
// "english-handwriting-practice-", and never looks at the others.
//
// To publish a new version: run  node tools/update-sw.mjs  (it rewrites the lines between the
// markers below). A new version is used the next time the app is opened after all its
// windows have been closed.

const PREFIX = 'english-handwriting-practice-';
// PRECACHE-START (written by tools/update-sw.mjs; do not edit by hand)
const VERSION = '9d6558c7eb';
const PRECACHE = [
  "./",
  "index.html",
  "app.css",
  "manifest.webmanifest",
  "js/app.js",
  "js/bank.js",
  "js/config.js",
  "js/crossword.js",
  "js/draw.js",
  "js/drawing.js",
  "js/fonts.js",
  "js/format.js",
  "js/forms.js",
  "js/layout.js",
  "js/markup.js",
  "js/paint.js",
  "js/pdf-maker.js",
  "js/prompt.js",
  "js/reference.js",
  "js/sheet-worker.js",
  "js/store.js",
  "js/types.js",
  "js/vocab.js",
  "vendor/fontkit.esm.min.js",
  "vendor/pdf-lib.esm.min.js",
  "fonts/Barlow-Italic.ttf",
  "fonts/Barlow-Regular.ttf",
  "fonts/Barlow-SemiBold.ttf",
  "fonts/BarlowCondensed-Regular.ttf",
  "fonts/BarlowSemiCondensed-Medium.ttf",
  "fonts/BarlowSemiCondensed-SemiBold.ttf",
  "fonts/Caveat.ttf",
  "fonts/SourceSans3-Bold.ttf",
  "fonts/SourceSans3-It.ttf",
  "fonts/SourceSans3-Regular.ttf",
  "fonts/SourceSans3-Semibold.ttf",
  "prompts/common.txt",
  "prompts/types/anagram.txt",
  "prompts/types/answer.txt",
  "prompts/types/choose.txt",
  "prompts/types/cloze.txt",
  "prompts/types/correct.txt",
  "prompts/types/crossword.txt",
  "prompts/types/gapbox.txt",
  "prompts/types/grammar.txt",
  "prompts/types/letter.txt",
  "prompts/types/match.txt",
  "prompts/types/mcq.txt",
  "prompts/types/order.txt",
  "prompts/types/questions.txt",
  "prompts/types/tick.txt",
  "prompts/types/truefalse.txt",
  "prompts/types/verbs.txt",
  "prompts/types/wordform.txt",
  "samples/anagram.txt",
  "samples/answer.txt",
  "samples/choose.txt",
  "samples/cloze.txt",
  "samples/correct.txt",
  "samples/crossword.txt",
  "samples/demo.txt",
  "samples/gapbox.txt",
  "samples/grammar.txt",
  "samples/letter.txt",
  "samples/match.txt",
  "samples/mcq.txt",
  "samples/order.txt",
  "samples/questions.txt",
  "samples/tick.txt",
  "samples/truefalse.txt",
  "samples/verbs.txt",
  "samples/vocab/word-list.txt",
  "samples/wordform.txt",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
];
// PRECACHE-END
const CACHE = PREFIX + VERSION;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(
    names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name)))));
});

// Cache first (this app's own cache only, never caches.match across apps), then the network.
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    const hit = await cache.match(event.request, { ignoreSearch: true });
    if (hit) return hit;
    return fetch(event.request);
  }));
});
