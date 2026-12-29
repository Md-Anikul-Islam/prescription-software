/**
 * Local EHR cache for React doctor — merge target for sync pull.
 * Shape mirrors ClinicalOSDB subset used by the HTML prototype.
 */

import { storedLines } from "../api/client";
import type { Patient, Prescription, QueueRow } from "../api/types";
import { linesOfOldCopy } from "../editor/visit/pastLine";

const EHR_KEY = "clinicalos.react.ehr.v1";

export type LocalEhr = {
  patients: Patient[];
  prescriptions: Prescription[];
  queue: QueueRow[];
  updatedAt: string;
};

function blank(): LocalEhr {
  return {
    patients: [],
    prescriptions: [],
    queue: [],
    updatedAt: new Date().toISOString(),
  };
}

/** The stored text as today's shape: a prescription kept by an earlier version has no `lines`. */
function parseEhr(raw: string): LocalEhr {
  const ehr = { ...blank(), ...JSON.parse(raw) } as LocalEhr;
  ehr.prescriptions = ehr.prescriptions.map((rx) => (Array.isArray(rx.lines) ? rx : { ...rx, lines: linesOfOldCopy(rx.medications) }));
  return ehr;
}

export function loadEhr(): LocalEhr {
  try {
    const raw = localStorage.getItem(EHR_KEY);
    if (!raw) return blank();
    return parseEhr(raw);
  } catch {
    return blank();
  }
}

export function saveEhr(ehr: LocalEhr) {
  const next = { ...ehr, updatedAt: new Date().toISOString() };
  localStorage.setItem(EHR_KEY, JSON.stringify(next));
  void window.clinicalOSDesktop?.localDbSet?.(EHR_KEY, JSON.stringify(next));
  return next;
}

export async function hydrateEhr(): Promise<LocalEhr> {
  const local = loadEhr();
  if (window.clinicalOSDesktop?.localDbGet) {
    try {
      const raw = await window.clinicalOSDesktop.localDbGet(EHR_KEY);
      if (raw) {
        const desktop = parseEhr(raw);
        const localMs = stampMs(local.updatedAt);
        const deskMs = stampMs(desktop.updatedAt);
        // Keep whichever store is newer — never clobber fresher localStorage.
        if (deskMs > localMs) {
          localStorage.setItem(EHR_KEY, raw);
          return desktop;
        }
        if (localMs > deskMs && local.updatedAt) {
          void window.clinicalOSDesktop.localDbSet?.(EHR_KEY, JSON.stringify(local));
        }
        return local;
      }
    } catch {
      /* ignore */
    }
  }
  return local;
}

function stampMs(value: unknown) {
  if (!value) return 0;
  const t = new Date(String(value)).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function mapPatient(p: Record<string, unknown>): Patient {
  const mapped: Patient = {
    id: String(p.id),
    name: String(p.name || ""),
    nameBn: String(p.nameBn || ""),
    ageYears: (p.ageYears as number | null) ?? null,
    sex: String(p.sex || ""),
    phone: String(p.phone || ""),
    weightKg: (p.weightKg as number | null) ?? null,
    heightCm: (p.heightCm as number | null) ?? null,
    allergies: Array.isArray(p.allergies) ? (p.allergies as string[]) : [],
    conditions: Array.isArray(p.conditions) ? (p.conditions as string[]) : [],
    lastVisit: p.updatedAt ? String(p.updatedAt).slice(0, 10) : "",
    bloodGroup: String(p.bloodGroup || ""),
    address: String(p.address || ""),
    // Stored chronicMeds on Patient; GET /patients/:id may also merge recent Rx brands.
    chronicMeds: Array.isArray(p.chronicMeds) ? (p.chronicMeds as string[]) : [],
  };
  return mapped;
}

function mapRx(rx: Record<string, unknown>): Prescription {
  const lines = (rx.lines as Array<Record<string, unknown>>) || [];
  return {
    id: String(rx.id),
    patientId: String(rx.patientId),
    chamberId: String(rx.chamberId || ""),
    status: String(rx.status || "").toLowerCase(),
    chiefComplaint: String(rx.chiefComplaint || ""),
    diagnosis: String(rx.diagnosis || ""),
    advice: String(rx.advice || ""),
    adviceBn: String(rx.adviceBn || ""),
    followUpDate: rx.followUpDate ? String(rx.followUpDate).slice(0, 10) : "",
    authoredOn: String(rx.signedAt || rx.createdAt || new Date().toISOString()),
    shareToken: rx.shareToken ? String(rx.shareToken) : undefined,
    verifyCode: rx.verifyCode ? String(rx.verifyCode) : undefined,
    lines: storedLines(rx.lines),
    medications: lines.map((l, i) => ({
      drugId: String(l.medicineId || `line-${i}`),
      medicineId: l.medicineId ? String(l.medicineId) : undefined,
      brand: String(l.brand || ""),
      generic: String(l.generic || ""),
      strength: String(l.strength || ""),
      dose: String(l.dose || ""),
      frequency: String(l.frequency || ""),
      durationDays: parseInt(String(l.duration || "").replace(/\D/g, ""), 10) || 5,
      instruction: String(l.instructions || ""),
    })),
  };
}

function mapQueue(row: Record<string, unknown>): QueueRow {
  return {
    id: String(row.id),
    serial: Number(row.serial),
    status: String(row.status || "").toLowerCase(),
    feeBdt: (row.feeBdt as number | null) ?? null,
    patientId: String(row.patientId || (row.patient as { id?: string })?.id || ""),
    patient: row.patient ? mapPatient(row.patient as Record<string, unknown>) : null,
    vitals: (row.vitalsJson || row.vitals || null) as Record<string, unknown> | null,
    checkedInAt: row.createdAt
      ? new Date(String(row.createdAt)).toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
        })
      : "—",
    chamberId: String(row.chamberId || ""),
  };
}

