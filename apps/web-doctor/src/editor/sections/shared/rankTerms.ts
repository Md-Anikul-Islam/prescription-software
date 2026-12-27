/**
 * Order of a section's matches while typing (pure):
 *   0  the text typed in full
 *   1  the doctor's own terms where a word starts with the text, best score first
 *   2  presets where a word starts with the text, in the order given
 *   3  own terms, then 4 presets, that only contain it
 * The full text comes first so Enter never adds another term ("cough" must
 * not add "Dry cough").
 */

import { labelKey } from "../../../doctorData/itemRules.ts";
import type { Suggestion } from "./recentTerms";

const hay = (s: Suggestion) => `${s.label} ${s.labelBn ?? ""} ${s.hint ?? ""}${s.synonyms?.length ? ` ${s.synonyms.join(" ")}` : ""}`.toLowerCase();

export function rankTerms(own: Suggestion[], presets: Suggestion[], query: string, limit = 50): Suggestion[] {
  const q = labelKey(query);
  const words = q.split(" ").filter(Boolean);
  if (!words.length) return [];
  const all = new Map<string, { s: Suggestion; own: number }>();
  own.forEach((s, i) => {
    const k = labelKey(s.label);
    if (k && !all.has(k)) all.set(k, { s, own: i });
  });
  for (const p of presets) {
    const k = labelKey(p.label);
    const mine = all.get(k);
    // The preset's Bangla text and search hint also find the doctor's own copy.
    if (!mine) all.set(k, { s: p, own: -1 });
    else if (mine.own >= 0) mine.s = { ...p, ...mine.s };
  }
  return [...all.values()]
    .flatMap((x, i) => {
      const h = hay(x.s);
      if (!words.every((w) => h.includes(w))) return [];
      const parts = h.split(/[\s/(),+-]+/);
      const starts = words.every((w) => parts.some((p) => p.startsWith(w)) || h.startsWith(w));
      const mine = x.own >= 0;
      return [{ ...x, i, group: labelKey(x.s.label) === q ? 0 : starts ? (mine ? 1 : 2) : mine ? 3 : 4 }];
    })
    .sort((a, b) => a.group - b.group || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.s);
}
