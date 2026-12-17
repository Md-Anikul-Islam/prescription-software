import { createSpecialtySection } from "../createSpecialtySection";
import { specialtyModule } from "../model";

/**
 * Cardiology sheet: chest pain type, NYHA class, rhythm, murmur, edema.
 * Uses the shared sheet editor for now; add Editor/ or format.ts here when
 * cardiology needs its own (e.g. an ECG findings grid).
 */
export const cardiology = createSpecialtySection(specialtyModule("cardiology"));
