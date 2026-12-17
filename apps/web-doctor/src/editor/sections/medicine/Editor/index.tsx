import { observer } from "mobx-react-lite";
import { RxSafety } from "../../../safety/SafetyAlerts";
import { ItemRows } from "../../shared/ItemRows";
import type { SectionEditorProps } from "../../types";
import { formatMedicine } from "../format";
import { LineEditor } from "./LineEditor";
import { MedicineSearch } from "./MedicineSearch";

/** Rx: search and add a medicine, then pick dose, when and how long. */
export const MedicineEditor = observer(function MedicineEditor(props: SectionEditorProps) {
  return (
    <div className="rxe-panel-stack">
      <RxSafety />
      <MedicineSearch {...props} />
      <ItemRows format={formatMedicine} listKey="rx" {...props} empty="No medicine yet. Type a name above." />
      <LineEditor {...props} />
    </div>
  );
});
