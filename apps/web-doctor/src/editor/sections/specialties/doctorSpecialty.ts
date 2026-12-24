/**
 * Which special editors a doctor gets, from the free-text specialty on their
 * profile ("E.N.T", "Dentist", "Orthopaedic surgeon", "Gynae & Obs").
 */
export type EditorSpecialty = "dental" | "ent" | "ortho" | "gyne";

const RULES: [EditorSpecialty, RegExp][] = [
  // Dental before ortho: "Orthodontist" is a dentist.
  ["dental", /dent(?:al|ist)|odont|maxillo/i],
  ["gyne", /gyn|obstet|\bobs\b/i],
  ["ortho", /orthop/i],
  // The bare letters only as a word: "dentist" and "enterology" also contain "ent".
  ["ent", /\be\.?\s?n\.?\s?t\b|otolaryng|otorhino|ear,?\s*nose/i],
];

export function editorSpecialty(specialty: string | null | undefined): EditorSpecialty | null {
  const s = String(specialty ?? "");
  return RULES.find(([, re]) => re.test(s))?.[0] ?? null;
}

/** Specialties that mark left / right on investigations and diagnoses. Complaints offer it to every doctor. */
export function marksSide(s: EditorSpecialty | null): boolean {
  return s === "ortho" || s === "ent";
}
