import { useEffect, useState, type FormEvent } from "react";
import { createChamber, deleteChamber, getClinicName, renameClinic, updateChamber, type CreateChamberBody } from "../api/client";
import type { Chamber } from "../api/types";
import { useAuth } from "../lib/auth";
import { useDialog } from "../lib/dialog";
import { useT } from "../lib/i18n";
import { useToast } from "../lib/toast";

type FormState = {
  name: string;
  address: string;
  phone: string;
  feeBdt: string;
  feeFollowupBdt: string;
  feeReportBdt: string;
};

const emptyForm = (): FormState => ({
  name: "",
  address: "",
  phone: "",
  feeBdt: "",
  feeFollowupBdt: "",
  feeReportBdt: "",
});

function formFromChamber(c: Chamber): FormState {
  return {
    name: c.name,
    address: c.address || "",
    phone: c.phone || "",
    feeBdt: c.feeBdt ? String(c.feeBdt) : "",
    feeFollowupBdt: c.feeFollowupBdt != null ? String(c.feeFollowupBdt) : "",
    feeReportBdt: c.feeReportBdt != null ? String(c.feeReportBdt) : "",
  };
}

/** Whole taka, or null when the box is empty. */
const taka = (raw: string) => {
  const n = raw.trim() ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= 0 ? n : null;
};

function bodyFromForm(f: FormState): CreateChamberBody {
  const fee = f.feeBdt.trim() ? Number(f.feeBdt) : undefined;
  return {
    name: f.name.trim(),
    address: f.address.trim() || undefined,
    phone: f.phone.trim() || undefined,
    feeBdt: fee != null && Number.isFinite(fee) ? fee : undefined,
    // Empty = same as the new-patient fee.
    feeFollowupBdt: taka(f.feeFollowupBdt),
    feeReportBdt: taka(f.feeReportBdt),
  };
}

/**
 * Doctor add / edit / delete chambers. Delete soft-deactivates and unlinks;
 * session refresh updates the header switcher.
 */
