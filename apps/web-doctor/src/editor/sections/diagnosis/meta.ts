import { DURATION_UNIT_OPTIONS } from "../shared/fields";
import type { SectionDef } from "../types";

export const diagnosisDef: SectionDef = {
  key: "dx",
  title: "Diagnosis",
  titleBn: "রোগ নির্ণয়",
  shortcut: 5,
  termSection: "DX",
  groupSection: "DX",
  catalogue: "term",
  listEditor: "generic",
  fields: [
    {
      key: "status",
      label: "Status",
      kind: "select",
      options: [
        { value: "provisional", label: "Provisional" },
        { value: "confirmed", label: "Confirmed" },
      ],
    },
    { key: "since", label: "Since", kind: "duration", options: DURATION_UNIT_OPTIONS },
  ],
  searchByCode: true,
  defaultColumn: "left",
  hideable: true,
  visibleByDefault: true,
  legacyBlock: "diagnosis",
};
