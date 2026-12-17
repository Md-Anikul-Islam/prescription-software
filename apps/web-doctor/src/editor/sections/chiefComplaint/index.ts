import type { CoreSectionModule } from "../types";
import { ChiefComplaintEditor } from "./Editor";
import { formatChiefComplaint } from "./format";
import { chiefComplaintDef } from "./meta";
import { countChiefComplaints } from "./model";

export { chiefComplaintDef } from "./meta";
export * from "./model";

export const chiefComplaint: CoreSectionModule = {
  def: chiefComplaintDef,
  format: formatChiefComplaint,
  count: countChiefComplaints,
  Editor: ChiefComplaintEditor,
};
