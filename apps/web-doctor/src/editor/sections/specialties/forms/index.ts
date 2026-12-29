import type { RxContentV2 } from "../../../content.ts";
import { breastExam, breastHistory } from "../breast/forms.ts";
import { dietGoals } from "../../dietChart/goals.ts";
import { cardiacExam, cardiacHistory } from "../cardiology/forms.ts";
import { dentalChart } from "../dentistry/chart.ts";
import { diabeticFootExam, diabetesHistory } from "../diabetology/forms.ts";
import type { DiagramId } from "../diagrams.ts";
import type { EditorSpecialty } from "../doctorSpecialty.ts";
import { endocrineExam, endocrineHistory } from "../endocrinology/forms.ts";
import { entDiagrams, entExam } from "../ent/exam.ts";
import { eyeExam, eyeHistory } from "../eye/forms.ts";
import { eyeGlassForm } from "../eye/glass.ts";
import { gyneExam } from "../gynecology/exam.ts";
import { gyneHistory } from "../gynecology/history.ts";
import { oncologyExam, oncologyHistory } from "../oncology/forms.ts";
import { oncologyStaging } from "../oncology/staging.ts";
import { oncologyTreatment } from "../oncology/treatment.ts";
import { childExam, childHistory } from "../paediatrics/forms.ts";
import { examPictures, pictureFigures, type Figure } from "../pictures/pictures.ts";
import { rheumatologyExam } from "../rheumatology/forms.ts";
import { surgeryExam } from "../surgery/forms.ts";
import { vascularExam } from "../vascular/forms.ts";
import { blockAt, formLines, formSheet, hasSheet, type FormLine } from "./lines.ts";
import type { FormPatient, FormSection, SpecialtyForm } from "./types.ts";
import { getOrgPublicCached } from "../../../../lib/orgControls";

export * from "./lines.ts";
export type * from "./types.ts";

/**
 * Every specialty form. A new specialty adds its form here, its id to
 * `EditorSpecialty`, and the form id to `PATIENT_FORMS` in the API
 * (`doctor-groups/group-input.ts`).
 */
export const SPECIALTY_FORMS: readonly SpecialtyForm[] = [
  entExam,
  gyneExam,
  gyneHistory,
  breastExam,
  breastHistory,
  eyeExam,
  eyeHistory,
  oncologyExam,
  oncologyHistory,
  oncologyTreatment,
  oncologyStaging,
  cardiacExam,
  cardiacHistory,
  diabeticFootExam,
  diabetesHistory,
  endocrineExam,
  endocrineHistory,
  childExam,
  childHistory,
  rheumatologyExam,
  vascularExam,
  surgeryExam,
  dentalChart,
  examPictures,
  eyeGlassForm,
  dietGoals,
];

/** Examination forms: findings of one visit, so they are not repeated with "last visit". */
export const EXAM_FORM_IDS: readonly string[] = SPECIALTY_FORMS.filter((f) => f.section === "oe").map((f) => f.id);

/**
 * Takes out what belongs to one visit: the examinations, and in the other
 * forms the fields marked `visit` (cycle number, therapy dates). Changes `c`.
 */
export function dropVisitFields(c: Pick<RxContentV2, "specialty">): void {
  if (!c.specialty) return;
  for (const form of SPECIALTY_FORMS) {
    const sheet = c.specialty[form.id];
    if (!sheet) continue;
    for (const f of form.blocks.flatMap((b) => b.fields)) if (f.visit) delete sheet[f.id];
    if (form.section === "oe" || !Object.keys(sheet).length) delete c.specialty[form.id];
  }
}

/**
 * The forms a section shows: the doctor's own, then any that already have data
 * (a prescription started by a colleague), so their lines can still be opened,
 * then those for every doctor.
 */
export function formsFor(section: FormSection, specialty: EditorSpecialty | null, c: Pick<RxContentV2, "specialty">): SpecialtyForm[] {
  const features = getOrgPublicCached().features;
  const forms = SPECIALTY_FORMS.filter((f) => {
    if (f.id === "dental-chart" && features.dentalChart === false) return false;
    if (f.id === "eye-glass" && features.eyeGlass === false) return false;
    if (f.id === "diet-goals" && features.dietChart === false) return false;
    return f.section === section;
  });
  const own = forms.filter((f) => specialty && f.specialties.includes(specialty));
  return [...own, ...forms.filter((f) => !own.includes(f) && !f.everyone && hasSheet(c, f)), ...forms.filter((f) => f.everyone)];
}

