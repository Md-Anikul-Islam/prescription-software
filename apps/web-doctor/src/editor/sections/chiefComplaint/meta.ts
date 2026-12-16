import { DURATION_UNIT_OPTIONS } from "../shared/fields";
import type { SectionDef } from "../types";

export const chiefComplaintDef: SectionDef = {
  key: "cc",
  title: "Chief complaint",
  titleBn: "প্রধান অভিযোগ",
  shortcut: 1,
  termSection: "CC",
  groupSection: "CC",
  catalogue: "term",
  listEditor: "generic",
  fields: [
    { key: "duration", label: "Duration", kind: "duration", options: DURATION_UNIT_OPTIONS },
    {
      key: "side",
      label: "Side",
      kind: "select",
      whenTermMeta: "sided",
      options: [
        { value: "L", label: "Left", labelBn: "বাম" },
        { value: "R", label: "Right", labelBn: "ডান" },
        { value: "B", label: "Both", labelBn: "উভয়" },
      ],
    },
  ],
  defaultColumn: "left",
  hideable: true,
  visibleByDefault: true,
  legacyBlock: "chiefComplaint",
};
