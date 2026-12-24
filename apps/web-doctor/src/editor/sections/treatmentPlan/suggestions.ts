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

export const PHYSIO_DURATIONS = ["5d", "7d", "10d", "2w", "3w", "1m", "2m", "3m"] as const;
