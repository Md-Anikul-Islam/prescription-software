/**
 * How typed text matches a medicine (pure). As in DigitalRx, the name is
 * searched together with its strength: "napa 665", "napa 500mg", "napa syr".
 * Same rule as apps/web-doctor/src/catalog/medicineMatch.ts (search on the
 * doctor's computer): change both together.
 */

/** Separators between words. A dot inside a number (0.5) is not one. */
const SEPARATORS = /[\s/(),+&:;\-–—[\]]+|\.(?!\d)/g;

/** "Napa-Extra (New)" → " napa extra new": lower case, single spaces, one in front. */
export function fold(text: string): string {
  const t = text.normalize("NFC").toLowerCase().replace(SEPARATORS, " ").replace(/ {2,}/g, " ").trim();
  return t ? ` ${t}` : "";
}

type Med = { brand?: string | null; generic?: string | null; strength?: string | null; form?: string | null };
/** Folded search text of one medicine, made once. */
export type MedicineKeys = {
  brand: string;
  generic: string;
  /** Strength, also written without its spaces ("500 mg 500mg"), and form. */
  detail: string;
};

export type MedicineQuery = { text: string; words: string[]; length: number };

/** "500 mg" → "500mg". */
const squeeze = (s: string) => s.replace(/(\d) (?=[a-z%])/g, "$1");

export function medicineKeys(m: Med, foldText: (s: string) => string = fold): MedicineKeys {
  const strength = foldText(m.strength ?? "");
  const tight = squeeze(strength);
  return { brand: foldText(m.brand ?? ""), generic: foldText(m.generic ?? ""), detail: `${strength}${tight === strength ? "" : tight}${foldText(m.form ?? "")}` };
}

export function medicineQuery(query: string): MedicineQuery {
  const text = fold(query);
  return { text, words: text ? text.slice(1).split(" ") : [], length: Math.max(0, text.length - 1) };
}

/** From this many letters text inside a word of a generic counts, so "ace" is not every Paracetamol. */
export const INSIDE_GENERIC = 4;
/** Text inside a word of a brand counts from here, after every better match. */
export const INSIDE_BRAND = 2;

/**
 * 0 brand typed in full · 1 brand starts with it, or name and exact strength ·
 * 2 generic starts with it · 3 a word starts with it, or name and the start of a
 * strength or form · 4 inside a generic · 5 inside a brand · -1 no match.
 */
export function medicineTier(k: MedicineKeys, q: MedicineQuery): number {
  if (!q.text) return -1;
  // Most medicines stop here: a word typed is nowhere in them.
  const first = q.words[0];
  if (!k.brand.includes(first) && !k.generic.includes(first) && (q.words.length === 1 || !k.detail.includes(first))) return -1;
  if (k.brand === q.text) return 0;
  if (k.brand.startsWith(q.text)) return 1;
  if (k.generic.startsWith(q.text)) return 2;
  if (k.brand.includes(q.text) || k.generic.includes(q.text)) return 3;
  if (q.words.length > 1) {
    const t = nameAndStrength(k, q.words);
    if (t >= 0) return t;
  }
  const inside = q.text.slice(1);
  if (q.length >= INSIDE_GENERIC && k.generic.includes(inside)) return 4;
  if (q.length >= INSIDE_BRAND && k.brand.includes(inside)) return 5;
  return -1;
}

/** Every word starts a word of the medicine and at least one is in its name. A strength typed in full goes before one only begun. */
function nameAndStrength(k: MedicineKeys, words: string[]): number {
  let named = false;
  let full = true;
  for (const w of words) {
    const at = ` ${w}`;
    const inName = k.brand.includes(at) || k.generic.includes(at);
    if (!inName && !k.detail.includes(at)) return -1;
    if (inName && !/^\d/.test(w)) named = true;
    if (/^\d/.test(w) && !`${k.brand}${k.detail} `.includes(`${at} `)) full = false;
  }
  return named ? (full ? 1 : 3) : -1;
}

/** Only a few letters inside a word of the brand: too little to put the doctor's own medicine first. */
export function isWeakMatch(m: Med, query: string): boolean {
  const q = medicineQuery(query);
  return q.length < INSIDE_GENERIC && medicineTier(medicineKeys(m), q) === 5;
}
