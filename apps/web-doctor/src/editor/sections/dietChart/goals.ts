import type { SpecialtySheet } from "../../content.ts";
import { fieldsText, num, val } from "../specialties/forms/text.ts";
import type { FormPatient, SpecialtyForm } from "../specialties/forms/types.ts";

const ACTIVITY: Record<string, number> = { "Bed rest": 1.2, Light: 1.375, Moderate: 1.55, Heavy: 1.725 };

/**
 * Daily energy of an adult: Mifflin-St Jeor resting energy times activity,
 * rounded to 50 kcal. The doctor's own change (−500 to lose weight) is added.
 */
export function dailyEnergy(s: SpecialtySheet, p: FormPatient): { value: string; needs: string[] } {
  const needs = [
    !p.weightKg && "weight", !p.heightCm && "height", p.ageYears == null && "age", !p.sex && "sex",
    !ACTIVITY[val(s, "activity")] && "activity",
  ].filter((x): x is string => !!x);
  if (needs.length) return { value: "", needs };
  if (p.ageYears! < 18) return { value: "", needs: ["an adult patient"] };
  const rest = 10 * p.weightKg! + 6.25 * p.heightCm! - 5 * p.ageYears! + (p.sex === "male" ? 5 : -161);
  const change = num(s, "change");
  return { value: String(Math.round((rest * ACTIVITY[val(s, "activity")] + (Number.isFinite(change) ? change : 0)) / 50) * 50), needs: [] };
}

const goals: SpecialtyForm["blocks"][number]["fields"] = [
  { id: "type", label: "Diet", kind: "multi", options: ["Diabetic", "Low salt", "Low fat", "High protein", "Weight reducing", "Weight gaining", "High fibre", "Low purine", "Renal", "Soft", "Liquid"], bare: true },
  { id: "kcal", label: "Energy", kind: "number", unit: "kcal/day" },
  { id: "carb", label: "Carbohydrate", kind: "number", unit: "g/day" },
  { id: "protein", label: "Protein", kind: "number", unit: "g/day" },
  { id: "fat", label: "Fat", kind: "number", unit: "g/day" },
  // Added from the working below, never over what the doctor typed.
  { id: "energy", label: "Estimated energy need", kind: "result", unit: "kcal/day" },
  { id: "water", label: "Water", kind: "text", placeholder: "e.g. 8 to 10 glasses a day" },
];

/** What the chart aims for, and what to avoid. */
export const dietGoals: SpecialtyForm = {
  id: "diet-goals",
  title: "Diet goals",
  section: "diet",
  specialties: ["nutrition"],
  lineBase: -580,
  collapsed: true,
  blocks: [
    { id: "goals", title: "Goals", fields: goals, text: (s) => fieldsText(goals, s) },
    {
      id: "energy",
      title: "Work out the energy",
      fields: [
        { id: "activity", label: "Activity", kind: "chips", options: Object.keys(ACTIVITY) },
        { id: "change", label: "Add or take off", kind: "pick", options: ["-500", "-250", "+250", "+500"], unit: "kcal" },
      ],
      // Working only: the result prints with the goals.
      text: () => "",
      calc: { field: "energy", label: "Energy need (Mifflin-St Jeor), kcal/day:", run: dailyEnergy },
    },
    { id: "avoid", title: "Avoid", fields: [{ id: "avoid", label: "Avoid", kind: "text", placeholder: "e.g. sugar, soft drinks, fried food" }], text: (s) => val(s, "avoid") && `Avoid: ${val(s, "avoid")}` },
    { id: "prefer", title: "Eat more", fields: [{ id: "prefer", label: "Eat more", kind: "text", placeholder: "e.g. vegetables, small fish" }], text: (s) => val(s, "prefer") && `Eat more: ${val(s, "prefer")}` },
  ],
};
