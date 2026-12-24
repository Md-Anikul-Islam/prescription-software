import type { SpecialtySheet } from "../../../content.ts";
import { dateDmy } from "../../shared/padFormat.ts";
import { join, lineOf, named, num, val } from "../forms/text.ts";
import type { FormBlock, FormField, SpecialtyForm } from "../forms/types.ts";

/** Mid-parental height and the ±8.5 cm target range (DigitalRx's Growth Calculator). */
export function targetHeight(s: SpecialtySheet): string {
  const f = num(s, "fatherCm");
  const m = num(s, "motherCm");
  const sex = val(s, "childSex");
  // A height in feet or metres would give nonsense: only believable centimetres.
  if (!sex || !(f >= 100 && f <= 250) || !(m >= 100 && m <= 250)) return "";
  const mid = (f + m + (sex === "Boy" ? 13 : -13)) / 2;
  return `mid-parental height ${mid.toFixed(1)} cm, target ${(mid - 8.5).toFixed(1)}-${(mid + 8.5).toFixed(1)} cm`;
}

export const growthBlock: FormBlock = {
  id: "targetHeight",
  title: "Target height",
  fields: [
    { id: "fatherCm", label: "Father's height", kind: "number", unit: "cm" },
    { id: "motherCm", label: "Mother's height", kind: "number", unit: "cm" },
    { id: "childSex", label: "For a", kind: "chips", options: ["Boy", "Girl"] },
  ],
  text: (s) => named("Growth", targetHeight(s)),
  hint: (s) => targetHeight(s) || "Enter both heights in cm and choose boy or girl.",
};

const TANNER = ["1", "2", "3", "4", "5"];
const puberty: FormField[] = [
  { id: "breastStage", label: "Breast stage", kind: "chips", options: TANNER },
  { id: "pubicHair", label: "Pubic hair stage", kind: "chips", options: TANNER },
  { id: "testicular", label: "Testicular volume", kind: "text", placeholder: "e.g. R 8 mL, L 8 mL" },
  { id: "spl", label: "SPL", kind: "number", unit: "cm" },
  { id: "hirsutism", label: "Hirsutism score", kind: "number" },
];

/** Growth and puberty (DigitalRx's Growth Calculator and Pubertal Development tabs). */
export const endocrineExam: SpecialtyForm = {
  id: "endocrine-exam",
  title: "Growth and puberty",
  section: "oe",
  specialties: ["endocrine"],
  lineBase: -900,
  collapsed: true,
  blocks: [growthBlock, { id: "puberty", title: "Pubertal development", fields: puberty, text: lineOf("Pubertal development", puberty) }],
};

/** Endocrine history (DigitalRx's personal, reproductive and family history for endocrinology). */
export const endocrineHistory: SpecialtyForm = {
  id: "endocrine-history",
  title: "Endocrine history",
  section: "hx",
  specialties: ["endocrine"],
  lineBase: -920,
  collapsed: true,
  blocks: [
    {
      id: "habits",
      title: "Habits",
      fields: [
        { id: "habits", label: "Habits", kind: "multi", options: ["Smoker", "Ex-smoker", "Non-smoker", "Betel leaf", "SLT user", "Oral tobacco", "Alcohol", "Diet", "Exercise"], bare: true, lower: false },
        { id: "habitsNote", label: "Note", kind: "text", bare: true },
      ],
    },
    {
      id: "reproductive",
      title: "Menstrual and fertility",
      fields: [
        { id: "mc", label: "Cycle", kind: "chips", options: ["Regular", "Irregular"], free: true, lower: true },
        { id: "period", label: "Period", kind: "text", placeholder: "e.g. 4-5 days" },
        { id: "lmp", label: "LMP", kind: "date" },
        { id: "marriedFor", label: "Married for", kind: "text", placeholder: "e.g. 3 years" },
        { id: "tryingFor", label: "Trying to conceive for", kind: "text", placeholder: "e.g. 1 year" },
        { id: "children", label: "Children", kind: "number" },
        { id: "lastChild", label: "Age of last child", kind: "text" },
      ],
      text: (s) =>
        join([
          val(s, "mc") && `cycle ${val(s, "mc").toLowerCase()}`,
          val(s, "period") && `period ${val(s, "period")}`,
          val(s, "lmp") && `LMP ${dateDmy(val(s, "lmp"))}`,
          val(s, "marriedFor") && `married for ${val(s, "marriedFor")}`,
          val(s, "tryingFor") && `trying to conceive for ${val(s, "tryingFor")}`,
          val(s, "children") && `children ${val(s, "children")}`,
          val(s, "lastChild") && `last child ${val(s, "lastChild")}`,
        ]),
    },
  ],
};
