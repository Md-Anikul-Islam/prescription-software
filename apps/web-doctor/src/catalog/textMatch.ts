/**
 * How typed text matches a name, the same in every section of the editor (pure).
 *
 * Names are folded once, when the catalogue loads: lower case, separators
 * turned into single spaces, one space in front. "A word starts with" is then a
 * plain substring test, with nothing to split on each keystroke.
 */

/** Separators between words. A dot inside a number (0.5) is not one. */
const SEPARATORS = /[\s/(),+&:;\-–—[\]]+|\.(?!\d)/g;

/** "X-Ray (Chest)" → " x ray chest". Empty text folds to "". */
export function fold(text: string): string {
  const t = text.normalize("NFC").toLowerCase().replace(SEPARATORS, " ").replace(/ {2,}/g, " ").trim();
  return t ? ` ${t}` : "";
}

export type TextQuery = {
  /** The folded query, with its leading space. */
  text: string;
  words: string[];
};

export function textQuery(query: string): TextQuery {
  const text = fold(query);
  return { text, words: text ? text.slice(1).split(" ") : [] };
}

/** Best first: the name starts with it; every typed word starts a word ("pain" in "Back pain"); every word is somewhere inside. */
export const STARTS = 0;
export const WORD = 1;
export const INSIDE = 2;
export const NO_MATCH = -1;

/** `hay` is folded text, the name first and other searchable text (Bangla, code, synonyms) after it. */
export function matchText(hay: string, q: TextQuery): number {
  if (!q.text) return NO_MATCH;
  if (hay.startsWith(q.text)) return STARTS;
  if (hay.includes(q.text)) return WORD;
  let word = true;
  for (const w of q.words) {
    if (!hay.includes(w)) return NO_MATCH;
    if (word && !hay.includes(` ${w}`)) word = false;
  }
  return word ? WORD : INSIDE;
}
