import type { OeSubType, SectionDef, SubTypeDef, VitalKey } from "../types";

export type VitalDef = {
  key: VitalKey;
  label: string;
  unit: string;
  /** Computed from other vitals; not typed. */
  computed?: boolean;
  /** Automatic flag thresholds. BP is checked per systolic/diastolic. */
  high?: number;
  low?: number;
};

/**
 * Default vitals grid. Keys match `QueueItem.vitalsJson` from the assistant
 * panel (`bp`, `pulse`), so recorded vitals prefill without mapping.
 * The admin can change the list (M-06); the doctor can hide fields.
 */
export const VITALS: VitalDef[] = [
  { key: "height", label: "Height", unit: "cm" },
  { key: "weight", label: "Weight", unit: "kg" },
  // Asian cut-off: BMI ≥ 23 is flagged.
  { key: "bmi", label: "BMI", unit: "kg/m²", computed: true, high: 23, low: 18.5 },
  { key: "bp", label: "BP", unit: "mmHg" },
  { key: "pulse", label: "Pulse", unit: "/min", high: 100, low: 60 },
  { key: "temp", label: "Temp", unit: "°F", high: 99.5, low: 95 },
  { key: "spo2", label: "SpO₂", unit: "%", low: 95 },
  { key: "rr", label: "Resp. rate", unit: "/min", high: 20, low: 12 },
  { key: "rbs", label: "RBS", unit: "mmol/L", high: 11.1, low: 3.9 },
];

/** BP flag thresholds (systolic / diastolic). */
export const BP_LIMITS = { sysHigh: 140, sysLow: 90, diaHigh: 90, diaLow: 60 } as const;

export const OE_SUBTYPES: SubTypeDef<OeSubType>[] = [
  { key: "vital", label: "Basic examination", labelBn: "সাধারণ পরীক্ষা", fields: [] },
  {
    key: "finding",
    label: "Findings",
    labelBn: "ফাইন্ডিংস",
    // Value chips come from the term's preset values (e.g. Pallor: absent / mild…).
    fields: [{ key: "value", label: "Value", kind: "chips", allowFree: true }],
  },
];

export const onExaminationDef: SectionDef = {
  key: "oe",
  title: "On examination",
  titleBn: "পরীক্ষা (O/E)",
  shortcut: 3,
  termSection: "OE",
  groupSection: "OE",
  catalogue: "term",
  listEditor: "oe",
  fields: [],
  subTypes: OE_SUBTYPES,
  defaultColumn: "left",
  hideable: true,
  visibleByDefault: true,
  legacyBlock: "onExamination",
};
