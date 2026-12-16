import { observer } from "mobx-react-lite";
import { ItemRows } from "../../shared/ItemRows";
import { Planned } from "../../shared/Planned";
import type { SectionEditorProps } from "../../types";
import { formatDiagnosis } from "../format";

/** Diagnosis List tab: search by name or ICD-10 code, status, since, note. */
export const DiagnosisEditor = observer(function DiagnosisEditor(props: SectionEditorProps) {
  return (
    <div className="rxe-panel-stack">
      <Planned task="E-05">Search diagnoses by name or ICD-10 code; provisional / confirmed; since.</Planned>
      <ItemRows format={formatDiagnosis} listKey="dx" {...props} />
    </div>
  );
});
