// The word table: everyday words, Dutch and English, onto ONE canonical label with its category
// (`fiets`, `bicycle`, `bike` → label `bicycle`, category `vervoer`). It is the one scorer of an offering's or a
// post's category: the coarse rung of disclosure (`offeringsTaxonomy.js`), the persona view and the pinboard's
// category suggestion all read it, so no two of them can disagree about a text.
//
// Pure — web ≡ mobile ≡ box, no I/O. The table is hand-kept (`offeringWords.json`); a word it does not know is no
// evidence, never a guess.

import tableJson from './offeringWords.json' with { type: 'json' };

/** The table's entries: a lowercase word → `{ tag, category? }`. */
const WORDS = tableJson.entries;

/** Lowercase word tokens of a free text (letters incl. accents, digits, hyphens kept inside a word). */
function tokenise(text) {
  if (typeof text !== 'string' || !text) return [];
  return text.toLowerCase().split(/[^a-zà-ÿ0-9-]+/).filter(Boolean);
}

/**
 * One word in the table: its canonical label and category, or null for a word the table does not know.
 * @param {string} token
 * @returns {{ tag: string, category?: string } | null}
 */
export function normaliseTag(token) {
  if (typeof token !== 'string' || !token) return null;
  return WORDS[token.toLowerCase()] ?? null;
}

/** The table's entries for the words of a text, each with the `word` it was found as; a hyphenated word the table
 * does not know whole is read by its parts. */
function knownWords(text) {
  const out = [];
  for (const token of tokenise(text)) {
    const whole = normaliseTag(token);
    if (whole) { out.push({ ...whole, word: token }); continue; }
    if (token.includes('-')) for (const part of token.split('-')) { const k = normaliseTag(part); if (k) out.push({ ...k, word: part }); }
  }
  return out;
}

/**
 * The LABELS of a thing, as every comparison reads them, each with the person's own WORD for it: the labels a person
 * accepted (one that is a word of the table counts as that word's one label), then the table's labels found in the
 * text. A word of the text the table does not know is no label. The word is what a reason shows: `fiets`, not the
 * table's `bicycle`.
 * @param {{text?: string, tags?: string[]}} [thing]
 * @returns {Map<string, string>} label → the word it was written as; accepted ones first
 */
export function labelWordsOf({ text = '', tags = [] } = {}) {
  const out = new Map();
  for (const tag of Array.isArray(tags) ? tags : []) {
    const label = normaliseTag(tag)?.tag ?? tag;
    if (label && !out.has(label)) out.set(label, tag);
  }
  for (const k of knownWords(text)) if (!out.has(k.tag)) out.set(k.tag, k.word);
  return out;
}

/** The labels alone (`labelWordsOf`), none twice, accepted ones first. */
export function labelsOf(thing) {
  return [...labelWordsOf(thing).keys()];
}

/**
 * The category of a free text and the canonical labels found in it: the category with the most words of the text,
 * the first found winning a tie. `{ categoryId: null, tags: [] }` when the table knows none of its words.
 * @param {string} text
 * @returns {{ categoryId: string | null, tags: string[] }}
 */
export function categoryFor(text) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  /** @type {Set<string>} */
  const tags = new Set();
  for (const known of knownWords(text)) {
    tags.add(known.tag);
    // a hobby or a thing with a label only is no evidence for a category
    if (known.category) counts.set(known.category, (counts.get(known.category) ?? 0) + 1);
  }
  let best = null;
  let bestCount = 0;
  for (const [category, n] of counts) if (n > bestCount) { best = category; bestCount = n; }
  return { categoryId: best, tags: [...tags] };
}
