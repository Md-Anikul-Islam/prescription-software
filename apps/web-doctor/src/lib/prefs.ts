import type { RxLineDraft } from "../api/types";
import { getSession, getToken, request } from "../api/client";
import { canonicalizeDose } from "./doseSchedule";
import { normalizeFrequency } from "./frequency";

const PREFS_KEY = "clinicalos.doctor.prefs.v1";

export type DoctorPrefs = {
  discipline: string;
  favorites: string[];
  recent: string[];
  lastUsed: Record<
    string,
    {
      dose?: string;
      frequency?: string;
      durationDays?: number;
      instruction?: string;
      instructionBn?: string;
    }
  >;
  complaints: string[];
  diagnoses: string[];
};

function disciplineKey(): string {
  const specialty = getSession()?.doctor?.specialty?.trim().toLowerCase();
  return specialty || "general";
}

function defaults(): DoctorPrefs {
  return {
    discipline: disciplineKey(),
    favorites: [],
    recent: [],
    lastUsed: {},
    complaints: [],
    diagnoses: [],
  };
}

export function loadPrefs(): DoctorPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return defaults();
    const parsed = JSON.parse(raw) as Partial<DoctorPrefs>;
    return {
      discipline: typeof parsed.discipline === "string" ? parsed.discipline : disciplineKey(),
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      recent: Array.isArray(parsed.recent) ? parsed.recent : [],
      lastUsed: parsed.lastUsed && typeof parsed.lastUsed === "object" ? parsed.lastUsed : {},
      complaints: Array.isArray(parsed.complaints) ? parsed.complaints : [],
      diagnoses: Array.isArray(parsed.diagnoses) ? parsed.diagnoses : [],
    };
  } catch {
    return defaults();
  }
}

function savePrefs(prefs: DoctorPrefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  void pushPrefsToServer(prefs);
}

async function pushPrefsToServer(prefs: DoctorPrefs) {
  if (!getToken()) return;
  try {
    await request("/medicines/prefs", {
      method: "PUT",
      body: JSON.stringify({
        discipline: prefs.discipline || disciplineKey(),
        favorites: prefs.favorites,
        recent: prefs.recent,
        lastUsed: prefs.lastUsed,
      }),
    });
  } catch {
    /* offline / API down — local cache remains source of truth */
  }
}

/** Pull server prefs for this doctor's specialty into localStorage. */
export async function hydratePrefsFromServer(): Promise<DoctorPrefs> {
  const local = loadPrefs();
  if (!getToken()) return local;
  try {
    const disc = disciplineKey();
    const remote = await request<{
      discipline?: string;
      favorites?: string[];
      recent?: string[];
      lastUsed?: DoctorPrefs["lastUsed"];
    }>(`/medicines/prefs?discipline=${encodeURIComponent(disc)}`);
    const merged: DoctorPrefs = {
      ...local,
      discipline: remote.discipline || disc,
      favorites: Array.isArray(remote.favorites) ? remote.favorites : local.favorites,
      recent: Array.isArray(remote.recent) ? remote.recent : local.recent,
      lastUsed:
        remote.lastUsed && typeof remote.lastUsed === "object"
          ? remote.lastUsed
          : local.lastUsed,
    };
    localStorage.setItem(PREFS_KEY, JSON.stringify(merged));
    return merged;
  } catch {
    return local;
  }
}

export function toggleFavorite(medicineId: string): boolean {
  const prefs = loadPrefs();
  prefs.discipline = disciplineKey();
  const idx = prefs.favorites.indexOf(medicineId);
  if (idx >= 0) prefs.favorites.splice(idx, 1);
  else {
    prefs.favorites.unshift(medicineId);
    prefs.favorites = prefs.favorites.slice(0, 20);
  }
  savePrefs(prefs);
  return prefs.favorites.includes(medicineId);
}

export function rememberRecent(medicineId: string) {
  const prefs = loadPrefs();
  prefs.discipline = disciplineKey();
  prefs.recent = [medicineId, ...prefs.recent.filter((id) => id !== medicineId)].slice(0, 12);
  savePrefs(prefs);
}

export function rememberLastUsed(medicineId: string, line: RxLineDraft) {
  if (!medicineId) return;
  const prefs = loadPrefs();
  prefs.discipline = disciplineKey();
  prefs.lastUsed[medicineId] = {
    dose: line.dose,
    frequency: line.frequency,
    durationDays: line.durationDays,
    instruction: line.instruction,
    instructionBn: line.instructionBn,
  };
  savePrefs(prefs);
}

export function applyLastUsed(
  medicineId: string,
  line: RxLineDraft,
  form?: string | null
): RxLineDraft {
  const last = loadPrefs().lastUsed[medicineId];
  if (!last) return line;
  // Frequency / days / instr from memory — dose amount may come from last,
  // but unit is always re-canonicalized to this medicine's form (no 1 vs 1 tab drift).
  const amountSource = last.dose || line.dose;
  return {
    ...line,
    dose: canonicalizeDose(amountSource, form),
    frequency: normalizeFrequency(last.frequency || line.frequency),
    durationDays: last.durationDays || line.durationDays,
    instruction: last.instruction || line.instruction,
    instructionBn: last.instructionBn || line.instructionBn,
  };
}

export function rememberPhrases(complaint: string, diagnosis: string) {
  const prefs = loadPrefs();
  const push = (list: string[], value: string) => {
    const v = value.trim();
    if (!v) return list;
    return [v, ...list.filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 40);
  };
  prefs.complaints = push(prefs.complaints, complaint);
  prefs.diagnoses = push(prefs.diagnoses, diagnosis);
  savePrefs(prefs);
}
