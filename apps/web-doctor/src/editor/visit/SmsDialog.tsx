import { observer } from "mobx-react-lite";
import { useState } from "react";
import { useEditor } from "../store/context";
import { useVisitActions } from "./actions";
import { Modal } from "./Modal";

/** Send the prescription link by SMS. Saves first when needed. */
export const SmsDialog = observer(function SmsDialog() {
  const { visit } = useEditor();
  const { sendSms, isSavedNow } = useVisitActions();
  const [phone, setPhone] = useState(visit.patient?.phone ?? "");
  const busy = visit.busy !== null;
  const savedNow = isSavedNow();

  const send = async () => {
    if (await sendSms(phone)) visit.close();
  };

  return (
    <Modal
      title="Send prescription by SMS"
      onClose={visit.close}
      footer={
        <>
          <button type="button" className="rxe-btn" onClick={visit.close}>
            Cancel
          </button>
          <button type="button" className="rxe-btn is-primary" disabled={busy || !visit.patient} onClick={() => void send()}>
            {visit.busy === "save" ? "Saving…" : visit.busy === "sms" ? "Sending…" : savedNow ? "Send SMS" : "Save & Send SMS"}
          </button>
        </>
      }
    >
      <div className="rxe-panel-stack">
        {!visit.patient ? (
          <p className="rxe-error">Select the patient first.</p>
        ) : (
          <>
            <p>
              <strong>{visit.patient.name}</strong> gets a link to read this prescription on their phone, with the verify code.
            </p>
            <label className="rxe-field">
              <span>Mobile number</span>
              <input
                className="rxe-input rxe-input-lg"
                autoFocus
                inputMode="tel"
                value={phone}
                placeholder="01XXXXXXXXX"
                onChange={(e) => setPhone(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void send()}
              />
            </label>
            {!savedNow && <p className="rxe-muted">The prescription is saved first; after saving it cannot be changed, only written again.</p>}
          </>
        )}
      </div>
    </Modal>
  );
});
