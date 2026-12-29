/**
 * The doctor's own terms per section: every term on a prescription they save
 * (picked or typed as new) counts one use (doctorData/learn.ts), synced to all
 * their computers (doctorData/items.ts, kind "term"). They come first in the
 * section's quick picks and search, ranked by use with a half-life, so a doctor's usual
 * words are one click away and their own words are searchable everywhere.
 */

import { listItems } from "../../../doctorData/items";
import { notePrefix } from "../../../doctorData/notes";

export type Suggestion = {
  label: string;
  /** Bangla text, for bilingual sections such as Advice. */
  labelBn?: string;
  /** Small grey text in the list, such as an ICD-10 code. */
  hint?: string;
  /** Other names the admin gave a preset; searched, not shown. */
  synonyms?: string[];
};

/** This doctor's terms for a section ("cc", "hx.medical"…), best first. */
export function loadRecent(key: string): Suggestion[] {
  return listItems("term", `${key}|`).map((it) => {
    const d = it.data as Suggestion;
    return { label: String(d.label ?? ""), ...(d.labelBn ? { labelBn: d.labelBn } : {}), ...(d.hint ? { hint: d.hint } : {}) };
  }).filter((s) => s.label.trim());
}

const noteTexts = (prefix: string) => listItems("note", prefix).map((it) => String(it.data.label ?? ""));

/** This doctor's notes for one item, best first. */
export const notesFor = (section: string, item: string): string[] => noteTexts(notePrefix(section, item));

/** Their notes for every item of a section, best first. */
export const notesInSection = (section: string): string[] => noteTexts(`${section}|`);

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
