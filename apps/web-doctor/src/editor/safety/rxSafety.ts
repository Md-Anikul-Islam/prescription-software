/**
 * Safety checks on the prescription's medicines (FEATURE_PLAN §5.6), using the
 * clinic's CDSS rules (lib/cdss.ts): allergy, duplicate ingredient, drug
 * interactions, pregnancy and lactation, kidney and liver, child weight.
 *
 *   high    blocks saving until the doctor overrides it with a reason, kept on
 *           the line (`allergyOverride`) and so in the saved prescription
 *   medium  asked about once at save
 *   info    shown only
 */

import type { Patient, RxLineDraft } from "../../api/types";
import { duplicateAlerts, evaluateCdss, type CdssSeverity } from "../../lib/cdss";
import type { RxContentV2 } from "../content";

export type RxAlert = {
  id: string;
  severity: CdssSeverity;
  message: string;
  /** The medicine line it is about, when it is about one. */
  line?: number;
  /** A high alert the doctor overrode, with their reason. */
  overridden?: string;
};

const LINE_KEY = /-L(\d+)$/;

/** The editor's lines in the shape the CDSS rules read. */
function draftLines(c: RxContentV2): RxLineDraft[] {
  return c.rx.map((l, i) => ({
    key: `L${i}`,
    medicineId: l.medicineId,
    brand: l.brand,
    generic: l.generic,
    strength: l.strength,
    form: l.form,
    dose: l.dose,
    frequency: l.timing,
    durationDays: Number.parseInt(l.duration, 10) || 0,
    instruction: l.note ?? "",
  }));
}

export function rxAlerts(patient: Patient | null, c: RxContentV2): RxAlert[] {
  if (!c.rx.length) return [];
  const lines = draftLines(c);
  // Before a patient is chosen, only the medicines themselves can be compared.
  return (patient ? evaluateCdss(patient, lines) : duplicateAlerts(lines)).map((a) => {
    const m = LINE_KEY.exec(a.id);
    const line = m ? Number(m[1]) : undefined;
    const overridden = line != null && a.severity === "high" ? c.rx[line]?.allergyOverride : undefined;
    // "High · Allergy …" → "Allergy …": the colour already says how serious.
    const message = a.message.replace(/^(High|Medium|Info)\s*·\s*/, "");
    return { id: a.id, severity: a.severity, message, line, ...(overridden ? { overridden } : {}) };
  });
}

/** High alerts not overridden: saving waits for these. */
export const blocking = (alerts: RxAlert[]) => alerts.filter((a) => a.severity === "high" && !a.overridden);
export const warnings = (alerts: RxAlert[]) => alerts.filter((a) => a.severity === "medium");
