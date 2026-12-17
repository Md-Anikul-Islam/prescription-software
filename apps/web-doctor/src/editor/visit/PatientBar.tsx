import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState, type RefObject } from "react";
import { updateChamber } from "../../api/client";
import { useAuth } from "../../lib/auth";
import {
  doctorDoesOwnIntake,
  loadChamberHasAssistant,
  refreshChamberDeskStatus,
  subscribeChamberDesk,
} from "../../lib/chamberAssistantPref";
import { getDialog } from "../../lib/dialog";
import {
  clearDoctorSignature,
  fileToSignatureDataUrl,
  installSampleAyeshaRahmanSignature,
  isAyeshaRahmanDoctor,
  loadDoctorSignature,
  saveDoctorSignature,
  type DoctorSignature,
} from "../../lib/doctorSignature";
import { useToast } from "../../lib/toast";
import { useEditor } from "../store/context";
import { useVisitActions } from "./actions";
import { patientFacts, shortDate } from "./pastVisit";

/**
 * Top of the editor: the patient, or (before one is chosen) buttons to
 * search for one or add a new one. With a patient: allergies, conditions,
 * last visit and "Repeat last visit". Signature upload feeds print profiles.
 */
export const PatientBar = observer(function PatientBar() {
  const { visit, doc } = useEditor();
  const { session, refresh, setChamber } = useAuth();
  const { toast } = useToast();
  const { repeatLast, newPrescription, isSavedNow } = useVisitActions();
  const p = visit.patient;
  const sigInputRef = useRef<HTMLInputElement>(null);
  const [signature, setSignature] = useState<DoctorSignature | null>(() => loadDoctorSignature());
  const [, setDeskTick] = useState(0);
  const activeChamber =
    session?.chambers.find((c) => c.id === session.activeChamberId) || session?.chambers[0] || null;
  const chamberId = activeChamber?.id || "";
  const solo = doctorDoesOwnIntake(chamberId);
  const hasAssistant = loadChamberHasAssistant(chamberId);
  const [paper, setPaper] = useState<"a4" | "a5">(
    activeChamber?.paperDefault === "a4" ? "a4" : "a5"
  );

  useEffect(() => subscribeChamberDesk(() => setDeskTick((n) => n + 1)), []);

  useEffect(() => {
    if (!chamberId) return;
    void refreshChamberDeskStatus(chamberId);
  }, [chamberId]);

  useEffect(() => {
    setPaper(activeChamber?.paperDefault === "a4" ? "a4" : "a5");
  }, [activeChamber?.id, activeChamber?.paperDefault]);

  useEffect(() => {
    const name = session?.doctor?.name;
    if (!isAyeshaRahmanDoctor(name)) return;
    setSignature(installSampleAyeshaRahmanSignature());
  }, [session?.doctor?.name]);

  const onPaperChange = async (next: "a4" | "a5") => {
    setPaper(next);
    if (!activeChamber?.id) return;
    try {
      await updateChamber(activeChamber.id, { name: activeChamber.name, paperDefault: next });
      const sess = await refresh();
      if (sess?.activeChamberId) setChamber(sess.activeChamberId);
      toast(`Paper size · ${next.toUpperCase()} for ${activeChamber.name}`, "ok");
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not save paper size", "err");
      setPaper(activeChamber.paperDefault === "a4" ? "a4" : "a5");
    }
  };

  const onSignatureFile = async (file: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await fileToSignatureDataUrl(file);
      setSignature(saveDoctorSignature(dataUrl, session?.doctor?.name));
      toast("Signature saved for print", "ok");
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Signature upload failed", "err");
    }
  };

  if (!p) {
    return (
      <div className="rxe-patientbar is-empty">
        <div className="rxe-patientbar-empty-text">
          <strong>No patient selected</strong>
          <span className="rxe-muted">
            {solo
              ? "Choose the patient to save, print or send this prescription. You can start writing first."
              : hasAssistant === "unset"
                ? "Loading chamber desk status…"
                : "Assistant is present — open today’s serial to prescribe. Mark Absent today under Patient if you need to add patients yourself."}
          </span>
        </div>
        <button
          type="button"
          className="rxe-btn is-primary rxe-btn-lg"
          onClick={() => visit.open("patient")}
          aria-keyshortcuts="F2"
        >
          {solo ? "Search or select patient" : "Today’s serial"}
        </button>
        {solo ? (
          <button type="button" className="rxe-btn rxe-btn-lg" onClick={() => visit.open("patientNew")}>
            + Add patient
          </button>
        ) : null}
        {activeChamber ? (
          <label className="rxe-paper-field" title={`Paper for ${activeChamber.name}`}>
            <span className="rxe-muted">Paper</span>
            <select
              value={paper}
              onChange={(e) => void onPaperChange(e.target.value === "a4" ? "a4" : "a5")}
              aria-label="Paper size for this chamber"
            >
              <option value="a5">A5</option>
              <option value="a4">A4</option>
            </select>
          </label>
        ) : null}
        <SignatureControls
          signature={signature}
          inputRef={sigInputRef}
          onPick={() => sigInputRef.current?.click()}
          onFile={onSignatureFile}
          onClear={() => {
            clearDoctorSignature();
            setSignature(null);
            toast("Signature cleared", "ok");
          }}
        />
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
        {activeChamber ? (
          <label className="rxe-paper-field" title={`Paper for ${activeChamber.name}`}>
            <span className="rxe-muted">Paper</span>
            <select
              value={paper}
              onChange={(e) => void onPaperChange(e.target.value === "a4" ? "a4" : "a5")}
              aria-label="Paper size for this chamber"
            >
              <option value="a5">A5</option>
              <option value="a4">A4</option>
            </select>
          </label>
        ) : null}
        <SignatureControls
          signature={signature}
          inputRef={sigInputRef}
          onPick={() => sigInputRef.current?.click()}
          onFile={onSignatureFile}
          onClear={() => {
            clearDoctorSignature();
            setSignature(null);
            toast("Signature cleared", "ok");
          }}
        />
        {last && (
          <button
            type="button"
            className="rxe-btn"
            onClick={() => {
              void (async () => {
                if (
                  doc.isEmpty ||
                  (await getDialog().confirm("Replace what is written now with the last visit's prescription?", {
                    title: "Repeat last visit",
                    confirmText: "Replace",
                  }))
                ) {
                  repeatLast();
                }
              })();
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
            void (async () => {
              if (
                doc.isEmpty ||
                isSavedNow() ||
                (await getDialog().confirm("This prescription is not saved. Clear it and start a new one?", {
                  title: "Next patient",
                  confirmText: "Clear",
                  danger: true,
                }))
              ) {
                newPrescription();
              }
            })();
          }}
        >
          Next patient
        </button>
      </div>
    </div>
  );
});

function SignatureControls({
  signature,
  inputRef,
  onPick,
  onFile,
  onClear,
}: {
  signature: DoctorSignature | null;
  inputRef: RefObject<HTMLInputElement | null>;
  onPick: () => void;
  onFile: (file: File | null) => void;
  onClear: () => void;
}) {
  return (
    <div className="rxe-sig" title="Handwritten signature for printed pad">
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0] || null;
          e.target.value = "";
          void onFile(f);
        }}
      />
      {signature?.dataUrl ? <img className="rxe-sig-thumb" src={signature.dataUrl} alt="Your signature" /> : null}
      <button type="button" className="rxe-btn" onClick={onPick}>
        {signature ? "Change sign" : "Upload sign"}
      </button>
      {signature ? (
        <button type="button" className="rxe-link" onClick={onClear}>
          Clear
        </button>
      ) : null}
    </div>
  );
}
