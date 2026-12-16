import type { CoreSectionModule } from "../types";
import { AdviceEditor } from "./Editor";
import { formatAdvice } from "./format";
import { adviceDef } from "./meta";
import { countAdvice } from "./model";

export { adviceDef } from "./meta";
export * from "./model";

export const advice: CoreSectionModule = {
  def: adviceDef,
  format: formatAdvice,
  count: countAdvice,
  Editor: AdviceEditor,
};
