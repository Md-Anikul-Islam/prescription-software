/**
 * Per-doctor editor preferences: screen layout and last tab per section
 * (FEATURE_PLAN §3.1, §3.2).
 *
 * Synced to the doctor's other computers as a doctor item (kind "prefs",
 * key "editor"; doctorData/items.ts). localStorage keeps a copy, read first
 * when the synced one has not loaded yet.
 */

import { getItem, putItem } from "../../doctorData/items";

import { isSectionKey, normalizeScreenLayout, type ScreenLayout, type SectionKey } from "../sections";

/** "exam" is the specialty form's tab: On examination, Treatment plan and Diagnosis. */
export type EditorTab = "list" | "groups" | "exam";

export type EditorPrefs = {
  version: 1;
  layout: ScreenLayout;
  lastTab: Partial<Record<SectionKey, EditorTab>>;
};

const KEY_PREFIX = "cos.editor.prefs.";

export function normalizePrefs(raw: unknown): EditorPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<EditorPrefs>;
  const lastTab: EditorPrefs["lastTab"] = {};
  for (const [k, v] of Object.entries(r.lastTab ?? {})) {
    if (isSectionKey(k) && (v === "list" || v === "groups" || (v === "exam" && (k === "oe" || k === "plan" || k === "dx")))) lastTab[k] = v;
  }
  return { version: 1, layout: normalizeScreenLayout(r.layout), lastTab };
}

export function loadPrefs(doctorId: string): EditorPrefs {
  const synced = getItem("prefs", "editor")?.data;
  if (synced) return normalizePrefs(synced);
  try {
    return normalizePrefs(JSON.parse(localStorage.getItem(KEY_PREFIX + doctorId) || "null"));
  } catch {
    return normalizePrefs(null);
  }
}

export function savePrefs(doctorId: string, prefs: EditorPrefs) {
  try {
    localStorage.setItem(KEY_PREFIX + doctorId, JSON.stringify(prefs));
  } catch {
    /* storage full or blocked: the synced copy still keeps it */
  }
  putItem("prefs", "editor", prefs as unknown as Record<string, unknown>);
}
