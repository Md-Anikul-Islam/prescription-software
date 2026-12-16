/**
 * Prescription editor — section registry (task F-01).
 *
 * Single source of truth for the nine pad sections: key, titles, shortcut,
 * catalogue, sub-types and the fields each item carries. The pad, the editor
 * panel, search, print and the API's `ClinicalTerm.section` values all read
 * from here.
 *
 * Spec: docs/prescription-editor/FEATURE_PLAN.md §3–§5, §11.2.
 */

import type { PadBlockId } from "../lib/padLayout";

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

/** Client section keys, in default pad order (Alt+1…9). */
export type SectionKey = "cc" | "hx" | "oe" | "inv" | "dx" | "rx" | "plan" | "adv" | "fu";

/** Optional sections that exist but are hidden and unplanned (FEATURE_PLAN §4, §13 #1). */
export type OptionalSectionKey = "ref";

/** Server `TermSection` enum (FEATURE_PLAN §11.1). Rx is served by `Medicine`, not `ClinicalTerm`. */
export type TermSection = "CC" | "HX" | "OE" | "INV" | "DX" | "PLAN" | "ADV" | "FU";

export type HxSubType =
  | "medical"
  | "investigation"
  | "drug"
  | "surgical"
  | "family"
  | "personal"
  | "other";

export type OeSubType = "finding" | "vital";

export type VitalKey =
  | "height"
  | "weight"
  | "bmi"
  | "bp"
  | "pulse"
  | "temp"
  | "spo2"
  | "rr"
  | "rbs";

// ---------------------------------------------------------------------------
// Field definitions
// ---------------------------------------------------------------------------

export type DurationUnit = "d" | "w" | "m" | "y";

export type FieldKind =
  | "text"
  | "number"
  /** number + days/weeks/months/years */
  | "duration"
  /** one of `options` */
  | "select"
  /** one of `options`, shown as chips; free value allowed when `allowFree` */
  | "chips"
  | "date"
  | "boolean"
  /** searches the medicine catalogue (History → Drug) */
  | "medicine"
  /** H / L / N, usually computed from value + range */
  | "flag"
  /** [low, high] reference range */
  | "range";

export type Option = { value: string; label: string; labelBn?: string };

export type FieldDef = {
  key: string;
  label: string;
  labelBn?: string;
  kind: FieldKind;
  options?: Option[];
  allowFree?: boolean;
  /** Unit shown next to the input (number fields). */
  unit?: string;
  /** Field is shown only when the term's meta enables it, e.g. `sided`. */
  whenTermMeta?: string;
  /** Field is shown only for these item modes (Investigation advised/report). */
  whenMode?: InvMode[];
};

export type InvMode = "advised" | "report";

/** Every item in a List-tab section carries a note; listed once here, not per section. */
export const NOTE_FIELD: FieldDef = { key: "note", label: "Note", labelBn: "নোট", kind: "text" };

const DURATION_UNITS: Option[] = [
  { value: "d", label: "days", labelBn: "দিন" },
  { value: "w", label: "weeks", labelBn: "সপ্তাহ" },
  { value: "m", label: "months", labelBn: "মাস" },
  { value: "y", label: "years", labelBn: "বছর" },
];

export const DURATION_UNIT_OPTIONS = DURATION_UNITS;

const FLAG_OPTIONS: Option[] = [
  { value: "H", label: "High" },
  { value: "L", label: "Low" },
  { value: "N", label: "Normal" },
];

// ---------------------------------------------------------------------------
// Section definition
// ---------------------------------------------------------------------------

export type Catalogue =
  /** `ClinicalTerm` rows for `termSection` */
  | "term"
  /** `Medicine` + `GenericDoseRule` */
  | "medicine";

/**
 * Which editor the List tab uses.
 * - `generic`: the shared §3.3 contract (search, add, fields, note).
 * - `oe`: vitals grid + findings with value chips (§5.4).
 * - `rx`: medicine search + line editor (§5.6).
 * - `followup`: pre-text multi-select + day chips + date (§5.9).
 */
export type ListEditor = "generic" | "oe" | "rx" | "followup";

export type PadColumn = "left" | "right";

export type SubTypeDef<T extends string> = {
  key: T;
  label: string;
  labelBn?: string;
  /** Fields for items of this sub-type (note excluded; see NOTE_FIELD). */
  fields: FieldDef[];
};

