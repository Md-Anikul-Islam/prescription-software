import { FLAG_OPTIONS } from "../shared/fields";
import type { SectionDef } from "../types";

export const investigationDef: SectionDef = {
  key: "inv",
  title: "Investigation",
  titleBn: "তদন্ত",
  shortcut: 4,
  termSection: "INV",
  groupSection: "INV",
  catalogue: "term",
  listEditor: "generic",
  fields: [
    {
      key: "mode",
      label: "Type",
      kind: "select",
      options: [
        { value: "advised", label: "Advised" },
        { value: "report", label: "Report" },
      ],
    },
    { key: "date", label: "Date", kind: "date", whenMode: ["report"] },
    { key: "value", label: "Result", kind: "text", whenMode: ["report"] },
    { key: "unit", label: "Unit", kind: "text", whenMode: ["report"] },
    { key: "ref", label: "Reference range", kind: "range", whenMode: ["report"] },
    { key: "flag", label: "Flag", kind: "flag", options: FLAG_OPTIONS, whenMode: ["report"] },
  ],
  defaultColumn: "left",
  hideable: true,
  visibleByDefault: true,
  legacyBlock: "investigation",
};
