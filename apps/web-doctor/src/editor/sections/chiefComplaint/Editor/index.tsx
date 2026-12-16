import { observer } from "mobx-react-lite";
import { AddBox } from "../../shared/AddBox";
import { ItemRows } from "../../shared/ItemRows";
import type { SectionEditorProps } from "../../types";
import { formatChiefComplaint } from "../format";
import { newChiefComplaint } from "../model";
import { CC_COMMON } from "../suggestions";
import { ItemEditor } from "./ItemEditor";

/** Chief complaint: type or pick a complaint, then set how long and the side. */
export const ChiefComplaintEditor = observer(function ChiefComplaintEditor(props: SectionEditorProps) {
  const { doc, ui } = props;
  return (
    <div className="rxe-panel-stack">
      <AddBox
        recentKey="cc"
        common={CC_COMMON}
        placeholder="Type a complaint, e.g. fever, and press Enter"
        onAdd={(s) => ui.open("cc", "list", doc.addItem("cc", newChiefComplaint(s.label)))}
      />
      <ItemRows format={formatChiefComplaint} listKey="cc" {...props} />
      <ItemEditor {...props} />
    </div>
  );
});