export function ChambersPage() {
  const { session, refresh, setChamber } = useAuth();
  const { toast } = useToast();
  const dialog = useDialog();
  const tr = useT();
  const chambers = session?.chambers || [];
  const clinicOk = Boolean(session?.user && (session.user as { clinicId?: string }).clinicId);

  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [clinicName, setClinicName] = useState("");
  const [clinicBusy, setClinicBusy] = useState(false);

  useEffect(() => {
    void refresh();
    void getClinicName()
      .then((clinic) => setClinicName(clinic.name))
      .catch(() => undefined);
  }, [refresh]);

  const saveClinicName = async (e: FormEvent) => {
    e.preventDefault();
    const name = clinicName.trim();
    if (!name) {
      toast("Clinic name is required", "err");
      return;
    }
    setClinicBusy(true);
    try {
      const clinic = await renameClinic(name);
      setClinicName(clinic.name);
      toast(`Clinic renamed to “${clinic.name}”`, "ok");
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not rename clinic", "err");
    } finally {
      setClinicBusy(false);
    }
  };

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const resetForm = () => {
    setForm(emptyForm());
    setEditingId(null);
  };

  const startEdit = (c: Chamber) => {
    setEditingId(c.id);
    setForm(formFromChamber(c));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast("Chamber name is required", "err");
      return;
    }
    setBusy(true);
    try {
      const body = bodyFromForm(form);
      if (editingId) {
        const updated = await updateChamber(editingId, body);
        toast(`Chamber “${updated.name}” updated`, "ok");
      } else {
        const created = await createChamber(body);
        toast(`Chamber “${created.name}” added`, "ok");
        const next = await refresh();
        window.dispatchEvent(new CustomEvent("cos:chambers-changed"));
        if (next?.chambers.some((c) => c.id === created.id)) {
          setChamber(created.id);
        }
        resetForm();
        setBusy(false);
        return;
      }
      resetForm();
      await refresh();
      window.dispatchEvent(new CustomEvent("cos:chambers-changed"));
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not save chamber", "err");
    } finally {
      setBusy(false);
    }
  };

  const onDelete = async (c: Chamber) => {
    const ok = await dialog.confirm(
      `Delete chamber “${c.name}”? It will be deactivated and removed from your list. Past prescriptions stay in history.`,
      { title: "Delete chamber", confirmText: "Delete", danger: true }
    );
    if (!ok) return;
    setBusy(true);
    try {
      await deleteChamber(c.id);
      if (editingId === c.id) resetForm();
      toast(`Chamber “${c.name}” deleted`, "ok");
      const next = await refresh();
      window.dispatchEvent(new CustomEvent("cos:chambers-changed"));
      if (session?.activeChamberId === c.id) {
        const fallback = next?.chambers[0]?.id;
        if (fallback) setChamber(fallback);
      }
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not delete chamber", "err");
    } finally {
      setBusy(false);
    }
  };

  if (!clinicOk) {
    return (
      <div className="page chambers-page">
        <header className="page-head">
          <h1>{tr("navChambers")}</h1>
        </header>
        <p className="muted">
          Your account is not linked to a clinic yet. Ask Super Admin to attach your doctor login to a clinic
          before managing chambers.
        </p>
      </div>
    );
  }

  return (
    <div className="page chambers-page">
      <header className="page-head">
        <div>
          <h1>{tr("navChambers")}</h1>
          <p className="muted">
            Add, edit, or delete your practice locations. They appear in the header switcher and can be assigned to
            assistants.
          </p>
        </div>
      </header>

      <form className="card chambers-create" onSubmit={(e) => void saveClinicName(e)}>
        <h2>Clinic name</h2>
        <p className="muted">This is the clinic name. The first chamber starts as Default chamber, and you can rename either one.</p>
        <div className="chambers-grid">
          <label className="field">
            <span>Clinic name *</span>
            <input value={clinicName} onChange={(e) => setClinicName(e.target.value)} required />
          </label>
        </div>
        <button type="submit" disabled={clinicBusy}>{clinicBusy ? "Saving…" : "Save clinic name"}</button>
      </form>

      <form className="card chambers-create" onSubmit={(e) => void onSubmit(e)}>
        <h2>{editingId ? "Edit chamber" : "Add chamber"}</h2>
        <div className="chambers-grid">
          <label className="field">
            <span>Name *</span>
            <input
              value={form.name}
              onChange={(e) => setField("name", e.target.value)}
              required
              autoComplete="off"
              placeholder="e.g. Green Life Chamber"
            />
          </label>
          <label className="field">
            <span>Address</span>
            <input value={form.address} onChange={(e) => setField("address", e.target.value)} autoComplete="off" />
          </label>
          <label className="field">
            <span>Phone</span>
            <input
              value={form.phone}
              onChange={(e) => setField("phone", e.target.value)}
              inputMode="tel"
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span>New patient fee (BDT)</span>
            <input
              value={form.feeBdt}
              onChange={(e) => setField("feeBdt", e.target.value)}
              inputMode="numeric"
              placeholder="e.g. 800"
            />
          </label>
          <label className="field">
            <span>Follow-up fee (BDT)</span>
            <input
              value={form.feeFollowupBdt}
              onChange={(e) => setField("feeFollowupBdt", e.target.value)}
              inputMode="numeric"
              placeholder={form.feeBdt.trim() ? `Same as new: ${form.feeBdt.trim()}` : "e.g. 500"}
            />
          </label>
          <label className="field">
            <span>Report fee (BDT)</span>
            <input
              value={form.feeReportBdt}
              onChange={(e) => setField("feeReportBdt", e.target.value)}
              inputMode="numeric"
              placeholder={form.feeBdt.trim() ? `Same as new: ${form.feeBdt.trim()}` : "e.g. 300"}
            />
          </label>
        </div>
        <p className="muted small" style={{ marginTop: 8 }}>
          Paper size (A4/A5) is chosen in the Rx editor for the active chamber.
        </p>
        <div className="actions-row">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Saving…" : editingId ? "Save changes" : "Add chamber"}
          </button>
          {editingId ? (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={resetForm}>
              Cancel edit
            </button>
          ) : null}
        </div>
      </form>

      <div className="card chambers-list">
        <h2>Your chambers</h2>
        {chambers.length === 0 ? (
          <p className="muted">No chambers yet — add one above.</p>
        ) : (
          <ul className="chambers-rows">
            {chambers.map((c) => (
              <li key={c.id}>
                <div className="chambers-row-main">
                  <strong>{c.name}</strong>
                  {session?.activeChamberId === c.id ? <span className="badge ok">Active</span> : null}
                  <small className="muted">
                    {[c.address, c.phone, c.feeBdt ? `Fee ${[c.feeBdt, c.feeFollowupBdt ?? c.feeBdt, c.feeReportBdt ?? c.feeBdt].join(" / ")} BDT (new / follow-up / report)` : null].filter(Boolean).join(" · ") ||
                      "No address / fee set"}
                  </small>
                </div>
                <div className="chambers-row-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setChamber(c.id)}>
                    Switch
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => startEdit(c)}>
                    Edit
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void onDelete(c)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
