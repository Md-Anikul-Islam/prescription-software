/** Screen layout (E-01). Saved per doctor in `User.editorPrefs`. */

import { getSection, isSectionKey, SECTIONS } from "./registry";
import type { SectionKey } from "./types";

export type ScreenLayout = {
  columns: 1 | 2;
  left: SectionKey[];
  right: SectionKey[];
  hidden: SectionKey[];
};

export function defaultScreenLayout(): ScreenLayout {
  return {
    columns: 2,
    left: SECTIONS.filter((s) => s.defaultColumn === "left").map((s) => s.key),
    right: SECTIONS.filter((s) => s.defaultColumn === "right").map((s) => s.key),
    hidden: SECTIONS.filter((s) => !s.visibleByDefault).map((s) => s.key),
  };
}

/**
 * Repairs a stored layout against the current registry: drops unknown keys and
 * duplicates, keeps Rx visible, and appends sections the layout doesn't know
 * yet to their default column.
 */
export function normalizeScreenLayout(input: Partial<ScreenLayout> | null | undefined): ScreenLayout {
  const base = defaultScreenLayout();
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
    if (!seen.has(s.key)) (s.defaultColumn === "left" ? left : right).push(s.key);
  }
  const hidden = (Array.isArray(input.hidden) ? input.hidden : []).filter(
    (k): k is SectionKey => isSectionKey(k) && getSection(k).hideable,
  );
  return {
    columns: input.columns === 1 ? 1 : 2,
    left,
    right,
    hidden: [...new Set(hidden)],
  };
}
