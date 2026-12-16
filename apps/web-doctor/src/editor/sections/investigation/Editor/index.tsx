import { observer } from "mobx-react-lite";
import { ItemRows } from "../../shared/ItemRows";
import { Planned } from "../../shared/Planned";
import type { SectionEditorProps } from "../../types";
import { formatInvestigation } from "../format";

/** Investigation List tab: advised tests and reports with result, unit, range and flag. */
export const InvestigationEditor = observer(function InvestigationEditor(props: SectionEditorProps) {
  return (
    <div className="rxe-panel-stack">
      <Planned task="E-08">
        Search tests; switch an item to Report for date, result, unit, range and the H/L/N flag; Move to history.
      </Planned>
      <ItemRows format={formatInvestigation} listKey="inv" {...props} />
    </div>
  );
});
