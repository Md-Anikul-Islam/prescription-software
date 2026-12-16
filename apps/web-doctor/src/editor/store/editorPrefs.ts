/**
 * Per-doctor editor preferences: screen layout and last tab per section
 * (FEATURE_PLAN §3.1, §3.2).
 *
 * Stored in localStorage for now. When C-03 lands, `GET/PUT
 * /doctors/me/editor-prefs` becomes the source of truth and this cache is
 * pushed through the sync outbox (O-04).
 */

import { isSectionKey, normalizeScreenLayout, type ScreenLayout, type SectionKey } from "../sections";

export type EditorTab = "list" | "groups";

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
    if (isSectionKey(k) && (v === "list" || v === "groups")) lastTab[k] = v;
  }
  return { version: 1, layout: normalizeScreenLayout(r.layout), lastTab };
}

export function loadPrefs(doctorId: string): EditorPrefs {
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
    /* storage full or blocked: the layout just won't survive reload */
  }
}
