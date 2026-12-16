import type { CoreSectionModule } from "../types";
import { OnExaminationEditor } from "./Editor";
import { formatOnExamination } from "./format";
import { onExaminationDef } from "./meta";
import { countOnExamination } from "./model";

export { BP_LIMITS, OE_SUBTYPES, VITALS, onExaminationDef, type VitalDef } from "./meta";
export * from "./model";
export * from "./vitals";

export const onExamination: CoreSectionModule = {
  def: onExaminationDef,
  format: formatOnExamination,
  count: countOnExamination,
  Editor: OnExaminationEditor,
};