export type MergeResult = {
  merged: number;
  skippedPending: number;
  conflicts: Array<Record<string, unknown>>;
};

/** Merge sync pull bundle into local EHR, skipping pending outbox entity keys. */
export function applyPullToEhr(
  bundle: {
    patients?: Array<Record<string, unknown>>;
    prescriptions?: Array<Record<string, unknown>>;
    queue?: Array<Record<string, unknown>>;
  },
  pendingKeys: Set<string>
): MergeResult {
  const ehr = loadEhr();
  let merged = 0;
  let skippedPending = 0;
  const conflicts: Array<Record<string, unknown>> = [];

  for (const sp of bundle.patients || []) {
    const id = String(sp.id);
    if (pendingKeys.has(`patient:${id}`)) {
      skippedPending += 1;
      continue;
    }
    if (sp.deletedAt) {
      ehr.patients = ehr.patients.filter((p) => p.id !== id);
      ehr.prescriptions = ehr.prescriptions.filter((r) => r.patientId !== id);
      ehr.queue = ehr.queue.filter((q) => q.patientId !== id);
      merged += 1;
      continue;
    }
    const mapped = mapPatient(sp);
    const idx = ehr.patients.findIndex((p) => p.id === id);
    if (idx < 0) {
      ehr.patients.push(mapped);
      merged += 1;
    } else if (stampMs(sp.updatedAt) >= stampMs(ehr.patients[idx].lastVisit)) {
      const prev = ehr.patients[idx];
      // Prefer server chronicMeds when present; otherwise keep local chips.
      const chronicMeds = Array.isArray(sp.chronicMeds)
        ? (sp.chronicMeds as string[])
        : prev.chronicMeds || [];
      const allergies = Array.isArray(sp.allergies) ? mapped.allergies : prev.allergies || [];
      const conditions = Array.isArray(sp.conditions)
        ? mapped.conditions
        : prev.conditions || [];
      ehr.patients[idx] = { ...prev, ...mapped, allergies, conditions, chronicMeds };
      merged += 1;
    }
  }

  for (const sr of bundle.prescriptions || []) {
    const id = String(sr.id);
    if (pendingKeys.has(`rx:${id}`)) {
      skippedPending += 1;
      continue;
    }
    const mapped = mapRx(sr);
    const idx = ehr.prescriptions.findIndex((r) => r.id === id);
    if (idx < 0) {
      ehr.prescriptions.unshift(mapped);
      merged += 1;
    } else {
      ehr.prescriptions[idx] = { ...ehr.prescriptions[idx], ...mapped };
      merged += 1;
    }
  }

  for (const sq of bundle.queue || []) {
    const id = String(sq.id || "");
    if (id && pendingKeys.has(`queue:${id}`)) {
      skippedPending += 1;
      continue;
    }
    const mapped = mapQueue(sq);
    let idx = id ? ehr.queue.findIndex((q) => q.id === id) : -1;
    if (idx < 0) {
      idx = ehr.queue.findIndex(
        (q) =>
          q.patientId === mapped.patientId &&
          q.chamberId === mapped.chamberId &&
          Number(q.serial) === Number(mapped.serial)
      );
    }
    if (idx < 0) {
      ehr.queue.push(mapped);
      merged += 1;
    } else {
      ehr.queue[idx] = { ...ehr.queue[idx], ...mapped };
      merged += 1;
    }
  }

  saveEhr(ehr);
  return { merged, skippedPending, conflicts };
}

export function upsertLocalPatient(patient: Patient) {
  const ehr = loadEhr();
  const idx = ehr.patients.findIndex((p) => p.id === patient.id);
  if (idx < 0) ehr.patients.unshift(patient);
  else ehr.patients[idx] = { ...ehr.patients[idx], ...patient };
  saveEhr(ehr);
}

export function upsertLocalRx(rx: Prescription) {
  const ehr = loadEhr();
  ehr.prescriptions = [rx, ...ehr.prescriptions.filter((r) => r.id !== rx.id)].slice(0, 200);
  saveEhr(ehr);
}

/** Earlier signed copy, after the doctor saves a change. */
export function markLocalRxSuperseded(id: string) {
  const ehr = loadEhr();
  const idx = ehr.prescriptions.findIndex((r) => r.id === id);
  if (idx < 0) return;
  ehr.prescriptions[idx] = { ...ehr.prescriptions[idx], status: "superseded" };
  saveEhr(ehr);
}

export function localRxForPatient(patientId: string): Prescription[] {
  return loadEhr().prescriptions.filter((r) => r.patientId === patientId);
}
