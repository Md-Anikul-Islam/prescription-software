import { observer } from "mobx-react-lite";
import type { TermSection } from "../../../../catalog/search";
import { AddBox } from "../../shared/AddBox";
import { ItemRows } from "../../shared/ItemRows";
import { NoteInput } from "../../shared/NoteInput";
import type { SectionEditorProps } from "../../types";
import { formatTreatmentPlan } from "../format";
import { newPlanItem } from "../model";
import { PLAN_COMMON } from "../suggestions";

/** Catalogue sections suggested here (presets from the platform admin). */
const CATALOG = { sections: ["plan", "physio"] as TermSection[] };

/** Treatment plan: physiotherapy, diet chart, referral… with a note. */
export const TreatmentPlanEditor = observer(function TreatmentPlanEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  const i = ui.active?.itemIndex;
  const item = i != null && i >= 0 ? doc.content.plan[i] : undefined;
  return (
    <div className="rxe-panel-stack">
      <AddBox
        recentKey="plan"
        catalog={CATALOG}
        common={PLAN_COMMON}
        placeholder="Type a plan item, e.g. physiotherapy, and press Enter"
        onAdd={(s) => ui.open("plan", "list", doc.addItem("plan", newPlanItem(s.label)))}
      />
      <ItemRows format={formatTreatmentPlan} listKey="plan" {...props} />
      {item && i != null && (
        <div className="rxe-line-editor">
          <div className="rxe-line-editor-head">
            <strong>{item.label}</strong>
          </div>
          <NoteInput value={item.note} onSave={(note) => doc.updateItem("plan", i, { note: note || undefined })} />
        </div>
      )}
    </div>
  );
});
