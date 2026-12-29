/**
 * Per-doctor editor preferences: screen layout and last tab per section
 * (FEATURE_PLAN §3.1, §3.2).
 *
 * Synced to the doctor's other computers as a doctor item (kind "prefs",
 * key "editor"; doctorData/items.ts). localStorage keeps a copy, read first
 * when the synced one has not loaded yet.
 */

import { getItem, putItem } from "../../doctorData/items";

import { isSectionKey, normalizeScreenLayout, type HxSubType, type ScreenLayout, type SectionKey } from "../sections";
import type { EditorSpecialty } from "../sections/specialties/doctorSpecialty";

/**
 * A tab of the section panel (components/tabs.ts lists what each section has):
 * the section itself, its groups, a specialty form, a history type, or the
 * tooth chart of Chief complaint.
 */
export type EditorTab = "list" | "groups" | "teeth" | `form:${string}` | `hx:${HxSubType}`;
const TAB = /^(?:list|groups|teeth|(?:form|hx):[a-z-]{1,40})$/;

export type EditorPrefs = {
  version: 1;
  layout: ScreenLayout;
  lastTab: Partial<Record<SectionKey, EditorTab>>;
};

const KEY_PREFIX = "cos.editor.prefs.";

export function normalizePrefs(raw: unknown, specialty: EditorSpecialty | null = null): EditorPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<EditorPrefs>;
  const lastTab: EditorPrefs["lastTab"] = {};
  for (const [k, v] of Object.entries(r.lastTab ?? {})) {
    if (isSectionKey(k) && typeof v === "string" && TAB.test(v)) lastTab[k] = v;
  }
  return { version: 1, layout: normalizeScreenLayout(r.layout, specialty), lastTab };
}

export function loadPrefs(doctorId: string, specialty: EditorSpecialty | null = null): EditorPrefs {
  const synced = getItem("prefs", "editor")?.data;
  if (synced) return normalizePrefs(synced, specialty);
  try {
    return normalizePrefs(JSON.parse(localStorage.getItem(KEY_PREFIX + doctorId) || "null"), specialty);
  } catch {
    return normalizePrefs(null, specialty);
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
