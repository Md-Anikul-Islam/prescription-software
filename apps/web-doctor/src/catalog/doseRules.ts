/**
 * The platform's dose rules (admin: Clinical presets → Dose rules), kept on
 * this computer so the dose guide works offline. The whole list is small, so it
 * is fetched whole: on login, with the catalogue, and when a medicine card opens
 * and the copy is older than a few minutes, because a corrected dose must not wait.
 */
import { useEffect, useSyncExternalStore } from "react";
import { request } from "../api/client";
import { idbAvailable, readPack, writePack } from "./db";

/** As `GET /catalog/dose-rules` sends it (apps/api/src/presets/dose-rules.ts). */
export type DoseRule = {
  id: string;
  generic: string;
  form: string;
  strength: string;
  dose: string;
  duration: string;
  meal: string;
  route: string;
  note: string;
  childMgPerKg: number | null;
  childTimes: number | null;
  childMaxMg: number | null;
  childNote: string;
  renalEgfrBelow: number | null;
  renalNote: string;
  pregnancyNote: string;
};

const FRESH_MS = 5 * 60 * 1000;

let rules: DoseRule[] = [];
let loaded = false;
let triedAt = 0;
let running: Promise<void> | null = null;
const listeners = new Set<() => void>();

function setRules(next: DoseRule[]) {
  rules = next;
  listeners.forEach((l) => l());
}

/** Loads the stored rules, then the server's. Offline or on an error the stored ones stay. */
export function refreshDoseRules(maxAgeMs = 0): Promise<void> {
  if (running) return running;
  if (Date.now() - triedAt < maxAgeMs) return Promise.resolve();
  triedAt = Date.now();
  running = (async () => {
    if (!loaded && idbAvailable()) {
      const p = await readPack("doseRules").catch(() => undefined);
      if (Array.isArray(p?.body)) setRules(p.body as DoseRule[]);
    }
    loaded = true;
    try {
      const next = await request<DoseRule[]>("/catalog/dose-rules");
      if (!Array.isArray(next)) return;
      setRules(next);
      if (idbAvailable()) await writePack("doseRules", new Date().toISOString(), next, next.length).catch(() => undefined);
    } catch {
      // Offline: keep what is stored.
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useDoseRules(): DoseRule[] {
  useEffect(() => void refreshDoseRules(FRESH_MS), []);
  return useSyncExternalStore(subscribe, () => rules);
}
