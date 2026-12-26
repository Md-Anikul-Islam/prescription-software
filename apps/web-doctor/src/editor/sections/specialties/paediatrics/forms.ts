import type { SpecialtySheet } from "../../../content.ts";
import { calcApgar } from "../../../../lib/clinicalCalculators.ts";
import { familyBlock } from "../diabetology/forms.ts";
import { growthBlock } from "../endocrinology/forms.ts";
import { join, lineOf, named, num, sided } from "../forms/text.ts";
import type { FormField, SpecialtyForm } from "../forms/types.ts";

const growth: FormField[] = [
  { id: "growth", label: "Growth", kind: "chips", options: ["Appropriate", "Underweight", "Stunted", "Overweight"], free: true, bare: true, lower: true },
  { id: "ofc", label: "Head circumference", kind: "number", unit: "cm" },
  { id: "muac", label: "MUAC", kind: "number", unit: "cm" },
];
const development: FormField[] = [
  { id: "development", label: "Development", kind: "chips", options: ["Age-appropriate", "Delayed milestones", "Regression"], free: true, bare: true, lower: true },
  { id: "developmentNote", label: "Note", kind: "text", bare: true },
];

/** Points 0 to 2 for each sign, at 1 and at 5 minutes. */
const APGAR: FormField[] = [
  ["Colour", "appearance"],
  ["Pulse", "pulse"],
  ["Reflex", "grimace"],
  ["Tone", "activity"],
  ["Breathing", "respiration"],
].map(([label, id]): FormField => ({ id, label, kind: "chips", options: ["0", "1", "2"] }));

/** "7/10 at 1 min, 9/10 at 5 min"; a column counts only when all five are given. */
export function apgarText(s: SpecialtySheet): string {
  const at = (side: "R" | "L") => {
    const [a, p, g, t, r] = APGAR.map((f) => num(s, f.id + side));
    return calcApgar(a, p, g, t, r)?.value;
  };
  const [one, five] = [at("R"), at("L")];
  return join([!!one && `${one} at 1 min`, !!five && `${five} at 5 min`]);
}

/** Child examination: our own paediatric sheet's fields, and the target height. DigitalRx has no separate tab for it. */
export const childExam: SpecialtyForm = {
  id: "child-exam",
  title: "Child exam",
  section: "oe",
  specialties: ["paeds"],
  lineBase: -1000,
  collapsed: true,
  blocks: [
    { id: "growth", title: "Growth", fields: growth, text: lineOf("Child growth", growth) },
    { id: "development", title: "Development", fields: development, text: lineOf("Development", development) },
    growthBlock,
    {
      id: "apgar",
      title: "APGAR (newborn)",
      sides: ["1 min", "5 min"],
      fields: sided(APGAR),
      text: (s) => named("APGAR", apgarText(s)),
      hint: (s) => (apgarText(s) ? `APGAR ${apgarText(s)}` : "Give all five points in a column to get its score."),
    },
  ],
};

/** Child history (DigitalRx's Pediatrics tab in History). */
export const childHistory: SpecialtyForm = {
  id: "child-history",
  title: "Child history",
  section: "hx",
  specialties: ["paeds"],
  lineBase: -1020,
  collapsed: true,
  blocks: [
    {
      id: "birth",
      title: "Birth",
      fields: [
        { id: "birthWeight", label: "Birth weight", kind: "number", unit: "kg" },
        { id: "delivery", label: "Delivery", kind: "chips", options: ["NVD", "C/S"] },
        { id: "deliveryNote", label: "Delivery note", kind: "text", bare: true },
      ],
    },
    {
      id: "feeding",
      title: "Feeding and immunization",
      fields: [
        { id: "feeding", label: "Feeding", kind: "text", placeholder: "e.g. exclusive breast feeding" },
        { id: "immunization", label: "Immunization", kind: "chips", options: ["Up to date", "Partial", "Not given"], free: true, lower: true },
      ],
    },
    { id: "illness", title: "Previous illness", fields: [{ id: "illness", label: "Illness", kind: "text", bare: true }] },
    familyBlock(["DM", "CAD", "CVD", "DL", "Thyroid disease", "CKD"]),
  ],
};
