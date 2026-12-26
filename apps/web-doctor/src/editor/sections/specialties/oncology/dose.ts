import { calcBsa } from "../../../../lib/clinicalCalculators.ts";
import type { DrugWork, FormPatient } from "../forms/types.ts";

/** "175 mg/m2" or "6 mg/kg", alone: "1000 mg/m2 BD" says more than one dose, so it is left to the doctor. */
const PER_SIZE = /^(\d+(?:\.\d+)?)\s*mg\s*\/\s*(m2|m²|m\^2|kg)$/i;

/** Whole mg from 10 up, one decimal below (vincristine, vinorelbine). */
const roundMg = (mg: number) => (mg >= 10 ? Math.round(mg) : Math.round(mg * 10) / 10);

/** Rounded to two decimals, so the sum on screen can be checked by hand. */
export const bsaOf = (p: FormPatient): number | null => Number.parseFloat((p.heightCm && p.weightKg && calcBsa(p.weightKg, p.heightCm)?.value) || "") || null;

/**
 * Actual dose of one medicine from its mg/m² or mg/kg, this visit's height and
 * weight (Mosteller BSA), and the share of the dose to give. Null when the
 * dose is not written per m² or kg, so there is nothing to work out.
 */
export function perSizeDose(dose: string, percent: string, generic: string, p: FormPatient): DrugWork | null {
  const m = PER_SIZE.exec(dose.replace(/,/g, "").trim());
  if (!m) return null;
  const perKg = m[2].toLowerCase() === "kg";
  const share = percent ? Number(percent) : 100;
  const bsa = bsaOf(p);
  const size = perKg ? p.weightKg : bsa;
  const needs = [
    !(Number(m[1]) > 0) && "a dose above 0",
    !p.weightKg && "weight in the vitals",
    !perKg && !p.heightCm && "height in the vitals",
    !perKg && p.weightKg && p.heightCm && !bsa && "a height in cm",
    !(share > 0 && share <= 100) && "a share from 1 to 100%",
  ].filter((x): x is string => !!x);
  if (needs.length || !size) return { value: "", sum: "", needs, warn: "" };
  const mg = roundMg((Number(m[1]) * size * share) / 100);
  return {
    value: `${mg} mg`,
    sum: [m[1], perKg ? `${size} kg` : `${size.toFixed(2)} m²`, share < 100 && `${share}%`].filter(Boolean).join(" × "),
    needs,
    warn: /vincristine/i.test(generic) && mg > 2 ? "Vincristine is usually capped at 2 mg a dose." : "",
  };
}
