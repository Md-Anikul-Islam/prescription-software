/**
 * Unsaved prescriptions on this computer (O-05): what the doctor is writing is
 * kept per patient while they write, so a closed tab, a reload or a crash
 * loses nothing. A draft goes when the prescription is saved or discarded.
 * Drafts stay on this computer; they are not sent to the server.
 */

import type { Patient } from "../api/types";
import type { RxContentV2 } from "../editor/content";
import { idbOk, openDoctorDb, reqDone, txDone } from "./db";

export type Draft = {
  /** The patient's id: one draft per patient. */
  id: string;
  patient: Patient;
  content: RxContentV2;
  savedAt: string;
};

/** Drafts older than this are dropped when the editor starts. */
const KEEP_DAYS = 14;

export async function getDraft(doctorId: string, patientId: string): Promise<Draft | null> {
  if (!idbOk()) return null;
  try {
    const db = await openDoctorDb(doctorId);
    const d = await reqDone<Draft | undefined>(db.transaction("drafts").objectStore("drafts").get(patientId));
    return d ?? null;
  } catch {
    return null;
  }
}

export async function putDraft(doctorId: string, patient: Patient, content: RxContentV2): Promise<void> {
  if (!idbOk()) return;
  try {
    const db = await openDoctorDb(doctorId);
    const tx = db.transaction("drafts", "readwrite");
    // Plain copies: the editor's patient and content are MobX observables
    // (Proxies), which IndexedDB cannot clone (DataCloneError).
    const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
    const draft: Draft = { id: patient.id, patient: plain(patient), content: plain(content), savedAt: new Date().toISOString() };
    tx.objectStore("drafts").put(draft);
    await txDone(tx);
  } catch (e) {
    // A draft is a safety net: failing to keep one must not stop the doctor.
    console.warn("Could not keep the draft", e);
  }
}

export async function deleteDraft(doctorId: string, patientId: string): Promise<void> {
  if (!idbOk()) return;
  try {
    const db = await openDoctorDb(doctorId);
    const tx = db.transaction("drafts", "readwrite");
    tx.objectStore("drafts").delete(patientId);
    await txDone(tx);
  } catch {
    // ignore
  }
}

/** All drafts, newest first, after dropping the old ones. */
export async function listDrafts(doctorId: string): Promise<Draft[]> {
  if (!idbOk()) return [];
  try {
    const db = await openDoctorDb(doctorId);
    const all = await reqDone<Draft[]>(db.transaction("drafts").objectStore("drafts").getAll());
    const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
    const old = all.filter((d) => Date.parse(d.savedAt) < cutoff);
    if (old.length) {
      const tx = db.transaction("drafts", "readwrite");
      for (const d of old) tx.objectStore("drafts").delete(d.id);
      await txDone(tx);
    }
    return all.filter((d) => !old.includes(d)).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}
