import { BadRequestException } from "@nestjs/common";
import { labelKey } from "./preset-parse";

/**
 * Special-group fields of a dose rule. All optional, and all written by the
 * clinical reviewer in the admin: nothing here has a default value, because a
 * default would be a dose nobody checked.
 */
export type DoseRuleGuide = {
  /** mg per kg for ONE dose. Needs `childTimes`. */
  childMgPerKg: number | null;
  /** Doses a day for a child. */
  childTimes: number | null;
  /** Most mg in one child dose, whatever the weight. */
  childMaxMg: number | null;
  childNote: string;
  /** Show the kidney note when eGFR is below this. Null: whenever kidney disease is recorded, or eGFR is under 60. */
  renalEgfrBelow: number | null;
  renalNote: string;
  pregnancyNote: string;
};

export type DoseRule = DoseRuleGuide & {
  id: string;
  generic: string;
  genericKey: string;
  form: string;
  strength: string;
  /** Standard adult dose. May be empty when the rule only has child, kidney or pregnancy advice. */
  dose: string;
  duration: string;
  meal: string;
  route: string;
  note: string;
  isActive: boolean;
  updatedAt: string;
};

/** What the admin form, a PATCH or an import row may carry. */
export type DoseRuleInput = Partial<Omit<DoseRule, "id" | "genericKey" | "updatedAt">>;

const TEXT = ["form", "strength", "dose", "duration", "meal", "route", "note", "childNote", "renalNote", "pregnancyNote"] as const;
const NUMBERS = ["childMgPerKg", "childTimes", "childMaxMg", "renalEgfrBelow"] as const;
/** An import that overwrites leaves these alone when its row does not mention them, so an older file cannot wipe them. */
const GUIDE = ["childMgPerKg", "childTimes", "childMaxMg", "childNote", "renalEgfrBelow", "renalNote", "pregnancyNote"] as const;

const text = (v: unknown) => String(v ?? "").trim();
const positive = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** A rule as stored, from whatever is in the database (older rules have no guide fields). */
export function readDoseRule(x: Record<string, unknown>, newId: () => string): DoseRule {
  const generic = text(x.generic);
  return {
    id: String(x.id || newId()),
    generic,
    genericKey: labelKey(generic),
    form: text(x.form),
    strength: text(x.strength),
    dose: text(x.dose),
    duration: text(x.duration),
    meal: text(x.meal),
    route: text(x.route),
    note: text(x.note),
    childMgPerKg: positive(x.childMgPerKg),
    childTimes: positive(x.childTimes),
    childMaxMg: positive(x.childMaxMg),
    childNote: text(x.childNote),
    renalEgfrBelow: positive(x.renalEgfrBelow),
    renalNote: text(x.renalNote),
    pregnancyNote: text(x.pregnancyNote),
    isActive: x.isActive !== false,
    updatedAt: String(x.updatedAt || new Date().toISOString()),
  };
}

/** `cur` with the fields `b` mentions; null or "" clears one, leaving it out keeps it. */
export function patchDoseRule(cur: DoseRule, b: DoseRuleInput, now: string): DoseRule {
  const next: DoseRule = { ...cur, updatedAt: now };
  if (b.generic !== undefined) next.generic = text(b.generic) || cur.generic;
  next.genericKey = labelKey(next.generic);
  for (const k of TEXT) if (b[k] !== undefined) next[k] = text(b[k]);
  for (const k of NUMBERS) if (b[k] !== undefined) next[k] = positive(b[k]);
  if (typeof b.isActive === "boolean") next.isActive = b.isActive;
  return next;
}

/** An import row over a rule that exists: the basic fields are replaced, the guide fields only when the row has them. */
export function overwriteDoseRule(cur: DoseRule, row: DoseRuleInput, now: string): DoseRule {
  const b: DoseRuleInput = { dose: row.dose ?? "", duration: row.duration ?? "", meal: row.meal ?? "", route: row.route ?? "", note: row.note ?? "" };
  for (const k of GUIDE) if (row[k] !== undefined) Object.assign(b, { [k]: row[k] });
  return patchDoseRule(cur, b, now);
}

/** What is wrong with a rule, in words for the admin; null when it can be saved. */
export function doseRuleProblem(r: DoseRule): string | null {
  if (!r.generic) return "Generic name is required";
  if (!r.dose && !r.childMgPerKg && !r.childNote && !r.renalNote && !r.pregnancyNote) {
    return "Write a standard dose, or child, kidney or pregnancy advice";
  }
  if (r.childMgPerKg && !r.childTimes) return "Child dose: write how many times a day";
  if (!r.childMgPerKg && (r.childTimes || r.childMaxMg)) return "Child dose: write the mg/kg for one dose";
  if (r.renalEgfrBelow && !r.renalNote) return "Kidney: write the advice that goes with the eGFR limit";
  return null;
}

export function assertDoseRule(r: DoseRule): void {
  const problem = doseRuleProblem(r);
  if (problem) throw new BadRequestException(problem);
}
