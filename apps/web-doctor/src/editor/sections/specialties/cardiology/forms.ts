import { join, lineOf, named, PRESENT, val } from "../forms/text.ts";
import type { FormField, SpecialtyForm } from "../forms/types.ts";

const LEVEL = ["Raised", "Normal"] as const;
const pulse: FormField[] = [
  { id: "jvp", label: "JVP", kind: "chips", options: LEVEL, lower: true },
  { id: "jvpNote", label: "JVP note", kind: "text", bare: true },
  { id: "rhythm", label: "Rhythm", kind: "chips", options: ["Sinus", "AF", "Flutter", "Ectopics"], free: true },
  { id: "oedema", label: "Oedema", kind: "chips", options: ["None", "Ankle", "Sacral"], free: true, lower: true },
];
const precordium: FormField[] = [
  { id: "apex", label: "Apex beat", kind: "text", placeholder: "e.g. 5th ICS, midclavicular line" },
  { id: "lph", label: "LPH", kind: "chips", options: PRESENT, lower: true },
  { id: "p2", label: "Palpable P2", kind: "chips", options: PRESENT, lower: true },
  { id: "s1", label: "S1", kind: "chips", options: ["Normal", "Loud", "Tapping"], free: true, lower: true },
  { id: "s2", label: "S2", kind: "chips", options: ["Normal", "Loud"], free: true, lower: true },
  { id: "murmur", label: "Murmur", kind: "text", placeholder: "e.g. pansystolic, apex, grade 3/6" },
];
const lungs: FormField[] = [
  { id: "lungBase", label: "Lung bases", kind: "chips", options: ["Clear", "Crepitations"], free: true, lower: true },
  { id: "lungNote", label: "Lung base note", kind: "text", bare: true },
];

/** Systemic examination (DigitalRx's Systemic Examination tab), with the CVS split in two. */
export const cardiacExam: SpecialtyForm = {
  id: "cardiac-exam",
  title: "Systemic exam",
  section: "oe",
  specialties: ["cardio"],
  lineBase: -700,
  collapsed: true,
  blocks: [
    { id: "cvs", title: "CVS: JVP, rhythm, lung bases", fields: [...pulse, ...lungs], text: lineOf("CVS", [...pulse, ...lungs]) },
    { id: "precordium", title: "CVS: precordium and heart sounds", fields: precordium, text: lineOf("Precordium", precordium) },
    {
      id: "systems",
      title: "R/S, G/S, CNS",
      fields: [
        { id: "rs", label: "R/S", kind: "text" },
        { id: "gs", label: "G/S", kind: "text" },
        { id: "cns", label: "CNS", kind: "text" },
      ],
      text: (s) => named("Other systems", join([val(s, "rs") && `R/S ${val(s, "rs")}`, val(s, "gs") && `G/S ${val(s, "gs")}`, val(s, "cns") && `CNS ${val(s, "cns")}`], "; ")),
    },
  ],
};

/** Cardiac symptoms, from this app's cardiology sheet (DigitalRx has only the general history here). */
export const cardiacHistory: SpecialtyForm = {
  id: "cardiac-history",
  title: "Cardiac history",
  section: "hx",
  specialties: ["cardio"],
  lineBase: -720,
  collapsed: true,
  blocks: [
    {
      id: "symptoms",
      title: "Symptoms",
      fields: [
        { id: "chestPain", label: "Chest pain", kind: "chips", options: ["None", "Typical angina", "Atypical", "Non-cardiac"], lower: true },
        { id: "nyha", label: "NYHA class", kind: "chips", options: ["I", "II", "III", "IV"] },
        { id: "note", label: "Note", kind: "text", bare: true },
      ],
    },
  ],
};
