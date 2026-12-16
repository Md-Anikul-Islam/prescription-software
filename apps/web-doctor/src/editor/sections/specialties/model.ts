/**
 * Specialty sheets: structured fields per specialty (cardiology NYHA class,
 * diabetology HbA1c, gynaecology LMP…), like digitalrx's cardiologyHistory /
 * gynecologyHistory sections. Field lists come from `lib/specialtyModules.ts`;
 * values are stored in `RxContentV2.specialty[specialtyId][fieldId]`.
 */
import type { RxContentV2, SpecialtySheet } from "../../content";
import { SPECIALTY_MODULES, type SpecialtyModule } from "../../../lib/specialtyModules";
import type { SectionMeta } from "../types";

export type { SpecialtyModule, SpecialtySheet };

export type SpecialtySectionKey = `sp:${string}`;

export type SpecialtySectionMeta = SectionMeta & { key: SpecialtySectionKey; kind: "specialty"; specialtyId: string };

export const specialtyKey = (id: string): SpecialtySectionKey => `sp:${id}`;

export function isSpecialtyKey(key: string): key is SpecialtySectionKey {
  return key.startsWith("sp:");
}

export function specialtyModule(id: string): SpecialtyModule {
  const m = SPECIALTY_MODULES.find((s) => s.id === id);
  if (!m) throw new Error(`Unknown specialty: ${id}`);
  return m;
}

export function sheetOf(c: RxContentV2, id: string): SpecialtySheet {
  return c.specialty?.[id] ?? {};
}

/** Filled fields count as items. */
export function countSheet(c: RxContentV2, id: string): number {
  return Object.values(sheetOf(c, id)).filter((v) => v && v.trim()).length;
}

export function specialtyMeta(m: SpecialtyModule): SpecialtySectionMeta {
  return {
    key: specialtyKey(m.id),
    kind: "specialty",
    specialtyId: m.id,
    title: m.label,
    titleBn: m.label,
    defaultColumn: "left",
    hideable: true,
    visibleByDefault: true,
  };
}
