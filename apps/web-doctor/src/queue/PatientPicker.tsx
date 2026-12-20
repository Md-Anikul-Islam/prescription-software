import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { createPatient, searchPatients } from "../api/client";
import type { Patient } from "../api/types";
import { patientFacts } from "../editor/visit/pastVisit";

/** Finds a patient or registers one, for a serial or an appointment. */
export function PatientPicker({
  chamberId,
  action,
  onRegistered,
  submitText,
}: {
  chamberId: string;
  /** The button (or note) beside a found patient. */
  action: (p: Patient) => ReactNode;
  onRegistered: (p: Patient) => void | Promise<void>;
  submitText: string;
}) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Patient[] | null>(null);
  const [form, setForm] = useState<{ name: string; phone: string; age: string; sex: string } | null>(null);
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
    if (age != null && !(age >= 0 && age <= 130)) return setError("Age should be a number of years.");
    if (form.phone.trim() && !/^\+?[0-9 -]{6,16}$/.test(form.phone.trim())) return setError("Mobile number should be digits only, e.g. 01711000000.");
    setSaving(true);
    try {
      await onRegistered(await createPatient({ name: form.name, phone: form.phone, ageYears: age, sex: form.sex, chamberId }));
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
          <input className="q-input" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label>
          Mobile
          <input className="q-input" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </label>
        <div className="qd-two">
          <label>
            Age (years)
            <input className="q-input" inputMode="numeric" value={form.age} onChange={(e) => setForm({ ...form, age: e.target.value })} />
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

  const digits = /^[+\d\s-]+$/.test(q.trim());
  return (
    <>
      <input className="q-input" type="search" autoFocus value={q} placeholder="Search by name or mobile number" aria-label="Search patients" onChange={(e) => setQ(e.target.value)} />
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
              <small>{[patientFacts(p), p.phone].filter(Boolean).join(" · ")}</small>
            </span>
            {action(p)}
          </li>
        ))}
      </ul>
      {found?.length === 0 && <p className="q-muted">No patient found.</p>}
      <button type="button" className="btn btn-ghost" onClick={() => (setError(""), setForm({ name: digits ? "" : q.trim(), phone: digits ? q.trim() : "", age: "", sex: "" }))}>
        + Register a new patient
      </button>
    </>
  );
}
