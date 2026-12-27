import type { Suggestion } from "../shared/recentTerms";

export const PLAN_COMMON: Suggestion[] = [
  "Physiotherapy", "Diet chart", "Refer to cardiologist", "Refer to medicine specialist", "Refer to surgeon",
  "Admit to hospital", "Nebulisation", "Dressing daily", "Blood sugar chart", "BP chart at home", "Weight monitoring",
].map((label) => ({ label }));
