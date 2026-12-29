/**
 * Specialty forms: structured examination and history sheets that sit inside
 * History, On examination, Treatment plan, Diagnosis and Diet chart, each in
 * a tab of its own, as in DigitalRx. Values are strings in `RxContentV2.specialty[form.id][field.id]`.
 */
import type { SpecialtySheet } from "../../../content.ts";
import type { DiagramId } from "../diagrams.ts";
import type { EditorSpecialty } from "../doctorSpecialty.ts";

export type FormField = {
  id: string;
  label: string;
  /**
   * chips: pick one, or type another when `free`. multi: pick several, kept
   * "|"-joined. pick: a dropdown that also takes typed text. diagram: a line
   * drawing to print. result: filled by the block's `calc` or `drugs`, not typed.
   */
  kind: "chips" | "multi" | "pick" | "text" | "number" | "date" | "diagram" | "result";
  options?: readonly string[];
  /** Choices that depend on another field (T stages of the chosen cancer). */
  optionsFor?: (sheet: SpecialtySheet) => readonly string[];
  free?: boolean;
  unit?: string;
  placeholder?: string;
  /** Shown only when another field has this value. */
  when?: { field: string; is: string };
  /** The value prints without the label ("left", not "side left"). */
  bare?: boolean;
  /** A picked option prints in lower case ("Present" → "present"). */
  lower?: boolean;
  /** Right or left column of a two-sided block (see `sided` in text.ts). */
  side?: "R" | "L";
  /** Which repeat this field belongs to, from 1 (lump 1, lump 2…), and its name in that repeat. */
  nth?: number;
  part?: string;
  /** Fields next to each other with the same row name share one row. */
  row?: string;
  /** In a shared row the name stays in front of the box, when the value alone would not say what it is ("1"). */
  named?: boolean;
  /** True for one visit only (cycle number, dates): "Repeat last visit" leaves it out. */
  visit?: boolean;
  diagram?: DiagramId;
};

/** What a calculator may use besides the sheet: the patient, with this visit's weight and height. */
export type FormPatient = { ageYears: number | null; sex: "male" | "female" | ""; weightKg: number | null; heightCm: number | null };

/** A result worked out from the sheet and the patient, added when the doctor asks for it. */
export type FormCalc = {
  /** The `result` field that keeps it. */
  field: string;
  label: string;
  /** The value, or what is still missing. */
  run: (sheet: SpecialtySheet, p: FormPatient) => { value: string; needs: string[] };
};

/** A medicine's dose worked out for this patient: the value, how, what is missing, and a caution. */
export type DrugWork = { value: string; sum: string; needs: string[]; warn: string };

/** One heading in the form and one line on the pad and in print. */
export type FormBlock = {
  id: string;
  title: string;
  fields: FormField[];
  /** Line text when it is more than "label value, label value". */
  text?: (sheet: SpecialtySheet, today: string) => string;
  /** Computed help under the fields, e.g. the EDD. */
  hint?: (sheet: SpecialtySheet, today: string) => string;
  /** Lines under the block's own line, one per medicine. */
  items?: (sheet: SpecialtySheet) => string[];
  /** Medicines picked from the catalogue: fields "<prefix>1name", "<prefix>1dose"… up to `max`. */
  drugs?: {
    prefix: string;
    max: number;
    dose: string;
    when: string;
    /** What the doses are worked out from: "BSA 1.62 m² (158 cm, 60 kg)". */
    basis?: (p: FormPatient) => string;
    /** Works out medicine `n`'s dose, kept in "<prefix>1mg" once the doctor uses it. Null: nothing to work out. */
    work?: (sheet: SpecialtySheet, n: number, p: FormPatient) => DrugWork | null;
  };
  /** The heading is offered, and prints, only while this holds (prostate cancer). */
  shown?: (sheet: SpecialtySheet) => boolean;
  /** Column headings of a right / left table. */
  sides?: readonly [string, string];
  /** Fields come in repeats: "Lump 1", "Lump 2"… */
  repeat?: { noun: string; max: number };
  calc?: FormCalc;
};

/** Sections with specialty forms, each in its own tab. The glasses form is the whole of its section. */
export type FormSection = "oe" | "hx" | "plan" | "dx" | "glass" | "diet";

export type SpecialtyForm = {
  id: string;
  title: string;
  /** Section the form belongs to. */
  section: FormSection;
  /** Doctors it is offered to. */
  specialties: readonly EditorSpecialty[];
  /** Offered to every doctor, after the forms of their own specialty. */
  everyone?: boolean;
  /** Pad line index of the first block; the next ones count down from it. */
  lineBase: number;
  /** Headings open one at a time, the others show their line. */
  collapsed?: boolean;
  blocks: FormBlock[];
};
