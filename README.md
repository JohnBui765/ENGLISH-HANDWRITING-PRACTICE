# English Worksheets

Address: **https://johnbui765.github.io/ENGLISH-HANDWRITING-PRACTICE/**

Make designed, printable A4 worksheets, tests and exercises for English classes. An AI chat
(ChatGPT, Gemini, Claude) writes only the content, as a text file; the app checks it and lays
it out with an answer key. It works offline once it has been opened, on iPhone and on Windows.

## How it works

1. **Vocab**: your word bank, kept on this device. **Import a word list** in your own format
   (numbered `word (pos) /IPA/: English | Vietnamese` lines under headings like *Paragraph A*,
   then sets of sentences with `______` and the answer key): the app reads it, links every answer
   to its box word (also *boosted* to *boost*), and saves the words, the sets and the key.
   **Add words** one per line; **Save as text** writes a list back in the same format; **Back up**
   saves the whole bank as one file and **Restore a backup** brings it back.
2. **Grammar**: *Pick exercises*: tap a card to see a sample page of that exercise (switch to
   *Answers* to see the answer key) and choose its settings; tap **+** to add it. *Ask an AI*:
   paste your **target words or grammar** from your sources, the level, a topic and a title if
   you like. **Copy prompt**, paste it into the AI chat. The AI writes the items around exactly
   your words and sends back only the file.
3. **Exercises**: tick the sets of a word list in your bank and press **Make the worksheet**, or
   paste the AI's whole answer and press **Read**. Red lines can't be printed; orange lines print
   but are worth a look. **Copy fix-it prompt** sends the problems back to the AI. **Save file**
   keeps the worksheet as a .txt to open again later.
4. **Print**: the options beside a big preview (**Preview size** up to 200 %, **Review pages**
   shows one page at a time: arrows or swipe). Student pages + answer key, student pages only,
   the key only, or a teacher copy with the answers written in; Full page (7 mm edges) or Classic
   (15 mm). **Shuffle again** gives new orders for matching, anagrams and word order. **Make
   PDF**, then **Save PDF** (iPhone: the Share sheet, then Save to Files or Print).

The 16 exercise types: gap fill with a word box, verb in brackets, word formation, first letter
given, complete the text, circle the correct word, multiple choice, tick the correct sentence,
true or false, match the two columns, put the words in order, correct the mistakes, make
questions, answer the questions, anagrams, crossword (with a mystery word, or across and down:
the AI writes only clues and answers, the app builds the grid). And a **grammar reference page**:
rules with the AI's simple line drawings, two boxes side by side, an "Ask yourself, in this
order" table, a tip and "Watch out", printed before the exercises.

Two looks, on 4 · Print: **Blueprint** (an engineering-drawing look in black and greys, for
black-and-white printing, with the Barlow fonts) and **Classic** (navy and red). The file format is in
[docs/FORMAT.md](docs/FORMAT.md); the word-list file and the word bank in [docs/VOCAB.md](docs/VOCAB.md).

Check the answer key before you print for a class: the app checks the shape of every line, but
only you can check that an AI's answers are right.

## Install

- **iPhone**: open the address in Safari → Share → *Add to Home Screen*. The Home Screen app and
  Safari keep separate copies of your saved worksheet.
- **Windows**: open the address in Chrome or Edge → the *Install* icon in the address bar.

A new version is used the next time you open the app after closing all its windows.

## Publish (GitHub Pages)

Upload the files to the repository `ENGLISH-HANDWRITING-PRACTICE`, then Settings → Pages →
Deploy from a branch → `main`, folder `/ (root)`.

## For whoever changes the code

- `npm test` runs the unit tests (Node 22, nothing to install). `npm install` then `npm run smoke`
  runs the whole app in jsdom.
- After changing any app file: `node tools/update-sw.mjs` (the offline file list and version).
- `node tools/make-pdf.mjs samples/demo.txt out.pdf` makes a PDF without a browser.
- More in [CLAUDE.md](CLAUDE.md).

## Sources and licences

Fonts: Source Sans 3 (Adobe), Caveat (the Caveat Project Authors) and Barlow, Barlow Semi
Condensed and Barlow Condensed (the Barlow Project Authors), all SIL Open Font License 1.1, shipped
unchanged. PDF: @cantoo/pdf-lib and @cantoo/fontkit, MIT. See LICENSE.
