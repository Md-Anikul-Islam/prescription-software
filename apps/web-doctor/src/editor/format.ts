/**
 * Pad text for a section. Each section's formatter lives in its folder
 * (`sections/<name>/format.ts`); this file keeps one entry point for the pad
 * and print, plus the shared helpers.
 */

import type { RxContentV2 } from "./content";
import { getModule, type SectionKey } from "./sections";
import { todayIso, type PadGroup } from "./sections/shared/padFormat";

export * from "./sections/shared/padFormat";
export { computeBmi, vitalFlags, VITALS_LINE_INDEX, type VitalFlag } from "./sections/onExamination";
export { formLabel, rxSigBn } from "./sections/medicine";
export { afterDaysBn } from "./sections/followUp";

/** Pad lines for one section. Reads only that section's data. */
export function formatSection(key: SectionKey, c: RxContentV2, today = todayIso()): PadGroup[] {
  return getModule(key).format(c, today);
}
