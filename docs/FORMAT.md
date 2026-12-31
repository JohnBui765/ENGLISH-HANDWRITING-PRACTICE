# The worksheet file format

One plain-text file per worksheet. The AI writes it from the prompt (prompts/common.txt and
prompts/types/<type>.txt); the app reads it (js/format.js), checks it, and lays it out.

```
# Weather and the present perfect | B1 | Unit 6      title | level | topic (first line, once)
@ gapbox | Complete the sentences with a word from the box. There is one extra word.
words: humid, freezing, drizzle, gale, mild
example: It was so [humid] that my shirt stuck to my back.
1. Take a coat. It's [freezing] outside.
2. Winters here are quite [mild]: it hardly ever snows.

@ match | Match 1–2 with a–c. There is one extra answer.
1. Thick fog this morning. | Drive slowly and use your lights.
2. 39 °C by midday. | Drink plenty of water.
extra: Wear sunglasses on the beach.

# total: 4
```

## Lines

| Line | Meaning |
|---|---|
| `# title \| level \| topic` | The header band. Only the first `#` line is the title. |
| `@ type \| instruction` | Starts an exercise. Types below; an unknown type is left out (red). |
| `words: a, b, c` | The word box (gapbox). Without it the box is made from the answers. When the instruction says to change the form ("Change the form if necessary"), an answer may be a form of a box word: boost → boosted, make the case for sth → made the case for. |
| `text: …` | A passage, printed on a light panel. It runs until the next tag or item. |
| `example: …` | Item 0, printed filled in, in the handwriting font. `example: none` = no example, on purpose (no orange note). |
| `1. …` | An item. `1)`, `(1)` and `1 -` also work; the app numbers items itself. |
| `extra: …` | A right-hand answer that matches nothing (match). |
| `mystery: WORD` | The crossword's mystery word (one letter per answer). |
| `stem: …` | The start every crossword clue shares ("This type of film …"), printed once. |
| `note: …` | Printed on the answer key only. |
| `marks: 2` | Marks per item (default 1). |
| `lines: 2` | Write-on lines per item (answer, questions). |
| `columns: 2` | Items in two columns (`columns: 1` keeps one). The Blueprint look puts short items in two columns by itself. |
| `subtitle: …` | A line under the title (Blueprint look; before the first `@`). |
| `label: …` | The small line above the title (Blueprint look), e.g. `Unit 2 · Grammar reference`. |
| `handout: B` | Exercises are numbered B1, B2 … (the Print setting *Exercise numbers* wins when it is set). |
| `# total: N` | Items in the file; a different count gives an orange note. |
| `# continue from exercise N` | The AI stopped early: type "continue" in the chat, paste the rest under it. |

A line that ends with ` ?` (space, question mark) is one the AI is unsure about: orange.
An "Answer key:" section written by the AI is skipped (the app makes the key).
When the text has code fences, only the lines inside them are read.

## Mark-up inside a line

| Mark-up | Meaning |
|---|---|
| `[answer]` | A gap and its answer. `[a / b]` = two right answers. `[ ]` = open gap. |
| `___` | An empty gap (where an option goes, mcq). |
| `{right* \| wrong}` | A choice; `*` marks the right option. |
| `**bold**`, `_italic_` | Bold and italic. |
| `==word==` | The accent: the words a rule is about (grammar reference page; mid-grey in Blueprint). |
| ` \| ` | Columns at the end of a line (see the types). |

## The 16 exercise types

