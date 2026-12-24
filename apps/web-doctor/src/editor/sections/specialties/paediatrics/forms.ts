import { familyBlock } from "../diabetology/forms.ts";
import { growthBlock } from "../endocrinology/forms.ts";
import { lineOf } from "../forms/text.ts";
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
