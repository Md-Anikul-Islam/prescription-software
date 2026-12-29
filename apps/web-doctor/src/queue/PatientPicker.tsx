import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { createPatient, getPatientByCode, searchPatients } from "../api/client";
import type { Patient } from "../api/types";
import { patientFacts } from "../editor/visit/pastVisit";
import { useAuth } from "../lib/auth";
import { isPatientBarcode, patientCode } from "../patients/patientCode";
import { ReferrerInput, rememberReferrers } from "../patients/ReferrerInput";
import { ScanButton } from "../scan/ScanButton";

/** Finds a patient or registers one, for a serial or an appointment. */
export function PatientPicker({
  chamberId,
  action,
  onScan,
  onRegistered,
  submitText,
  requireContact,
}: {
  chamberId: string;
  /** The button (or note) beside a found patient. */
  action: (p: Patient) => ReactNode;
  /** A scanned prescription: takes its patient without choosing from the list. */
  onScan: (p: Patient) => void;
  onRegistered: (p: Patient) => void | Promise<void>;
  submitText: string;
  /** Mobile number and age are needed too (booking an appointment). */
  requireContact?: boolean;
}) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Patient[] | null>(null);
  const { session } = useAuth();
  const chambers = session?.chambers ?? [];
  const [form, setForm] = useState<{ name: string; phone: string; age: string; sex: string; referredBy: string[]; chamberId: string } | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      searchPatients(q.trim(), { page: 1, take: 12 })
        .then((r) => live && (setFound(r.items), setError("")))
        .catch((e) => live && setError(e instanceof Error ? e.message : "Search failed"));
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q]);

  const register = async (e: FormEvent) => {
    e.preventDefault();
    if (!form || saving) return;
    const age = form.age.trim() ? Number(form.age) : undefined;
    if (!form.name.trim()) return setError("Write the patient's name.");
    if (requireContact && !form.phone.trim()) return setError("Write the patient's mobile number.");
    if (requireContact && age == null) return setError("Write the patient's age.");
    if (age != null && !(age >= 0 && age <= 130)) return setError("Age should be a number of years.");
    if (form.phone.trim() && !/^\+?[0-9 -]{6,16}$/.test(form.phone.trim())) return setError("Mobile number should be digits only, e.g. 01711000000.");
    setSaving(true);
    try {
      const p = await createPatient({ name: form.name, phone: form.phone, ageYears: age, sex: form.sex, chamberId: form.chamberId || chamberId, referredBy: form.referredBy });
      rememberReferrers(form.referredBy);
      await onRegistered(p);
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : "Could not add the patient");
    } finally {
      setSaving(false);
    }
  };

  if (form) {
    return (
      <form className="qd-form" onSubmit={register}>
        <label>
          Name
          <input className="q-input" autoFocus required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label>
          {requireContact ? "Mobile" : "Mobile (optional)"}
          <input className="q-input" inputMode="tel" required={requireContact} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </label>
        <div className="qd-two">
          <label>
            {requireContact ? "Age (years)" : "Age (years, optional)"}
            <input className="q-input" inputMode="numeric" required={requireContact} value={form.age} onChange={(e) => setForm({ ...form, age: e.target.value })} />
          </label>
          <label>
            Sex
            <select className="q-input" value={form.sex} onChange={(e) => setForm({ ...form, sex: e.target.value })}>
              <option value="">Not set</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </select>
          </label>
        </div>
        <div className="qd-two">
          <label>
            Referred by (optional)
            <ReferrerInput value={form.referredBy} onChange={(referredBy) => setForm({ ...form, referredBy })} />
          </label>
          <label>
            Chamber
            <select className="q-input" value={form.chamberId} onChange={(e) => setForm({ ...form, chamberId: e.target.value })}>
              {chambers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error && (
          <p className="q-error" role="alert">
            {error}
          </p>
        )}
        <div className="qd-foot">
          <button type="button" className="btn btn-secondary" onClick={() => setForm(null)}>
            Back to search
          </button>
          <button type="submit" className="btn" disabled={saving}>
            {saving ? "Saving…" : submitText}
          </button>
        </div>
      </form>
    );
  }

  // A USB scanner types the code and presses Enter.
  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    if (!isPatientBarcode(q)) return;
    getPatientByCode(q)
      .then(onScan)
      .catch((ex) => setError(ex instanceof Error ? ex.message : "Could not find this patient"));
  };

  const digits = /^[+\d\s-]+$/.test(q.trim());
  return (
    <>
      <form className="scan-search" role="search" onSubmit={submitCode}>
        <input className="q-input" type="search" autoFocus value={q} placeholder="Name, mobile or patient ID" aria-label="Search patients" onChange={(e) => setQ(e.target.value)} />
        <ScanButton onPatient={onScan} />
      </form>
      {error && (
        <p className="q-error" role="alert">
          {error}
        </p>
      )}
      <ul className="qd-list">
        {found?.map((p) => (
          <li key={p.id}>
            <span className="q-who">
              <strong>{p.name}</strong>
              <small>{[patientCode(p.patientNo), patientFacts(p), p.phone].filter(Boolean).join(" · ")}</small>
            </span>
            {action(p)}
          </li>
        ))}
      </ul>
      {found?.length === 0 && <p className="q-muted">No patient found.</p>}
      <button type="button" className="btn btn-ghost" onClick={() => (setError(""), setForm({ name: digits ? "" : q.trim(), phone: digits ? q.trim() : "", age: "", sex: "", referredBy: [], chamberId }))}>
        + Register a new patient
      </button>
    </>
  );
}
