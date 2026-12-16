import type { FieldDef, SectionDef } from "../types";

/** Default day chips; the admin sets the list (M-06), the doctor can trim it. */
export const FU_DAY_CHIPS = [7, 14, 30, 90];

const FU_FIELDS: FieldDef[] = [
  { key: "texts", label: "Pre-text", kind: "chips", allowFree: true },
  { key: "days", label: "After", kind: "number", unit: "days" },
  { key: "date", label: "Date", kind: "date" },
];

export const followUpDef: SectionDef = {
  key: "fu",
  title: "Follow-up",
  titleBn: "ফলো-আপ",
  shortcut: 9,
  termSection: "FU",
  groupSection: "FU",
  catalogue: "term",
  listEditor: "followup",
  fields: FU_FIELDS,
  bilingual: true,
  defaultColumn: "right",
  hideable: true,
  visibleByDefault: true,
  legacyBlock: "followUp",
};
