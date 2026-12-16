import { DURATION_UNIT_OPTIONS, FLAG_OPTIONS } from "../shared/fields";
import type { HxSubType, SectionDef, SubTypeDef } from "../types";

/** History sub-types and their fields (FEATURE_PLAN §5.3). */
export const HX_SUBTYPES: SubTypeDef<HxSubType>[] = [
  {
    key: "medical",
    label: "Medical",
    labelBn: "চিকিৎসা",
    fields: [
      { key: "since", label: "Since", kind: "duration", options: DURATION_UNIT_OPTIONS },
      {
        key: "status",
        label: "Status",
        kind: "select",
        options: [
          { value: "controlled", label: "Controlled" },
          { value: "uncontrolled", label: "Uncontrolled" },
          { value: "resolved", label: "Resolved" },
        ],
      },
    ],
  },
  {
    key: "investigation",
    label: "Investigation",
    labelBn: "পরীক্ষা",
    fields: [
      { key: "date", label: "Date", kind: "date" },
      { key: "result", label: "Result", kind: "text" },
      { key: "unit", label: "Unit", kind: "text" },
      { key: "flag", label: "Flag", kind: "flag", options: FLAG_OPTIONS },
    ],
  },
  {
    key: "drug",
    label: "Drug",
    labelBn: "ওষুধ",
    fields: [
      { key: "medicine", label: "Medicine", kind: "medicine" },
      { key: "dose", label: "Dose", kind: "text" },
      { key: "since", label: "Since", kind: "duration", options: DURATION_UNIT_OPTIONS },
      { key: "stillTaking", label: "Still taking", kind: "boolean" },
    ],
  },
  {
    key: "surgical",
    label: "Surgical",
    labelBn: "অস্ত্রোপচার",
    fields: [{ key: "when", label: "Year / date", kind: "text" }],
  },
  {
    key: "family",
    label: "Family",
    labelBn: "পারিবারিক",
    fields: [
      {
        key: "relation",
        label: "Relation",
        kind: "chips",
        allowFree: true,
        options: [
          { value: "father", label: "Father", labelBn: "বাবা" },
          { value: "mother", label: "Mother", labelBn: "মা" },
          { value: "sibling", label: "Sibling", labelBn: "ভাই/বোন" },
          { value: "grandparent", label: "Grandparent", labelBn: "দাদা/দাদি/নানা/নানি" },
          { value: "child", label: "Child", labelBn: "সন্তান" },
        ],
      },
    ],
  },
  {
    key: "personal",
    label: "Personal",
    labelBn: "ব্যক্তিগত",
    // Value chips come from the term's meta (e.g. smoker: current / ex / never).
    fields: [{ key: "value", label: "Value", kind: "chips", allowFree: true }],
  },
  { key: "other", label: "Other", labelBn: "অন্যান্য", fields: [] },
];

export const historyDef: SectionDef = {
  key: "hx",
  title: "History",
  titleBn: "ইতিহাস",
  shortcut: 2,
  termSection: "HX",
  groupSection: "HX",
  catalogue: "term",
  listEditor: "generic",
  fields: [],
  subTypes: HX_SUBTYPES,
  defaultColumn: "left",
  hideable: true,
  visibleByDefault: true,
  legacyBlock: "history",
};
