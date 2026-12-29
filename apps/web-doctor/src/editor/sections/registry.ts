/**
 * Section registry: the one place that lists the section folders.
 *
 * Core sections (Alt+1…9) are fixed; custom sections come from the doctor's
 * settings and specialty sheets from `lib/specialtyModules.ts`. Everything
 * else (pad, editor panel, layout, print) asks the registry for a module
 * instead of switching on section keys.
 */

import { advice } from "./advice";
import { chiefComplaint } from "./chiefComplaint";
import { createCustomSection, isCustomKey, type CustomSectionDef, type CustomSectionModule } from "./customSections";
import { diagnosis } from "./diagnosis";
import { dietChart } from "./dietChart";
import { eyeGlass } from "./eyeGlass";
import { followUp } from "./followUp";
import { history } from "./history";
import { investigation } from "./investigation";
import { medicine } from "./medicine";
import { onExamination } from "./onExamination";
import { physiotherapy } from "./physiotherapy";
import { fieldsOf } from "./shared/fields";
import { getSpecialtySection, isSpecialtyKey, type SpecialtySectionModule } from "./specialties";
import { treatmentPlan } from "./treatmentPlan";
import type { CoreSectionModule, FieldDef, OptionalSectionKey, SectionDef, SectionKey, SectionModule, TermSection } from "./types";

/** Built-in sections in default pad order. */
export const CORE_SECTIONS: readonly CoreSectionModule[] = [
  chiefComplaint,
  history,
  onExamination,
  investigation,
  diagnosis,
  medicine,
  eyeGlass,
  physiotherapy,
  dietChart,
  treatmentPlan,
  advice,
  followUp,
];

/** Definitions of the core sections (the F-01 registry). */
export const SECTIONS: readonly SectionDef[] = CORE_SECTIONS.map((m) => m.def);

/** Referral: in the v4 prototype, kept hidden with no planned work (FEATURE_PLAN §13 #1). */
export const OPTIONAL_SECTIONS = [
  { key: "ref" as OptionalSectionKey, title: "Referral", titleBn: "রেফারেল", visibleByDefault: false },
] as const;

export const SECTION_KEYS: readonly SectionKey[] = SECTIONS.map((s) => s.key);

const BY_KEY = new Map<SectionKey, CoreSectionModule>(CORE_SECTIONS.map((m) => [m.def.key, m]));
const BY_SHORTCUT = new Map<number, SectionDef>(SECTIONS.flatMap((s) => (s.shortcut ? [[s.shortcut, s] as const] : [])));
const BY_TERM_SECTION = new Map<TermSection, SectionDef>(
  SECTIONS.filter((s) => s.termSection).map((s) => [s.termSection as TermSection, s]),
);

export function isSectionKey(v: unknown): v is SectionKey {
  return typeof v === "string" && BY_KEY.has(v as SectionKey);
}

/** Module of a core section. */
export function getModule(key: SectionKey): CoreSectionModule {
  const m = BY_KEY.get(key);
  if (!m) throw new Error(`Unknown section: ${key}`);
  return m;
}

export function getSection(key: SectionKey): SectionDef {
  return getModule(key).def;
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
  return fieldsOf(getSection(key), subType);
}

/**
 * Any section by pad key: core ("rx"), custom ("custom:<id>") or specialty
 * ("sp:<id>"). Custom sections need the doctor's definitions.
 */
export function resolveModule(key: string, customDefs: readonly CustomSectionDef[] = []): SectionModule | undefined {
  if (isSectionKey(key)) return getModule(key);
  if (isCustomKey(key)) {
    const def = customDefs.find((d) => `custom:${d.id}` === key);
    return def ? (createCustomSection(def) as CustomSectionModule) : undefined;
  }
  if (isSpecialtyKey(key)) return getSpecialtySection(key.slice(3)) as SpecialtySectionModule | undefined;
  return undefined;
}
