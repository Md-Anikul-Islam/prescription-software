/** Clinical calculators used on the doctor workbench (doctor confirms before charting). */

export type Sex = "male" | "female" | "other" | "";

export type CalcResult = {
  id: string;
  label: string;
  value: string;
  detail: string;
  /** Suggested one-liner for O/E or advice */
  chartLine?: string;
};

/** "M", "Male", "female"… to the calculators' sex. */
export function normalizeSex(sex: string | null | undefined): Sex {
  const s = String(sex || "").toLowerCase();
  if (s.startsWith("f")) return "female";
  if (s.startsWith("m")) return "male";
  return "";
}

function num(v: string | number | null | undefined): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
}

export function calcBmi(weightKg: number, heightCm: number): CalcResult | null {
  const w = num(weightKg);
  const hCm = num(heightCm);
  if (w == null || hCm == null || w <= 0 || hCm < 50 || hCm > 250) return null;
  const h = hCm / 100;
  const bmi = Math.round((w / (h * h)) * 10) / 10;
  let cat = "Normal";
  if (bmi < 18.5) cat = "Underweight";
  else if (bmi < 25) cat = "Normal";
  else if (bmi < 30) cat = "Overweight";
  else cat = "Obese";
  return {
    id: "bmi",
    label: "BMI",
    value: `${bmi} kg/m²`,
    detail: `${cat} · ${w} kg / ${(h * 100).toFixed(0)} cm`,
    chartLine: `BMI ${bmi} (${cat})`,
  };
}

/** Mifflin–St Jeor BMR. */
export function calcBmr(weightKg: number, heightCm: number, ageYears: number, sex: Sex): CalcResult | null {
  const w = num(weightKg);
  const h = num(heightCm);
  const a = num(ageYears);
  if (w == null || h == null || a == null || w <= 0 || h < 50 || a < 1) return null;
  const base = 10 * w + 6.25 * h - 5 * a;
  const bmr = Math.round(sex === "female" ? base - 161 : base + 5);
  return {
    id: "bmr",
    label: "BMR",
    value: `${bmr} kcal/day`,
    detail: "Mifflin–St Jeor",
    chartLine: `BMR ≈ ${bmr} kcal/day`,
  };
}

/** Mosteller BSA. */
export function calcBsa(weightKg: number, heightCm: number): CalcResult | null {
  const w = num(weightKg);
  const h = num(heightCm);
  if (w == null || h == null || w <= 0 || h < 50) return null;
  const bsa = Math.round(Math.sqrt((w * h) / 3600) * 100) / 100;
  return {
    id: "bsa",
    label: "BSA",
    value: `${bsa} m²`,
    detail: "Mosteller",
    chartLine: `BSA ${bsa} m²`,
  };
}

export function calcTdee(bmrKcal: number, activity: number): CalcResult | null {
  const b = num(bmrKcal);
  const m = num(activity);
  if (b == null || m == null || b <= 0 || m < 1) return null;
  const tdee = Math.round(b * m);
  return {
    id: "tdee",
    label: "TDEE",
    value: `${tdee} kcal/day`,
    detail: `BMR × ${m}`,
    chartLine: `TDEE ≈ ${tdee} kcal/day`,
  };
}

/** Devine ideal body weight. */
export function calcIbw(heightCm: number, sex: Sex): CalcResult | null {
  const h = num(heightCm);
  if (h == null || h < 100) return null;
  const inches = h / 2.54;
  const over = Math.max(0, inches - 60);
  const ibw =
    sex === "female" ? 45.5 + 2.3 * over : 50 + 2.3 * over;
  const rounded = Math.round(ibw * 10) / 10;
  return {
    id: "ibw",
    label: "Ideal body weight",
    value: `${rounded} kg`,
    detail: "Devine formula",
    chartLine: `IBW ≈ ${rounded} kg`,
  };
}

