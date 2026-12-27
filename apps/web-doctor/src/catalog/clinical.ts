/**
 * The admin's clinical settings (M-06): follow-up days and the vitals list.
 * Loaded with the catalogue and kept on this computer for offline use.
 */
import { useSyncExternalStore } from "react";
import { request } from "../api/client";
import { normalizeSettings, type ClinicalSettings } from "./clinicalRules";

const KEY = "cos.doctor.clinical.settings";

function stored(): ClinicalSettings {
  try {
    return normalizeSettings(JSON.parse(localStorage.getItem(KEY) || "null"));
  } catch {
    return normalizeSettings(null);
  }
}

let settings = stored();
const listeners = new Set<() => void>();

export async function refreshClinicalSettings(): Promise<void> {
  try {
    settings = normalizeSettings(await request<unknown>("/catalog/settings"));
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      // Private mode: keep it for this session.
    }
    listeners.forEach((l) => l());
  } catch {
    // Offline: keep what is stored.
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const useClinicalSettings = (): ClinicalSettings => useSyncExternalStore(subscribe, () => settings);
