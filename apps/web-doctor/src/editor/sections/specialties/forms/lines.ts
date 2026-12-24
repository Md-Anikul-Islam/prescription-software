import type { RxContentV2, SpecialtySheet } from "../../../content.ts";
import { fieldsText } from "./text.ts";
import type { FormBlock, SpecialtyForm } from "./types.ts";

export { isShown } from "./text.ts";

export function formSheet(c: Pick<RxContentV2, "specialty">, form: SpecialtyForm): SpecialtySheet {
  return c.specialty?.[form.id] ?? {};
}

export function hasSheet(c: Pick<RxContentV2, "specialty">, form: SpecialtyForm): boolean {
  return Object.values(formSheet(c, form)).some((v) => v?.trim());
}

/** A block's pad line, "" while it is empty. */
export function blockText(b: FormBlock, sheet: SpecialtySheet, today: string): string {
  return b.text ? b.text(sheet, today) : fieldsText(b.fields, sheet);
}

export type FormLine = { index: number; title: string; text: string };

/** One line per filled block. */
export function formLines(c: Pick<RxContentV2, "specialty">, form: SpecialtyForm, today: string): FormLine[] {
  const sheet = formSheet(c, form);
  return form.blocks
    .map((b, i) => ({ index: form.lineBase - i, title: b.title, text: blockText(b, sheet, today) }))
    .filter((l) => l.text);
}

/** The block a pad line stands for. */
export function blockAt(form: SpecialtyForm, index: number | undefined): FormBlock | undefined {
  return index == null ? undefined : form.blocks[form.lineBase - index];
}
