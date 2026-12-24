import { useState, type FormEvent } from "react";
import { updatePatient } from "../api/client";
import type { Patient } from "../api/types";
import { Modal } from "../editor/visit/Modal";
import { useAuth } from "../lib/auth";
import { useToast } from "../lib/toast";
import { ReferrerInput, rememberReferrers } from "./ReferrerInput";
import { splitList } from "./timeline";

const BLOOD = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

/** Edits the patient's record. Only fields that were changed are sent. */
export function PatientEditDialog({ patient: p, onClose, onSaved }: { patient: Patient; onClose: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const { session } = useAuth();
  const chambers = session?.chambers ?? [];
  const [referredBy, setReferredBy] = useState(p.referredBy ?? []);
  const [start] = useState({
    chamberId: p.chamberId ?? "",
    name: p.name,
    phone: p.phone,
    ageYears: p.ageYears != null ? String(p.ageYears) : "",
    sex: p.sex.toLowerCase(),
    weightKg: p.weightKg ? String(p.weightKg) : "",
    heightCm: p.heightCm ? String(p.heightCm) : "",
    bloodGroup: p.bloodGroup,
    address: p.address,
    allergies: p.allergies.join(", "),
    conditions: p.conditions.join(", "),
    chronicMeds: p.chronicMeds.join(", "),
  });
  const [f, setF] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  type Key = keyof typeof start;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const num = (k: Key, max: number, whole: boolean) => {
      const v = f[k].trim();
      if (!v) return null;
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 && n <= max && (!whole || Number.isInteger(n)) ? n : undefined;
    };
    const age = num("ageYears", 130, true);
    const weight = num("weightKg", 400, false);
    const height = num("heightCm", 260, false);
    if (!f.name.trim()) return setError("Write the patient's name.");
    if (f.phone.trim() && !/^\+?[0-9 -]{6,16}$/.test(f.phone.trim())) return setError("Mobile number should be digits only, e.g. 01711000000.");
    if (age === undefined) return setError("Age should be a whole number of years.");
    if (weight === undefined) return setError("Weight should be a number in kg.");
    if (height === undefined) return setError("Height should be a number in cm.");

    const all = {
      name: f.name.trim(),
      phone: f.phone.trim(),
      ageYears: age,
      sex: f.sex,
      weightKg: weight,
      heightCm: height,
      bloodGroup: f.bloodGroup,
      address: f.address.trim(),
      allergies: splitList(f.allergies),
      conditions: splitList(f.conditions),
      chronicMeds: splitList(f.chronicMeds),
    };
    const changed: Record<string, unknown> = Object.fromEntries(Object.entries(all).filter(([k]) => f[k as Key] !== start[k as Key]));
    if (f.chamberId !== start.chamberId) changed.chamberId = f.chamberId || null;
    if (referredBy.join("\n") !== (p.referredBy ?? []).join("\n")) changed.referredBy = referredBy;
    if (!Object.keys(changed).length) return onClose();
    setBusy(true);
    setError("");
    try {
      await updatePatient(p.id, changed);
      rememberReferrers(referredBy);
      toast("Patient updated", "ok");
      onSaved();
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : "Could not save");
      setBusy(false);
    }
  };

  const text = (key: Key, label: string, extra: { placeholder?: string; inputMode?: "numeric" | "decimal" | "tel"; autoFocus?: boolean } = {}) => (
    <label className="field">
      <span>{label}</span>
      <input value={f[key]} autoComplete="off" {...extra} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
    </label>
  );
  const select = (key: Key, label: string, options: string[]) => (
    <label className="field">
      <span>{label}</span>
      <select value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })}>
        <option value="">Not recorded</option>
        {/* A stored value outside the list is kept, not lost. */}
        {[...new Set([...options, start[key]])].filter(Boolean).map((o) => (
          <option key={o} value={o}>
            {key === "sex" ? o.charAt(0).toUpperCase() + o.slice(1) : o}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Modal
      title="Edit patient"
      onClose={onClose}
      dismissable={!busy}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="pt-edit" className="btn" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <form id="pt-edit" className="pt-form" onSubmit={(e) => void submit(e)}>
        <div className="is-wide">{text("name", "Name *", { autoFocus: true })}</div>
        {text("phone", "Mobile", { inputMode: "tel" })}
        {text("ageYears", "Age (years)", { inputMode: "numeric" })}
        {select("sex", "Sex", ["male", "female", "other"])}
        {select("bloodGroup", "Blood group", BLOOD)}
        {text("weightKg", "Weight (kg)", { inputMode: "decimal" })}
        {text("heightCm", "Height (cm)", { inputMode: "decimal" })}
        <div className="is-wide">{text("address", "Address")}</div>
        <div className="is-wide field">
          <label htmlFor="pt-ref">
            <span>Referred by</span>
          </label>
          <ReferrerInput id="pt-ref" value={referredBy} onChange={setReferredBy} />
        </div>
        <label className="field">
          <span>Chamber</span>
          <select value={f.chamberId} onChange={(e) => setF({ ...f, chamberId: e.target.value })}>
            <option value="">Not set</option>
            {/* A chamber this doctor no longer has is kept, not lost. */}
            {start.chamberId && !chambers.some((c) => c.id === start.chamberId) && <option value={start.chamberId}>Another chamber</option>}
            {chambers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <div className="is-wide">{text("allergies", "Allergies", { placeholder: "Separate with commas" })}</div>
        <div className="is-wide">{text("conditions", "Conditions", { placeholder: "Separate with commas" })}</div>
        <div className="is-wide">{text("chronicMeds", "Regular medicines", { placeholder: "Separate with commas" })}</div>
        {error && (
          <p className="pt-error is-wide" role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
