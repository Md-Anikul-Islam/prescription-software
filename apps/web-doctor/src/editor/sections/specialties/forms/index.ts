import type { RxContentV2 } from "../../../content.ts";
import type { EditorSpecialty } from "../doctorSpecialty.ts";
import { entExam } from "../ent/exam.ts";
import { gyneExam } from "../gynecology/exam.ts";
import { gyneHistory } from "../gynecology/history.ts";
import { blockAt, formLines, hasSheet, type FormLine } from "./lines.ts";
import type { SpecialtyForm } from "./types.ts";

export * from "./lines.ts";
export type * from "./types.ts";

/** Every specialty form. A new specialty adds its form here and its id to `EditorSpecialty`. */
export const SPECIALTY_FORMS: readonly SpecialtyForm[] = [entExam, gyneExam, gyneHistory];

/** Examination forms: findings of one visit, so they are not repeated with "last visit". */
export const EXAM_FORM_IDS: readonly string[] = SPECIALTY_FORMS.filter((f) => f.section === "oe").map((f) => f.id);

/**
 * The form a section shows: the doctor's own, or one that already has data
 * (a prescription started by a colleague), so its lines can still be opened.
 */
export function formFor(section: "oe" | "hx", specialty: EditorSpecialty | null, c: Pick<RxContentV2, "specialty">): SpecialtyForm | undefined {
  const forms = SPECIALTY_FORMS.filter((f) => f.section === section);
  return forms.find((f) => f.specialty === specialty) ?? forms.find((f) => hasSheet(c, f));
}

/** The form a pad line belongs to, by its index. */
export function formAtLine(section: string, index: number | undefined): SpecialtyForm | undefined {
  return SPECIALTY_FORMS.find((f) => f.section === section && blockAt(f, index));
}

/** Pad lines of every filled form in a section. */
export function sectionFormLines(section: "oe" | "hx", c: Pick<RxContentV2, "specialty">, today: string): FormLine[] {
  return SPECIALTY_FORMS.filter((f) => f.section === section).flatMap((f) => formLines(c, f, today));
}

/** How many forms in a section have data; each counts as one item, like the vitals. */
export function countForms(section: "oe" | "hx", c: Pick<RxContentV2, "specialty">): number {
  return SPECIALTY_FORMS.filter((f) => f.section === section && hasSheet(c, f)).length;
}
