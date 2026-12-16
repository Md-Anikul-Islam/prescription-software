import type { CoreSectionModule } from "../types";
import { FollowUpEditor } from "./Editor";
import { formatFollowUp } from "./format";
import { followUpDef } from "./meta";
import { countFollowUp } from "./model";

export { FU_DAY_CHIPS, followUpDef } from "./meta";
export { afterDaysBn } from "./format";
export * from "./model";

export const followUp: CoreSectionModule = {
  def: followUpDef,
  format: formatFollowUp,
  count: countFollowUp,
  Editor: FollowUpEditor,
};
