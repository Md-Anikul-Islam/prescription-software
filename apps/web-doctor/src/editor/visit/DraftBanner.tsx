import { observer } from "mobx-react-lite";
import { useEditor } from "../store/context";
import { useVisitActions } from "./actions";

const when = (iso: string) => {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
};

/** Offers the unsaved prescription found for the patient just opened (O-05). */
export const DraftBanner = observer(function DraftBanner() {
  const { visit } = useEditor();
  const { restoreDraft, discardDraft } = useVisitActions();
  const d = visit.draftOffer;
  if (!d) return null;
  return (
    <div className="rxe-draft" role="status">
      <span>
        Unsaved prescription for <strong>{d.patient.name}</strong> from {when(d.savedAt)}.
      </span>
      <span className="rxe-draft-actions">
        <button type="button" className="rxe-btn is-primary" onClick={restoreDraft}>
          Restore
        </button>
        <button type="button" className="rxe-link" onClick={discardDraft}>
          Discard
        </button>
      </span>
    </div>
  );
});
