import type { Suggestion } from "../shared/recentTerms";

/** Common findings with the usual values to pick from. */
export const OE_COMMON: Suggestion[] = [
  "Anaemia", "Jaundice", "Oedema", "Cyanosis", "Clubbing", "Lymphadenopathy", "Dehydration",
  "Chest clear", "Crepitations", "Wheeze", "Heart sounds normal", "Murmur",
  "Abdomen soft, non-tender", "Tenderness", "Hepatomegaly", "Splenomegaly", "Throat congested", "Tonsils enlarged",
].map((label) => ({ label }));

/** Value chips for a finding. */
export const OE_VALUES = ["Absent", "Present", "Mild", "Moderate", "Severe", "+", "++", "+++"];
