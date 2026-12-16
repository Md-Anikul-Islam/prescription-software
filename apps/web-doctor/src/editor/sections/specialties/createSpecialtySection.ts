import type { SectionModule } from "../types";
import { makeSpecialtyEditor } from "./Editor/SpecialtyEditor";
import { formatSheet } from "./format";
import { countSheet, specialtyMeta, type SpecialtyModule, type SpecialtySectionMeta } from "./model";

export type SpecialtySectionModule = SectionModule<SpecialtySectionMeta>;

/**
 * Section module for a specialty sheet. A specialty folder passes overrides
 * for what it does differently (its own format, editor or count).
 */
export function createSpecialtySection(
  m: SpecialtyModule,
  overrides: Partial<Omit<SpecialtySectionModule, "def">> = {},
): SpecialtySectionModule {
  return {
    def: specialtyMeta(m),
    format: formatSheet(m),
    count: (c) => countSheet(c, m.id),
    Editor: makeSpecialtyEditor(m),
    ...overrides,
  };
}
