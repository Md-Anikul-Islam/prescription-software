/** Screen layout (E-01). Saved per doctor in `User.editorPrefs`. */

import { getSection, isSectionKey, SECTIONS } from "./registry";
import type { EditorSpecialty } from "./specialties/doctorSpecialty";
import type { SectionDef, SectionKey } from "./types";

export type ScreenLayout = {
  columns: 1 | 2;
  left: SectionKey[];
  right: SectionKey[];
  hidden: SectionKey[];
};

/** Glasses, physiotherapy and diet start visible only for the specialties that write them. */
const startsHidden = (s: SectionDef, specialty: EditorSpecialty | null) =>
  !s.visibleByDefault || (!!s.specialties && !(specialty && s.specialties.includes(specialty)));

export function defaultScreenLayout(specialty: EditorSpecialty | null = null): ScreenLayout {
  return {
    columns: 2,
    left: SECTIONS.filter((s) => s.defaultColumn === "left").map((s) => s.key),
    right: SECTIONS.filter((s) => s.defaultColumn === "right").map((s) => s.key),
    hidden: SECTIONS.filter((s) => startsHidden(s, specialty)).map((s) => s.key),
  };
}

/**
 * Repairs a stored layout against the current registry: drops unknown keys and
 * duplicates, keeps Rx visible, and appends sections the layout doesn't know
 * yet: in their default column, after the section they follow there.
 */
export function normalizeScreenLayout(input: Partial<ScreenLayout> | null | undefined, specialty: EditorSpecialty | null = null): ScreenLayout {
  const base = defaultScreenLayout(specialty);
  if (!input) return base;
  const seen = new Set<SectionKey>();
  const clean = (list: unknown): SectionKey[] =>
    (Array.isArray(list) ? list : []).filter((k): k is SectionKey => {
      if (!isSectionKey(k) || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  const left = clean(input.left);
  const right = clean(input.right);
  for (const s of SECTIONS) {
    if (seen.has(s.key)) continue;
    const column = s.defaultColumn === "left" ? left : right;
    const before = SECTIONS.slice(0, SECTIONS.indexOf(s)).reverse().find((b) => column.includes(b.key));
    column.splice(before ? column.indexOf(before.key) + 1 : column.length, 0, s.key);
  }
  const hidden = (Array.isArray(input.hidden) ? input.hidden : []).filter(
    (k): k is SectionKey => isSectionKey(k) && getSection(k).hideable,
  );
  return {
    columns: input.columns === 1 ? 1 : 2,
    left,
    right,
    hidden: [...new Set([...hidden, ...SECTIONS.filter((s) => !seen.has(s.key) && startsHidden(s, specialty)).map((s) => s.key)])],
  };
}
