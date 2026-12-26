import {
  ACTIVITY_MULTIPLIERS,
  calcBmr,
  calcBsa,
  calcEgfr,
  calcGcs,
  calcIbw,
  calcMap,
  calcTdee,
  normalizeSex,
  type Sex,
} from "../../../lib/clinicalCalculators.ts";
import type { OeFinding } from "../../content.ts";
import type { VitalKey } from "../types.ts";

/**
 * Calculators in On examination (DigitalRx general examination: BSA, BMR,
 * TDEE, ideal weight; plus MAP, eGFR and GCS). A result is added as an O/E finding
 * ("BSA: 1.82 m²") whose termId is "calc:<id>[:<input>]", so it is worked out
 * again when the vitals change. The input is the TDEE activity level, the
 * eGFR creatinine or the GCS points ("4-5-6"). Nothing new is stored: the server keeps findings as they are.
 */
export type CalcId = "bsa" | "bmr" | "tdee" | "ibw" | "map" | "egfr" | "gcs";

export type CalcPatient = { ageYears: number | null; sex: Sex };

export const CALC_LABEL: Record<CalcId, string> = {
  bsa: "BSA",
  bmr: "BMR",
  tdee: "TDEE",
  ibw: "Ideal body weight",
  map: "MAP",
  egfr: "eGFR",
  gcs: "GCS",
};

/** Pill order in the editor. */
export const CALC_IDS: CalcId[] = ["bsa", "bmr", "tdee", "ibw", "map", "egfr", "gcs"];

export const DEFAULT_ACTIVITY = "sedentary";

const PREFIX = "calc:";

export function calcTermId(id: CalcId, input?: string): string {
  return `${PREFIX}${id}${input ? `:${input}` : ""}`;
}

/** The calculator behind a finding, or null for an ordinary finding. */
export function parseCalcTermId(termId?: string): { id: CalcId; input?: string } | null {
  if (!termId?.startsWith(PREFIX)) return null;
  const [id, input] = termId.slice(PREFIX.length).split(":");
  return CALC_IDS.includes(id as CalcId) ? { id: id as CalcId, ...(input ? { input } : {}) } : null;
}

export function calcPatient(p: { ageYears: number | null; sex: string } | null | undefined): CalcPatient {
  return { ageYears: p?.ageYears ?? null, sex: normalizeSex(p?.sex) };
}

const num = (v?: string) => {
  const n = Number(String(v ?? "").trim());
  return Number.isFinite(n) && n > 0 ? n : NaN;
};

/** What a calculator still needs, for the pill's hint. Empty when it can run. */
export function calcNeeds(id: CalcId, vitals: Partial<Record<VitalKey, string>>, p: CalcPatient): string[] {
  const out: string[] = [];
  const h = !(num(vitals.height) > 0);
  const w = !(num(vitals.weight) > 0);
  if ((id === "bsa" || id === "bmr" || id === "tdee") && w) out.push("weight");
  if ((id === "bsa" || id === "bmr" || id === "tdee" || id === "ibw") && h) out.push("height");
  if ((id === "bmr" || id === "tdee" || id === "egfr") && !(p.ageYears && p.ageYears > 0)) out.push("age");
  if ((id === "bmr" || id === "tdee" || id === "ibw" || id === "egfr") && !p.sex) out.push("sex");
  if (id === "map" && !/^\s*\d+\s*\/\s*\d+/.test(vitals.bp ?? "")) out.push("BP");
  return out;
}

/** The finding value, e.g. "1.82 m²"; empty when inputs are missing. */
export function calcValue(id: CalcId, input: string | undefined, vitals: Partial<Record<VitalKey, string>>, p: CalcPatient): string {
  if (calcNeeds(id, vitals, p).length) return "";
  const h = num(vitals.height);
  const w = num(vitals.weight);
  const age = p.ageYears ?? 0;
  switch (id) {
    case "bsa":
      return calcBsa(w, h)?.value ?? "";
    case "bmr":
      return calcBmr(w, h, age, p.sex)?.value ?? "";
    case "tdee": {
      const act = ACTIVITY_MULTIPLIERS.find((a) => a.id === (input || DEFAULT_ACTIVITY)) ?? ACTIVITY_MULTIPLIERS[0];
      const bmr = calcBmr(w, h, age, p.sex);
      const r = bmr && calcTdee(Number.parseFloat(bmr.value), act.factor);
      return r ? `${r.value} (${act.label.toLowerCase()})` : "";
    }
    case "ibw":
      return calcIbw(h, p.sex)?.value ?? "";
    case "map": {
      const m = (vitals.bp ?? "").match(/(\d+)\s*\/\s*(\d+)/);
      return (m && calcMap(Number(m[1]), Number(m[2]))?.value) || "";
    }
    case "egfr": {
      const cr = num(input);
      const r = cr > 0 ? calcEgfr(cr, age, p.sex) : null;
      if (!r) return "";
      const stage = r.detail.split("stage ")[1];
      return `${r.value} (${[stage, `Cr ${cr} mg/dL`].filter(Boolean).join(", ")})`;
    }
    case "gcs": {
      const [e, v, m] = (input ?? "").split("-").map(num);
      const r = calcGcs(e, v, m);
      return r ? `${r.value} (E${e} V${v} M${m})` : "";
    }
  }
}

/** A new finding for a calculator, or null when it cannot run yet. */
export function calcFinding(id: CalcId, input: string | undefined, vitals: Partial<Record<VitalKey, string>>, p: CalcPatient): OeFinding | null {
  const value = calcValue(id, input, vitals, p);
  return value ? { label: CALC_LABEL[id], value, termId: calcTermId(id, input) } : null;
}

/**
 * Calculator findings whose value no longer matches the vitals, with the new
 * value. A finding whose inputs are gone keeps its last value.
 */
export function staleCalcFindings(findings: OeFinding[], vitals: Partial<Record<VitalKey, string>>, p: CalcPatient): { index: number; value: string }[] {
  const out: { index: number; value: string }[] = [];
  findings.forEach((f, index) => {
    const c = parseCalcTermId(f.termId);
    if (!c) return;
    const value = calcValue(c.id, c.input, vitals, p);
    if (value && value !== f.value) out.push({ index, value });
  });
  return out;
}
