import { useEffect, useState, type FormEvent } from "react";
import { listAppointments, updatePatient } from "../api/client";
import type { Appointment, Patient } from "../api/types";
import { patientFacts } from "../editor/visit/pastVisit";
import { useAuth } from "../lib/auth";
import { useToast } from "../lib/toast";
import { PatientPicker } from "../queue/PatientPicker";
import { QueueDialog } from "../queue/QueueDialog";
import { chamberFee, VISIT_TYPES, type VisitType } from "../queue/types";
import { typeLabel } from "../queue/useQueueActions";
import { bookAppointment, changeAppointment } from "./api";
import { addDays, clinicToday, clock, dayText } from "./days";

const PHONE = /^\+?[0-9 -]{6,16}$/;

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
  const { session } = useAuth();
  const chamber = session?.chambers.find((c) => c.id === chamberId);
  const today = clinicToday();
  const [patient, setPatient] = useState<Pick<Patient, "id" | "name"> | null>(edit?.patient ?? null);
  const [facts, setFacts] = useState(() => (edit ? [patientFacts(edit.patient as Patient), edit.patient.phone].filter(Boolean).join(" · ") : ""));
  // Name, mobile and age are needed to book: asked here when the record lacks them.
  const [needs, setNeeds] = useState(() => ({ phone: !!edit && !edit.patient.phone?.trim(), age: !!edit && edit.patient.ageYears == null }));
  const [phone, setPhone] = useState("");
  const [age, setAge] = useState("");
  const [date, setDate] = useState([edit?.date, day].find((d) => d && d >= today) ?? addDays(today, 1));
  const [time, setTime] = useState(edit?.time ?? "");
  const [type, setType] = useState<VisitType | undefined>(edit?.visitType);
  const [fee, setFee] = useState(edit?.feeBdt != null ? String(edit.feeBdt) : "");
  const [discount, setDiscount] = useState(edit?.discountBdt ? String(edit.discountBdt) : "");
  /** Staff typed their own fee: changing the visit type keeps it. */
  const [ownFee, setOwnFee] = useState(edit?.feeBdt != null);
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

  const pickType = (t: VisitType | undefined) => {
    setType(t);
    if (!ownFee) {
      const f = t ? chamberFee(chamber, t) : undefined;
      setFee(f != null ? String(f) : "");
    }
  };

  const choose = (p: Patient, t?: VisitType) => {
    setPatient(p);
    setFacts([patientFacts(p), p.phone].filter(Boolean).join(" · "));
    setNeeds({ phone: !p.phone?.trim(), age: p.ageYears == null });
    setPhone("");
    setAge("");
    pickType(t);
  };

  const typeFee = type ? chamberFee(chamber, type) : undefined;
  const shownFee = fee.trim() ? Number(fee) : typeFee;
  const payableFee = shownFee != null ? Math.max(0, shownFee - (Number(discount) || 0)) : undefined;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!patient || saving) return;
    if (!date) return setError("Choose a date.");
    const years = age.trim() ? Number(age) : undefined;
    if (needs.phone && !PHONE.test(phone.trim())) return setError("Write the patient's mobile number, e.g. 01711000000.");
    if (needs.age && !(years != null && Number.isInteger(years) && years >= 0 && years <= 130)) return setError("Write the patient's age in years.");
    const feeBdt = fee.trim() ? Number(fee) : undefined;
    if (feeBdt != null && !(Number.isInteger(feeBdt) && feeBdt >= 0)) return setError("Visit fee should be whole taka.");
    const discountBdt = discount.trim() ? Number(discount) : 0;
    if (discountBdt && (feeBdt == null ? typeFee == null || discountBdt > typeFee : discountBdt > feeBdt)) return setError("The discount is more than the visit fee.");
    setSaving(true);
    setError("");
    try {
      if (needs.phone || needs.age) {
        await updatePatient(patient.id, { ...(needs.phone ? { phone: phone.trim() } : {}), ...(needs.age ? { ageYears: years } : {}) });
        setNeeds({ phone: false, age: false });
      }
      const b = { date, time, visitType: type, feeBdt, discountBdt, note };
      // Booking a cancelled or missed visit again confirms it.
      const again = edit && (edit.status === "cancelled" || edit.status === "no_show") ? { status: "confirmed" as const } : {};
      const a = edit ? await changeAppointment(edit.id, { ...b, ...again }) : await bookAppointment(chamberId, patient.id, b);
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
          requireContact
          onScan={(p) => choose(p)}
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
  const feeHint = type
    ? typeFee != null
      ? `Chamber fee for ${typeLabel(type).toLowerCase()}: ${typeFee} Tk`
      : "No chamber fee set for this visit"
    : VISIT_TYPES.map((t) => [typeLabel(t), chamberFee(chamber, t)] as const)
        .filter(([, f]) => f != null)
        .map(([t, f]) => `${t} ${f} Tk`)
        .join(" · ") || "No chamber fee set";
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
        {(needs.phone || needs.age) && (
          <div className="qd-two">
            {needs.phone && (
              <label>
                Mobile
                <input className="q-input" inputMode="tel" required autoFocus value={phone} placeholder="01711000000" onChange={(e) => setPhone(e.target.value)} />
              </label>
            )}
            {needs.age && (
              <label>
                Age (years)
                <input className="q-input" inputMode="numeric" required autoFocus={!needs.phone} value={age} onChange={(e) => setAge(e.target.value)} />
              </label>
            )}
          </div>
        )}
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
            {VISIT_TYPES.map((t) => (
              <button key={t} type="button" aria-pressed={type === t} className={type === t ? "is-on" : ""} onClick={() => pickType(type === t && !edit ? undefined : t)}>
                {typeLabel(t)}
              </button>
            ))}
          </span>
        </div>
        <div className="ap-type">
          <span>
            Visit fee
            <small>{feeHint}</small>
          </span>
          <span className="ap-fee">
            <input
              className="q-input"
              inputMode="numeric"
              aria-label="Visit fee in taka"
              value={fee}
              placeholder={type ? "0" : "Auto"}
              onChange={(e) => {
                const v = e.target.value.replace(/[^0-9]/g, "");
                setFee(v);
                setOwnFee(v !== "");
              }}
            />
            Tk
          </span>
        </div>
        <div className="ap-type">
          <span>
            Discount
            {payableFee != null && <small>Payable: {payableFee} Tk</small>}
          </span>
          <span className="ap-fee">
            <input className="q-input" inputMode="numeric" aria-label="Discount in taka" value={discount} placeholder="0" onChange={(e) => setDiscount(e.target.value.replace(/[^0-9]/g, ""))} />
            Tk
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
