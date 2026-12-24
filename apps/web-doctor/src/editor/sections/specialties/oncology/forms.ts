import type { SpecialtySheet } from "../../../content.ts";
import { dateDmy } from "../../shared/padFormat.ts";
import { LUMP_FEATURES } from "../breast/forms.ts";
import { fieldsText, join, lineOf, named, num, val } from "../forms/text.ts";
import type { FormField, FormPatient, SpecialtyForm } from "../forms/types.ts";

const ECOG: Record<string, string> = {
  "0": "Fully active, no restriction.",
  "1": "Restricted in strenuous activity, but walking and able to do light work.",
  "2": "Walking and self-caring, unable to work; up more than half of waking hours.",
  "3": "Limited self-care; in bed or chair more than half of waking hours.",
  "4": "Completely disabled; no self-care; confined to bed or chair.",
};

/** The FDA's ceiling for the clearance used in carboplatin dosing. */
const MAX_CRCL = 125;

/**
 * Carboplatin by the Calvert formula, dose = AUC × (clearance + 25), with
 * Cockcroft-Gault clearance as in DigitalRx. Clearance is capped at 125
 * mL/min, which DigitalRx does not do. Cockcroft-Gault is for adults only.
 */
export function carboplatin(s: SpecialtySheet, p: FormPatient): { value: string; needs: string[] } {
  const auc = num(s, "targetAuc");
  const cr = num(s, "creatinine");
  const needs = [!(auc > 0) && "target AUC", !(cr > 0) && "creatinine", p.ageYears == null && "age", !p.sex && "sex", !(p.weightKg && p.weightKg > 0) && "weight in the vitals"].filter((x): x is string => !!x);
  if (!needs.length && p.ageYears! < 18) needs.push("an adult patient");
  if (needs.length) return { value: "", needs };
  const raw = ((140 - p.ageYears!) * p.weightKg! * (p.sex === "female" ? 0.85 : 1)) / (72 * cr);
  const crcl = Math.min(Math.max(raw, 0), MAX_CRCL);
  const detail = [`AUC ${auc}`, `CrCl ${Math.round(crcl)} mL/min${raw > MAX_CRCL ? " (capped)" : ""}`, `creatinine ${cr} mg/dL`, `weight ${p.weightKg} kg`];
  return { value: `${Math.round(auc * (crcl + 25))} mg (${detail.join(", ")})`, needs };
}

const mass: FormField[] = [{ id: "site", label: "Site", kind: "text", bare: true }, ...LUMP_FEATURES, { id: "massNote", label: "Note", kind: "text", bare: true }];

/** Oncology examination: performance status, carboplatin dose, and the mass (DigitalRx's Oncology and Specific Examination tabs). */
export const oncologyExam: SpecialtyForm = {
  id: "oncology-exam",
  title: "Oncology exam",
  section: "oe",
  specialties: ["oncology"],
  lineBase: -600,
  collapsed: true,
  blocks: [
    {
      id: "ecog",
      title: "ECOG performance status",
      fields: [{ id: "ecog", label: "Grade", kind: "chips", options: Object.keys(ECOG), bare: true }],
      text: (s) => named("ECOG performance status", val(s, "ecog")),
      hint: (s) => ECOG[val(s, "ecog")] ?? "",
    },
    {
      id: "carboplatin",
      title: "Carboplatin dose (AUC)",
      fields: [
        { id: "targetAuc", label: "Target AUC", kind: "number" },
        { id: "creatinine", label: "Creatinine", kind: "number", unit: "mg/dL" },
        { id: "carboplatin", label: "Dose", kind: "result" },
      ],
      calc: { field: "carboplatin", label: "Carboplatin", run: carboplatin },
      text: (s) => named("Carboplatin", val(s, "carboplatin")),
    },
    { id: "mass", title: "Mass or lesion", fields: mass, text: lineOf("Mass", mass) },
  ],
};

const SYSTEMIC = [
  ["chemo", "Chemotherapy"],
  ["immuno", "Immunotherapy"],
  ["targeted", "Targeted therapy"],
  ["hormonal", "Hormonal therapy"],
] as const;
const RADIO = [
  ["curative", "Curative"],
  ["palliative", "Palliative"],
] as const;

/** Oncology history (DigitalRx's Oncological History), with the site, stage and intent. */
export const oncologyHistory: SpecialtyForm = {
  id: "oncology-history",
  title: "Oncology history",
  section: "hx",
  specialties: ["oncology"],
  lineBase: -620,
  collapsed: true,
  blocks: [
    {
      id: "disease",
      title: "Disease",
      fields: [
        { id: "site", label: "Primary site", kind: "text" },
        { id: "tnm", label: "TNM", kind: "text", placeholder: "e.g. T2N1M0" },
        { id: "intent", label: "Intent", kind: "chips", options: ["Curative", "Adjuvant", "Palliative", "Surveillance"], lower: true },
      ],
    },
    {
      id: "systemic",
      title: "Systemic therapy",
      fields: SYSTEMIC.flatMap(([id, label]): FormField[] => [
        { id: `${id}Drug`, label, kind: "text", placeholder: "Drug" },
        { id: `${id}Cycle`, label: `${label.split(" ")[0]} cycles`, kind: "text", placeholder: "e.g. 4 of 6" },
      ]),
      text: (s) =>
        join(
          SYSTEMIC.map(([id, label]) => {
            const t = join([val(s, `${id}Drug`), val(s, `${id}Cycle`) && `cycles ${val(s, `${id}Cycle`)}`]);
            return t && `${label.toLowerCase()} ${t}`;
          }),
          "; ",
        ),
    },
    {
      id: "radio",
      title: "Radiotherapy",
      fields: RADIO.flatMap(([id, label]): FormField[] => [
        { id: `${id}Site`, label: `${label} site`, kind: "text" },
        { id: `${id}Dose`, label: `${label} total dose`, kind: "text", placeholder: "e.g. 50 Gy" },
        { id: `${id}Fractions`, label: `${label} fractions`, kind: "number" },
      ]),
      text: (s) =>
        join(
          RADIO.map(([id, label]) => {
            const t = join([val(s, `${id}Site`), val(s, `${id}Dose`), val(s, `${id}Fractions`) && `${val(s, `${id}Fractions`)} fractions`]);
            return t && `${label.toLowerCase()} ${t}`;
          }),
          "; ",
        ),
    },
    {
      id: "surgery",
      title: "Cancer surgery",
      fields: [
        { id: "surgery", label: "Operation", kind: "text", bare: true },
        { id: "surgeryDate", label: "Date", kind: "date" },
      ],
      text: (s) => join([fieldsText([{ id: "surgery", label: "", kind: "text", bare: true }], s), dateDmy(val(s, "surgeryDate"))]),
    },
  ],
};