export type SectionDef = {
  key: SectionKey;
  title: string;
  titleBn: string;
  /** Alt+N shortcut digit. */
  shortcut: number;
  /** Server section for terms and groups; null for Rx (groups use "RX"). */
  termSection: TermSection | null;
  /** `PresetGroup.section` value. */
  groupSection: TermSection | "RX";
  catalogue: Catalogue;
  listEditor: ListEditor;
  /** Fields per item for sections without sub-types (note excluded). */
  fields: FieldDef[];
  /** Sub-types, shown as a chip filter and stored per item. */
  subTypes?: SubTypeDef<string>[];
  /** Search also matches the term code (ICD-10 for Dx). */
  searchByCode?: boolean;
  /** Terms carry an English + Bangla pair; search matches BN/EN/Banglish. */
  bilingual?: boolean;
  /** Voice-to-text mic in the search box and notes. */
  dictation?: boolean;
  defaultColumn: PadColumn;
  /** Rx cannot be hidden in Layout. */
  hideable: boolean;
  /** Default visibility on a new pad. */
  visibleByDefault: boolean;
  /** Matching block in the current `PadLayoutV1`, for print until P-01/P-03 land. */
  legacyBlock: PadBlockId | null;
};

// ---------------------------------------------------------------------------
// History sub-types (§5.3)
// ---------------------------------------------------------------------------

