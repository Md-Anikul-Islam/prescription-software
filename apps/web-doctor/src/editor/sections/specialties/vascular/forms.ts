import { byRow, named, sided, val } from "../forms/text.ts";
import type { FormField, SpecialtyForm } from "../forms/types.ts";

const PULSE = ["Normal", "Weak", "Absent", "Aneurysmal"];
const pulse = (id: string, label: string): FormField => ({ id, label, kind: "pick", options: PULSE });
const pulses = [pulse("carotid", "Carotid"), pulse("radial", "Radial"), pulse("femoral", "Femoral"), pulse("popliteal", "Popliteal"), pulse("dp", "Dorsalis pedis"), pulse("pt", "Posterior tibial")];
const limb: FormField[] = [
  { id: "abpi", label: "ABPI", kind: "number" },
  { id: "capRefill", label: "Capillary refill", kind: "pick", options: ["Under 2 s", "Over 2 s"] },
  { id: "skin", label: "Skin", kind: "pick", options: ["Normal", "Pale", "Cyanosed", "Ulcer", "Gangrene", "Varicose veins", "Pigmented"] },
];

/** Arterial system (DigitalRx has a diagram and a note; pulses and limb findings are added for each side). */
export const vascularExam: SpecialtyForm = {
  id: "vascular-exam",
  title: "Arterial exam",
  section: "oe",
  specialties: ["vascular"],
  lineBase: -1200,
  collapsed: true,
  blocks: [
    {
      id: "arterial",
      title: "Arterial system",
      fields: [
        { id: "diagram", label: "Diagram", kind: "diagram", diagram: "legArteries" },
        { id: "note", label: "Note", kind: "text" },
      ],
      text: (s) => named("Arterial system", val(s, "note") || (val(s, "diagram") && "see diagram")),
    },
    { id: "pulses", title: "Pulses", sides: ["Right", "Left"], fields: sided(pulses), text: byRow("Pulses", pulses) },
    { id: "limb", title: "Limb", sides: ["Right", "Left"], fields: sided(limb), text: byRow("Limb", limb) },
  ],
};
