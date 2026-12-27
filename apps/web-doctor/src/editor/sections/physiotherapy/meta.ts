import type { SectionDef } from "../types";

export const physiotherapyDef: SectionDef = {
  key: "physio",
  title: "Physiotherapy",
  titleBn: "ফিজিওথেরাপি",
  specialties: ["ortho", "physical"],
  termSection: null,
  groupSection: "PHYSIO",
  catalogue: "term",
  listEditor: "generic",
  fields: [],
  defaultColumn: "right",
  hideable: true,
  visibleByDefault: true,
  legacyBlock: null,
};
