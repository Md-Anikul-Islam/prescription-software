import { observer } from "mobx-react-lite";
import { ItemRows } from "../../shared/ItemRows";
import { Planned } from "../../shared/Planned";
import type { SectionEditorProps } from "../../types";
import { formatChiefComplaint } from "../format";
import { ItemEditor } from "./ItemEditor";

/** Chief complaint List tab: search box, items, and the open item's fields. */
export const ChiefComplaintEditor = observer(function ChiefComplaintEditor(props: SectionEditorProps) {
  return (
    <div className="rxe-panel-stack">
      <Planned task="E-03">Search complaints, Enter to add, “Add as new” for your own term.</Planned>
      <ItemRows format={formatChiefComplaint} listKey="cc" {...props} />
      <ItemEditor {...props} />
    </div>
  );
});
