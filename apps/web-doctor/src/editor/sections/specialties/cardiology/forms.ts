import { calcCha2ds2Vasc, calcCorrectedQt } from "../../../../lib/clinicalCalculators.ts";
import { join, lineOf, multiOf, named, num, PRESENT, val } from "../forms/text.ts";
import type { SpecialtySheet } from "../../../content.ts";
import type { FormField, FormPatient, SpecialtyForm } from "../forms/types.ts";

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

const RISKS = ["Heart failure", "Hypertension", "Diabetes", "Stroke, TIA or embolism", "Vascular disease"] as const;

/** Stroke risk in AF, with what it was counted from. Age and sex come from the patient. */
export function cha2ds2Vasc(s: SpecialtySheet, p: FormPatient): { value: string; needs: string[] } {
  const needs = [p.ageYears == null && "age", !p.sex && "sex"].filter((x): x is string => !!x);
  if (!needs.length && p.ageYears! < 18) needs.push("an adult patient");
  if (needs.length) return { value: "", needs };
  const on = multiOf(s.afRisks);
  const [chf, htn, diabetes, stroke, vascular] = RISKS.map((r) => on.includes(r));
  const age = p.ageYears!;
  const score = calcCha2ds2Vasc({ chf, htn, diabetes, stroke, vascular, ageYears: age, sexFemale: p.sex === "female" });
  const from = [...on.map((r) => r.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())), age >= 75 ? "age 75 or over" : age >= 65 && "age 65-74", p.sex === "female" && "female"];
  return { value: score ? join([score.value, join(from) && `(${join(from)})`], " ") : "", needs };
}

/** Bazett QTc from QT and heart rate. */
function qtcText(s: SpecialtySheet): string {
  const [qt, rate] = [num(s, "qt"), num(s, "ecgRate")];
  const qtc = qt >= 200 && qt <= 800 && rate >= 20 && rate <= 300 ? calcCorrectedQt(qt, 60 / rate) : null;
  return qtc ? `QTc ${qtc.value} (Bazett)` : "";
}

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
      id: "qtc",
      title: "ECG: QTc",
      fields: [
        { id: "qt", label: "QT", kind: "number", unit: "ms" },
        { id: "ecgRate", label: "Heart rate", kind: "number", unit: "bpm" },
      ],
      text: (s) => named("ECG", join([val(s, "qt") && `QT ${val(s, "qt")} ms`, val(s, "ecgRate") && `rate ${val(s, "ecgRate")} bpm`, qtcText(s)])),
      hint: (s) => (qtcText(s) ? `${qtcText(s)}. Prolonged: over 450 ms in men, 460 ms in women. 500 ms or more is high risk.` : "Needs QT and heart rate."),
    },
    {
      id: "afRisk",
      title: "AF stroke risk (CHA2DS2-VASc)",
      fields: [
        { id: "afRisks", label: "Has", kind: "multi", options: RISKS },
        { id: "cha2ds2", label: "Score", kind: "result" },
      ],
      calc: { field: "cha2ds2", label: "CHA2DS2-VASc", run: cha2ds2Vasc },
      text: (s) => named("CHA2DS2-VASc", val(s, "cha2ds2")),
    },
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
