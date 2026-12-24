import type { Suggestion } from "../shared/recentTerms";

/** Common chamber complaints. The doctor's own words are remembered as recents. */
export const CC_COMMON: Suggestion[] = [
  "Fever", "Cough", "Headache", "Abdominal pain", "Chest pain", "Shortness of breath",
  "Vomiting", "Loose motion", "Burning micturition", "Weakness", "Dizziness", "Joint pain",
  "Back pain", "Sore throat", "Runny nose", "Body ache", "Palpitation", "Loss of appetite",
  "Itching", "Skin rash", "Constipation", "Heartburn", "Sleeplessness", "Leg swelling",
  "Weight loss", "Excessive thirst", "Frequent urination", "Blurred vision", "Ear pain", "Neck pain",
].map((label) => ({ label }));

/** Usual durations: value + unit. */
export const CC_DURATIONS = ["1d", "2d", "3d", "5d", "7d", "2w", "1m", "3m", "6m", "1y"] as const;