| Type | An item | Printed |
|---|---|---|
| `gapbox` | `Take a coat. It's [freezing] outside.` | word box, sentence with a gap |
| `verbs` | `It [has been raining] (rain) since 8.` | gap + verb in brackets |
| `wordform` | `Her [kindness] surprised us. \| KIND` | gap, root in capitals on the right |
| `letter` | `You look [tired].` | first letter, then the gap |
| `choose` | `It {snowed* \| has snowed} last winter.` | options with / to circle |
| `mcq` | `Have you ever ___ to Huế? \| gone \| been* \| went` | A B C options |
| `truefalse` | `Most homes have air conditioning. \| F` | T F (NG) boxes; `text:` above |
| `match` | `Thick fog this morning. \| Drive slowly.` | two columns, right one shuffled, answer boxes |
| `order` | `go / do / often / how / you \| How often do you go?` | words shuffled, a write-on line |
| `questions` | `Your sister is waiting. You ask: (how long / wait?) \| How long have you been waiting?` | situation, a write-on line |
| `answer` | `Which word means a strong wind? \| gale` | question + gap (or lines for long answers) |
| `anagram` | `chat show` (or `thac hows \| chat show`) | jumbled by the app, two columns |
| `cloze` | `text: My aunt is [a] photographer near [the] harbour.` | a text with numbered gaps; no numbered items (the gaps are the items); `[—]` = no word; `words:` adds a box |
| `tick` | `She's an engineer.* \| She's engineer.` | a) b) with tick boxes; the app mixes the order |
| `correct` | `I've lived here since three years. \| for three years` (or ` \| OK`) | the sentence and a write-on line; the key shows the correction or "correct" |
| `crossword` | `has lots of car chases and fights. \| action` | the app builds the grid: with `mystery:` one row per answer and a shaded mystery column (the app finds which answer gives which letter); without it, across and down |

## Checks

- **Red** (the item or exercise is left out): no `[gap]` where one is needed; a choice or an mcq
  with no `*` or two; no `|` column where one is needed; a T/F answer that is not T, F or NG;
  no root word; an unknown type; an exercise with no readable item.
- **Orange** (printed; check it): the AI was unsure; an answer not in the word box; the order
  words don't match the answer; jumbled letters that don't match (the app jumbles again); no
  example; an item twice; an unknown tag; the total doesn't match; the answer is not finished.
- Crossword: a mystery word whose length or letters don't fit the answers gives an orange note,
  and the crossword prints as across and down instead.
- **Refused** (nothing prints): no `@` line; the prompt itself pasted back.
- **Copy fix-it prompt** (Check tab) sends the file and the numbered problems back to the AI.

## The grammar reference page

Blocks that explain the grammar, printed on their own page(s) before the exercises (never in the
answer key). Each starts with an `@` line; they are not exercise items and are not counted in
`# total`.

```
# ==just==, ==already== and ==yet== | B1 | Present perfect
subtitle: Present perfect: **when** it happened, and **whether we expected it**
@ rule | We use ==just== with the present perfect for something that happened ==a very short time ago==.
drawing:
<svg viewBox="0 0 600 150"> … </svg>
caption: Fig. 1 — a moment ago
- I've **just** had lunch, so I'm not hungry.
note: **just** goes between **have** and the past participle.
@ contrast | We use ==already== … and ==yet== …
box: already | **Positive** sentences, between **have** and the past participle.
- I've **already** done my homework.
box: yet | dashed | **Questions** and **negatives**, at the end of the sentence.
- Has the bus come **yet**?
@ ask | Ask yourself, in this order
1. Did it happen **a moment ago**? | just | She's **just** left.
@ tip | Asking about it
- **Have** you **done** it **yet**?
@ watch | Watch out
1. I just have eaten. | I've **just** eaten.
```

| Block | Printed |
|---|---|
| `@ rule \| the rule` | numbered rule heading; then its drawings (framed, with the caption), `- ` examples with bullets, `note:` lines in grey |
| `@ contrast \| the rule` | numbered heading; two (or three) boxes side by side, `box: title \| text` or `box: title \| dashed \| text`, each with its own `- ` lines and drawing |
| `@ ask \| heading` | the decision table: `question \| answer \| example` per row |
| `@ watch \| heading` | pale box: ✗ `wrong \| right` per row |
| `@ tip \| heading` | a small label and `- ` lines; next to a `@ watch`, the two share a row |

**Drawings.** The AI writes a small SVG after `drawing:` (from `<svg viewBox="0 0 W H">` to
`</svg>`, over as many lines as it likes). js/drawing.js reads only line, polyline, polygon, rect,
circle, ellipse, path and text (plus g with translate and scale); colours become greys; anything
else (script, image, a link, style, foreignObject …) is left out with an orange note, so nothing in
it can run or load. A drawing with no size, no `</svg>` or nothing to draw is red and left out.
