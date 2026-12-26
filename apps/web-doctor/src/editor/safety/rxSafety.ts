/**
 * Safety checks on the prescription's medicines (FEATURE_PLAN §5.6), using the
 * clinic's CDSS rules (lib/cdss.ts): allergy, duplicate ingredient, drug
 * interactions, pregnancy and lactation, kidney and liver, child weight.
 *
 *   high    blocks saving until the doctor overrides it with a reason, kept on
 *           the line (`allergyOverride`) or, for an oncology treatment medicine,
 *           in its form, and so in the saved prescription
 *   medium  asked about once at save
 *   info    shown only
 */

import type { Patient, RxLineDraft } from "../../api/types";
import { duplicateAlerts, evaluateCdss, type CdssSeverity } from "../../lib/cdss";
import type { RxContentV2, RxMed } from "../content";
import { medsOfLine } from "../sections/medicine/steps";
import { treatmentDrugs } from "../sections/specialties/oncology/treatment";

export type RxAlert = {
  id: string;
  severity: CdssSeverity;
  message: string;
  /** The medicine line it is about, when it is about one. */
  line?: number;
  /** The oncology treatment medicine it is about: its pad line and where the reason is kept. */
  treatment?: { line: number; reasonField: string };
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

/**
 * Patient alerts (allergy, pregnancy, kidney…) for the alternate brands and
 * step medicines of each line, checked one medicine at a time: an alternate is
 * "either this or that", so it is not compared with its own line as a duplicate.
 * Ids keep the line key at the end, so the alert points at its line.
 */
function otherMedAlerts(patient: Patient, c: RxContentV2) {
  return c.rx.flatMap((l, i) =>
    medsOfLine(l)
      .slice(1)
      .flatMap((m: RxMed, k) =>
        evaluateCdss(patient, [{ key: `L${i}`, medicineId: m.medicineId, brand: m.brand, generic: m.generic, strength: m.strength, form: m.form, dose: "", frequency: "", durationDays: 0, instruction: "" }])
          .filter((a) => LINE_KEY.test(a.id))
          .map((a) => ({ ...a, id: `alt${k}:${a.id}` })),
      ),
  );
}

/**
 * What the oncology treatment's medicines add. A high alert about one medicine
 * (allergy, pregnancy, kidney) blocks saving until it is overridden, as in Rx.
 * One about a pair (methotrexate with an NSAID) has no single medicine to keep
 * a reason on, so it is asked about at save.
 */
export function treatmentAlerts(patient: Patient | null, c: RxContentV2): RxAlert[] {
  const rx = draftLines(c);
  const meds = treatmentDrugs(c);
  const drugs = meds.map((d, i): RxLineDraft => ({ key: `T${i}`, brand: d.name, generic: d.generic, strength: "", form: "", dose: d.dose, frequency: d.when, durationDays: 0, instruction: "" }));
  if (!drugs.length) return [];
  const check = (lines: RxLineDraft[]) => (patient ? evaluateCdss(patient, lines) : duplicateAlerts(lines));
  const known = new Set(check(rx).map((a) => a.id));
  return check([...rx, ...drugs])
    .filter((a) => !known.has(a.id))
    .map((a) => {
      const med = meds[Number(/-T(\d+)$/.exec(a.id)?.[1] ?? -1)];
      const high = a.severity === "high";
      return {
        id: `treatment:${a.id}`,
        severity: high && !med ? "medium" : a.severity,
        ...(med ? { treatment: { line: med.line, reasonField: med.reasonField } } : {}),
        ...(high && med?.reason ? { overridden: med.reason } : {}),
        message: `Oncology treatment: ${a.message.replace(/^(High|Medium|Info)\s*·\s*/, "")}`,
      };
    });
}

export function rxAlerts(patient: Patient | null, c: RxContentV2): RxAlert[] {
  return [...rxLineAlerts(patient, c), ...treatmentAlerts(patient, c)];
}

function rxLineAlerts(patient: Patient | null, c: RxContentV2): RxAlert[] {
  if (!c.rx.length) return [];
  const lines = draftLines(c);
  // Before a patient is chosen, only the medicines themselves can be compared.
  const alerts = patient ? [...evaluateCdss(patient, lines), ...otherMedAlerts(patient, c)] : duplicateAlerts(lines);
  return alerts.map((a) => {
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
