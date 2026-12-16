import type { Suggestion } from "../shared/recentTerms";

/** Common chamber complaints. The doctor's own words are remembered as recents. */
export const CC_COMMON: Suggestion[] = [
  "Fever", "Cough", "Headache", "Abdominal pain", "Chest pain", "Shortness of breath",
  "Vomiting", "Loose motion", "Burning micturition", "Weakness", "Dizziness", "Joint pain",
  "Back pain", "Sore throat", "Runny nose", "Body ache", "Palpitation", "Loss of appetite",
  "Itching", "Skin rash", "Constipation", "Heartburn", "Sleeplessness", "Leg swelling",
  "Weight loss", "Excessive thirst", "Frequent urination", "Blurred vision", "Ear pain", "Neck pain",
].map((label) => ({ label }));

/** Duration chips: value + unit. */
export const CC_DURATIONS = [
  { value: 1, unit: "d", label: "1 day" },
  { value: 2, unit: "d", label: "2 days" },
  { value: 3, unit: "d", label: "3 days" },
  { value: 5, unit: "d", label: "5 days" },
  { value: 7, unit: "d", label: "7 days" },
  { value: 2, unit: "w", label: "2 weeks" },
  { value: 1, unit: "m", label: "1 month" },
  { value: 3, unit: "m", label: "3 months" },
  { value: 6, unit: "m", label: "6 months" },
  { value: 1, unit: "y", label: "1 year" },
] as const;
