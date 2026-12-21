import { useEffect, useState, type FormEvent } from "react";
import { listAppointments } from "../api/client";
import type { Appointment, Patient } from "../api/types";
import { patientFacts } from "../editor/visit/pastVisit";
import { useToast } from "../lib/toast";
import { PatientPicker } from "../queue/PatientPicker";
import { QueueDialog } from "../queue/QueueDialog";
import type { VisitType } from "../queue/types";
import { bookAppointment, changeAppointment } from "./api";
import { addDays, clinicToday, clock, dayText } from "./days";

/** Books an appointment (patient, then when), or changes one. */
export function BookDialog({
  chamberId,
  day,
  edit,
  onClose,
  onSaved,
}: {
  chamberId: string;
  /** The day to start from. */
  day?: string;
  edit?: Appointment;
  onClose: () => void;
  onSaved: (a: Appointment) => void;
}) {
  const { toast } = useToast();
  const today = clinicToday();
  const [patient, setPatient] = useState<Pick<Patient, "id" | "name"> | null>(edit?.patient ?? null);
  const [facts, setFacts] = useState("");
  const [date, setDate] = useState([edit?.date, day].find((d) => d && d >= today) ?? addDays(today, 1));
  const [time, setTime] = useState(edit?.time ?? "");
  const [type, setType] = useState<VisitType | undefined>(edit?.visitType);
  const [note, setNote] = useState(edit?.note ?? "");
  const [others, setOthers] = useState<Appointment[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // How full the chosen day is.
  useEffect(() => {
    setOthers([]);
    if (!date) return;
    let live = true;
    listAppointments({ chamberId, date })
      .then((r) => live && setOthers(r.filter((a) => a.id !== edit?.id)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [chamberId, date, edit?.id]);

  const choose = (p: Patient, t?: VisitType) => {
    setPatient(p);
    setFacts([patientFacts(p), p.phone].filter(Boolean).join(" · "));
    setType(t);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!patient || saving) return;
    if (!date) return setError("Choose a date.");
    setSaving(true);
    setError("");
    try {
      const b = { date, time, visitType: type, note };
      const a = edit ? await changeAppointment(edit.id, b) : await bookAppointment(chamberId, patient.id, b);
      toast(`${patient.name} · ${dayText(a.date, { day: "numeric", month: "short" })}${a.time ? `, ${clock(a.time)}` : ""}`, "ok");
      onSaved(a);
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : "Could not save the appointment");
      setSaving(false);
    }
  };

  if (!patient) {
    return (
      <QueueDialog title="New appointment" onClose={onClose}>
        <PatientPicker
          chamberId={chamberId}
          submitText="Continue"
          onRegistered={(p) => choose(p, "new")}
          action={(p) => (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => choose(p)}>
              Choose
            </button>
          )}
        />
      </QueueDialog>
    );
  }

  const sameTime = time ? others.filter((a) => a.time === time).length : 0;
  return (
    <QueueDialog title={edit ? "Change appointment" : "New appointment"} onClose={onClose}>
      <form className="qd-form" onSubmit={save}>
        <div className="ap-patient">
          <span className="q-who">
            <strong>{patient.name}</strong>
            {facts && <small>{facts}</small>}
          </span>
          {!edit && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPatient(null)}>
              Change patient
            </button>
          )}
        </div>
        <div className="qd-two">
          <label>
            Date
            <input className="q-input" type="date" required min={today} max={addDays(today, 730)} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            Time (optional)
            <input className="q-input" type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
        <div className="ap-quick">
          {(
            [
              ["Today", 0],
              ["Tomorrow", 1],
              ["In 7 days", 7],
              ["In 15 days", 15],
              ["In 30 days", 30],
            ] as const
          ).map(([text, n]) => (
            <button key={n} type="button" className={`ap-chip${date === addDays(today, n) ? " is-on" : ""}`} aria-pressed={date === addDays(today, n)} onClick={() => setDate(addDays(today, n))}>
              {text}
            </button>
          ))}
        </div>
        {date && (
          <p className="q-muted">
            {dayText(date)} · {others.length ? `${others.length} booked` : "nobody booked yet"}
            {sameTime > 0 && <strong className="ap-clash"> · {sameTime} at the same time</strong>}
          </p>
        )}
        <div className="ap-type">
          <span>
            Visit
            {!type && <small>Left open, it is set from past prescriptions</small>}
          </span>
          <span className="hdr-seg" role="group" aria-label="Visit type">
            {(["new", "followup"] as const).map((t) => (
              <button key={t} type="button" aria-pressed={type === t} className={type === t ? "is-on" : ""} onClick={() => setType(type === t && !edit ? undefined : t)}>
                {t === "new" ? "New" : "Follow-up"}
              </button>
            ))}
          </span>
        </div>
        <label>
          Note (optional)
          <input className="q-input" maxLength={300} value={note} placeholder="e.g. bring the blood report" onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && (
          <p className="q-error" role="alert">
            {error}
          </p>
        )}
        <div className="qd-foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
          <button type="submit" className="btn" disabled={saving}>
            {saving ? "Saving…" : edit ? "Save changes" : "Book appointment"}
          </button>
        </div>
      </form>
    </QueueDialog>
  );
}
