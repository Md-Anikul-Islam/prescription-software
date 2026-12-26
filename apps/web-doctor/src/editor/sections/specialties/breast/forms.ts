import { bySide, join, named, repeated, repeatsText, sided, val } from "../forms/text.ts";
import { dateDmy } from "../../shared/padFormat.ts";
import type { FormField, SpecialtyForm } from "../forms/types.ts";

/** What describes a lump, wherever it is. */
export const LUMP_FEATURES: readonly FormField[] = [
  { id: "size", label: "Size", kind: "number", unit: "cm", bare: true },
  { id: "consistency", label: "Consistency", kind: "pick", options: ["Soft", "Firm", "Hard", "Cystic", "Rubbery"], bare: true, lower: true },
  { id: "margin", label: "Margin", kind: "pick", options: ["Regular", "Irregular", "Well defined", "Ill defined"], lower: true },
  { id: "mobility", label: "Mobility", kind: "pick", options: ["Freely mobile", "Restricted", "Fixed to skin", "Fixed to deep structures"], lower: true },
  { id: "skin", label: "Overlying skin", kind: "pick", options: ["Normal", "Dimpling", "Peau d'orange", "Redness", "Ulcerated"], lower: true },
  { id: "temperature", label: "Local temperature", kind: "pick", options: ["Normal", "Raised"], lower: true },
];

const MAX_LUMPS = 5;
const lumps = repeated("lump", MAX_LUMPS, [
  { id: "side", label: "Side", kind: "chips", options: ["Left", "Right", "Both"], bare: true, lower: true },
  { id: "position", label: "Position", kind: "multi", options: ["UOQ", "UIQ", "LOQ", "LIQ"], bare: true },
  ...LUMP_FEATURES,
]);
const nipple: FormField[] = [
  { id: "nipple", label: "Findings", kind: "multi", options: ["Retraction", "Erosion", "Crack", "Discoloration"], bare: true, lower: true },
  { id: "nippleNote", label: "Note", kind: "text", bare: true },
];
const nodes: FormField[] = [
  { id: "nodes", label: "Groups", kind: "multi", options: ["Pectoral", "Medial", "Lateral", "Apical"], bare: true, lower: true },
  { id: "nodeCount", label: "Number", kind: "number" },
  { id: "nodeSize", label: "Size", kind: "number", unit: "cm" },
  { id: "nodeNote", label: "Note", kind: "text", bare: true },
];

const imaging: FormField[] = [{ id: "birads", label: "BI-RADS", kind: "pick", options: ["0", "1", "2", "3", "4", "4A", "4B", "4C", "5", "6"], bare: true }];

/** Breast examination (DigitalRx's Breast Examination tab). */
export const breastExam: SpecialtyForm = {
  id: "breast-exam",
  title: "Breast exam",
  section: "oe",
  specialties: ["breast", "gyne", "surgery"],
  lineBase: -400,
  collapsed: true,
  blocks: [
    { id: "lump", title: "Lump", fields: lumps, repeat: { noun: "Lump", max: MAX_LUMPS }, text: (s) => named("Breast lump", repeatsText(lumps, s)) },
    { id: "nipple", title: "Nipple-areola", sides: ["Right", "Left"], fields: sided(nipple), text: bySide("Nipple-areola", nipple) },
    { id: "nodes", title: "Axillary nodes", sides: ["Right", "Left"], fields: sided(nodes), text: bySide("Axillary nodes", nodes) },
    {
      id: "imaging",
      title: "Imaging (BI-RADS)",
      sides: ["Right", "Left"],
      fields: [
        ...sided(imaging),
        { id: "imagingType", label: "Imaging", kind: "chips", options: ["Mammogram", "USG", "MRI"] },
        { id: "imagingDate", label: "Date", kind: "date" },
      ],
      text: (s) => {
        const found = bySide("BI-RADS", imaging)(s);
        return found && join([val(s, "imagingType"), dateDmy(val(s, "imagingDate")), found]);
      },
    },
    {
      id: "diagram",
      title: "Diagram and note",
      fields: [
        { id: "diagram", label: "Diagram", kind: "diagram", diagram: "breasts" },
        { id: "note", label: "Note", kind: "text" },
      ],
      text: (s) => named("Breasts", val(s, "note") || (val(s, "diagram") && "see diagram")),
    },
  ],
};

/** Breast history (DigitalRx's gynae surgery family history, and its breast risk questions). */
export const breastHistory: SpecialtyForm = {
  id: "breast-history",
  title: "Breast history",
  section: "hx",
  specialties: ["breast"],
  lineBase: -420,
  collapsed: true,
  blocks: [
    {
      id: "family",
      title: "Family history",
      fields: [
        { id: "familyCancer", label: "In the family", kind: "multi", options: ["Breast cancer", "Ovarian cancer", "Colon cancer", "Benign breast disease"], bare: true, lower: true },
        { id: "familyNote", label: "Note", kind: "text", bare: true },
      ],
    },
    {
      id: "risk",
      title: "Risk factors",
      fields: [
        { id: "breastFeeding", label: "Breast feeding", kind: "chips", options: ["Yes", "No"], lower: true },
        { id: "breastFeedingNote", label: "Feeding note", kind: "text", bare: true },
        { id: "ocpHrt", label: "OCP / HRT", kind: "text", placeholder: "e.g. OCP for 5 years" },
      ],
    },
  ],
};
