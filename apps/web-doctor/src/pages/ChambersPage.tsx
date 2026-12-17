import { useState, type FormEvent } from "react";
import { createChamber, deleteChamber, updateChamber, type CreateChamberBody } from "../api/client";
import type { Chamber } from "../api/types";
import { useAuth } from "../lib/auth";
import { useT } from "../lib/i18n";
import { useToast } from "../lib/toast";

type FormState = {
  name: string;
  address: string;
  phone: string;
  feeBdt: string;
  paperDefault: "a4" | "a5";
  padAccent: string;
};

const emptyForm = (): FormState => ({
  name: "",
  address: "",
  phone: "",
  feeBdt: "",
  paperDefault: "a5",
  padAccent: "#0b5f4b",
});

function formFromChamber(c: Chamber): FormState {
  return {
    name: c.name,
    address: c.address || "",
    phone: c.phone || "",
    feeBdt: c.feeBdt ? String(c.feeBdt) : "",
    paperDefault: c.paperDefault === "a4" ? "a4" : "a5",
    padAccent: c.padAccent || "#0b5f4b",
  };
}

function bodyFromForm(f: FormState): CreateChamberBody {
  const fee = f.feeBdt.trim() ? Number(f.feeBdt) : undefined;
  return {
    name: f.name.trim(),
    address: f.address.trim() || undefined,
    phone: f.phone.trim() || undefined,
    feeBdt: fee != null && Number.isFinite(fee) ? fee : undefined,
    paperDefault: f.paperDefault,
    padAccent: f.padAccent || undefined,
  };
}

/**
 * Doctor add / edit / delete chambers. Delete soft-deactivates and unlinks;
 * session refresh updates the header switcher.
 */
export function ChambersPage() {
  const { session, refresh, setChamber } = useAuth();
  const { toast } = useToast();
  const tr = useT();
  const chambers = session?.chambers || [];
  const clinicOk = Boolean(session?.user && (session.user as { clinicId?: string }).clinicId);

  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
        if (next?.chambers.some((c) => c.id === created.id)) {
          setChamber(created.id);
        }
        resetForm();
        setBusy(false);
        return;
      }
      resetForm();
      await refresh();
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not save chamber", "err");
    } finally {
      setBusy(false);
    }
  };

  const onDelete = async (c: Chamber) => {
    if (
      !window.confirm(
        `Delete chamber “${c.name}”? It will be deactivated and removed from your list. Past prescriptions stay in history.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await deleteChamber(c.id);
      if (editingId === c.id) resetForm();
      toast(`Chamber “${c.name}” deleted`, "ok");
      const next = await refresh();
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
            <span>Visit fee (BDT)</span>
            <input
              value={form.feeBdt}
              onChange={(e) => setField("feeBdt", e.target.value)}
              inputMode="numeric"
              placeholder="e.g. 800"
            />
          </label>
          <label className="field">
            <span>Paper size</span>
            <select
              value={form.paperDefault}
              onChange={(e) => setField("paperDefault", e.target.value === "a4" ? "a4" : "a5")}
            >
              <option value="a5">A5</option>
              <option value="a4">A4</option>
            </select>
          </label>
          <label className="field">
            <span>Pad colour</span>
            <input type="color" value={form.padAccent} onChange={(e) => setField("padAccent", e.target.value)} />
          </label>
        </div>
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
                    {[c.address, c.phone, c.feeBdt ? `Fee ${c.feeBdt} BDT` : null].filter(Boolean).join(" · ") ||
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
