import { observer } from "mobx-react-lite";
import { useState } from "react";
import { ItemRows } from "../../shared/ItemRows";
import { Planned } from "../../shared/Planned";
import type { HxSubType, SectionEditorProps } from "../../types";
import { formatHistory } from "../format";
import { HX_SUBTYPES } from "../meta";
import { historyCounts } from "../model";
import { SubTypeChips } from "./SubTypeChips";

/** History List tab: sub-type chips, search for that sub-type, items by sub-type. */
export const HistoryEditor = observer(function HistoryEditor(props: SectionEditorProps) {
  const i = props.ui.active?.itemIndex;
  const opened = i != null && i >= 0 ? props.doc.content.hx[i]?.subType : undefined;
  const [subType, setSubType] = useState<HxSubType>(opened ?? "medical");
  const label = HX_SUBTYPES.find((s) => s.key === subType)?.label ?? "";
  return (
    <div className="rxe-panel-stack">
      <SubTypeChips value={subType} counts={historyCounts(props.doc.content)} onChange={setSubType} />
      <Planned task="E-06">
        Search {label.toLowerCase()} history and fill its fields (since, status, relation…).
      </Planned>
      <ItemRows format={formatHistory} listKey="hx" {...props} />
    </div>
  );
});
