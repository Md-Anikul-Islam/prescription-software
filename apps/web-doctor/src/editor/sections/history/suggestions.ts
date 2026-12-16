import type { HxSubType } from "../types";
import type { Suggestion } from "../shared/recentTerms";

const s = (...labels: string[]): Suggestion[] => labels.map((label) => ({ label }));

/** Common entries per history sub-type. */
export const HX_COMMON: Partial<Record<HxSubType, Suggestion[]>> = {
  medical: s("Hypertension", "Type 2 diabetes", "Bronchial asthma", "COPD", "Ischaemic heart disease", "Hypothyroidism", "Chronic kidney disease", "Stroke", "Epilepsy", "Tuberculosis (treated)", "Peptic ulcer disease", "Dyslipidaemia"),
  surgical: s("Appendicectomy", "Caesarean section", "Cholecystectomy", "Hernia repair", "CABG", "PCI / stent", "Hysterectomy", "Cataract surgery"),
  family: s("Diabetes in parents", "Hypertension in parents", "Heart disease in family", "Asthma in family", "Cancer in family", "Stroke in family"),
  personal: s("Smoker", "Ex-smoker", "Betel nut chewer", "Alcohol", "Sedentary lifestyle", "Non-smoker"),
  drug: s("On antihypertensive", "On insulin", "On oral hypoglycaemic", "On aspirin", "On steroid", "No regular medicine"),
  investigation: s("Previous CBC", "Previous HbA1c", "Previous ECG", "Previous echo", "Previous USG"),
  other: s("Drug allergy: NSAIDs", "Drug allergy: Penicillin", "No known drug allergy", "Pregnant", "Lactating mother"),
};
