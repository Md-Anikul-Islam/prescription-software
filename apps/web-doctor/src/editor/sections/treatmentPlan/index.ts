import type { CoreSectionModule } from "../types";
import { TreatmentPlanEditor } from "./Editor";
import { formatTreatmentPlan } from "./format";
import { treatmentPlanDef } from "./meta";
import { countPlan } from "./model";

export { treatmentPlanDef } from "./meta";
export * from "./model";

export const treatmentPlan: CoreSectionModule = {
  def: treatmentPlanDef,
  format: formatTreatmentPlan,
  count: countPlan,
  Editor: TreatmentPlanEditor,
};
