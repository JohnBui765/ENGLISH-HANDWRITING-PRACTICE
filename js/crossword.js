// Builds a crossword grid from clue + answer pairs. The AI never draws the grid: it writes
// "clue | answer" lines (and, for the mystery-word kind, "mystery: WORD"); this file places
// the words. No browser APIs, so Node can test it.
//
//   gridLetters(answer)              -> 'SCIFI' (letters only, upper case)
//   mysteryGrid(words, mystery)      -> { rows: [{ index, word, offset, pos }], column, width } or null
//   classicGrid(words, rnd)          -> { cells: Map 'r,c' -> letter, width, height, placed: [...], left: [...] }
//   numberGrid(placed)               -> placed words with their clue numbers, across first
//
// words = [{ index, word }]: index = the item's place in the exercise (0 = the example).

export function gridLetters(answer) {
  return String(answer).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
}

// ---------------------------------------------------------------- with a mystery word
// Each answer goes in one row; the letter it shares with the mystery word sits in one column.
// The app finds which answer goes with which letter (a matching), so the AI only has to make
// sure every letter of the mystery word is in a different answer.
export function mysteryGrid(words, mystery) {
  const letters = gridLetters(mystery).split('');
  if (!letters.length || letters.length !== words.length) return null;
  // The example (index 0) keeps the first row when it can.
  const options = letters.map(l => words.map((w, k) => (w.word.includes(l) ? k : -1)).filter(k => k >= 0));
  // A matching of letters to words (augmenting paths). fixed = [letter, word] kept as it is.
  const match = fixed => {
    const wordFor = new Array(letters.length).fill(-1);
    const letterOf = new Array(words.length).fill(-1);
    if (fixed) { wordFor[fixed[0]] = fixed[1]; letterOf[fixed[1]] = fixed[0]; }
    const tryLetter = (i, seen) => {
      for (const k of options[i]) {
        if (seen.has(k) || (fixed && k === fixed[1])) continue;
        seen.add(k);
        if (letterOf[k] < 0 || tryLetter(letterOf[k], seen)) {
          wordFor[i] = k;
          letterOf[k] = i;
          return true;
        }
      }
      return false;
    };
    for (let i = 0; i < letters.length; i++) {
      if (fixed && i === fixed[0]) continue;
      if (!tryLetter(i, new Set())) return null;
    }
    return wordFor;
  };
  // The example (index 0) keeps the first row when it can.
  const exampleAt = words.findIndex(w => w.index === 0);
  const wordFor = (exampleAt >= 0 && options[0].includes(exampleAt) && match([0, exampleAt])) || match(null);
  if (!wordFor) return null;
  // In each word, use the occurrence of its letter that keeps the grid narrow.
  const rows = letters.map((l, i) => {
    const w = words[wordFor[i]];
    const at = [];
    for (let p = 0; p < w.word.length; p++) if (w.word[p] === l) at.push(p);
    return { ...w, letter: l, at };
  });
  const middle = Math.max(...rows.map(r => r.at[0]));
  for (const r of rows) {
    // the occurrence closest to the widest word's position
    r.pos = r.at.reduce((best, p) => (Math.abs(p - middle) < Math.abs(best - middle) ? p : best), r.at[0]);
  }
  const column = Math.max(...rows.map(r => r.pos));
  for (const r of rows) r.offset = column - r.pos;
  const width = Math.max(...rows.map(r => r.offset + r.word.length));
  return { rows, column, width, mystery: letters.join('') };
}

