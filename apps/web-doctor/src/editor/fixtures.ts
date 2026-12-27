/**
 * Sample visit from the primary design (PRIMARY_DESIGN_v4.pdf, page 1).
 * The editor now starts blank with a real patient; this stays as test data
 * for the format and store checks. Not patient data.
 */

import type { RxContentV2 } from "./content";

export type EditorPatient = {
  name: string;
  ageYears: number | null;
  sex: string;
  weightKg: number | null;
  allergies: string[];
  summary: string;
  lastVisit?: string;
  serial?: { n: number; of: number };
};

export const SAMPLE_PATIENT: EditorPatient = {
  name: "Karim Hossain",
  ageYears: 52,
  sex: "male",
  weightKg: 72,
  allergies: ["NSAIDs"],
  summary: "Hypertension 6 y, type 2 diabetes 3 y, smoker.",
  lastVisit: "10 Aug 2026",
  serial: { n: 2, of: 14 },
};

export const SAMPLE_CONTENT: RxContentV2 = {
  schemaVersion: 2,
  cc: [
    { label: "Chest pain", duration: { value: 2, unit: "d" }, note: "Central, on exertion, eases with rest" },
    { label: "Palpitation", duration: { value: 1, unit: "w" } },
  ],
  hx: [
    { subType: "medical", label: "Hypertension", fields: { since: "6y", status: "uncontrolled" } },
    { subType: "medical", label: "Type 2 diabetes", fields: { since: "3y" } },
    { subType: "personal", label: "Smoker", fields: { value: "current", amount: "10 a day" } },
    { subType: "family", label: "Diabetes", fields: { relation: "father" } },
  ],
  oe: {
    vitals: { height: "168", weight: "72", bp: "150/90", pulse: "84", temp: "98.4", spo2: "97" },
    findings: [
      { label: "Pallor", value: "absent" },
      { label: "Oedema", value: "absent" },
      { label: "Lungs", value: "clear" },
    ],
  },
  inv: [
    { label: "HbA1c", mode: "report", date: "2026-12-12", value: "7.4", unit: "%", ref: [4, 5.6], flag: "H" },
    { label: "S. Creatinine", mode: "report", date: "2026-12-12", value: "1.1", unit: "mg/dL", ref: [0.7, 1.3], flag: "N" },
    { label: "Lipid profile", mode: "advised" },
    { label: "ECG", mode: "advised", note: "Today, in chamber" },
  ],
  dx: [
    { label: "Essential hypertension", code: "I10", status: "confirmed" },
    { label: "Type 2 diabetes mellitus", code: "E11.9", status: "confirmed" },
  ],
  rx: [
    { brand: "Amdocal", generic: "Amlodipine", form: "tab", strength: "5 mg", dose: "0+0+1", unit: "tablet", timing: "after_food", duration: "cont", doseSource: "brand", confirmed: true },
    { brand: "Comet", generic: "Metformin", form: "tab", strength: "500 mg", dose: "1+0+1", unit: "tablet", timing: "with_food", duration: "cont", doseSource: "brand", confirmed: true },
    { brand: "Seclo", generic: "Omeprazole", form: "cap", strength: "20 mg", dose: "1+0+1", unit: "capsule", timing: "before_food", duration: "14d", doseSource: "brand", confirmed: true },
    { brand: "Rosuva", generic: "Rosuvastatin", form: "tab", strength: "10 mg", dose: "0+0+1", unit: "tablet", timing: "after_food", duration: "cont", doseSource: "standard", confirmed: false },
  ],
  plan: [{ label: "Home BP check twice daily, keep a log" }],
  physio: [],
  diet: [],
  adv: [
    { label: "Low salt diet", labelBn: "লবণ কম খাবেন" },
    { label: "Walk 30 minutes daily", labelBn: "নিয়মিত ৩০ মিনিট হাঁটবেন" },
    { label: "Stop smoking", labelBn: "ধূমপান পরিহার করুন" },
  ],
  fu: { date: "2027-01-15", days: 30, texts: ["রিপোর্ট সহ আসবেন", "খালি পেটে আসবেন"] },
  groupsApplied: [],
};
