import type { FieldDef, Option, SectionDef } from "../types";

/** Every item in a List-tab section carries a note; listed once here, not per section. */
export const NOTE_FIELD: FieldDef = { key: "note", label: "Note", labelBn: "নোট", kind: "text" };

export const DURATION_UNIT_OPTIONS: Option[] = [
  { value: "d", label: "days", labelBn: "দিন" },
  { value: "w", label: "weeks", labelBn: "সপ্তাহ" },
  { value: "m", label: "months", labelBn: "মাস" },
  { value: "y", label: "years", labelBn: "বছর" },
];

export const FLAG_OPTIONS: Option[] = [
  { value: "H", label: "High" },
  { value: "L", label: "Low" },
  { value: "N", label: "Normal" },
];

/** Fields for an item of a section, including sub-type fields and the note. */
export function fieldsOf(def: Pick<SectionDef, "fields" | "subTypes">, subType?: string): FieldDef[] {
  const sub = subType ? def.subTypes?.find((t) => t.key === subType) : undefined;
  return [...def.fields, ...(sub?.fields ?? []), NOTE_FIELD];
}
