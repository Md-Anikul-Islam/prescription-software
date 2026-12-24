import type { SpecialtySheet } from "../../../content.ts";
import { dateDmy } from "../../shared/padFormat.ts";
import { LUMP_FEATURES } from "../breast/forms.ts";
import { dateRange, fieldsText, join, lineOf, named, num, repeated, repeatsText, val } from "../forms/text.ts";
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

/** The four systemic therapies, in History and in Treatment plan. */
export const SYSTEMIC = [
  ["chemo", "Chemotherapy"],
  ["immuno", "Immunotherapy"],
  ["targeted", "Targeted therapy"],
  ["hormonal", "Hormonal therapy"],
] as const;
export const RADIO = [
  ["curative", "Curative"],
  ["palliative", "Palliative"],
] as const;

/** Site, dose, fractions and dates of curative and palliative radiotherapy. */
export const radioFields = (visit: boolean): FormField[] =>
  RADIO.flatMap(([id, label]): FormField[] => [
    { id: `${id}Site`, label: "Site", kind: "text", row: label, visit },
    { id: `${id}Dose`, label: "Total dose", kind: "text", placeholder: "e.g. 50 Gy", row: label, visit },
    { id: `${id}Fractions`, label: "Fractions", kind: "number", row: label, visit },
    { id: `${id}From`, label: "From", kind: "date", row: label, visit },
    { id: `${id}To`, label: "To", kind: "date", row: label, visit },
  ]);

export const radioText = (s: SpecialtySheet) =>
  join(
    RADIO.map(([id, label]) => {
      const n = val(s, `${id}Fractions`);
      const t = join([val(s, `${id}Site`), val(s, `${id}Dose`), n && `${n} fraction${n === "1" ? "" : "s"}`, dateRange(s, `${id}From`, `${id}To`)]);
      return t && `${label.toLowerCase()} ${t}`;
    }),
    "; ",
  );

const reports = repeated("report", 3, [
  { id: "finding", label: "Finding", kind: "text", bare: true, placeholder: "e.g. Invasive ductal carcinoma, grade 2" },
  { id: "site", label: "Site", kind: "text" },
  { id: "date", label: "Date", kind: "date", bare: true },
  { id: "type", label: "Cancer type", kind: "text", bare: true },
  { id: "note", label: "Note", kind: "text", bare: true },
]);

/** Oncology history (DigitalRx's Oncological History and Histopathology Report), with the site and intent. The stage is in Diagnosis. */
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
        { id: "intent", label: "Intent", kind: "chips", options: ["Curative", "Adjuvant", "Palliative", "Surveillance"], lower: true },
      ],
    },
    { id: "histopathology", title: "Histopathology report", fields: reports, repeat: { noun: "Report", max: 3 }, text: (s) => repeatsText(reports, s) },
    {
      id: "systemic",
      title: "Systemic therapy",
      fields: SYSTEMIC.flatMap(([id, label]): FormField[] => [
        { id: `${id}Drug`, label: "Drug", kind: "text", row: label },
        { id: `${id}Cycle`, label: "Cycles", kind: "text", row: label },
        { id: `${id}From`, label: "From", kind: "date", row: label },
        { id: `${id}To`, label: "To", kind: "date", row: label },
      ]),
      text: (s) =>
        join(
          SYSTEMIC.map(([id, label]) => {
            const t = join([val(s, `${id}Drug`), val(s, `${id}Cycle`) && `cycles ${val(s, `${id}Cycle`)}`, dateRange(s, `${id}From`, `${id}To`)]);
            return t && `${label.toLowerCase()} ${t}`;
          }),
          "; ",
        ),
    },
    {
      id: "radio",
      title: "Radiotherapy",
      fields: radioFields(false),
      text: radioText,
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