// ---------------------------------------------------------------- a classic crossword
// A greedy builder: the longest word first, then each word where it crosses most letters and
// grows the grid least. Words never touch side by side; tried several orders, the best kept.
function tryBuild(words) {
  const cells = new Map();
  const placed = [];
  const key = (r, c) => `${r},${c}`;
  const at = (r, c) => cells.get(key(r, c));
  const fits = (word, r, c, across) => {
    const dr = across ? 0 : 1;
    const dc = across ? 1 : 0;
    if (at(r - dr, c - dc) || at(r + dr * word.length, c + dc * word.length)) return -1;
    let crossings = 0;
    for (let i = 0; i < word.length; i++) {
      const rr = r + dr * i;
      const cc = c + dc * i;
      const there = at(rr, cc);
      if (there) {
        if (there !== word[i]) return -1;
        crossings++;
      } else if (at(rr + dc, cc + dr) || at(rr - dc, cc - dr)) {
        return -1;   // a new letter may not touch a word beside it
      }
    }
    return crossings;
  };
  const put = (w, r, c, across) => {
    for (let i = 0; i < w.word.length; i++) cells.set(key(r + (across ? 0 : i), c + (across ? i : 0)), w.word[i]);
    placed.push({ ...w, row: r, col: c, across });
  };
  const bounds = () => {
    let r0 = Infinity, r1 = -Infinity, c0 = Infinity, c1 = -Infinity;
    for (const k of cells.keys()) {
      const [r, c] = k.split(',').map(Number);
      r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c);
    }
    return { r0, r1, c0, c1 };
  };
  const left = [];
  const [first, ...rest] = words;
  put(first, 0, 0, true);
  let queue = rest;
  for (let pass = 0; pass < 3 && queue.length; pass++) {
    const next = [];
    for (const w of queue) {
      let best = null;
      for (const [k, letter] of cells) {
        const [r, c] = k.split(',').map(Number);
        for (let i = 0; i < w.word.length; i++) {
          if (w.word[i] !== letter) continue;
          for (const across of [true, false]) {
            const sr = across ? r : r - i;
            const sc = across ? c - i : c;
            const crossings = fits(w.word, sr, sc, across);
            if (crossings < 1) continue;
            const b = bounds();
            const er = across ? sr : sr + w.word.length - 1;
            const ec = across ? sc + w.word.length - 1 : sc;
            const h = Math.max(b.r1, er) - Math.min(b.r0, sr) + 1;
            const wd = Math.max(b.c1, ec) - Math.min(b.c0, sc) + 1;
            // Prefer crossings, then a small, roughly square grid (a page is wider than tall here).
            const score = crossings * 30 - h * wd - Math.abs(wd - h * 1.3) * 2;
            if (!best || score > best.score) best = { score, sr, sc, across };
          }
        }
      }
      if (best) put(w, best.sr, best.sc, best.across); else next.push(w);
    }
    queue = next;
  }
  left.push(...queue);
  const b = bounds();
  const shifted = new Map();
  for (const [k, v] of cells) {
    const [r, c] = k.split(',').map(Number);
    shifted.set(`${r - b.r0},${c - b.c0}`, v);
  }
  return {
    cells: shifted, width: b.c1 - b.c0 + 1, height: b.r1 - b.r0 + 1,
    placed: placed.map(p => ({ ...p, row: p.row - b.r0, col: p.col - b.c0 })), left,
  };
}

export function classicGrid(words, rnd = Math.random, tries = 40) {
  let best = null;
  const sorted = words.slice().sort((a, b) => b.word.length - a.word.length);
  for (let t = 0; t < tries; t++) {
    let order = sorted;
    if (t > 0) {
      // keep the longest first most of the time; shuffle the rest
      order = sorted.slice();
      for (let i = order.length - 1; i > (t % 3 === 0 ? 0 : 1); i--) {
        const j = 1 + Math.floor(rnd() * i);
        [order[i], order[j]] = [order[j], order[i]];
      }
    }
    const g = tryBuild(order);
    const score = -g.left.length * 1000 - g.width * g.height - Math.abs(g.width - g.height * 1.3) * 3;
    if (!best || score > best.score) best = { ...g, score };
  }
  return best;
}

// Clue numbers: every cell where an across or a down word starts, in reading order.
export function numberGrid(placed) {
  const starts = [...new Set(placed.map(p => `${p.row},${p.col}`))]
    .map(s => s.split(',').map(Number))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const numberOf = new Map(starts.map(([r, c], i) => [`${r},${c}`, i + 1]));
  return placed.map(p => ({ ...p, number: numberOf.get(`${p.row},${p.col}`) }))
    .sort((a, b) => (a.across === b.across ? a.number - b.number : a.across ? -1 : 1));
}
