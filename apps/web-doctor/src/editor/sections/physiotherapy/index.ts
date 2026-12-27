import type { CoreSectionModule } from "../types";
import { PhysiotherapyEditor } from "./Editor";
import { formatPhysiotherapy } from "./format";
import { physiotherapyDef } from "./meta";
import { countPhysio } from "./model";

export const physiotherapy: CoreSectionModule = {
  def: physiotherapyDef,
  format: formatPhysiotherapy,
  count: countPhysio,
  Editor: PhysiotherapyEditor,
};
