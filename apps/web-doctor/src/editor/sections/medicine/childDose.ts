import type { RxLine } from "../../content";
import { computePedDose, isPediatricAge, roundMg, roundMl } from "../../../lib/pedDose.ts";
import { joinSlots, parseSlots } from "./dose.ts";

export { isPediatricAge };

/** "120 mg/5 ml" → 24 mg in 1 mL. Null for tablets and for combinations, where "mg" is not one medicine's. */
export function mgPerMl(strength: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*mg\s*\/\s*(\d+(?:\.\d+)?)?\s*ml\s*$/i.exec(strength);
  const perMl = m ? Number(m[1]) / Number(m[2] ?? 1) : 0;
  return perMl > 0 && Number.isFinite(perMl) ? perMl : null;
}

export type ChildDose = { mg: number; ml: number | null };

/** One dose for this weight: mg, and mL when the strength per mL is known. Never over `maxMg`. */
export function childDose(weightKg: number | null, mgPerKg: number, perMl: number | null, maxMg?: number | null): ChildDose | null {
  if (!weightKg || !computePedDose({ weightKg, mgPerKg })) return null;
  const exact = weightKg * mgPerKg;
  const capped = !!maxMg && exact > maxMg;
  const mg = capped ? maxMg : exact;
  const d = { mg: roundMg(mg, capped), ml: perMl ? roundMl(mg / perMl, capped) : null };
  return d.mg > 0 && d.ml !== 0 ? d : null;
}

/** A child's mL or mg goes with their weight, so it is not kept as the doctor's usual dose for the next patient. */
export const fitsOneChild = (ageYears: number | null | undefined, line: Pick<RxLine, "unit">): boolean =>
  isPediatricAge(ageYears) && (line.unit === "ml" || line.unit === "mg");

/** How many times a day the line's dose is given now, 0 when it has none. */
export const timesOf = (dose: string): number => (parseSlots(dose) ?? []).filter((s) => s !== "0").length;

/**
 * The line's dose and unit for `amount` given `times` a day. The times of day
 * already chosen stay; otherwise 2 is morning and night.
 */
export function childDosePatch(line: Pick<RxLine, "dose">, d: ChildDose, times: number): Pick<RxLine, "dose" | "unit"> {
  const amount = String(d.ml ?? d.mg);
  const now = parseSlots(line.dose);
  const slots = now && timesOf(line.dose) === times ? now.map((s) => (s === "0" ? "0" : amount)) : times === 2 ? [amount, "0", amount] : Array.from({ length: times }, () => amount);
  return { dose: joinSlots(slots), unit: d.ml != null ? "ml" : "mg" };
}
