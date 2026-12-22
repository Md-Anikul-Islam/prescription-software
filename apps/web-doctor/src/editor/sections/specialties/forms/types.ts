/**
 * Specialty forms: structured examination and history sheets that sit inside
 * On examination (their own tab) and History (their own chip), as in
 * DigitalRx. Values are strings in `RxContentV2.specialty[form.id][field.id]`.
 */
import type { SpecialtySheet } from "../../../content.ts";
import type { EditorSpecialty } from "../doctorSpecialty.ts";

export type FormField = {
  id: string;
  label: string;
  /** chips: pick one, or type another when `free`. */
  kind: "chips" | "text" | "number" | "date";
  options?: string[];
  free?: boolean;
  unit?: string;
  placeholder?: string;
  /** Shown only when another field has this value. */
  when?: { field: string; is: string };
};

/** One heading in the form and one line on the pad and in print. */
export type FormBlock = {
  id: string;
  title: string;
  fields: FormField[];
  /** Line text when it is more than "label value, label value". */
  text?: (sheet: SpecialtySheet, today: string) => string;
  /** Computed help under the fields, e.g. the EDD. */
  hint?: (sheet: SpecialtySheet, today: string) => string;
};

export type SpecialtyForm = {
  id: string;
  title: string;
  /** Section the form belongs to. */
  section: "oe" | "hx";
  specialty: EditorSpecialty;
  /** Pad line index of the first block; the next ones count down from it. */
  lineBase: number;
  blocks: FormBlock[];
};
