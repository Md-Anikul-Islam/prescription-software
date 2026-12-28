/**
 * Which special editors a doctor gets, from the free-text specialty on their
 * profile ("E.N.T", "Dentist", "Orthopaedic surgeon", "Gynae & Obs").
 */
export type EditorSpecialty =
  | "dental"
  | "ent"
  | "ortho"
  | "gyne"
  | "breast"
  | "eye"
  | "oncology"
  | "cardio"
  | "endocrine"
  | "diabetes"
  | "paeds"
  | "rheum"
  | "vascular"
  | "surgery"
  | "physical"
  | "nutrition";

/** First match wins, so the narrower specialty comes first ("Paediatric surgery" is paediatrics). */
const RULES: [EditorSpecialty, RegExp][] = [
  ["nutrition", /nutrition|diet(?:et|ic|it|ary)/i],
  // Dental before ortho: "Orthodontist" is a dentist.
  ["dental", /dent(?:al|ist)|odont|maxillo/i],
  ["gyne", /gyn|obstet|\bobs\b/i],
  ["ortho", /orthop/i],
  // Before rheumatology: "Physical medicine and rheumatology".
  ["physical", /physical\s*(?:medicine|therap)|physio\s*therap|physiatr|rehabilit/i],
  // The bare letters only as a word: "dentist" and "enterology" also contain "ent".
  ["ent", /\be\.?\s?n\.?\s?t\b|otolaryng|otorhino|ear,?\s*nose/i],
  ["breast", /breast|mammo/i],
  ["eye", /ophthal|\beyes?\b|optometr|retina/i],
  ["oncology", /oncolog|cancer|radiotherap/i],
  ["paeds", /pa?ediatri|neonat|child\s+(?:health|specialist|disease)/i],
  // Before vascular: "Cardiovascular".
  ["cardio", /cardi/i],
  // Before diabetes: endocrine doctors get the diabetes forms too.
  ["endocrine", /endocrin|hormone/i],
  ["diabetes", /diabet/i],
  ["rheum", /rheumat/i],
  ["vascular", /vascular/i],
  // Other surgeons (neuro, plastic, urology…) have no form of their own yet.
  ["surgery", /^(?!.*(?:neuro|plastic|cosmetic|thorac|urolog|spin|hand|burn|transplant)).*surg/i],
];

export function editorSpecialty(specialty: string | null | undefined): EditorSpecialty | null {
  const s = String(specialty ?? "");
  return RULES.find(([, re]) => re.test(s))?.[0] ?? null;
}

/** Specialties that mark left / right on complaints, investigations and diagnoses. */
export function marksSide(s: EditorSpecialty | null): boolean {
  return s === "ortho" || s === "ent";
}