export function calcMap(systolic: number, diastolic: number): CalcResult | null {
  const s = num(systolic);
  const d = num(diastolic);
  if (s == null || d == null || s <= 0 || d <= 0) return null;
  const map = Math.round(d + (s - d) / 3);
  return {
    id: "map",
    label: "MAP",
    value: `${map} mmHg`,
    detail: `from ${s}/${d}`,
    chartLine: `MAP ${map} mmHg (${s}/${d})`,
  };
}

/** CKD-EPI 2021 creatinine (simplified, non-Black coefficient). */
export function calcEgfr(creatinineMgDl: number, ageYears: number, sex: Sex): CalcResult | null {
  const cr = num(creatinineMgDl);
  const a = num(ageYears);
  if (cr == null || a == null || cr <= 0 || a < 1) return null;
  const k = sex === "female" ? 0.7 : 0.9;
  const alpha = sex === "female" ? -0.241 : -0.302;
  const min = Math.min(cr / k, 1);
  const max = Math.max(cr / k, 1);
  let egfr = 142 * Math.pow(min, alpha) * Math.pow(max, -1.2) * Math.pow(0.9938, a);
  if (sex === "female") egfr *= 1.012;
  const v = Math.round(egfr);
  let stage = "G1";
  if (v < 15) stage = "G5";
  else if (v < 30) stage = "G4";
  else if (v < 45) stage = "G3b";
  else if (v < 60) stage = "G3a";
  else if (v < 90) stage = "G2";
  return {
    id: "egfr",
    label: "eGFR",
    value: `${v} mL/min/1.73m²`,
    detail: `CKD-EPI 2021 · stage ${stage}`,
    chartLine: `eGFR ${v} (${stage})`,
  };
}

export type Cha2ds2Input = {
  chf: boolean;
  htn: boolean;
  ageYears: number;
  diabetes: boolean;
  stroke: boolean;
  vascular: boolean;
  sexFemale: boolean;
};

export function calcCha2ds2Vasc(input: Cha2ds2Input): CalcResult | null {
  const age = num(input.ageYears);
  if (age == null) return null;
  let score = 0;
  if (input.chf) score += 1;
  if (input.htn) score += 1;
  if (age >= 75) score += 2;
  else if (age >= 65) score += 1;
  if (input.diabetes) score += 1;
  if (input.stroke) score += 2;
  if (input.vascular) score += 1;
  if (input.sexFemale) score += 1;
  let risk = "Low";
  if (score >= 2) risk = "High — consider anticoagulation";
  else if (score === 1) risk = "Intermediate";
  return {
    id: "cha2ds2",
    label: "CHA₂DS₂-VASc",
    value: String(score),
    detail: risk,
    chartLine: `CHA₂DS₂-VASc ${score} (${risk})`,
  };
}

export function calcGcs(eye: number, verbal: number, motor: number): CalcResult | null {
  const e = num(eye);
  const v = num(verbal);
  const m = num(motor);
  if (e == null || v == null || m == null) return null;
  if (e < 1 || e > 4 || v < 1 || v > 5 || m < 1 || m > 6) return null;
  const total = e + v + m;
  let band = "Mild";
  if (total <= 8) band = "Severe";
  else if (total <= 12) band = "Moderate";
  return {
    id: "gcs",
    label: "GCS",
    value: `${total}/15`,
    detail: `E${e} V${v} M${m} · ${band}`,
    chartLine: `GCS ${total}/15 (E${e}V${v}M${m})`,
  };
}

export function calcApgar(
  appearance: number,
  pulse: number,
  grimace: number,
  activity: number,
  respiration: number
): CalcResult | null {
  const vals = [appearance, pulse, grimace, activity, respiration].map(num);
  if (vals.some((v) => v == null || v < 0 || v > 2)) return null;
  const total = (vals as number[]).reduce((a, b) => a + b, 0);
  let band = "Reassuring";
  if (total < 4) band = "Critical";
  else if (total < 7) band = "Moderately abnormal";
  return {
    id: "apgar",
    label: "APGAR",
    value: `${total}/10`,
    detail: band,
    chartLine: `APGAR ${total}/10 (${band})`,
  };
}

