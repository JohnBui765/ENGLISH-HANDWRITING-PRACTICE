// Word forms: is "boosted" a form of "boost", "made the case for" a form of
// "make the case for sth", "dying out" a form of "die out"? Used when a word list's answer key
// gives the form that fits the sentence, and by the gap fill check ("Change the form if
// necessary"). No browser APIs, so Node can test it.
//
//   core(headword)          the headword without sb, sth, sb/sth … ("spare sb sth" -> "spare")
//   formScore(answer, head) 1 = the same words, 0.9 = a form of it, 0 = not a form of it
//   isFormOf(answer, head)  formScore > 0

const PLACEHOLDERS = new Set(['sb', 'sth', 'sb/sth', 'sth/sb', 'someone', 'something', 'somebody', 'sb\'s', 'one\'s', 'oneself', 'yourself']);

export function core(headword) {
  return String(headword || '')
    .replace(/\((?:sb|sth|sb\/sth|someone|something)\)/gi, ' ')
    .split(/\s+/).filter(t => t && !PLACEHOLDERS.has(t.toLowerCase())).join(' ').trim();
}

const words = text => String(text || '').toLowerCase().replace(/[’‘]/g, '\'').split(/\s+/).filter(Boolean);

// Irregular verb forms (base: forms). A verb that ends in one of these (undertake, overcome,
// withdraw) has the same forms with its own beginning.
const IRREGULAR = {
  be: 'am is are was were been being', have: 'has had having', do: 'does did done doing',
  go: 'goes went gone going', make: 'makes made making', take: 'takes took taken taking',
  give: 'gives gave given giving', come: 'comes came coming', get: 'gets got gotten getting',
  bring: 'brought', think: 'thought', buy: 'bought', catch: 'caught', teach: 'taught', seek: 'sought',
  fight: 'fought', keep: 'kept', leave: 'left', feel: 'felt', find: 'found', tell: 'told', say: 'said',
  see: 'saw seen', run: 'ran running', begin: 'began begun beginning', break: 'broke broken',
  choose: 'chose chosen', fall: 'fell fallen', hold: 'held', lead: 'led', lose: 'lost', meet: 'met',
  pay: 'paid', sell: 'sold', send: 'sent', spend: 'spent', stand: 'stood', write: 'wrote written',
  speak: 'spoke spoken', grow: 'grew grown', know: 'knew known', show: 'shown', rise: 'rose risen',
  drive: 'drove driven', eat: 'ate eaten', wear: 'wore worn', win: 'won winning', sit: 'sat sitting',
  build: 'built', deal: 'dealt', mean: 'meant', draw: 'drew drawn', throw: 'threw thrown',
  fly: 'flew flown flies', forget: 'forgot forgotten forgetting', arise: 'arose arisen', bear: 'bore borne born',
  strike: 'struck', lie: 'lay lain lying', lay: 'laid', feed: 'fed', breed: 'bred', hide: 'hid hidden',
  shake: 'shook shaken', bind: 'bound', swim: 'swam swum swimming', sing: 'sang sung', ring: 'rang rung',
  drink: 'drank drunk', shine: 'shone', shoot: 'shot', sleep: 'slept', sweep: 'swept', weep: 'wept',
  hang: 'hung', light: 'lit', ride: 'rode ridden', steal: 'stole stolen', freeze: 'froze frozen',
  wake: 'woke woken', tear: 'tore torn', forbid: 'forbade forbidden', undergo: 'underwent undergone',
  become: 'became', overcome: 'overcame', understand: 'understood', withstand: 'withstood',
};
const IRREGULAR_NOUNS = { child: 'children', person: 'people', man: 'men', woman: 'women', foot: 'feet', tooth: 'teeth',
  mouse: 'mice', phenomenon: 'phenomena', criterion: 'criteria', datum: 'data', medium: 'media', bacterium: 'bacteria',
  fungus: 'fungi', nucleus: 'nuclei', stimulus: 'stimuli', larva: 'larvae', index: 'indices', life: 'lives' };

function irregularForms(base) {
  for (const [stem, forms] of Object.entries(IRREGULAR)) {
    if (base === stem || (base.endsWith(stem) && base.length > stem.length + 1)) {
      const start = base.slice(0, base.length - stem.length);
      return forms.split(' ').map(f => start + f);
    }
  }
  return [];
}

// Whether one word is a form of another: plurals, -s, -ed, -ing, -er/-est, doubled consonants,
// y -> ies/ied, ie -> ying, f -> ves, -is -> -es, and the irregular forms above.
export function isWordForm(form, base) {
  const a = String(form || '').toLowerCase();
  const b = String(base || '').toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;
  if (irregularForms(b).includes(a)) return true;
  if (IRREGULAR_NOUNS[b] === a) return true;
  const last = b.slice(-1);
  const stems = new Set([b]);
  if (last === 'e') stems.add(b.slice(0, -1));                       // restore -> restor(ing/ed)
  if (/[^aeiou][aeiou][bdfgklmnprstvz]$/.test(b)) stems.add(b + last);  // excel -> excell(ed), stop -> stopp(ed)
  for (const s of stems) {
    for (const end of ['s', 'es', 'ed', 'd', 'ing', 'er', 'est', 'ly']) if (a === s + end) return true;
  }
  if (/[^aeiou]y$/.test(b) && ['ies', 'ied', 'ier', 'iest', 'ily'].some(end => a === b.slice(0, -1) + end)) return true;
  if (b.endsWith('ie') && a === b.slice(0, -2) + 'ying') return true;   // die -> dying
  if (b.endsWith('f') && a === b.slice(0, -1) + 'ves') return true;
  if (b.endsWith('fe') && a === b.slice(0, -2) + 'ves') return true;
  if (b.endsWith('is') && a === b.slice(0, -2) + 'es') return true;     // analysis -> analyses
  if (b.endsWith('y') && a === b + 's') return true;
  return false;
}

// The fewest changed words that line up an answer with a headword's words, or -1. A placeholder
// (sb, sth) stands for one to four words of the answer, or none ("spare sb sth" -> "spare").
function align(a, b, i = 0, j = 0) {
  if (j === b.length) return i === a.length ? 0 : -1;
  if (PLACEHOLDERS.has(b[j])) {
    let best = -1;
    for (let k = 0; k <= 4 && i + k <= a.length; k++) {
      const rest = align(a, b, i + k, j + 1);
      if (rest >= 0 && (best < 0 || rest < best)) best = rest;
    }
    return best;
  }
  if (i === a.length) return -1;
  if (a[i] === b[j]) return align(a, b, i + 1, j + 1);
  if (!isWordForm(a[i], b[j])) return -1;
  const rest = align(a, b, i + 1, j + 1);
  return rest < 0 ? -1 : rest + 1;
}

export function formScore(answer, headword) {
  const a = words(core(answer));
  const b = words(core(headword));
  if (!a.length || !b.length) return 0;
  if (a.join(' ') === b.join(' ')) return 1;
  const full = words(headword);
  const changed = align(words(answer), full.length > 8 ? b : full);
  if (changed === 0) return 0.95;            // the same words, with the sb/sth filled in
  return changed === 1 ? 0.9 : 0;
}

export function isFormOf(answer, headword) {
  return formScore(answer, headword) > 0;
}

// The headword of a list that an answer belongs to, or null: an exact match first, then a form.
export function wordOfAnswer(answer, headwords) {
  let best = null;
  let bestScore = 0;
  for (const h of headwords) {
    const s = formScore(answer, h);
    if (s > bestScore) { best = h; bestScore = s; }
  }
  return best;
}
