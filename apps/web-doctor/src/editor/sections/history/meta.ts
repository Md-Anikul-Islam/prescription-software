import { DURATION_UNIT_OPTIONS, FLAG_OPTIONS } from "../shared/fields.ts";
import type { HxSubType, SectionDef, SubTypeDef } from "../types";

/**
 * History sub-types and their fields (FEATURE_PLAN §5.3), in the order history
 * is taken: past medical, surgical, drug, allergy, family, personal (social),
 * then previous reports and anything else. DigitalRx keeps the same parts
 * (M/H, S/H, D/H, A/H, F/H, P/H, I/H); the gynae form adds menstrual and
 * obstetric history.
 */
export const HX_SUBTYPES: SubTypeDef<HxSubType>[] = [
  {
    // Past medical history: illnesses the patient has had or has (DM, HTN…).
    key: "medical",
    label: "Medical",
    labelBn: "চিকিৎসা",
    fields: [
      {
        key: "status",
        label: "Status",
        kind: "select",
        options: [
          { value: "absent", label: "Absent" },
          { value: "controlled", label: "Controlled" },
          { value: "uncontrolled", label: "Uncontrolled" },
          { value: "resolved", label: "Resolved" },
        ],
      },
      { key: "since", label: "Since", kind: "duration", options: DURATION_UNIT_OPTIONS },
    ],
  },
  {
    key: "surgical",
    label: "Surgical",
    labelBn: "অস্ত্রোপচার",
    fields: [
      { key: "when", label: "Year / date", kind: "text" },
      { key: "where", label: "Hospital", kind: "text" },
    ],
  },
  {
    key: "drug",
    label: "Drug",
    labelBn: "ওষুধ",
    fields: [
      // The medicine itself is the item (picked from the medicine catalogue).
      {
        key: "dose",
        label: "Schedule",
        kind: "chips",
        allowFree: true,
        options: ["1+0+0", "0+1+0", "0+0+1", "1+0+1", "1+1+1", "1+1+1+1", "½+0+½"].map((v) => ({ value: v, label: v })),
      },
      { key: "since", label: "Since", kind: "duration", options: DURATION_UNIT_OPTIONS },
      { key: "stillTaking", label: "Still taking", kind: "boolean" },
    ],
  },
  {
    // Allergen and what it did to the patient.
    key: "allergy",
    label: "Allergy",
    labelBn: "অ্যালার্জি",
    fields: [
      {
        key: "reaction",
        label: "Reaction",
        kind: "chips",
        allowFree: true,
        options: [
          { value: "rash", label: "Rash" },
          { value: "itching", label: "Itching" },
          { value: "swelling", label: "Swelling" },
          { value: "breathlessness", label: "Breathlessness" },
          { value: "anaphylaxis", label: "Anaphylaxis" },
        ],
      },
    ],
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
    // Personal / social history: smoking, tobacco, alcohol, occupation.
    key: "personal",
    label: "Personal",
    labelBn: "ব্যক্তিগত",
    fields: [
      // Value chips come from the term's meta (e.g. smoker: current / ex / never).
      { key: "value", label: "Value", kind: "chips", allowFree: true },
      { key: "amount", label: "How much", kind: "text" },
      { key: "since", label: "Since", kind: "duration", options: DURATION_UNIT_OPTIONS },
    ],
  },
  {
    // Reports the patient brought from before.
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
  // Blood transfusion, vaccination, pregnancy and the like.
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
