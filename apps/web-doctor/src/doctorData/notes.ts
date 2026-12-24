/**
 * The doctor's own notes as data (pure). A note belongs to its item: "Fever"
 * offers the notes this doctor writes for fever. One field can hold several,
 * joined with commas, as in DigitalRx.
 */

import { labelKey } from "./itemRules.ts";

/** Longer text is about one visit, not a suggestion. */
export const MAX_NOTE = 200;

/** FNV-1a, enough to tell one item's notes apart in their key. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

/** Key prefix of one item's notes: "cc|fever|". */
export const notePrefix = (section: string, item: string) => `${section}|${labelKey(item).slice(0, 120)}|`;
export const noteKey = (section: string, item: string, note: string) => notePrefix(section, item) + hash(labelKey(note));

const pattern = (note: string) => new RegExp(`(^|,)\\s*${note.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*(?=,|$)`, "i");
const tidy = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean).join(", ");

/** The field holds this note, alone or between commas. */
export const hasNote = (text: string, note: string) => !!note.trim() && pattern(note).test(text);

/** Adds the note to the field, or takes it out. */
export function toggleNote(text: string, note: string): string {
  if (hasNote(text, note)) return tidy(text.replace(pattern(note), "$1"));
  return text.trim() ? `${text.trim()}, ${note.trim()}` : note.trim();
}

/** The notes in a field: known ones picked from the list, then what was typed, whole. */
export function noteParts(text: string, known: string[]): string[] {
  const out: string[] = [];
  let rest = text.trim();
  for (const k of [...known].sort((a, b) => b.length - a.length)) {
    if (!hasNote(rest, k)) continue;
    out.push(k);
    rest = tidy(rest.replace(pattern(k), "$1"));
  }
  return rest ? [...out, rest] : out;
}

export type NoteOption = { note: string; /** Written for this item before, not only for another one here. */ mine: boolean };

/** Notes to offer: this item's, then the section's others. Each list comes best first. */
export function noteOptions(forItem: string[], inSection: string[], query: string, limit = 12): NoteOption[] {
  const words = labelKey(query).split(" ").filter(Boolean);
  const seen = new Set<string>();
  const out: NoteOption[] = [];
  const add = (list: string[], mine: boolean) => {
    for (const note of list) {
      const k = labelKey(note);
      if (!k || seen.has(k) || !words.every((w) => k.includes(w))) continue;
      seen.add(k);
      out.push({ note, mine });
    }
  };
  add(forItem, true);
  add(inSection, false);
  return out.slice(0, limit);
}

/**
 * Text about one patient: their name, or a phone number. It is never
 * remembered, because it would be offered for another patient.
 */
export function namesPatient(text: string, patient?: { name?: string; nameBn?: string } | null): boolean {
  const latin = text.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
  if (/\d(?:[\s-]?\d){8,}/.test(latin)) return true;
  const words = (s: string) => s.toLowerCase().normalize("NFC").split(/[^\p{L}\p{M}\d]+/u).filter(Boolean);
  const names = words(`${patient?.name ?? ""} ${patient?.nameBn ?? ""}`).filter((w) => w.length >= 3);
  // Bangla joins endings to the name ("রহিমের"), so a word may only start with it.
  return words(text).some((w) => names.some((n) => w === n || (/[^\x00-\x7f]/.test(n) && w.startsWith(n))));
}
