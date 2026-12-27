/**
 * Prescription editor sections. One folder per section, digitalrx-style:
 *
 *   sections/
 *     chiefComplaint/  history/  onExamination/  investigation/  diagnosis/
 *     medicine/  treatmentPlan/  advice/  followUp/        ← core, Alt+1…9
 *     eyeGlass/  physiotherapy/  dietChart/                 ← own pad sections, on for the specialties that use them
 *     customSections/                                      ← the doctor's own sections
 *     specialties/  (cardiology/ diabetology/ gynecology/ …) ← specialty sheets
 *     shared/                                              ← field defs, pad text helpers, item rows
 *
 * Each folder: meta.ts (definition), model.ts (item helpers), format.ts (pad
 * text), Editor/ (List tab), index.ts (the SectionModule). This file is the
 * public entry, so `import … from "../sections"` keeps working.
 */

export * from "./types";
export * from "./shared/fields";
export * from "./registry";
export * from "./layout";

export { chiefComplaint } from "./chiefComplaint";
export { history, HX_SUBTYPES } from "./history";
export { onExamination, BP_LIMITS, OE_SUBTYPES, VITALS, type VitalDef } from "./onExamination";
export { investigation } from "./investigation";
export { diagnosis } from "./diagnosis";
export { medicine, RX_DOSE_SLOTS, RX_DURATIONS, RX_FORMS, RX_TIMING } from "./medicine";
export { treatmentPlan } from "./treatmentPlan";
export { advice } from "./advice";
export { followUp, FU_DAY_CHIPS } from "./followUp";
export { createCustomSection, customKey, isCustomKey, type CustomSectionDef } from "./customSections";
export { SPECIALTY_SECTIONS, getSpecialtySection, specialtyKey, isSpecialtyKey } from "./specialties";
