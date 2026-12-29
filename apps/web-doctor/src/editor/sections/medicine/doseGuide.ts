import type { Patient } from "../../../api/types.ts";
import type { DoseRule } from "../../../catalog/doseRules.ts";
import { calcEgfr, normalizeSex } from "../../../lib/clinicalCalculators.ts";
import { conditionFlags } from "../../../lib/conditionFlags.ts";
import type { InvItem, RxContentV2, RxLine } from "../../content.ts";
import { parseCalcTermId } from "../onExamination/calc.ts";
import { eddText, gyneHistory } from "../specialties/gynecology/history.ts";
import { childDose, childDosePatch, isPediatricAge, mgPerMl, type ChildDose } from "./childDose.ts";
import { isTopical, joinSlots, parseDuration, parseSlots } from "./dose.ts";
import { normalizeForm, unitForForm } from "./forms.ts";

/**
 * The dose guide (FEATURE_PLAN §5.6 "Dosage suggestion"): what the clinical
 * reviewer wrote in the admin's dose rules for this medicine, worked out for
 * this patient. Nothing here knows a dose of its own, and nothing is written
 * on the prescription until the doctor presses Use.
 */

export type GuidePatient = {
  child: boolean;
  weightKg: number | null;
  pregnant: boolean;
  /** Kidney disease is written in the conditions or diagnoses. */
  renal: boolean;
  egfr: number | null;
};

/** The patient has kidney disease or an eGFR below this when a rule gives no limit of its own. */
const EGFR_REDUCED = 60;
const ADULT = 18;

const firstNumber = (v: string | undefined) => {
  const m = /\d+(?:\.\d+)?/.exec(v ?? "");
  return m ? Number(m[0]) : NaN;
};

/** Serum creatinine of a report in mg/dL; null without a unit it knows, because 1.1 and 97 can be the same result. */
function creatinineMgDl(i: InvItem): number | null {
  if (!/creatinine/i.test(i.label) || /urine|urinary|clearance|ratio/i.test(i.label)) return null;
  const n = firstNumber(i.value);
  if (!(n > 0)) return null;
  if (/mg\s*\/\s*dl/i.test(i.unit ?? "")) return n;
  return /[µμu]mol\s*\/\s*l/i.test(i.unit ?? "") ? n / 88.4 : null;
}

/** eGFR from the On examination calculator, else the newest report with an eGFR or a serum creatinine. */
export function patientEgfr(p: Pick<Patient, "ageYears" | "sex"> | null, c: Pick<RxContentV2, "oe" | "inv">): number | null {
  const age = p?.ageYears ?? null;
  const sex = normalizeSex(p?.sex);
  // The formula is for adults, and needs the sex.
  const fromCreatinine = (cr: number | null) => (cr && age != null && age >= ADULT && sex !== "other" && sex ? firstNumber(calcEgfr(cr, age, sex)?.value) || null : null);

  for (const f of c.oe.findings) {
    const calc = parseCalcTermId(f.termId);
    const v = calc?.id === "egfr" ? fromCreatinine(Number(calc.input) || null) : null;
    if (v) return v;
  }
  const reports = c.inv.filter((i) => i.mode === "report").sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  for (const i of reports) {
    const v = /\be-?gfr\b/i.test(i.label) ? firstNumber(i.value) || null : fromCreatinine(creatinineMgDl(i));
    if (v) return v;
  }
  return null;
}

export function guidePatient(p: Pick<Patient, "ageYears" | "sex" | "conditions"> | null, c: Pick<RxContentV2, "oe" | "inv" | "dx" | "specialty">, today: string): GuidePatient {
  const flags = conditionFlags([...(p?.conditions ?? []), ...c.dx.map((d) => d.label)]);
  const kg = Number(c.oe.vitals.weight);
  // A gestational age is worked out only when the doctor asked for an EDD and it is still running.
  const dated = eddText(c.specialty?.[gyneHistory.id] ?? {}, today).includes("POG");
  return {
    child: isPediatricAge(p?.ageYears),
    weightKg: kg > 0 ? kg : null,
    pregnant: normalizeSex(p?.sex) !== "male" && (flags.pregnant || dated),
    renal: flags.renal,
    egfr: patientEgfr(p, c),
  };
}

