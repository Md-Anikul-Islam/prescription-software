/** Which medicines share an active ingredient. Pure, with no imports, so it is tested on its own. */

/** Salt and form words after a generic's name: "Diclofenac Sodium" and "Diclofenac Potassium" are both diclofenac. */
const SALTS = new Set(
  (
    "acetate anhydrous besilate besylate bromide citrate dihydrate dipropionate disodium fumarate furoate gluconate hcl hemihydrate " +
    "hydrobromide hydrochloride magnesium maleate mesylate monohydrate phosphate potassium propionate sodium succinate sulfate sulphate " +
    "tartrate trihydrate valerate bp usp inn"
  ).split(" "),
);

/** Two names of one ingredient. */
const SAME: Record<string, string> = { acetaminophen: "paracetamol", albuterol: "salbutamol", frusemide: "furosemide", clavulanate: "clavulanic acid" };

export type Ingredient = { key: string; name: string };

/** "Paracetamol + Caffeine" → paracetamol and caffeine. */
export function ingredientsOf(generic: string | undefined): Ingredient[] {
  const out: Ingredient[] = [];
  for (const part of (generic ?? "").replace(/\([^)]*\)|\[[^\]]*\]/g, " ").split(/\s*[+/,&]\s*|\s+and\s+/i)) {
    // "Paracetamol 500 mg" is paracetamol; "Vitamin B12" keeps its number.
    const name = part.replace(/\s+\d[\d.]*\s*(mg|mcg|g|ml|iu|%).*$/i, "").replace(/\s+/g, " ").trim();
    const words = name.toLowerCase().split(" ").filter(Boolean);
    while (words.length > 1 && SALTS.has(words[words.length - 1])) words.pop();
    const raw = words.join(" ");
    const key = SAME[raw] ?? raw;
    if (key && !out.some((i) => i.key === key)) out.push({ key, name });
  }
  return out;
}

/** The lines that share an ingredient with `generic`, and the ingredients shared. */
export function sharedWith<T extends { generic?: string }>(generic: string | undefined, lines: readonly T[]): { names: string[]; lines: T[] } {
  const mine = ingredientsOf(generic);
  const names = new Set<string>();
  const hits = lines.filter((l) => {
    const keys = ingredientsOf(l.generic).map((i) => i.key);
    const shared = mine.filter((i) => keys.includes(i.key));
    shared.forEach((i) => names.add(i.name));
    return shared.length > 0;
  });
  return { names: [...names], lines: hits };
}

/** Ingredients that more than one line contains, with those lines. */
export function repeatedIngredients<T extends { generic?: string }>(lines: readonly T[]): Array<Ingredient & { lines: T[] }> {
  const by = new Map<string, Ingredient & { lines: T[] }>();
  for (const l of lines) {
    for (const i of ingredientsOf(l.generic)) {
      const e = by.get(i.key) ?? { ...i, lines: [] };
      e.lines.push(l);
      by.set(i.key, e);
    }
  }
  return [...by.values()].filter((e) => e.lines.length > 1);
}
