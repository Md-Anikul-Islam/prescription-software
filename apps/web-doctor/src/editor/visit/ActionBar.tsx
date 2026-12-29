import { observer } from "mobx-react-lite";
import { contentForGroup } from "../../groups/apply";
import { useEditor } from "../store/context";
import { blocking, rxAlerts } from "../safety/rxSafety";
import { useVisitActions } from "./actions";
import { getOrgPublicCached } from "../../lib/orgControls";

/**
 * Sticky bar at the bottom: save state on the left, Undo right after a group
 * or template is applied or removed, then Print preview, Save as template,
 * Send SMS and Save & Print. Templates are picked in the bar at the top.
 */
export const ActionBar = observer(function ActionBar() {
  const { visit, doc, ui } = useEditor();
  const stops = blocking(rxAlerts(visit.patient, doc.content));
  const { saveAndPrint, isSavedNow } = useVisitActions();
  const savedNow = isSavedNow();
  const changed = !!visit.saved && !savedNow;
  const n = doc.total;

  let status: string;
  if (savedNow) status = `Saved · verify code ${visit.saved?.verifyCode ?? "—"}`;
  else if (changed) status = "Changed after saving: save again to keep the changes";
  else if (doc.isEmpty) status = "Empty prescription";
  else status = `Not saved · ${n} ${n === 1 ? "item" : "items"}`;

  return (
    <footer className="rxe-actionbar" aria-label="Prescription actions">
      <span className={`rxe-actionbar-status${savedNow ? " is-ok" : changed ? " is-warn" : ""}`} role="status">
        <span className="rxe-dot" aria-hidden="true" />
        {status}
      </span>
      {doc.canUndoApply && doc.lastApply && (
        <span className="rxe-undo" role="status">
          {doc.lastApply.added < 0 ? "Removed" : "Applied"} “{doc.lastApply.name}”
          <button type="button" className="rxe-link" onClick={doc.undoApply}>
            Undo
          </button>
        </span>
      )}
      {stops.length > 0 && (
        <button type="button" className="rxe-link rxe-actionbar-alert" onClick={() => (stops[0].treatment ? ui.open("plan", "form:oncology-treatment", stops[0].treatment.line) : ui.open("rx", "list"))}>
          {stops.length} safety alert{stops.length > 1 ? "s" : ""} in {stops[0].treatment ? "Oncology treatment" : "Rx"}
        </button>
      )}
      <span className="rxe-actionbar-spacer" />
      <button type="button" className="rxe-btn" onClick={() => visit.open("preview")} aria-keyshortcuts="Control+P">
        Print preview
      </button>
      {getOrgPublicCached().features.doctorItems !== false ? (
      <button
        type="button"
        className="rxe-btn"
        disabled={!doc.hasWriting}
        title={doc.hasWriting ? "Name this prescription and keep it as a template" : "Write the prescription first"}
        onClick={() => visit.openBuilder({ section: "all", name: doc.content.dx[0]?.label, content: contentForGroup(doc.content, "all") })}
      >
        Save as template
      </button>
      ) : null}
      <button type="button" className="rxe-btn" onClick={() => visit.open("sms")}>
        Send SMS
      </button>
      <button
        type="button"
        className="rxe-btn is-primary rxe-btn-lg"
        disabled={visit.busy !== null}
        onClick={() => void saveAndPrint()}
        aria-keyshortcuts="Control+Enter"
        title="Ctrl + Enter"
      >
        {visit.busy === "save" ? "Saving…" : savedNow ? "Print again" : "Save & Print"}
      </button>
    </footer>
  );
});
