import { SPECIALTY_MODULES } from "../../../lib/specialtyModules";
import { cardiology } from "./cardiology";
import { createSpecialtySection, type SpecialtySectionModule } from "./createSpecialtySection";
import { diabetology } from "./diabetology";
import { gynecology } from "./gynecology";

export * from "./model";
export { createSpecialtySection, type SpecialtySectionModule } from "./createSpecialtySection";

/** Specialties with their own folder. Others use the shared sheet until they need more. */
const OWN: Record<string, SpecialtySectionModule> = { cardiology, diabetology, gynecology };

/** Every specialty sheet, in `SPECIALTY_MODULES` order. */
export const SPECIALTY_SECTIONS: readonly SpecialtySectionModule[] = SPECIALTY_MODULES.map(
  (m) => OWN[m.id] ?? createSpecialtySection(m),
);

export function getSpecialtySection(id: string): SpecialtySectionModule | undefined {
  return SPECIALTY_SECTIONS.find((s) => s.def.specialtyId === id);
}
