import { observer } from "mobx-react-lite";
import { ItemRows } from "../../shared/ItemRows";
import { Planned } from "../../shared/Planned";
import type { SectionEditorProps } from "../../types";
import { formatFollowUp } from "../format";
import { DayChips } from "./DayChips";

/** Follow-up List tab: day chips, date picker and pre-text phrases. */
export const FollowUpEditor = observer(function FollowUpEditor(props: SectionEditorProps) {
  return (
    <div className="rxe-panel-stack">
      <DayChips {...props} />
      <Planned task="E-10">Date picker and pre-text phrases (রিপোর্ট সহ আসবেন…).</Planned>
      <ItemRows format={formatFollowUp} {...props} empty="No follow-up yet." />
    </div>
  );
});
