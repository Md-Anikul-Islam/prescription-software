import * as api from "../../api/client";
import type { Patient, Prescription, QueueRow } from "../../api/types";
import { markLocalRxSuperseded, upsertLocalRx } from "../../lib/ehr";
import { enqueue } from "../../sync/engine";
import type { RxContentV2 } from "../content";
import type { SavedRx } from "../store/VisitStore";
import { newOfflineCodes } from "./offlineCodes";
import { signPayload } from "./output";

/** Mark today's serial done in the sync outbox (same fields as the classic workbench). */
export function enqueueQueueDone(row: QueueRow, patientId: string, chamberId: string | null, now = new Date().toISOString()) {
  enqueue("queue.upsert", {
    id: row.id,
    chamberId: row.chamberId || chamberId,
    patientId,
    serial: row.serial,
    status: "done",
    feeBdt: row.feeBdt,
    updatedAt: now,
  });
}

/**
 * Keep a signed Rx on this computer and queue it for the server.
 * Patients already exist server-side: do not patient.upsert (a thin chart can wipe allergies).
 */
export function finishOfflineSave(opts: {
  content: RxContentV2;
  patient: Patient;
  chamberId: string | null;
  queueRow: QueueRow | null;
  previousId?: string;
}): SavedRx {
  const now = new Date().toISOString();
  const codes = newOfflineCodes();
  const body = signPayload(opts.content, opts.patient.id, opts.chamberId);
  enqueue("prescription.sign", {
    ...body,
    id: codes.id,
    signedAt: now,
    shareToken: codes.shareToken,
    verifyCode: codes.verifyCode,
    updatedAt: now,
    ...(opts.previousId ? { previousId: opts.previousId } : {}),
  });
  if (opts.queueRow) enqueueQueueDone(opts.queueRow, opts.patient.id, opts.chamberId, now);

  const local: Prescription = {
    id: codes.id,
    patientId: opts.patient.id,
    chamberId: opts.chamberId || "",
    status: "signed",
    chiefComplaint: body.chiefComplaint,
    diagnosis: body.diagnosis,
    advice: body.advice,
    adviceBn: body.adviceBn,
    followUpDate: body.followUpDate || "",
    authoredOn: now,
    shareToken: codes.shareToken,
    verifyCode: codes.verifyCode,
    content: opts.content as unknown as Record<string, unknown>,
    patient: { id: opts.patient.id, name: opts.patient.name, phone: opts.patient.phone ?? undefined },
    lines: api.storedLines(body.lines),
    medications: [],
  };
  upsertLocalRx(local);
  if (opts.previousId) markLocalRxSuperseded(opts.previousId);

  return {
    id: codes.id,
    verifyCode: codes.verifyCode,
    shareToken: codes.shareToken,
    authoredOn: now,
    snapshot: JSON.stringify(opts.content),
  };
}
