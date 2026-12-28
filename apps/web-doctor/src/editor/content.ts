/**
 * Prescription content, schema v2 (FEATURE_PLAN §11.2).
 *
 * Owned by task F-02: the same type is copied to the API, and F-02 adds
 * `toLegacy(content)` plus its tests. E-01 needs the shape now, so the types
 * live here first; F-02 extends this file rather than adding a second copy.
 */

import type { DurationUnit, HxSubType, VitalKey } from "./sections";

export type Dur = { value: number; unit: DurationUnit };

/** Left, right or both sides. */
export type Side = "L" | "R" | "B";

/** Selected teeth, e.g. ["UR6", "LLC"] (sections/specialties/dentistry/teeth.ts). */
export type Teeth = string[];

/** Marker colours (#rrggbb) on an item's name and on its note (sections/shared/highlight.ts). */
export type Highlight = { name?: string; note?: string };

export type CcItem = {
  termId?: string;
  label: string;
  duration?: Dur;
  side?: Side;
  teeth?: Teeth;
  note?: string;
  hl?: Highlight;
};

export type HxItem = {
  termId?: string;
  subType: HxSubType;
  label: string;
  /** Sub-type fields by key (see HX_SUBTYPES in sections.ts). */
  fields: Record<string, string>;
  note?: string;
  hl?: Highlight;
};

export type OeFinding = { termId?: string; label: string; value?: string; teeth?: Teeth; note?: string; hl?: Highlight };

export type OeContent = {
  vitals: Partial<Record<VitalKey, string>>;
  findings: OeFinding[];
};

export type InvItem = {
  termId?: string;
  label: string;
  mode: "advised" | "report";
  date?: string;
  value?: string;
  unit?: string;
  ref?: [number, number];
  flag?: "H" | "L" | "N";
  side?: Side;
  teeth?: Teeth;
  note?: string;
  hl?: Highlight;
};

export type DxItem = {
  termId?: string;
  label: string;
  code?: string;
  status: "provisional" | "confirmed";
  side?: Side;
  teeth?: Teeth;
  note?: string;
  hl?: Highlight;
};

export type DoseSource = "brand" | "generic" | "standard" | "group" | "manual";

export type RxLine = {
  medicineId?: string;
  brand: string;
  generic: string;
  form: string;
  strength: string;
  dose: string;
  unit: string;
  /** When to take it: one or more values joined with "," (sections/medicine/timing.ts). */
  timing: string;
  duration: string;
  note?: string;
  doseSource: DoseSource;
  confirmed: boolean;
  allergyOverride?: string;
  /** Other brands the doctor allows instead, printed after the name: "Tab. Napa 500mg / Tab. Ace 500mg". */
  alternates?: RxMed[];
  /** Later dose steps of this medicine, printed under the first: "এরপর ১+০+১ টি, ৭ দিন". */
  steps?: RxStep[];
  hl?: Highlight;
};

/** A medicine named on an Rx line besides its main one (an alternate, or a step's own medicine). */
export type RxMed = { medicineId?: string; brand: string; generic: string; form: string; strength: string };

/** One later dose step of an Rx line (sections/medicine/steps.ts). */
export type RxStep = {
  /** Text printed before the step; "এরপর" unless the doctor changes it. */
  joiner: string;
  /** The medicine for this step, when it is not the line's own. */
  med?: RxMed;
  dose: string;
  unit: string;
  timing: string;
  duration: string;
  note?: string;
};

export type PlanItem = {
  termId?: string;
  label: string;
  /** Physiotherapy items are listed apart and carry how long. */
  kind?: "physio";
  duration?: Dur;
  date?: string;
  teeth?: Teeth;
  note?: string;
  /** What comes after this plan, and when (orthopaedics). */
  nextPlan?: string;
  nextDate?: string;
  hl?: Highlight;
};

/** A physiotherapy: what, where, how much, how often and for how long (sections/physiotherapy). */
export type PhysioItem = {
  termId?: string;
  label: string;
  region?: string;
  side?: Side;
  /** One session: "15 min", "10 reps x 3 sets". */
  dose?: string;
  frequency?: string;
  duration?: Dur;
  note?: string;
  hl?: Highlight;
};

/** A food of the diet chart, in its meal (sections/dietChart). */
export type DietItem = {
  termId?: string;
  label: string;
  labelBn?: string;
  /** A meal key of `MEALS`. */
  meal: string;
  /** "08:00"; the same for every food of the meal. */
  time?: string;
  amount?: string;
  /** A unit key of `DIET_UNITS`, or typed text. */
  unit?: string;
  note?: string;
  hl?: Highlight;
};

export type AdvItem = { termId?: string; label: string; labelBn?: string; note?: string; hl?: Highlight };

export type FuContent = { date?: string; days?: number; texts: string[] };

/** An item in one of the doctor's custom sections (sections/customSections). */
export type CustomItem = { label: string; note?: string; hl?: Highlight };

/** A specialty sheet: field id → value (sections/specialties). */
export type SpecialtySheet = Record<string, string>;

export type RxContentV2 = {
  schemaVersion: 2;
  cc: CcItem[];
  hx: HxItem[];
  oe: OeContent;
  inv: InvItem[];
  dx: DxItem[];
  rx: RxLine[];
  plan: PlanItem[];
  physio: PhysioItem[];
  diet: DietItem[];
  adv: AdvItem[];
  fu: FuContent | null;
  /** Group ids applied on this prescription, for usage and analytics. */
  groupsApplied: string[];
  /** Custom section items by section id. Optional until F-02 settles the schema. */
  custom?: Record<string, CustomItem[]>;
  /** Specialty sheets by specialty id. Optional until F-02 settles the schema. */
  specialty?: Record<string, SpecialtySheet>;
};

export function emptyContent(): RxContentV2 {
  return {
    schemaVersion: 2,
    cc: [],
    hx: [],
    oe: { vitals: {}, findings: [] },
    inv: [],
    dx: [],
    rx: [],
    plan: [],
    physio: [],
    diet: [],
    adv: [],
    fu: null,
    groupsApplied: [],
  };
}

/** Glasses were a heading of the eye examination first: old field id → field of the "eye-glass" sheet. */
const GLASS_MOVED: Record<string, readonly string[]> = {
  sphR: ["sphR"], sphL: ["sphL"], cylR: ["cylR"], cylL: ["cylL"], axisR: ["axisR"], axisL: ["axisL"],
  gvaR: ["vaR"], gvaL: ["vaL"], add: ["addR", "addL"], pd: ["pd"], lensType: ["lensType"], glassesNote: ["remarks"],
};

/**
 * Content saved by an earlier version, in today's shape. Changes `c` (a plain
 * copy) and returns it: the lists added since, and glasses in their own sheet.
 */
export function upgradeContent(c: RxContentV2): RxContentV2 {
  c.physio ??= [];
  c.diet ??= [];
  const exam = c.specialty?.["eye-exam"];
  if (!exam) return c;
  for (const [from, to] of Object.entries(GLASS_MOVED)) {
    if (exam[from] === undefined) continue;
    const glass = (c.specialty!["eye-glass"] ??= {});
    for (const id of to) glass[id] ??= exam[from];
    delete exam[from];
  }
  if (!Object.keys(exam).length) delete c.specialty!["eye-exam"];
  return c;
}
