import type { Suggestion } from "../shared/recentTerms";

export const PLAN_COMMON: Suggestion[] = [
  "Physiotherapy", "Diet chart", "Refer to cardiologist", "Refer to medicine specialist", "Refer to surgeon",
  "Admit to hospital", "Nebulisation", "Dressing daily", "Blood sugar chart", "BP chart at home", "Weight monitoring",
].map((label) => ({ label }));

/** Shown when the catalogue has no physiotherapy list. */
export const PHYSIO_COMMON: Suggestion[] = [
  "Short wave diathermy", "Ultrasound therapy", "TENS", "Hot compression", "Cold compression", "Range of motion exercise",
  "Muscle strengthening exercise", "Quadriceps exercise", "Cervical traction", "Lumbar traction",
].map((label) => ({ label }));

export const PHYSIO_DURATIONS = [
  { value: 5, unit: "d", label: "5 days" },
  { value: 7, unit: "d", label: "7 days" },
  { value: 10, unit: "d", label: "10 days" },
  { value: 2, unit: "w", label: "2 weeks" },
  { value: 3, unit: "w", label: "3 weeks" },
  { value: 1, unit: "m", label: "1 month" },
  { value: 2, unit: "m", label: "2 months" },
  { value: 3, unit: "m", label: "3 months" },
] as const;
