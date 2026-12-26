import { byRow, sided } from "../forms/text.ts";
import type { FormBlock, FormField, SpecialtyForm } from "../forms/types.ts";

/** Family history ticks, as DigitalRx offers diabetes, endocrine and child doctors. */
export const familyBlock = (options: readonly string[]): FormBlock => ({
  id: "family",
  title: "Family history",
  fields: [
    { id: "family", label: "In the family", kind: "multi", options, bare: true },
    { id: "familyNote", label: "Note", kind: "text", bare: true },
  ],
});

const PULSE = ["Normal", "Weak", "Absent"];
const foot: FormField[] = [
  { id: "skin", label: "Skin", kind: "pick", options: ["Normal", "Dry", "Callus", "Fissure", "Infection"] },
  { id: "ulcer", label: "Ulcer", kind: "pick", options: ["None", "Healed", "Present", "Gangrene"] },
  { id: "dp", label: "Dorsalis pedis", kind: "pick", options: PULSE },
  { id: "pt", label: "Posterior tibial", kind: "pick", options: PULSE },
  { id: "monofilament", label: "Monofilament", kind: "pick", options: ["Felt", "Reduced", "Not felt"] },
  { id: "vibration", label: "Vibration", kind: "pick", options: ["Normal", "Reduced", "Absent"] },
];

/** Diabetic foot check. DigitalRx has no diabetes examination; this extends the foot field of our own sheet. */
export const diabeticFootExam: SpecialtyForm = {
  id: "diabetes-exam",
  title: "Foot exam",
  section: "oe",
  specialties: ["diabetes", "endocrine"],
  lineBase: -800,
  collapsed: true,
  blocks: [{ id: "foot", title: "Diabetic foot", sides: ["Right", "Left"], fields: sided(foot), text: byRow("Diabetic foot", foot) }],
};

/** Diabetes history: our own sheet's fields and DigitalRx's family ticks. */
export const diabetesHistory: SpecialtyForm = {
  id: "diabetes-history",
  title: "Diabetes history",
  section: "hx",
  specialties: ["diabetes", "endocrine"],
  lineBase: -820,
  collapsed: true,
  blocks: [
    {
      id: "diabetes",
      title: "Diabetes",
      fields: [
        { id: "type", label: "Type", kind: "chips", options: ["T2DM", "T1DM", "GDM", "Prediabetes"], bare: true },
        { id: "duration", label: "For", kind: "text", placeholder: "e.g. 6 years", lower: true },
        { id: "hypo", label: "Hypoglycaemia", kind: "chips", options: ["None", "Occasional", "Frequent"], lower: true },
        { id: "complications", label: "Complications", kind: "multi", options: ["Neuropathy", "Nephropathy", "Retinopathy", "Foot ulcer", "IHD", "Stroke"] },
      ],
    },
    // Endocrine doctors get this form too, so their own form does not ask again.
    familyBlock(["DM", "HTN", "CAD", "CVD", "DL", "Thyroid disease", "CKD", "CLD", "Thalassaemia", "Consanguinity", "No consanguinity"]),
  ],
};
