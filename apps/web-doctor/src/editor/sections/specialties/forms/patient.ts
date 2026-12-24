import type { Patient } from "../../../../api/types.ts";
import { normalizeSex } from "../../../../lib/clinicalCalculators.ts";
import type { RxContentV2 } from "../../../content.ts";
import type { FormPatient } from "./types.ts";

/** The patient for a form's calculator. Weight is this visit's (the vitals start from the chart's). */
export function formPatient(p: Pick<Patient, "ageYears" | "sex"> | null, c: Pick<RxContentV2, "oe">): FormPatient {
  const kg = Number(c.oe.vitals.weight);
  const sex = normalizeSex(p?.sex);
  return { ageYears: p?.ageYears ?? null, sex: sex === "other" ? "" : sex, weightKg: kg > 0 ? kg : null };
}
