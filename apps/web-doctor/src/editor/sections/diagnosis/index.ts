import type { CoreSectionModule } from "../types";
import { DiagnosisEditor } from "./Editor";
import { formatDiagnosis } from "./format";
import { diagnosisDef } from "./meta";
import { countDiagnoses } from "./model";

export { diagnosisDef } from "./meta";
export * from "./model";

export const diagnosis: CoreSectionModule = {
  def: diagnosisDef,
  format: formatDiagnosis,
  count: countDiagnoses,
  Editor: DiagnosisEditor,
};
