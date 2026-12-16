/**
 * Prescription content, schema v2 (FEATURE_PLAN §11.2).
 *
 * Owned by task F-02: the same type is copied to the API, and F-02 adds
 * `toLegacy(content)` plus its tests. E-01 needs the shape now, so the types
 * live here first; F-02 extends this file rather than adding a second copy.
 */

import type { DurationUnit, HxSubType, VitalKey } from "./sections";

export type Dur = { value: number; unit: DurationUnit };

export type CcItem = {
  termId?: string;
  label: string;
  duration?: Dur;
  side?: "L" | "R" | "B";
  note?: string;
};

export type HxItem = {
  termId?: string;
  subType: HxSubType;
  label: string;
  /** Sub-type fields by key (see HX_SUBTYPES in sections.ts). */
  fields: Record<string, string>;
  note?: string;
};

export type OeFinding = { termId?: string; label: string; value?: string; note?: string };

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
  note?: string;
};

export type DxItem = {
  termId?: string;
  label: string;
  code?: string;
  status: "provisional" | "confirmed";
  note?: string;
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
  timing: string;
  duration: string;
  note?: string;
  doseSource: DoseSource;
  confirmed: boolean;
  allergyOverride?: string;
};

export type PlanItem = { termId?: string; label: string; note?: string };

export type AdvItem = { termId?: string; label: string; labelBn?: string; note?: string };

export type FuContent = { date?: string; days?: number; texts: string[] };

export type RxContentV2 = {
  schemaVersion: 2;
  cc: CcItem[];
  hx: HxItem[];
  oe: OeContent;
  inv: InvItem[];
  dx: DxItem[];
  rx: RxLine[];
  plan: PlanItem[];
  adv: AdvItem[];
  fu: FuContent | null;
  /** Group ids applied on this prescription, for usage and analytics. */
  groupsApplied: string[];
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
    adv: [],
    fu: null,
    groupsApplied: [],
  };
}
