/**
 * The doctor's own terms per section: every term they add (picked or typed
 * as new) is kept with a use count, synced to all their computers
 * (doctorData/items.ts, kind "term"). They come first in the section's quick
 * picks and search, ranked by use with a half-life, so a doctor's usual
 * words are one click away and their own words are searchable everywhere.
 */

import { listItems, useItem } from "../../../doctorData/items";
import { labelKey } from "../../../doctorData/itemRules";

export type Suggestion = {
  label: string;
  /** Bangla text, for bilingual sections such as Advice. */
  labelBn?: string;
  /** Small grey text in the list, such as an ICD-10 code. */
  hint?: string;
};

/** This doctor's terms for a section ("cc", "hx.medical"…), best first. */
export function loadRecent(key: string): Suggestion[] {
  return listItems("term", `${key}|`).map((it) => {
    const d = it.data as Suggestion;
    return { label: String(d.label ?? ""), ...(d.labelBn ? { labelBn: d.labelBn } : {}), ...(d.hint ? { hint: d.hint } : {}) };
  }).filter((s) => s.label.trim());
}

/** Counts one more use of a term in a section; a new label becomes the doctor's own term. */
export function rememberRecent(key: string, s: Suggestion): void {
  const label = s.label.trim();
  if (!label) return;
  useItem("term", `${key}|${labelKey(label)}`, { label, ...(s.labelBn ? { labelBn: s.labelBn } : {}), ...(s.hint ? { hint: s.hint } : {}) });
}

/** Recents first, then the section's common list, without repeats. */
export function mergeSuggestions(recent: Suggestion[], common: Suggestion[]): Suggestion[] {
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const s of [...recent, ...common]) {
    const k = s.label.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

/** Case-insensitive match on the label, Bangla text or hint; words may come in any order. */
export function matchSuggestions(list: Suggestion[], query: string, limit = 8): Suggestion[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list.slice(0, limit);
  const hay = (s: Suggestion) => `${s.label} ${s.labelBn ?? ""} ${s.hint ?? ""}`.toLowerCase();
  const scored = list
    .filter((s) => words.every((w) => hay(s).includes(w)))
    .map((s) => ({ s, starts: s.label.toLowerCase().startsWith(words[0]) ? 0 : 1 }));
  scored.sort((a, b) => a.starts - b.starts);
  return scored.slice(0, limit).map((x) => x.s);
}
