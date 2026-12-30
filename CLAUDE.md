# English Worksheets (ENGLISH-HANDWRITING-PRACTICE): notes for whoever works on this

A PWA that turns an AI's worksheet text file into designed, printable A4 exercises with an
answer key. Modelled on Two's Hanzi Grid (CHINESE-HANDWRITING-PRACTICE-1): the AI writes only
content; the app checks it and does all the design. The app never calls an AI or any other site.
Plain ES modules, no build step, no framework. Runs in Safari on iPhone and Chrome/Edge on Windows.

## Rules that must not break
- All of Two's PWAs share one origin (johnbui765.github.io). The repo name lives in
  `js/config.js` (REPO, PREFIX); `manifest.webmanifest` and `sw.js` repeat it and
  `tests/config.test.js` checks they agree.
- manifest `id` is "/ENGLISH-HANDWRITING-PRACTICE/" (never "./" or "/").
- Cache names start with `english-handwriting-practice-`; sw.js opens only its own cache and
  deletes only caches with that prefix; no `caches.match()`, no `skipWaiting()`.
- localStorage: only the key `english-handwriting-practice.state`; never `localStorage.clear()`.
- After changing any app file: `node tools/update-sw.mjs`.
- No HTML strings with data: build the DOM with `h()` in js/app.js.
- Never commit or push without Two's fresh yes. Deliver a zip + assessment.
- Content rules in the prompt: original sentences only, never copied from published books.

## Layout
```
index.html, app.css, manifest.webmanifest, sw.js
js/config.js        repo name and prefixes
js/markup.js        [gap] {choice*|x} **bold** _italic_ ___ and " | " columns (pure)
js/types.js         the 13 types: names, groups, settings, how an item line is read (pure)
js/crossword.js     crossword grids: mystery-word rows (a matching) and across/down (greedy) (pure)
js/format.js        reads and checks a worksheet file: red / orange / refused (pure)
js/prompt.js        builds the prompt and the fix-it prompt (pure)
js/layout.js        the page layout: ops in points from the top-left (pure; needs a measure fn)
js/draw.js          layout -> PDF with pdf-lib (worker and Node)
js/paint.js         layout -> canvas (gallery, preview)
js/fonts.js         loads the five fonts for fontkit and as CSS fonts
js/sheet-worker.js, js/pdf-maker.js   the PDF worker
js/store.js         state, copy, save file
js/app.js           the screen
prompts/common.txt, prompts/types/<type>.txt   the prompt parts ({PLACEHOLDERS})
samples/<type>.txt  the gallery samples (also test files); samples/demo.txt "Try a sample"
docs/FORMAT.md      the file format
tools/update-sw.mjs, tools/make-pdf.mjs
tests/*.test.js     npm test;  tests/smoke/app.mjs  npm run smoke (jsdom)
```

## Page decisions (Two, Dec 2026)
A4. Full page edges 7 mm sides, 6 mm top (printer-safe, as Hanzi Grid), footer at 288.5 mm;
Classic 15 mm. Navy-and-red house style from le_grammar.pdf (header band, red numbered
circles). Item 0 filled in with Caveat (handwriting) in blue; answers with Vietnamese letters
fall back to Source Sans italic (Caveat has none). An exercise that fits on one page never
splits; the instruction keeps with its first item. The answer key starts on its own page.

## Prompts (Two, 30 Dec 2026)
Two brings the target words or grammar from their own sources. The prompt is built around them:
a shared list (Ask tab) and/or an exercise's own words (its item count follows: words − 1, the
example uses one; match has no example). The AI writes only the file; any file that passes Check
must print as a finished PDF. Every type part ends with an Example block that must read with no
red line (tests/prompt.test.js checks it).

## Adding a type
1. `js/types.js`: an entry in TYPES and a parser in PARSERS (red = left out, orange = printed).
2. `js/layout.js`: a function in LAYOUTS (or blocks like matchBlocks).
3. `prompts/types/<id>.txt` with {COUNT} {INSTRUCTION} and its settings; `samples/<id>.txt`.
4. docs/FORMAT.md, `npm test`, `node tools/update-sw.mjs`.

## Not built yet (release 2 onward, see the assessment)
Grammar handout, vocabulary list and vocab check, reading with question sets, open and MC cloze,
test mode with a cover, "check the key" with a second AI; word search; pictures.