// --- Which rule ---------------------------------------------------------------

/**
 * The generic as compared between a rule and a medicine: case, spaces and the
 * order of a combination do not matter. Salts do ("Ferrous sulfate" is not
 * "Ferrous fumarate"): a dose must not move from one to the other.
 */
const genericKey = (g: string) =>
  g
    .toLowerCase()
    .split("+")
    .map((x) => x.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .sort()
    .join("+");
const strengthKey = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** Forms a rule without a form may give a dose for. An injection, drop or cream needs a rule that names it. */
const SWALLOWED = new Set(["tab", "cap", "syrup", "susp"]);

type Medicine = Pick<RxLine, "generic" | "form" | "strength">;

/** The rules for a medicine, the most exact first (strength, then form). */
export function rulesFor(rules: readonly DoseRule[], m: Medicine): DoseRule[] {
  const generic = genericKey(m.generic);
  if (!generic) return [];
  const form = normalizeForm(m.form);
  const strength = strengthKey(m.strength);
  const exact = (r: DoseRule) => (r.strength ? 2 : 0) + (r.form ? 1 : 0);
  return rules
    .filter((r) => genericKey(r.generic) === generic && (!r.form || normalizeForm(r.form) === form) && (!r.strength || strengthKey(r.strength) === strength))
    .sort((a, b) => exact(b) - exact(a));
}

// --- What to show -------------------------------------------------------------

export type DosePatch = Partial<Pick<RxLine, "dose" | "unit" | "timing" | "duration">>;
export type StandardGuide = { patch: DosePatch; note: string; usable: boolean };
export type ChildGuide = {
  mgPerKg: number | null;
  times: number | null;
  maxMg: number | null;
  note: string;
  dose: ChildDose | null;
  /** The maximum for one dose was reached. */
  capped: boolean;
  /** Set when it can be used on this line. */
  patch: DosePatch | null;
  /** Why it cannot, in words for the doctor. */
  missing: string;
};
export type NoteGuide = { note: string; applies: boolean };
export type Guide = {
  standard: StandardGuide | null;
  child: ChildGuide | null;
  kidney: (NoteGuide & { below: number | null }) | null;
  pregnancy: NoteGuide | null;
};

/** "After meal" → after_food; words it does not know stay as written. */
function timingOfMeal(meal: string): string {
  const m = meal.trim();
  if (/empty/i.test(m)) return "empty_stomach";
  if (/^(after|before|with)\b.*\b(meal|food|eating)s?$/i.test(m)) return `${m.split(/\s/)[0].toLowerCase()}_food`;
  if (/^(at )?(bed ?time|night)$/i.test(m)) return "bedtime";
  return m;
}

/** "5 days" → 5d. */
function durationOf(text: string): string {
  const t = text.trim();
  if (parseDuration(t)) return t.toLowerCase();
  if (/^cont(inue|inued)?$/i.test(t)) return "cont";
  const m = /^(\d+)\s*(day|week|month)s?$/i.exec(t);
  return m ? `${m[1]}${m[2][0].toLowerCase()}` : t;
}

function standardGuide(r: DoseRule, m: Medicine, p: GuidePatient): StandardGuide {
  const form = normalizeForm(m.form);
  const slots = parseSlots(r.dose);
  return {
    patch: {
      dose: slots ? joinSlots(slots) : r.dose,
      // "10 mL twice" already says its unit.
      unit: slots && !isTopical(form) ? unitForForm(form) : "",
      ...(r.meal ? { timing: timingOfMeal(r.meal) } : {}),
      ...(r.duration ? { duration: durationOf(r.duration) } : {}),
    },
    note: r.note,
    // It is the adult dose.
    usable: !p.child && (!!r.form || SWALLOWED.has(form)),
  };
}

function childGuide(r: DoseRule, line: Medicine & Pick<RxLine, "dose">, p: GuidePatient): ChildGuide {
  const form = normalizeForm(line.form);
  const perMl = mgPerMl(line.strength);
  const out: ChildGuide = { mgPerKg: r.childMgPerKg, times: r.childTimes, maxMg: r.childMaxMg, note: r.childNote, dose: null, capped: false, patch: null, missing: "" };
  if (!p.child || !r.childMgPerKg || !r.childTimes) return out;
  if (!p.weightKg) return { ...out, missing: "Write the weight in the vitals first." };
  if (!r.form && !SWALLOWED.has(form)) return { ...out, missing: "This rule is for medicines taken by mouth." };
  const dose = childDose(p.weightKg, r.childMgPerKg, perMl, r.childMaxMg);
  if (!dose) return { ...out, missing: "Check the weight and the strength." };
  const known = { ...out, dose, capped: !!r.childMaxMg && p.weightKg * r.childMgPerKg > r.childMaxMg };
  if (genericKey(line.generic).includes("+")) return { ...known, missing: "Combination medicine: work out the amount yourself." };
  if (dose.ml == null && !["tab", "cap"].includes(form)) return { ...known, missing: "The strength in mg per mL is not known." };
  return { ...known, patch: childDosePatch(line, dose, r.childTimes) };
}

/** Each part comes from the most exact rule that has it, so a syrup rule and a general kidney note work together. */
export function guideFor(rules: readonly DoseRule[], line: Medicine & Pick<RxLine, "dose">, p: GuidePatient): Guide | null {
  const mine = rulesFor(rules, line);
  if (!mine.length) return null;
  const std = mine.find((r) => r.dose);
  const child = mine.find((r) => r.childMgPerKg || r.childNote);
  const kidney = mine.find((r) => r.renalNote);
  const pregnancy = mine.find((r) => r.pregnancyNote);
  const below = kidney?.renalEgfrBelow ?? null;
  return {
    standard: std ? standardGuide(std, line, p) : null,
    child: child ? childGuide(child, line, p) : null,
    // A measured eGFR decides; without one, written kidney disease is enough to show the note.
    kidney: kidney ? { note: kidney.renalNote, below, applies: p.egfr != null ? p.egfr < (below ?? EGFR_REDUCED) || (p.renal && below == null) : p.renal } : null,
    pregnancy: pregnancy ? { note: pregnancy.pregnancyNote, applies: p.pregnant } : null,
  };
}

export const doseText = (d: ChildDose) => (d.ml != null ? `${d.ml} mL` : `${d.mg} mg`);

/** The line under the medicine: only what is special about this patient. */
export function guideHint(g: Guide, p: GuidePatient): { parts: { label: string; text: string }[]; use: DosePatch | null } {
  const parts: { label: string; text: string }[] = [];
  const c = p.child ? g.child : null;
  if (c) {
    const rule = c.mgPerKg ? `${c.mgPerKg} mg/kg per dose` : "";
    const dose = c.dose && (c.patch || c.dose.ml != null) ? `${doseText(c.dose)} per dose, ${c.times} times a day (${p.weightKg} kg)` : rule;
    parts.push({ label: "Child", text: [dose, c.missing, c.note].filter(Boolean).join(". ").replace(/\.\. /g, ". ") });
  }
  if (g.kidney?.applies) parts.push({ label: p.egfr != null ? `Kidney, eGFR ${p.egfr}` : "Kidney", text: g.kidney.note });
  if (g.pregnancy?.applies) parts.push({ label: "Pregnancy", text: g.pregnancy.note });
  // One-press Use only when there is nothing else to read first.
  return { parts, use: c?.patch && !c.note && parts.length === 1 ? c.patch : null };
}

/** The line already has this dose. */
export const isApplied = (line: RxLine, patch: DosePatch) => (Object.keys(patch) as (keyof DosePatch)[]).every((k) => line[k] === patch[k]);
