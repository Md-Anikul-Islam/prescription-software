import type { RxContentV2 } from "../../content";
import { cap, note, type PadGroup, type PadLine } from "../shared/padFormat";
import { placed } from "../shared/place";
import { sectionFormLines } from "../specialties/forms";
import type { VitalKey } from "../types";
import { VITALS_LINE_INDEX } from "./model";
import { computeBmi, vitalFlags } from "./vitals";

/** Pad order and wording for the vitals line (primary design, page 1). */
const VITAL_LINE: { key: VitalKey; label: string; unit: string }[] = [
  { key: "bp", label: "BP", unit: " mmHg" },
  { key: "pulse", label: "pulse", unit: "/min" },
  { key: "temp", label: "temp", unit: " °F" },
  { key: "spo2", label: "SpO₂", unit: "%" },
  { key: "rr", label: "RR", unit: "/min" },
  { key: "rbs", label: "RBS", unit: " mmol/L" },
  { key: "weight", label: "weight", unit: " kg" },
  { key: "bmi", label: "BMI", unit: "" },
];

/** Vitals on one line with flags, then findings "Pallor: absent" (FEATURE_PLAN §5.4). */
export function formatOnExamination(c: RxContentV2, today: string): PadGroup[] {
  const vitals = { ...c.oe.vitals };
  if (!vitals.bmi) vitals.bmi = computeBmi(vitals.height, vitals.weight) || undefined;
  const parts = VITAL_LINE.filter((v) => vitals[v.key]).map(
    (v, i) => `${i === 0 ? cap(v.label) : v.label} ${vitals[v.key]}${v.unit}`,
  );
  const lines: PadLine[] = [];
  if (parts.length) {
    // BMI class (overweight…) shows in the O/E editor, not as a pad alert (primary design p.1, p.7).
    const flags = vitalFlags(c.oe.vitals).filter((f) => f.key !== "bmi" && VITAL_LINE.some((v) => v.key === f.key));
    lines.push({
      index: VITALS_LINE_INDEX,
      text: parts.join(", "),
      aside: flags.length ? { text: flags.map((f) => `${f.label} ${f.level}`).join(", "), tone: "danger" } : undefined,
    });
  }
  c.oe.findings.forEach((f, index) => {
    lines.push({ index, text: f.value ? `${placed(f)}: ${f.value}` : placed(f), sub: note(f.note) });
  });
  // Specialty examination (ENT, gynae): one line per filled part.
  for (const l of sectionFormLines("oe", c, today)) lines.push({ index: l.index, text: l.text });
  return [{ lines }];
}
