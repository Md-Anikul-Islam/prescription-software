import type { HxSubType } from "../types";
import type { Suggestion } from "../shared/recentTerms";

const s = (...labels: string[]): Suggestion[] => labels.map((label) => ({ label }));

/** Common entries per history sub-type. */
export const HX_COMMON: Partial<Record<HxSubType, Suggestion[]>> = {
  medical: s("DM", "HTN", "Bronchial asthma", "COPD", "IHD/CAD", "Hypothyroidism", "Hyperthyroidism", "CKD", "Stroke", "Epilepsy", "Tuberculosis (treated)", "PUD", "Dyslipidaemia", "Chronic liver disease"),
  surgical: s("Caesarean section", "Appendicectomy", "Cholecystectomy", "Hernia repair", "Hysterectomy", "D&C", "Laparoscopy", "Myomectomy", "CABG", "PCI / stent", "Cataract surgery"),
  drug: s("No regular medicine"),
  allergy: s("No known drug allergy", "Penicillin", "Sulfa drugs", "NSAIDs", "Aspirin", "Cephalosporin", "Metronidazole", "Seafood", "Egg", "Dust", "Pollen"),
  family: s("Diabetes", "Hypertension", "Heart disease", "Asthma", "Stroke", "Breast cancer", "Ovarian cancer", "Thalassaemia", "Twins"),
  personal: s("Non-smoker", "Smoker", "Ex-smoker", "Tobacco (jarda / gul)", "Betel nut chewer", "Alcohol", "Sedentary lifestyle", "Occupation"),
  investigation: s("CBC", "HbA1c", "FBS", "TSH", "USG of whole abdomen", "USG of pregnancy profile", "ECG", "Echo"),
  other: s("Blood transfusion", "EPI vaccination complete", "TT vaccination", "COVID-19 vaccination", "Hepatitis B vaccination", "Pregnant", "Lactating mother"),
};