export const HX_SUBTYPES: SubTypeDef<HxSubType>[] = [
  {
    key: "medical",
    label: "Medical",
    labelBn: "চিকিৎসা",
    fields: [
      { key: "since", label: "Since", kind: "duration", options: DURATION_UNITS },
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
      { key: "since", label: "Since", kind: "duration", options: DURATION_UNITS },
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

// ---------------------------------------------------------------------------
// On examination: vitals (§5.4)
// ---------------------------------------------------------------------------

export type VitalDef = {
  key: VitalKey;
  label: string;
  unit: string;
  /** Computed from other vitals; not typed. */
  computed?: boolean;
  /** Automatic flag thresholds. BP is checked per systolic/diastolic. */
  high?: number;
  low?: number;
};

/**
 * Default vitals grid. Keys match `QueueItem.vitalsJson` from the assistant
 * panel (`bp`, `pulse`), so recorded vitals prefill without mapping.
 * The admin can change the list (M-06); the doctor can hide fields.
 */
export const VITALS: VitalDef[] = [
  { key: "height", label: "Height", unit: "cm" },
  { key: "weight", label: "Weight", unit: "kg" },
  // Asian cut-off: BMI ≥ 23 is flagged.
  { key: "bmi", label: "BMI", unit: "kg/m²", computed: true, high: 23, low: 18.5 },
  { key: "bp", label: "BP", unit: "mmHg" },
  { key: "pulse", label: "Pulse", unit: "/min", high: 100, low: 60 },
  { key: "temp", label: "Temp", unit: "°F", high: 99.5, low: 95 },
  { key: "spo2", label: "SpO₂", unit: "%", low: 95 },
  { key: "rr", label: "Resp. rate", unit: "/min", high: 20, low: 12 },
  { key: "rbs", label: "RBS", unit: "mmol/L", high: 11.1, low: 3.9 },
];

/** BP flag thresholds (systolic / diastolic). */
export const BP_LIMITS = { sysHigh: 140, sysLow: 90, diaHigh: 90, diaLow: 60 } as const;

export const OE_SUBTYPES: SubTypeDef<OeSubType>[] = [
  { key: "vital", label: "Basic examination", labelBn: "সাধারণ পরীক্ষা", fields: [] },
  {
    key: "finding",
    label: "Findings",
    labelBn: "ফাইন্ডিংস",
    // Value chips come from the term's preset values (e.g. Pallor: absent / mild…).
    fields: [{ key: "value", label: "Value", kind: "chips", allowFree: true }],
  },
];

// ---------------------------------------------------------------------------
// Rx line (§5.6)
// ---------------------------------------------------------------------------

export const RX_FORMS: Option[] = [
  { value: "tab", label: "Tab" },
  { value: "cap", label: "Cap" },
  { value: "syrup", label: "Syrup" },
  { value: "susp", label: "Susp" },
  { value: "inj", label: "Inj" },
  { value: "drop", label: "Drop" },
  { value: "cream", label: "Cream" },
  { value: "oint", label: "Oint" },
  { value: "inhaler", label: "Inhaler" },
  { value: "supp", label: "Supp" },
];

export const RX_DOSE_SLOTS = ["1+0+1", "1+1+1", "0+0+1", "1+0+0", "1+1+1+1", "½+½+½", "0+1+0"];

export const RX_TIMING: Option[] = [
  { value: "after_food", label: "After food", labelBn: "খাবার পরে" },
  { value: "before_food", label: "Before food", labelBn: "খাবার আগে" },
  { value: "with_food", label: "With food", labelBn: "খাবারের সাথে" },
  { value: "bedtime", label: "Bedtime", labelBn: "ঘুমানোর আগে" },
  { value: "empty_stomach", label: "Empty stomach", labelBn: "খালি পেটে" },
  { value: "prn", label: "As needed", labelBn: "প্রয়োজনে" },
];

export const RX_DURATIONS: Option[] = [
  { value: "3d", label: "3 days", labelBn: "৩ দিন" },
  { value: "5d", label: "5 days", labelBn: "৫ দিন" },
  { value: "7d", label: "7 days", labelBn: "৭ দিন" },
  { value: "14d", label: "14 days", labelBn: "১৪ দিন" },
  { value: "1m", label: "1 month", labelBn: "১ মাস" },
  { value: "3m", label: "3 months", labelBn: "৩ মাস" },
  { value: "cont", label: "Continue", labelBn: "চলবে" },
];

const RX_FIELDS: FieldDef[] = [
  { key: "form", label: "Medicine type", kind: "select", options: RX_FORMS },
  { key: "dose", label: "Dose", kind: "chips", allowFree: true, options: RX_DOSE_SLOTS.map((s) => ({ value: s, label: s })) },
  { key: "unit", label: "Unit", kind: "text" },
  { key: "timing", label: "When", kind: "select", options: RX_TIMING },
  { key: "duration", label: "Duration", kind: "chips", allowFree: true, options: RX_DURATIONS },
];

// ---------------------------------------------------------------------------
// Follow-up (§5.9)
// ---------------------------------------------------------------------------

/** Default day chips; the admin sets the list (M-06), the doctor can trim it. */
export const FU_DAY_CHIPS = [7, 14, 30, 90];

const FU_FIELDS: FieldDef[] = [
  { key: "texts", label: "Pre-text", kind: "chips", allowFree: true },
  { key: "days", label: "After", kind: "number", unit: "days" },
  { key: "date", label: "Date", kind: "date" },
];

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const SECTIONS: readonly SectionDef[] = [
  {
    key: "cc",
    title: "Chief complaint",
    titleBn: "প্রধান অভিযোগ",
    shortcut: 1,
    termSection: "CC",
    groupSection: "CC",
    catalogue: "term",
    listEditor: "generic",
    fields: [
      { key: "duration", label: "Duration", kind: "duration", options: DURATION_UNITS },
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
  },
  {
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
  },
  {
    key: "oe",
    title: "On examination",
    titleBn: "পরীক্ষা (O/E)",
    shortcut: 3,
    termSection: "OE",
    groupSection: "OE",
    catalogue: "term",
    listEditor: "oe",
    fields: [],
    subTypes: OE_SUBTYPES,
    defaultColumn: "left",
    hideable: true,
    visibleByDefault: true,
    legacyBlock: "onExamination",
  },
  {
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
  },
  {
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
      { key: "since", label: "Since", kind: "duration", options: DURATION_UNITS },
    ],
    searchByCode: true,
    defaultColumn: "left",
    hideable: true,
    visibleByDefault: true,
    legacyBlock: "diagnosis",
  },
  {
    key: "rx",
    title: "Rx",
    titleBn: "Rx",
    shortcut: 6,
    termSection: null,
    groupSection: "RX",
    catalogue: "medicine",
    listEditor: "rx",
    fields: RX_FIELDS,
    defaultColumn: "right",
    hideable: false,
    visibleByDefault: true,
    legacyBlock: null,
  },
  {
    key: "plan",
    title: "Treatment plan",
    titleBn: "চিকিৎসা পরিকল্পনা",
    shortcut: 7,
    termSection: "PLAN",
    groupSection: "PLAN",
    catalogue: "term",
    listEditor: "generic",
    fields: [],
    defaultColumn: "right",
    hideable: true,
    visibleByDefault: true,
    legacyBlock: null,
  },
  {
    key: "adv",
    title: "Advice",
    titleBn: "উপদেশ",
    shortcut: 8,
    termSection: "ADV",
    groupSection: "ADV",
    catalogue: "term",
    listEditor: "generic",
    fields: [],
    bilingual: true,
    dictation: true,
    defaultColumn: "right",
    hideable: true,
    visibleByDefault: true,
    legacyBlock: "advice",
  },
  {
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
  },
];

/** Referral: in the v4 prototype, kept hidden with no planned work (FEATURE_PLAN §13 #1). */
export const OPTIONAL_SECTIONS = [
  { key: "ref" as OptionalSectionKey, title: "Referral", titleBn: "রেফারেল", visibleByDefault: false },
] as const;

// ---------------------------------------------------------------------------
// Lookups and defaults
// ---------------------------------------------------------------------------

export const SECTION_KEYS: readonly SectionKey[] = SECTIONS.map((s) => s.key);

const BY_KEY = new Map<SectionKey, SectionDef>(SECTIONS.map((s) => [s.key, s]));
const BY_SHORTCUT = new Map<number, SectionDef>(SECTIONS.map((s) => [s.shortcut, s]));
const BY_TERM_SECTION = new Map<TermSection, SectionDef>(
  SECTIONS.filter((s) => s.termSection).map((s) => [s.termSection as TermSection, s]),
);

export function getSection(key: SectionKey): SectionDef {
  const s = BY_KEY.get(key);
  if (!s) throw new Error(`Unknown section: ${key}`);
  return s;
}

export function isSectionKey(v: unknown): v is SectionKey {
  return typeof v === "string" && BY_KEY.has(v as SectionKey);
}

/** Section for an Alt+digit shortcut, or undefined. */
export function sectionByShortcut(digit: number): SectionDef | undefined {
  return BY_SHORTCUT.get(digit);
}

/** Section for a server `ClinicalTerm.section` value. */
export function sectionByTermSection(ts: TermSection): SectionDef | undefined {
  return BY_TERM_SECTION.get(ts);
}

/** Fields for an item, including sub-type fields and the note. */
export function fieldsFor(key: SectionKey, subType?: string): FieldDef[] {
  const s = getSection(key);
  const sub = subType ? s.subTypes?.find((t) => t.key === subType) : undefined;
  return [...s.fields, ...(sub?.fields ?? []), NOTE_FIELD];
}

// ---------------------------------------------------------------------------
// Screen layout (E-01). Saved per doctor in `User.editorPrefs`.
// ---------------------------------------------------------------------------

export type ScreenLayout = {
  columns: 1 | 2;
  left: SectionKey[];
  right: SectionKey[];
  hidden: SectionKey[];
};

export function defaultScreenLayout(): ScreenLayout {
  return {
    columns: 2,
    left: SECTIONS.filter((s) => s.defaultColumn === "left").map((s) => s.key),
    right: SECTIONS.filter((s) => s.defaultColumn === "right").map((s) => s.key),
    hidden: SECTIONS.filter((s) => !s.visibleByDefault).map((s) => s.key),
  };
}

/**
 * Repairs a stored layout against the current registry: drops unknown keys and
 * duplicates, keeps Rx visible, and appends sections the layout doesn't know
 * yet to their default column.
 */
export function normalizeScreenLayout(input: Partial<ScreenLayout> | null | undefined): ScreenLayout {
  const base = defaultScreenLayout();
  if (!input) return base;
  const seen = new Set<SectionKey>();
  const clean = (list: unknown): SectionKey[] =>
    (Array.isArray(list) ? list : []).filter((k): k is SectionKey => {
      if (!isSectionKey(k) || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  const left = clean(input.left);
  const right = clean(input.right);
  for (const s of SECTIONS) {
    if (!seen.has(s.key)) (s.defaultColumn === "left" ? left : right).push(s.key);
  }
  const hidden = (Array.isArray(input.hidden) ? input.hidden : []).filter(
    (k): k is SectionKey => isSectionKey(k) && getSection(k).hideable,
  );
  return {
    columns: input.columns === 1 ? 1 : 2,
    left,
    right,
    hidden: [...new Set(hidden)],
  };
}
