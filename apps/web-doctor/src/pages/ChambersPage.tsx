import { useState, type FormEvent } from "react";
import { createChamber } from "../api/client";
import { useAuth } from "../lib/auth";
import { useT } from "../lib/i18n";
import { useToast } from "../lib/toast";

/**
 * Doctor adds and reviews their chambers. New chambers are created on the API
 * and auto-assigned to this doctor; session refresh updates the header switcher.
 */
export function ChambersPage() {
  const { session, refresh, setChamber } = useAuth();
  const { toast } = useToast();
  const tr = useT();
  const chambers = session?.chambers || [];
  const clinicOk = Boolean(session?.user && (session.user as { clinicId?: string }).clinicId);

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [feeBdt, setFeeBdt] = useState("");
  const [paperDefault, setPaperDefault] = useState<"a4" | "a5">("a5");
  const [padAccent, setPadAccent] = useState("#0b5f4b");
  const [busy, setBusy] = useState(false);

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast("Chamber name is required", "err");
      return;
    }
    setBusy(true);
    try {
      const fee = feeBdt.trim() ? Number(feeBdt) : undefined;
      const created = await createChamber({
        name: name.trim(),
        address: address.trim() || undefined,
        phone: phone.trim() || undefined,
        feeBdt: fee != null && Number.isFinite(fee) ? fee : undefined,
        paperDefault,
        padAccent: padAccent || undefined,
      });
      setName("");
      setAddress("");
      setPhone("");
      setFeeBdt("");
      toast(`Chamber “${created.name}” added`, "ok");
      const next = await refresh();
      if (next?.chambers.some((c) => c.id === created.id)) {
        setChamber(created.id);
      }
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not add chamber", "err");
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
          before adding chambers.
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
            Add your practice locations. New chambers appear in the header switcher and can be assigned to
            assistants.
          </p>
        </div>
      </header>

      <form className="card chambers-create" onSubmit={(e) => void onCreate(e)}>
        <h2>Add chamber</h2>
        <div className="chambers-grid">
          <label className="field">
            <span>Name *</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="off" placeholder="e.g. Green Life Chamber" />
          </label>
          <label className="field">
            <span>Address</span>
            <input value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="off" />
          </label>
          <label className="field">
            <span>Phone</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="off" />
          </label>
          <label className="field">
            <span>Visit fee (BDT)</span>
            <input value={feeBdt} onChange={(e) => setFeeBdt(e.target.value)} inputMode="numeric" placeholder="e.g. 800" />
          </label>
          <label className="field">
            <span>Paper size</span>
            <select value={paperDefault} onChange={(e) => setPaperDefault(e.target.value === "a4" ? "a4" : "a5")}>
              <option value="a5">A5</option>
              <option value="a4">A4</option>
            </select>
          </label>
          <label className="field">
            <span>Pad colour</span>
            <input type="color" value={padAccent} onChange={(e) => setPadAccent(e.target.value)} />
          </label>
        </div>
        <div className="actions-row">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Adding…" : "Add chamber"}
          </button>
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
                  {session?.activeChamberId === c.id ? (
                    <span className="badge ok">Active</span>
                  ) : null}
                  <small className="muted">
                    {[c.address, c.phone, c.feeBdt ? `Fee ${c.feeBdt} BDT` : null].filter(Boolean).join(" · ") ||
                      "No address / fee set"}
                  </small>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setChamber(c.id)}>
                  Switch to this
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
