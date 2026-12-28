import type { Patient, Prescription, QueueRow } from "../../api/types";
import { emptyContent, upgradeContent, type RxContentV2, type RxLine } from "../content";
import type { VitalKey } from "../sections";
import { normalizeForm } from "../sections/medicine/model";
import { dropVisitFields } from "../sections/specialties/forms";
import { timingFromWords } from "../sections/medicine/timing";
import { todayIso } from "../sections/shared/padFormat";
import { followUpFromPast } from "./pastFollowUp";
import { pastDuration } from "./pastLine";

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
 * text fields, and what they did not record stays empty for the doctor to
 * fill. The follow-up keeps its day count from today.
 */
export function contentFromPast(rx: Prescription, today = todayIso()): RxContentV2 {
  const c = rx.content as Partial<RxContentV2> | undefined;
  if (c && c.schemaVersion === 2) {
    const base = emptyContent();
    // JSON copy: the stored content may be a MobX observable, which structuredClone rejects.
    const out = upgradeContent({ ...base, ...(JSON.parse(JSON.stringify(c)) as Partial<RxContentV2>) } as RxContentV2);
    out.oe = { vitals: {}, findings: out.oe?.findings ?? [] };
    // A specialty examination is that day's finding, like the vitals. A specialty history carries over,
    // and so do treatment medicines, but not their cycle number and dates.
    dropVisitFields(out);
    // Reports belong to that visit; advised tests may be repeated.
    out.inv = (out.inv ?? []).filter((i) => i.mode === "advised");
    out.fu = followUpFromPast(rx, out.fu, today);
    out.groupsApplied = [];
    // Highlights were made for that one paper.
    for (const list of [out.cc, out.hx, out.oe.findings, out.inv, out.dx, out.rx, out.plan, out.physio, out.diet, out.adv]) list.forEach((it) => delete it.hl);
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
  out.rx = rx.lines.map((l): RxLine => {
    const { form, brand } = splitForm(l.brand);
    return {
      ...(l.medicineId ? { medicineId: l.medicineId } : {}),
      brand,
      generic: l.generic,
      form,
      strength: l.strength,
      dose: l.dose,
      // Old lines stored the unit in the dose text, or not at all. Do not invent one.
      unit: "",
      timing: timingFromWords(l.frequency),
      duration: pastDuration(l.duration),
      ...(l.note ? { note: l.note } : {}),
      doseSource: "manual",
      confirmed: true,
    };
  });
  out.fu = followUpFromPast(rx, null, today);
  return out;
}

/**
 * A past prescription as it was written, to show or print it again. Unlike
 * `contentFromPast` nothing is dropped or moved to today.
 */
export function contentAsWritten(rx: Prescription): RxContentV2 {
  const c = rx.content as Partial<RxContentV2> | undefined;
  if (c && c.schemaVersion === 2) return upgradeContent({ ...emptyContent(), ...(JSON.parse(JSON.stringify(c)) as RxContentV2) });
  const out = contentFromPast(rx);
  const date = /^\d{4}-\d{2}-\d{2}/.exec(rx.followUpDate)?.[0];
  if (date) out.fu = { date, texts: [] };
  else if (rx.followUpDate) out.fu = { texts: [rx.followUpDate] };
  return out;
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
