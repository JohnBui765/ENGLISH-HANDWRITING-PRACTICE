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
- IndexedDB: only the database `english-handwriting-practice-bank` (js/bank.js); a new DB version
  adds a step to `upgrade()` and never deletes Two's words.
- After changing any app file: `node tools/update-sw.mjs`.
- No HTML strings with data: build the DOM with `h()` in js/app.js.
- Never commit or push without Two's fresh yes. Deliver a zip + assessment.
- Content rules in the prompt: original sentences only, never copied from published books.

## Layout
```
index.html, app.css, manifest.webmanifest, sw.js
js/config.js        repo name and prefixes
js/markup.js        [gap] {choice*|x} **bold** _italic_ ___ and " | " columns (pure)
js/types.js         the 16 exercise types + the grammar page: names, groups, settings, how an item line is read (pure)
js/crossword.js     crossword grids: mystery-word rows (a matching) and across/down (greedy) (pure)
js/format.js        reads and checks a worksheet file: red / orange / refused (pure)
js/prompt.js        builds the prompt and the fix-it prompt (pure)
js/layout.js        the page layout: ops in points from the top-left (pure; needs a measure fn); the two looks
js/reference.js     the grammar reference page: rules, boxes, Ask yourself, Watch out, tips (pure)
js/drawing.js       reads the AI's SVG drawings into safe paths and texts (pure; never puts SVG in the DOM)
js/draw.js          layout -> PDF with pdf-lib (worker and Node)
js/paint.js         layout -> canvas (gallery, preview)
js/fonts.js         loads the eleven fonts for fontkit and as CSS fonts
js/sheet-worker.js, js/pdf-maker.js   the PDF worker
js/store.js         state, copy, save file
js/forms.js         word forms: boost -> boosted, die out -> dying out, take sb by surprise (pure)
js/vocab.js         the word bank: read a word-list file, import/merge, export, backup, sets -> worksheet (pure)
js/bank.js          the word bank in IndexedDB (browser)
js/app.js           the screen
prompts/common.txt, prompts/types/<type>.txt   the prompt parts ({PLACEHOLDERS})
samples/<type>.txt  the gallery samples (also test files); samples/demo.txt "Try a sample"
samples/vocab/word-list.txt   1 · Vocab "Try a sample" (also the test file)
docs/FORMAT.md      the file format
docs/VOCAB.md       the word-list file and the word bank
tools/update-sw.mjs, tools/make-pdf.mjs
tests/*.test.js     npm test;  tests/smoke/app.mjs  npm run smoke (jsdom)
```

## Page decisions (Two, Dec 2026)
A4. Full page edges 7 mm sides, 6 mm top (printer-safe, as Hanzi Grid), footer at 288.5 mm;
Classic 15 mm. Navy-and-red house style from le_grammar.pdf (header band, red numbered
circles). Item 0 filled in with Caveat (handwriting) in blue; answers with Vietnamese letters
fall back to Source Sans italic (Caveat has none). An exercise that fits on one page never
splits; the instruction keeps with its first item. The answer key starts on its own page.

## Two looks (Two, 30 Dec 2026)
Classic (navy and red, Source Sans 3 + Caveat) and Blueprint (an engineering-drawing look for
black-and-white printing: BLACK AND GREYS ONLY, never another colour; Barlow, Barlow Semi
Condensed for headings, Barlow Condensed in spaced capitals for labels; thin boxes with crosshair
corners; solid box for a rule, dashed for its contrast). Print → Look; Blueprint is the default.
The layout uses logical fonts (regular, bold, semibold, italic, hand, head, headM, cond);
LOOK_FONTS maps them to files. Example answers in Blueprint: grey Barlow italic (has Vietnamese
letters). Exercise numbers B1, B2 … from Print → Exercise numbers or a `handout:` line.
tests/reference.test.js checks that Blueprint prints only greys.

## Grammar reference page
The type `grammar` (gallery group "Grammar reference") asks the AI for @ rule / @ contrast / @ ask
/ @ tip / @ watch blocks (docs/FORMAT.md). They print first, on their own pages; the exercises
start on a new page ("Exercises"); the key has no rules. Drawings: the AI writes simple SVG (Two:
"prepare the prompt so the AI agents can draw the demonstrative picture"); js/drawing.js keeps only
safe shapes and turns colours into greys.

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

## Tabs and the word bank (Two, 31 Dec 2026)
1 · Vocab (word bank) · 2 · Grammar (Pick + Ask an AI) · 3 · Exercises (the bank's sets + the
worksheet file) · 4 · Print (options beside a big preview, Review pages one at a time). The bank
writes ordinary worksheet files, so everything prints through format.js/layout.js. Barlow has no IPA:
layout.js sets such texts in the Source Sans 3 file of the same role. Vietnamese prints on student
pages only when Two switches it on. See docs/VOCAB.md.

## Not built yet
App-built exercises from the word bank (release 2, docs/VOCAB.md), vocabulary list and vocab check, reading with question sets, MC cloze, test mode with a cover,
"check the key" with a second AI; word search; pictures in exercises (drawings are on the grammar
page only).
