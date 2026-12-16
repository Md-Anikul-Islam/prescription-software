import { observer } from "mobx-react-lite";
import { ItemRows } from "../../shared/ItemRows";
import type { SectionEditorProps } from "../../types";
import { formatMedicine } from "../format";
import { LineEditor } from "./LineEditor";
import { MedicineSearch } from "./MedicineSearch";

/** Rx List tab: search, the prescribed lines, and the open line's editor. */
export const MedicineEditor = observer(function MedicineEditor(props: SectionEditorProps) {
  return (
    <div className="rxe-panel-stack">
      <MedicineSearch />
      <ItemRows format={formatMedicine} listKey="rx" {...props} />
      <LineEditor {...props} />
    </div>
  );
});
