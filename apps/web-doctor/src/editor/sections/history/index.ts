import type { CoreSectionModule } from "../types";
import { HistoryEditor } from "./Editor";
import { formatHistory } from "./format";
import { historyDef } from "./meta";
import { countHistory } from "./model";

export { HX_SUBTYPES, historyDef } from "./meta";
export * from "./model";

export const history: CoreSectionModule = {
  def: historyDef,
  format: formatHistory,
  count: countHistory,
  Editor: HistoryEditor,
};
