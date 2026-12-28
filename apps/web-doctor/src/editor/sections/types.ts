/**
 * Types shared by every section folder (F-01 registry, split per section in E-02).
 *
 * Each section lives in its own folder under `editor/sections/` and exports a
 * `SectionModule`: its definition (titles, shortcut, fields), its pad/print
 * formatter, its item count and its editor component. The registry
 * (`registry.ts`) lists the modules; nothing else switches on section keys.
 *
 * Spec: docs/prescription-editor/FEATURE_PLAN.md §3–§5, §11.2.
 */

import type { ComponentType } from "react";
import type { PadBlockId } from "../../lib/padLayout";
import type { RxContentV2 } from "../content";
import type { EditorUi } from "../store/EditorUi";
import type { RxDocument } from "../store/RxDocument";
import type { PadGroup } from "./shared/padFormat";
import type { EditorSpecialty } from "./specialties/doctorSpecialty";

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

/** Client section keys, in default pad order. Glasses, physiotherapy and diet are for some specialties and have no shortcut. */
export type SectionKey = "cc" | "hx" | "oe" | "inv" | "dx" | "rx" | "glass" | "physio" | "diet" | "plan" | "adv" | "fu";

/** Optional sections that exist but are hidden and unplanned (FEATURE_PLAN §4, §13 #1). */
export type OptionalSectionKey = "ref";

/** Server `TermSection` enum (FEATURE_PLAN §11.1). Rx is served by `Medicine`, not `ClinicalTerm`. */
export type TermSection = "CC" | "HX" | "OE" | "INV" | "DX" | "PLAN" | "ADV" | "FU";

export type HxSubType = "medical" | "surgical" | "drug" | "allergy" | "family" | "personal" | "investigation" | "other";

export type OeSubType = "finding" | "vital";

export type VitalKey = "height" | "weight" | "bmi" | "bp" | "pulse" | "temp" | "spo2" | "rr" | "rbs";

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

export type InvMode = "advised" | "report";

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

/** What every pad section has, core or not. */
export type SectionMeta = {
  key: string;
  title: string;
  titleBn: string;
  defaultColumn: PadColumn;
  hideable: boolean;
  /** Default visibility on a new pad. */
  visibleByDefault: boolean;
};

/** A built-in section. */
export type SectionDef = SectionMeta & {
  key: SectionKey;
  /** Alt+N shortcut digit; none for the specialty sections. */
  shortcut?: number;
  /** Shown from the start only to these doctors; others turn it on in Layout. */
  specialties?: readonly EditorSpecialty[];
  /** One patient's values only (glasses): nothing to save as a group. */
  noGroups?: boolean;
  /** Server section for terms and groups; null for Rx (groups use "RX"). */
  termSection: TermSection | null;
  /** `PresetGroup.section` value. */
  groupSection: TermSection | "RX" | "PHYSIO" | "DIET" | null;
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
  /** Matching block in the current `PadLayoutV1`, for print until P-01/P-03 land. */
  legacyBlock: PadBlockId | null;
};

// ---------------------------------------------------------------------------
// Section module: what each section folder exports
// ---------------------------------------------------------------------------

/** Props every section editor receives (the List tab body of the editor panel). */
export type SectionEditorProps = {
  doc: RxDocument;
  ui: EditorUi;
};

export type SectionModule<D extends SectionMeta = SectionMeta> = {
  def: D;
  /** Pad lines that read as they print. Reads only this section's data. */
  format: (c: RxContentV2, today: string) => PadGroup[];
  /** Item count for the section header. */
  count: (c: RxContentV2) => number;
  /** List tab of the editor panel. */
  Editor: ComponentType<SectionEditorProps>;
};

export type CoreSectionModule = SectionModule<SectionDef>;
