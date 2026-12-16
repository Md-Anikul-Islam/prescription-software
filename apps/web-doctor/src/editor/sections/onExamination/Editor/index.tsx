import { observer } from "mobx-react-lite";
import { ItemRows } from "../../shared/ItemRows";
import { Planned } from "../../shared/Planned";
import type { SectionEditorProps } from "../../types";
import { formatOnExamination } from "../format";
import { VitalsGrid } from "./VitalsGrid";

/** On examination List tab: vitals grid, then findings with value chips. */
export const OnExaminationEditor = observer(function OnExaminationEditor(props: SectionEditorProps) {
  return (
    <div className="rxe-panel-stack">
      <VitalsGrid {...props} />
      <Planned task="E-07">Search findings and pick a value chip (Pallor: absent / mild / moderate…), finding groups.</Planned>
      <ItemRows format={formatOnExamination} listKey="oe" {...props} />
    </div>
  );
});
