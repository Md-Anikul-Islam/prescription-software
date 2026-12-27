import type { SpecialtySheet } from "../../../content.ts";
import { join, lineOf, named, num, val } from "../forms/text.ts";
import type { FormField, SpecialtyForm } from "../forms/types.ts";

/** ASAS disease activity states. */
const state = (x: number) => (x < 1.3 ? "inactive" : x < 2.1 ? "low" : x <= 3.5 ? "high" : "very high");
const SCORES = ["backPain", "peripheral", "stiffness", "patientGlobal"] as const;

/**
 * ASDAS from CRP and from ESR (DigitalRx's ASDAS Calculator). A CRP under
 * 2 mg/L counts as 2, as ASAS advises.
 */
export function asdas(s: SpecialtySheet): { crp: number | null; esr: number | null } {
  const [back, peri, stiff, global] = SCORES.map((k) => num(s, k));
  const none = { crp: null, esr: null };
  if (![back, peri, stiff, global].every((x) => x >= 0 && x <= 10)) return none;
  const crp = num(s, "crp");
  const esr = num(s, "esr");
  return {
    crp: crp >= 0 ? 0.12 * back + 0.06 * stiff + 0.11 * global + 0.07 * peri + 0.58 * Math.log(Math.max(crp, 2) + 1) : null,
    esr: esr >= 0 ? 0.08 * back + 0.07 * stiff + 0.11 * global + 0.09 * peri + 0.29 * Math.sqrt(esr) : null,
  };
}

function asdasText(s: SpecialtySheet): string {
  const { crp, esr } = asdas(s);
  return join([crp != null && `CRP ${crp.toFixed(1)} (${state(crp)})`, esr != null && `ESR ${esr.toFixed(1)} (${state(esr)})`]);
}

const score = (id: string, label: string): FormField => ({ id, label, kind: "number", placeholder: "0-10" });
const joints: FormField[] = [
  { id: "joints", label: "Joints involved", kind: "text", placeholder: "e.g. MCP, PIP, knees" },
  { id: "pattern", label: "Pattern", kind: "chips", options: ["Symmetric", "Asymmetric", "Axial", "Oligo"], lower: true },
  { id: "morning", label: "Morning stiffness", kind: "number", unit: "min" },
];

export const rheumatologyExam: SpecialtyForm = {
  id: "rheumatology-exam",
  title: "Joint exam",
  section: "oe",
  specialties: ["rheum", "physical"],
  lineBase: -1100,
  collapsed: true,
  blocks: [
    { id: "joints", title: "Joints", fields: joints, text: lineOf("Joints", joints) },
    {
      id: "asdas",
      title: "ASDAS calculator",
      fields: [
        score("backPain", "Back pain"),
        score("peripheral", "Peripheral pain or swelling"),
        score("stiffness", "Duration of morning stiffness"),
        score("patientGlobal", "Patient global"),
        { id: "crp", label: "CRP", kind: "number", unit: "mg/L" },
        { id: "esr", label: "ESR", kind: "number", unit: "mm/h" },
      ],
      text: (s) => named("ASDAS", asdasText(s)),
      hint: (s) => (asdasText(s) ? `ASDAS ${asdasText(s)}` : SCORES.some((k) => num(s, k) > 10) ? "The four scores go from 0 to 10." : val(s, "crp") || val(s, "esr") ? "Fill all four scores (0 to 10)." : "Four scores from 0 to 10, and CRP or ESR."),
    },
  ],
};
