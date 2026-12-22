import type { RxContentV2, SpecialtySheet } from "../../../content.ts";
import type { FormBlock, FormField, SpecialtyForm } from "./types.ts";

export function formSheet(c: Pick<RxContentV2, "specialty">, form: SpecialtyForm): SpecialtySheet {
  return c.specialty?.[form.id] ?? {};
}

export function hasSheet(c: Pick<RxContentV2, "specialty">, form: SpecialtyForm): boolean {
  return Object.values(formSheet(c, form)).some((v) => v?.trim());
}

/** A field counts only while it is shown, so a value left behind a changed choice never prints. */
export function isShown(f: FormField, sheet: SpecialtySheet): boolean {
  return !f.when || sheet[f.when.field] === f.when.is;
}

function defaultText(b: FormBlock, sheet: SpecialtySheet): string {
  return b.fields
    .filter((f) => sheet[f.id]?.trim() && isShown(f, sheet))
    .map((f) => [f.label, sheet[f.id].trim(), f.unit].filter(Boolean).join(" "))
    .join(", ");
}

export type FormLine = { index: number; title: string; text: string };

/** One line per filled block. */
export function formLines(c: Pick<RxContentV2, "specialty">, form: SpecialtyForm, today: string): FormLine[] {
  const sheet = formSheet(c, form);
  return form.blocks
    .map((b, i) => ({ index: form.lineBase - i, title: b.title, text: b.text ? b.text(sheet, today) : defaultText(b, sheet) }))
    .filter((l) => l.text);
}

/** The block a pad line stands for. */
export function blockAt(form: SpecialtyForm, index: number | undefined): FormBlock | undefined {
  return index == null ? undefined : form.blocks[form.lineBase - index];
}
