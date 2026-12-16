import { observer } from "mobx-react-lite";
import { useEditor } from "../store/context";
import { useVisitActions } from "./actions";
import { patientFacts, shortDate } from "./pastVisit";

/**
 * Top of the editor: the patient, or (before one is chosen) buttons to
 * search for one or add a new one. With a patient: allergies, conditions,
 * last visit and "Repeat last visit".
 */
export const PatientBar = observer(function PatientBar() {
  const { visit, doc } = useEditor();
  const { repeatLast, newPrescription, isSavedNow } = useVisitActions();
  const p = visit.patient;

  if (!p) {
    return (
      <div className="rxe-patientbar is-empty">
        <div className="rxe-patientbar-empty-text">
          <strong>No patient selected</strong>
          <span className="rxe-muted">Choose the patient to save, print or send this prescription. You can start writing first.</span>
        </div>
        <button type="button" className="rxe-btn is-primary rxe-btn-lg" onClick={() => visit.open("patient")} aria-keyshortcuts="F2">
          Search or select patient
        </button>
        <button type="button" className="rxe-btn rxe-btn-lg" onClick={() => visit.open("patientNew")}>
          + Add patient
        </button>
      </div>
    );
  }

  const last = visit.lastVisit;
  return (
    <div className="rxe-patientbar">
      <span className="rxe-avatar is-lg" aria-hidden="true">
        {p.name.trim().charAt(0).toUpperCase() || "?"}
      </span>
      <div className="rxe-patientbar-main">
        <div className="rxe-patientbar-line">
          <h1 className="rxe-patient-name">{p.name}</h1>
          <span className="rxe-patient-facts">{patientFacts(p)}</span>
          {p.phone && <span className="rxe-patient-facts">· {p.phone}</span>}
          {visit.queueRow && <span className="rxe-serial-tag">Serial {visit.queueRow.serial}</span>}
        </div>
        <div className="rxe-patientbar-line is-small">
          {p.allergies.length > 0 && <span className="rxe-allergy">Allergic to {p.allergies.join(", ")}</span>}
          {p.conditions.length > 0 && <span>{p.conditions.join(", ")}</span>}
          {visit.pastRxLoading ? (
            <span className="rxe-muted">Loading past visits…</span>
          ) : last ? (
            <span className="rxe-muted">
              Last visit {shortDate(last.authoredOn)}
              {last.diagnosis ? `: ${last.diagnosis.split("\n")[0]}` : ""} · {visit.pastRx.length} past
            </span>
          ) : (
            <span className="rxe-muted">First visit</span>
          )}
        </div>
      </div>
      <div className="rxe-patientbar-actions">
        {last && (
          <button
            type="button"
            className="rxe-btn"
            onClick={() => {
              if (doc.isEmpty || window.confirm("Replace what is written now with the last visit's prescription?")) repeatLast();
            }}
          >
            Repeat last visit
          </button>
        )}
        <button type="button" className="rxe-btn" onClick={() => visit.open("patient")} aria-keyshortcuts="F2">
          Change patient
        </button>
        <button
          type="button"
          className="rxe-btn"
          title="Clear and start the next patient"
          onClick={() => {
            if (doc.isEmpty || isSavedNow() || window.confirm("This prescription is not saved. Clear it and start a new one?")) newPrescription();
          }}
        >
          Next patient
        </button>
      </div>
    </div>
  );
});
