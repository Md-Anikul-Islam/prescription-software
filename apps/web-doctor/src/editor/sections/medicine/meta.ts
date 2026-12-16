import type { FieldDef, Option, SectionDef } from "../types";

export const RX_FORMS: Option[] = [
  { value: "tab", label: "Tab" },
  { value: "cap", label: "Cap" },
  { value: "syrup", label: "Syrup" },
  { value: "susp", label: "Susp" },
  { value: "inj", label: "Inj" },
  { value: "drop", label: "Drop" },
  { value: "cream", label: "Cream" },
  { value: "oint", label: "Oint" },
  { value: "inhaler", label: "Inhaler" },
  { value: "supp", label: "Supp" },
];

export const RX_DOSE_SLOTS = ["1+0+1", "1+1+1", "0+0+1", "1+0+0", "1+1+1+1", "½+½+½", "0+1+0"];

export const RX_TIMING: Option[] = [
  { value: "after_food", label: "After food", labelBn: "খাবার পরে" },
  { value: "before_food", label: "Before food", labelBn: "খাবার আগে" },
  { value: "with_food", label: "With food", labelBn: "খাবারের সাথে" },
  { value: "bedtime", label: "Bedtime", labelBn: "ঘুমানোর আগে" },
  { value: "empty_stomach", label: "Empty stomach", labelBn: "খালি পেটে" },
  { value: "prn", label: "As needed", labelBn: "প্রয়োজনে" },
];

export const RX_DURATIONS: Option[] = [
  { value: "3d", label: "3 days", labelBn: "৩ দিন" },
  { value: "5d", label: "5 days", labelBn: "৫ দিন" },
  { value: "7d", label: "7 days", labelBn: "৭ দিন" },
  { value: "14d", label: "14 days", labelBn: "১৪ দিন" },
  { value: "1m", label: "1 month", labelBn: "১ মাস" },
  { value: "3m", label: "3 months", labelBn: "৩ মাস" },
  { value: "cont", label: "Continue", labelBn: "চলবে" },
];

const RX_FIELDS: FieldDef[] = [
  { key: "form", label: "Medicine type", kind: "select", options: RX_FORMS },
  { key: "dose", label: "Dose", kind: "chips", allowFree: true, options: RX_DOSE_SLOTS.map((s) => ({ value: s, label: s })) },
  { key: "unit", label: "Unit", kind: "text" },
  { key: "timing", label: "When", kind: "select", options: RX_TIMING },
  { key: "duration", label: "Duration", kind: "chips", allowFree: true, options: RX_DURATIONS },
];

export const medicineDef: SectionDef = {
  key: "rx",
  title: "Rx",
  titleBn: "Rx",
  shortcut: 6,
  termSection: null,
  groupSection: "RX",
  catalogue: "medicine",
  listEditor: "rx",
  fields: RX_FIELDS,
  defaultColumn: "right",
  hideable: false,
  visibleByDefault: true,
  legacyBlock: null,
};