/** The forms shown as tabs of a section. */
export function tabForms(section: string, specialty: EditorSpecialty | null, c: Pick<RxContentV2, "specialty">): SpecialtyForm[] {
  return section === "hx" || section === "oe" || section === "plan" || section === "dx" || section === "diet" ? formsFor(section, specialty, c) : [];
}

/** The form a pad line belongs to, by its index. */
export function formAtLine(section: string, index: number | undefined): SpecialtyForm | undefined {
  return SPECIALTY_FORMS.find((f) => f.section === section && blockAt(f, index));
}

/** Pad lines of every filled form in a section. */
export function sectionFormLines(section: FormSection, c: Pick<RxContentV2, "specialty">, today: string): FormLine[] {
  return SPECIALTY_FORMS.filter((f) => f.section === section).flatMap((f) => formLines(c, f, today));
}

/** How many forms in a section have data; each counts as one item, like the vitals. */
export function countForms(section: FormSection, c: Pick<RxContentV2, "specialty">): number {
  return SPECIALTY_FORMS.filter((f) => f.section === section && hasSheet(c, f)).length;
}

/** Drawings ticked on the forms' `diagram` fields, in form order. ENT chooses its own in `entDiagrams`, the Pictures tab in `pictureFigures`. */
export function formDiagrams(c: Pick<RxContentV2, "specialty">): DiagramId[] {
  return SPECIALTY_FORMS.filter((f) => f !== examPictures).flatMap((form) => {
    const sheet = formSheet(c, form);
    return form.blocks.flatMap((b) => b.fields).flatMap((f) => (f.diagram && sheet[f.id] ? [f.diagram] : []));
  });
}

/** A picture with the form it comes from and, when one block of that form draws it, the block's pad line. */
export type PlacedFigure = Figure & { formId: string; index?: number };

/** The pictures of a prescription, on the pad and in print: the Pictures tab, then those of the specialty forms, each picture once. */
export function figures(c: Pick<RxContentV2, "specialty">): PlacedFigure[] {
  const placed = (id: DiagramId): Omit<PlacedFigure, "id"> => {
    for (const form of SPECIALTY_FORMS) {
      if (form === examPictures) continue;
      const sheet = formSheet(c, form);
      const i = form.blocks.findIndex((b) => b.fields.some((f) => f.diagram === id && sheet[f.id]));
      if (i >= 0) return { formId: form.id, index: form.lineBase - i };
    }
    return { formId: entExam.id };
  };
  const own = pictureFigures(c).map((f) => ({ ...f, formId: examPictures.id, index: examPictures.lineBase - examPictures.blocks.findIndex((b) => b.id === f.id) }));
  const more = new Set([...entDiagrams(c.specialty?.[entExam.id]), ...formDiagrams(c)]);
  return [...own, ...[...more].filter((id) => !own.some((f) => f.id === id)).map((id) => ({ id, ...placed(id) }))];
}

/**
 * Added results that no longer match the sheet or the patient (weight, age),
 * with the new value. "" takes a result off: a dose must not stay when what it
 * was worked out from is gone.
 */
export function staleResults(c: Pick<RxContentV2, "specialty">, p: FormPatient): { formId: string; field: string; value: string }[] {
  return SPECIALTY_FORMS.flatMap((form) => {
    const sheet = formSheet(c, form);
    return form.blocks.flatMap(({ calc, drugs }) => {
      const results = calc ? [{ field: calc.field, run: () => calc.run(sheet, p).value }] : [];
      if (drugs?.work) for (let n = 1; n <= drugs.max; n++) results.push({ field: `${drugs.prefix}${n}mg`, run: () => drugs.work!(sheet, n, p)?.value ?? "" });
      return results.flatMap(({ field, run }) => {
        if (!sheet[field]) return [];
        const value = run();
        return value === sheet[field] ? [] : [{ formId: form.id, field, value }];
      });
    });
  });
}
