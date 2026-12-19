/**
 * Chamber desk status for intake gating.
 * Source of truth: Nest `GET/PUT /chambers/:id/desk-status|assistant-presence`
 * (assigned assistants + shared present/absent for the calendar day).
 */

import * as api from "../api/client";

export type ChamberAssistantMode = "yes" | "no" | "unset";

export type ChamberDeskAssistant = {
  id: string;
  fullName: string;
};

export type ChamberDeskStatus = {
  chamberId: string;
  hasAssistant: boolean;
  assistantPresentToday: boolean;
  date: string;
  doctorDoesOwnIntake: boolean;
  assistants: ChamberDeskAssistant[];
};

function normalizeDeskStatus(status: api.ChamberDeskStatusDto): ChamberDeskStatus {
  const assistants = Array.isArray(status.assistants)
    ? status.assistants
        .map((a) => ({
          id: String(a?.id || ""),
          fullName: String(a?.fullName || "").trim(),
        }))
        .filter((a) => a.id && a.fullName)
    : [];
  return {
    chamberId: status.chamberId,
    hasAssistant: status.hasAssistant,
    assistantPresentToday: status.assistantPresentToday,
    date: status.date,
    doctorDoesOwnIntake: status.doctorDoesOwnIntake,
    assistants,
  };
}

const cache = new Map<string, ChamberDeskStatus>();
const listeners = new Set<() => void>();

export function subscribeChamberDesk(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore */
    }
  });
}

function putCache(status: ChamberDeskStatus): ChamberDeskStatus {
  cache.set(status.chamberId, status);
  notify();
  return status;
}

export function getChamberDeskStatus(chamberId: string): ChamberDeskStatus | null {
  if (!chamberId) return null;
  return cache.get(chamberId) || null;
}

export async function refreshChamberDeskStatus(chamberId: string): Promise<ChamberDeskStatus | null> {
  if (!chamberId) return null;
  try {
    const status = await api.getChamberDeskStatus(chamberId);
    return putCache(normalizeDeskStatus(status));
  } catch (ex) {
    console.warn("[desk-status]", chamberId, ex instanceof Error ? ex.message : ex);
    return cache.get(chamberId) || null;
  }
}

export async function setAssistantPresentToday(
  chamberId: string,
  present: boolean
): Promise<ChamberDeskStatus | null> {
  if (!chamberId) return null;
  const status = await api.setChamberAssistantPresence(chamberId, present);
  return putCache(normalizeDeskStatus(status));
}

/** Assigned assistant names for this chamber (from last desk-status refresh). */
export function loadChamberAssistants(chamberId: string): ChamberDeskAssistant[] {
  return getChamberDeskStatus(chamberId)?.assistants || [];
}

/** Assigned assistant for this chamber? (from last desk-status refresh). */
export function loadChamberHasAssistant(chamberId: string): ChamberAssistantMode {
  const s = getChamberDeskStatus(chamberId);
  if (!s) return "unset";
  return s.hasAssistant ? "yes" : "no";
}

/** @deprecated local-only; prefer setAssistantPresentToday (server). */
export function saveChamberHasAssistant(_chamberId: string, _hasAssistant: boolean): void {
  /* no-op — hasAssistant comes from UserChamber assignments */
}

/** Present today from cache; null if not loaded yet. */
export function loadAssistantPresentToday(chamberId: string): boolean | null {
  const s = getChamberDeskStatus(chamberId);
  if (!s) return null;
  if (!s.hasAssistant) return false;
  return s.assistantPresentToday;
}

/** @deprecated use setAssistantPresentToday */
export function saveAssistantPresentToday(chamberId: string, present: boolean): void {
  void setAssistantPresentToday(chamberId, present);
}

/**
 * Doctor does reception intake when:
 * - no active assistant is assigned to this chamber, or
 * - the assistant is marked absent today (assistant desk or doctor override).
 * Defaults to assistant intake while status is still loading (safer for clinic day).
 */
export function doctorDoesOwnIntake(chamberId: string): boolean {
  if (!chamberId) return false;
  const s = getChamberDeskStatus(chamberId);
  if (!s) return false;
  return s.doctorDoesOwnIntake;
}