/** Simplified ASDAS-CRP (axial SpA). */
export function calcAsdas(backPain: number, peripheral: number, morning: number, patientGlobal: number, crp: number): CalcResult | null {
  const bp = num(backPain);
  const pp = num(peripheral);
  const ms = num(morning);
  const pg = num(patientGlobal);
  const c = num(crp);
  if ([bp, pp, ms, pg, c].some((v) => v == null)) return null;
  const score =
    0.121 * (bp as number) +
    0.11 * (pp as number) +
    0.073 * (ms as number) +
    0.058 * (pg as number) +
    0.579 * Math.log((c as number) + 1);
  const v = Math.round(score * 100) / 100;
  let band = "Inactive";
  if (v >= 3.5) band = "Very high";
  else if (v >= 2.1) band = "High";
  else if (v >= 1.3) band = "Moderate";
  return {
    id: "asdas",
    label: "ASDAS-CRP",
    value: String(v),
    detail: band,
    chartLine: `ASDAS-CRP ${v} (${band})`,
  };
}

export type TnmParts = { t: string; n: string; m: string };

export function formatTnm(parts: TnmParts): CalcResult | null {
  const t = String(parts.t || "").trim();
  const n = String(parts.n || "").trim();
  const m = String(parts.m || "").trim();
  if (!t || !n || !m) return null;
  const stage = `${t}${n}${m}`;
  return {
    id: "tnm",
    label: "TNM",
    value: stage,
    detail: "Clinical staging — confirm with pathology",
    chartLine: `TNM ${stage}`,
  };
}

export function calcCorrectedQt(qtMs: number, rrSec: number): CalcResult | null {
  const qt = num(qtMs);
  const rr = num(rrSec);
  if (qt == null || rr == null || qt <= 0 || rr <= 0) return null;
  const qtc = Math.round(qt / Math.sqrt(rr));
  let band = "Normal";
  if (qtc >= 500) band = "Markedly prolonged";
  else if (qtc >= 460) band = "Prolonged";
  else if (qtc < 350) band = "Short";
  return {
    id: "qtc",
    label: "QTc (Bazett)",
    value: `${qtc} ms`,
    detail: band,
    chartLine: `QTc ${qtc} ms (${band})`,
  };
}

export const ACTIVITY_MULTIPLIERS = [
  { id: "sedentary", label: "Sedentary", factor: 1.2 },
  { id: "light", label: "Light activity", factor: 1.375 },
  { id: "moderate", label: "Moderate", factor: 1.55 },
  { id: "active", label: "Very active", factor: 1.725 },
  { id: "extra", label: "Extra active", factor: 1.9 },
] as const;

export const CALCULATOR_CATALOG = [
  { id: "bmi", label: "BMI", group: "Body" },
  { id: "bmr", label: "BMR", group: "Body" },
  { id: "bsa", label: "BSA", group: "Body" },
  { id: "tdee", label: "TDEE", group: "Body" },
  { id: "ibw", label: "Ideal weight", group: "Body" },
  { id: "map", label: "MAP", group: "Cardio" },
  { id: "cha2ds2", label: "CHA₂DS₂-VASc", group: "Cardio" },
  { id: "qtc", label: "QTc", group: "Cardio" },
  { id: "egfr", label: "eGFR", group: "Renal" },
  { id: "gcs", label: "GCS", group: "Neuro" },
  { id: "apgar", label: "APGAR", group: "Obs/Peds" },
  { id: "asdas", label: "ASDAS", group: "Rheum" },
  { id: "tnm", label: "TNM stage", group: "Oncology" },
] as const;

export type CalculatorId = (typeof CALCULATOR_CATALOG)[number]["id"];
