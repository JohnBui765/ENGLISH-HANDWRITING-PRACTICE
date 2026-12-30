// The mark-up inside a line, the same in every exercise type (docs/FORMAT.md):
//
//   [answer]            a gap and its answer; [has gone / 's gone] = two right answers
//   [ ]                 an open gap: no answer in the key
//   ___                 three or more underscores: an empty gap (where an option goes)
//   {right* | wrong}    a choice; * marks the right one
//   **bold**            bold
//   ==word==            the accent: the words a rule is about (grammar reference pages)
//   _italic_            italic (only around letters, so snake_case and ___ stay as they are)
//
// parseInline(text) -> { tokens, problems }
//   tokens: { t: 'text', text, style: 'regular' | 'bold' | 'italic' | 'accent' }
//           { t: 'gap', answers: [..] }   (answers [] = open gap)
//           { t: 'blank' }
//           { t: 'choice', options: [{ text, right }] }
//   problems: plain messages ("A [ has no ]")
// No browser APIs, so Node can test it.

export function parseInline(source) {
  const text = String(source ?? '');
  const tokens = [];
  const problems = [];
  let style = 'regular';
  let buffer = '';
  const flush = () => {
    if (buffer) tokens.push({ t: 'text', text: buffer, style });
    buffer = '';
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '*' && text[i + 1] === '*') {
      flush();
      style = style === 'bold' ? 'regular' : 'bold';
      i += 2;
      continue;
    }
    if (ch === '=' && text[i + 1] === '=') {
      flush();
      style = style === 'accent' ? 'regular' : 'accent';
      i += 2;
      continue;
    }
    if (ch === '_' && text.startsWith('___', i)) {
      let j = i;
      while (text[j] === '_') j++;
      flush();
      tokens.push({ t: 'blank' });
      i = j;
      continue;
    }
    if (ch === '_') {
      const before = text[i - 1];
      const after = text[i + 1];
      const opening = style !== 'italic' && (i === 0 || /[\s("'‘“]/.test(before)) && /[A-Za-z0-9'’]/.test(after || '');
      const closing = style === 'italic' && /[A-Za-z0-9.!?'’)]/.test(before || '') && (i + 1 >= text.length || /[\s.,;:!?)'’”]/.test(after));
      if (opening || closing) {
        flush();
        style = opening ? 'italic' : 'regular';
        i++;
        continue;
      }
    }
    if (ch === '[') {
      const end = text.indexOf(']', i + 1);
      if (end < 0) {
        problems.push('A [ has no ] after it');
        buffer += ch;
        i++;
        continue;
      }
      flush();
      const inside = text.slice(i + 1, end).replace(/\*\*/g, '').trim();
      const answers = inside ? inside.split('/').map(a => a.trim()).filter(Boolean) : [];
      tokens.push({ t: 'gap', answers });
      i = end + 1;
      continue;
    }
    if (ch === '{') {
      const end = text.indexOf('}', i + 1);
      if (end < 0) {
        problems.push('A { has no } after it');
        buffer += ch;
        i++;
        continue;
      }
      flush();
      const options = text.slice(i + 1, end).split('|').map(part => {
        const trimmed = part.trim();
        const right = /\*$/.test(trimmed);
        return { text: trimmed.replace(/\*+$/, '').trim(), right };
      }).filter(o => o.text);
      if (options.length < 2) problems.push('A choice {…} needs two options or more');
      const rights = options.filter(o => o.right).length;
      if (rights === 0) problems.push('A choice {…} has no * after its right option');
      if (rights > 1) problems.push('A choice {…} has more than one * (only one option can be right)');
      tokens.push({ t: 'choice', options });
      i = end + 1;
      continue;
    }
    if (ch === ']' || ch === '}') problems.push(`A ${ch} has no ${ch === ']' ? '[' : '{'} before it`);
    buffer += ch;
    i++;
  }
  flush();
  if (style === 'bold') problems.push('A ** for bold is not closed');
  if (style === 'accent') problems.push('A == for the accent is not closed');
  return { tokens, problems };
}

// Split a line into columns at " | ", but not inside [ ] or { }.
export function splitColumns(line) {
  const cols = [];
  let depth = 0;
  let current = '';
  for (const ch of String(line)) {
    if (ch === '[' || ch === '{') depth++;
    if ((ch === ']' || ch === '}') && depth > 0) depth--;
    if (ch === '|' && depth === 0) {
      cols.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cols.push(current.trim());
  return cols;
}

// The gaps and choices of a token list, in order.
export function gapsOf(tokens) {
  return tokens.filter(t => t.t === 'gap');
}
export function choicesOf(tokens) {
  return tokens.filter(t => t.t === 'choice');
}

// The plain text of tokens (answers left out of gaps): for checks and search.
export function plainText(tokens, withAnswers = false) {
  return tokens.map(t => t.t === 'text' ? t.text
    : t.t === 'gap' ? (withAnswers ? (t.answers[0] || '') : '…')
    : t.t === 'choice' ? t.options.map(o => o.text).join(' / ')
    : '…').join('');
}

// Words for comparing two texts: lower case, letters, digits and apostrophes only.
export function wordsOf(text) {
  return String(text).toLowerCase().replace(/[’‘]/g, "'").match(/[a-z0-9']+/g) || [];
}
