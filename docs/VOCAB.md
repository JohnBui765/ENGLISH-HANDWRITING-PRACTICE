# The word bank and its word-list file

1 · Vocab keeps word lists on the device (IndexedDB, js/bank.js). js/vocab.js reads the file,
puts it in the bank, writes it back out, and turns its sets into a worksheet file (docs/FORMAT.md)
that 3 · Exercises checks and 4 · Print prints like any other.

## The file (Two's own format)

```
READING PASSAGE 2: WHY ZOOS ARE GOOD          first line: "label: title" (capitals become normal case)
A. TEACHER VERSION                            read; a "B. STUDENT VERSION" part is skipped
PART 1 – VOCABULARY LIST
Paragraph A                                   a heading: any short line that is not numbered
2.	supplement (n) /ˈsʌplɪmənt/: something taken to add what is missing | chất bổ sung
PART 2 – SETS OF TEN + FILL-IN SENTENCES
Set 1
Complete the sentences with words from the box. Change the form if necessary.   the instruction
boost · captive · colossal · …                the word box (" · " or "•" between words, or "words: a, b")
1.	Children who are different may face ______ at school …          a sentence: three _ or more = the gap
PART 3 – ANSWER KEY
Set 1: 1 ostracism, 2 drought, 3 spare, 4 boosted. Distractors: parasite, transmit
```

- A word line: `N. word (part of speech) /IPA/: English | Vietnamese`. IPA and Vietnamese may be
  missing (orange note). A tab or spaces after the number both work.
- The PART lines are found by their words (vocabulary, set/sentence, key). A file without them
  works too: "Set 1" starts the sets and "Set 1: 1 …" the key.
- Answers: `a / b` = two right answers. "Distractors:" (or "Extra words:") names the extra box words.
- Each answer is linked to its box word, also when it changes the form (boost → boosted, die out →
  dying out, take sb by surprise → took everyone by surprise; js/forms.js). An answer that is not a
  form of any box word gets an orange note.
- Red = left out (a word line that can't be read, a set the key doesn't have, a sentence with no
  answer). Orange = kept, but check it.

## The bank

| Store | One record |
|---|---|
| sources | id, title, label, level, sections, wordOrder (word ids), sets [{ name, instruction, box, distractors, sentenceIds }], importedAt, text (the file as imported) |
| words | id, key (core + part of speech), head (`spare sb sth`), core (`spare`), pos, ipa, en, vi, senses (other meanings), refs [{ sourceId, section, n }], tags |
| sentences | id, sourceId, set, n, text (with ______), answer, boxWord, wordId |

- The same word (same core and part of speech) from two sources is one word with two refs; a
  different English meaning is kept in senses.
- Importing a file whose title is already in the bank replaces that source (or saves a new one).
- Deleting a source deletes its sentences and the words no other source has.
- Back up: one JSON file (`kind: "english-handwriting-practice word bank"`, `version`), restored by
  adding its records (same id = replaced). "Save as text" writes a source back in the file format.
- Database `english-handwriting-practice-bank`, version 1. A later version adds its step to
  `upgrade()` in js/bank.js (run in order from the old version) and bumps BANK_VERSION in vocab.js
  for backups; readBackup refuses a backup from a newer version.

## Decided with Two (31 Dec 2026)
- Tabs: 1 Vocab · 2 Grammar (Pick + Ask an AI) · 3 Exercises (the bank's sets + the worksheet file) · 4 Print.
- The box shows phrases as written (`spare sb sth`); the answer key keeps the answer's form.
- Vietnamese appears on student pages only when Two switches it on (for the exercises that can show
  it, from release 2); the answer key stays at the end.

## Next (release 2 and later)
App-built exercises from word data (match word ↔ definition, English ↔ Vietnamese, crossword from
definitions, anagrams, definition + first letter, MCQ on definitions, vocabulary list page / test),
ticking words to build a mixed worksheet, "never printed", then AI prompts that add words and
sentences to the bank, A/B versions and the key after each exercise.
