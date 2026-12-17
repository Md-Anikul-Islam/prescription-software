import type { Suggestion } from "../shared/recentTerms";

/** Common tests ordered in a chamber. */
export const INV_COMMON: Suggestion[] = [
  "CBC", "ESR", "RBS", "FBS", "2HABF", "HbA1c", "S. creatinine", "Lipid profile", "SGPT", "S. TSH",
  "Urine R/M/E", "Chest X-ray P/A view", "ECG", "USG of whole abdomen", "S. electrolytes", "S. uric acid",
  "Stool R/M/E", "CRP", "Dengue NS1 Ag", "Widal test", "Echocardiography", "S. bilirubin", "HBsAg", "Urine C/S",
].map((label) => ({ label }));
