import type { CoreSectionModule } from "../types";
import { InvestigationEditor } from "./Editor";
import { formatInvestigation } from "./format";
import { investigationDef } from "./meta";
import { countInvestigations } from "./model";

export { investigationDef } from "./meta";
export * from "./model";

export const investigation: CoreSectionModule = {
  def: investigationDef,
  format: formatInvestigation,
  count: countInvestigations,
  Editor: InvestigationEditor,
};
