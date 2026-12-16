import { observer } from "mobx-react-lite";
import { ItemRows } from "../../shared/ItemRows";
import { Planned } from "../../shared/Planned";
import type { SectionEditorProps } from "../../types";
import { formatTreatmentPlan } from "../format";

export const TreatmentPlanEditor = observer(function TreatmentPlanEditor(props: SectionEditorProps) {
  return (
    <div className="rxe-panel-stack">
      <Planned task="E-03">Search plan items (physiotherapy, diet chart, referral…) and add a note.</Planned>
      <ItemRows format={formatTreatmentPlan} listKey="plan" {...props} />
    </div>
  );
});
