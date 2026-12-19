import type { StoredLine } from "../../api/client";
import type { Patient, Prescription, QueueRow } from "../../api/types";
import { emptyContent, type RxContentV2, type RxLine } from "../content";
import type { VitalKey } from "../sections";
import { addDays } from "../sections/followUp/model";
import { normalizeForm, unitForForm } from "../sections/medicine/model";
import { RX_TIMING } from "../sections/medicine/meta";
import { todayIso } from "../sections/shared/padFormat";

const split = (s: string) =>
  s
    .split(/\n|;/)
    .map((x) => x.trim())
    .filter(Boolean);

/** A form word at the start of an old brand ("Tab. Napa" → tab). */
function splitForm(brand: string): { form: string; brand: string } {
  const m = brand.match(/^(tab|cap|syr(?:up)?|susp|inj|drop|cream|oint|inhaler|supp)\.?\s+(.+)$/i);
  return m ? { form: normalizeForm(m[1]), brand: m[2] } : { form: "", brand };
}

/**
 * A new prescription from a past one, for "Repeat last visit". Content saved
 * by the new editor is copied as is; older prescriptions are read from their
 * text fields. The follow-up keeps its day count from today.
 */
export function contentFromPast(rx: Prescription, today = todayIso()): RxContentV2 {
  const c = rx.content as Partial<RxContentV2> | undefined;
  if (c && c.schemaVersion === 2) {
    const base = emptyContent();
    // JSON copy: the stored content may be a MobX observable, which structuredClone rejects.
    const out: RxContentV2 = { ...base, ...(JSON.parse(JSON.stringify(c)) as Partial<RxContentV2>) } as RxContentV2;
    out.oe = { vitals: {}, findings: out.oe?.findings ?? [] };
    // Reports belong to that visit; advised tests may be repeated.
    out.inv = (out.inv ?? []).filter((i) => i.mode === "advised");
    out.fu = out.fu?.days ? { days: out.fu.days, date: addDays(today, out.fu.days), texts: out.fu.texts ?? [] } : null;
    out.groupsApplied = [];
    return out;
  }
  const out = emptyContent();
  out.cc = split(rx.chiefComplaint).map((label) => ({ label }));
  out.dx = split(rx.diagnosis).map((label) => ({ label, status: "confirmed" as const }));
  const en = split(rx.advice);
  const bn = split(rx.adviceBn);
  out.adv = en.length
    ? en.map((label, i) => ({ label, ...(bn.length === en.length ? { labelBn: bn[i] } : {}) }))
    : bn.map((label) => ({ label, labelBn: label }));
  out.rx = rx.medications.map((m): RxLine => {
    const { form, brand } = splitForm(m.brand);
    const timing = RX_TIMING.find((t) => t.labelBn === m.frequency || t.label === m.frequency)?.value ?? m.frequency;
    return {
      ...(m.medicineId ? { medicineId: m.medicineId } : {}),
      brand,
      generic: m.generic,
      form,
      strength: m.strength,
      dose: m.dose,
      unit: unitForForm(form),
      timing,
      duration: m.durationDays ? `${m.durationDays}d` : "",
      ...(m.instructionBn || m.instruction ? { note: m.instructionBn || m.instruction } : {}),
      doseSource: "manual",
      confirmed: true,
    };
  });
  return out;
}

/**
 * A past prescription as it was written, to show or print it again. Unlike
 * `contentFromPast` nothing is dropped or moved to today, and what an older
 * prescription did not record stays empty.
 */
export function contentAsWritten(rx: Prescription & { lines: StoredLine[] }): RxContentV2 {
  const c = rx.content as Partial<RxContentV2> | undefined;
  if (c && c.schemaVersion === 2) return { ...emptyContent(), ...(JSON.parse(JSON.stringify(c)) as RxContentV2) };
  const out = contentFromPast(rx);
  out.rx = out.rx.map((l, i) => {
    const line = rx.lines[i];
    // An old dose can carry its own unit ("1 tablet", "5 ml").
    const unit = /[a-z\u0980-\u09e5]/i.test(l.dose) ? "" : l.unit;
    return line ? { ...l, unit, timing: line.frequency ? l.timing : "", duration: line.duration.replace(/^(\d+)\s*days?$/i, "$1d"), ...(line.note ? { note: line.note } : {}) } : l;
  });
  const date = /^\d{4}-\d{2}-\d{2}/.exec(rx.followUpDate)?.[0];
  if (date) out.fu = { date, texts: [] };
  else if (rx.followUpDate) out.fu = { texts: [rx.followUpDate] };
  return out;
}

/** A new prescription from a chosen past one in the patient's chart. */
export function contentToRepeat(rx: Prescription & { lines: StoredLine[] }): RxContentV2 {
  return rx.content?.schemaVersion === 2 ? contentFromPast(rx) : { ...contentAsWritten(rx), fu: null };
}

/** Vitals to start with: the assistant's reading from the queue, then the chart's weight and height. */
export function startingVitals(patient: Patient, queueRow: QueueRow | null): Partial<Record<VitalKey, string>> {
  const out: Partial<Record<VitalKey, string>> = {};
  const q = (queueRow?.vitals ?? {}) as Record<string, unknown>;
  const keys: VitalKey[] = ["bp", "pulse", "temp", "spo2", "rr", "rbs", "weight", "height"];
  for (const k of keys) {
    const v = q[k];
    if (v != null && String(v).trim()) out[k] = String(v).trim();
  }
  if (!out.weight && patient.weightKg) out.weight = String(patient.weightKg);
  if (!out.height && patient.heightCm) out.height = String(patient.heightCm);
  return out;
}

/** "52 y, male, 72 kg" */
export function patientFacts(p: Pick<Patient, "ageYears" | "sex" | "weightKg">): string {
  return [p.ageYears != null ? `${p.ageYears} y` : "", p.sex, p.weightKg ? `${p.weightKg} kg` : ""].filter(Boolean).join(", ");
}

/** "16 Dec 2026" */
export function shortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
