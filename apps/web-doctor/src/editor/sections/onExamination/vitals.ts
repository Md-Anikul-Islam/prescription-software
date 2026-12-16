import type { VitalKey } from "../types";
import { BP_LIMITS, VITALS } from "./meta";

/** BMI from height (cm) and weight (kg), one decimal. */
export function computeBmi(heightCm?: string, weightKg?: string): string {
  const h = Number(heightCm);
  const w = Number(weightKg);
  if (!(h > 0 && w > 0)) return "";
  return (w / (h / 100) ** 2).toFixed(1);
}

export type VitalFlag = { key: VitalKey; label: string; level: "high" | "low" };

/** High/low flags for recorded vitals (FEATURE_PLAN §5.4). */
export function vitalFlags(vitals: Partial<Record<VitalKey, string>>): VitalFlag[] {
  const out: VitalFlag[] = [];
  const v = { ...vitals, bmi: vitals.bmi || computeBmi(vitals.height, vitals.weight) };
  for (const def of VITALS) {
    const raw = v[def.key];
    if (!raw) continue;
    if (def.key === "bp") {
      const m = raw.match(/^(\d+)\s*\/\s*(\d+)/);
      if (!m) continue;
      const sys = Number(m[1]);
      const dia = Number(m[2]);
      if (sys >= BP_LIMITS.sysHigh || dia >= BP_LIMITS.diaHigh) out.push({ key: "bp", label: "BP", level: "high" });
      else if (sys < BP_LIMITS.sysLow || dia < BP_LIMITS.diaLow) out.push({ key: "bp", label: "BP", level: "low" });
      continue;
    }
    const n = Number(raw);
    if (!Number.isFinite(n)) continue;
    if (def.high != null && n >= def.high) out.push({ key: def.key, label: def.label, level: "high" });
    else if (def.low != null && n < def.low) out.push({ key: def.key, label: def.label, level: "low" });
  }
  return out;
}
