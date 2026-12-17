import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  createAssistant,
  listAssistants,
  updateAssistant,
  type StaffUser,
} from "../api/client";
import { useAuth } from "../lib/auth";
import { useT } from "../lib/i18n";
import { useToast } from "../lib/toast";

/**
 * Doctor manages clinic assistants: create, assign chambers (own chambers only),
 * lock/unlock, set password. Same tasks exist on admin Users.
 */
export function AssistantsPage() {
  const { session } = useAuth();
  const { toast } = useToast();
  const tr = useT();
  const myChambers = session?.chambers || [];
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "locked">("all");
  const [rows, setRows] = useState<StaffUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [createChambers, setCreateChambers] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  const [assignFor, setAssignFor] = useState<StaffUser | null>(null);
  const [assignIds, setAssignIds] = useState<string[]>([]);

  const clinicOk = Boolean(session?.user && (session.user as { clinicId?: string }).clinicId);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listAssistants({ q, status, take: 100 });
      setRows(res.items);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not load assistants", "err");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [q, status, toast]);

  useEffect(() => {
    const t = window.setTimeout(() => void refresh(), 200);
    return () => window.clearTimeout(t);
  }, [refresh]);

  const myChamberSet = useMemo(() => new Set(myChambers.map((c) => c.id)), [myChambers]);

  const assistantsAlreadyOnChamber = useCallback(
    (chamberId: string, exceptUserId?: string) =>
      rows
        .filter(
          (u) =>
            u.id !== exceptUserId &&
            u.isActive &&
            u.chambers.some((c) => c.id === chamberId)
        )
        .map((u) => u.fullName),
    [rows]
  );

  const confirmSharedChamber = (chamberId: string, exceptUserId?: string) => {
    const names = assistantsAlreadyOnChamber(chamberId, exceptUserId);
    if (!names.length) return true;
    const chamberName = myChambers.find((c) => c.id === chamberId)?.name || "This chamber";
    const who =
      names.length === 1
        ? names[0]
        : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    return window.confirm(
      `${chamberName} already has assistant${names.length > 1 ? "s" : ""}: ${who}. Assign another assistant to this chamber anyway?`
    );
  };

  const toggleCreateChamber = (id: string) => {
    if (createChambers.includes(id)) {
      setCreateChambers((prev) => prev.filter((x) => x !== id));
      return;
    }
    if (!confirmSharedChamber(id)) return;
    setCreateChambers((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast("Assistant name is required", "err");
      return;
    }
    if (password.trim() && password.trim().length < 6) {
      toast("Password must be at least 6 characters", "err");
      return;
    }
    setCreating(true);
    try {
      await createAssistant({
        fullName: name.trim(),
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        password: password.trim() || undefined,
        chamberIds: createChambers,
      });
      setName("");
      setEmail("");
      setPhone("");
      setPassword("");
      setCreateChambers([]);
      toast("Assistant added", "ok");
      await refresh();
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not create assistant", "err");
    } finally {
      setCreating(false);
    }
  };

  const lockToggle = async (u: StaffUser) => {
    const locking = u.isActive;
    if (
      locking &&
      !window.confirm(
        `Lock ${u.fullName}? They cannot sign in until unlocked. The account is not deleted.`
      )
    ) {
      return;
    }
    setBusyId(u.id);
    try {
      await updateAssistant(u.id, { isActive: !locking });
      toast(locking ? "Assistant locked" : "Assistant unlocked", "ok");
      await refresh();
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Update failed", "err");
    } finally {
      setBusyId(null);
    }
  };

  const changePassword = async (u: StaffUser) => {
    const pwd = window.prompt(`New password for ${u.fullName} (min 6 characters)`);
    if (pwd == null) return;
    const trimmed = pwd.trim();
    if (trimmed.length < 6) {
      toast("Password must be at least 6 characters", "err");
      return;
    }
    const again = window.prompt("Confirm new password");
    if (again == null) return;
    if (again.trim() !== trimmed) {
      toast("Passwords do not match", "err");
      return;
    }
    setBusyId(u.id);
    try {
      await updateAssistant(u.id, { password: trimmed });
      toast("Password updated", "ok");
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Password update failed", "err");
    } finally {
      setBusyId(null);
    }
  };

  const openAssign = (u: StaffUser) => {
    setAssignFor(u);
    // Only pre-check chambers the doctor can manage.
    setAssignIds(u.chambers.filter((c) => myChamberSet.has(c.id)).map((c) => c.id));
  };

  const saveAssign = async () => {
    if (!assignFor) return;
    setBusyId(assignFor.id);
    try {
      await updateAssistant(assignFor.id, { chamberIds: assignIds });
      toast("Chambers updated", "ok");
      setAssignFor(null);
      await refresh();
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not assign chambers", "err");
    } finally {
      setBusyId(null);
    }
  };

  if (!clinicOk) {
    return (
      <div className="page assistants-page">
        <header className="page-head">
          <h1>{tr("navAssistants")}</h1>
        </header>
        <p className="muted">
          Your account is not linked to a clinic yet, so assistants cannot be managed here. Ask Super Admin
          to attach your doctor login to a clinic, or use clinic registration / invite.
        </p>
      </div>
    );
  }

  return (
    <div className="page assistants-page">
      <header className="page-head">
        <div>
          <h1>{tr("navAssistants")}</h1>
          <p className="muted">
            Add assistants for your clinic, assign them to chambers you work in, lock or unlock login, and set
            passwords. Admin can do the same from Users.
          </p>
        </div>
      </header>

      <form className="card assistants-create" onSubmit={onCreate}>
        <h2>Add assistant</h2>
        <div className="assistants-grid">
          <label className="field">
            <span>Name *</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="off" />
          </label>
          <label className="field">
            <span>Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
          </label>
          <label className="field">
            <span>Phone</span>
            <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="off" />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              autoComplete="new-password"
              placeholder="Min 6 characters"
            />
          </label>
        </div>
        <fieldset className="assistants-chambers">
          <legend>Chambers (yours only)</legend>
          {myChambers.length === 0 ? (
            <p className="muted small">No chambers on your account — assign chambers after creation, or ask admin.</p>
          ) : (
            <div className="chip-row">
              {myChambers.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`chip ${createChambers.includes(c.id) ? "active" : ""}`}
                  onClick={() => toggleCreateChamber(c.id)}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}
        </fieldset>
        <div className="actions-row">
          <button type="submit" className="btn btn-primary" disabled={creating}>
            {creating ? "Creating…" : "Create assistant"}
          </button>
        </div>
      </form>

      <div className="card assistants-list">
        <div className="list-toolbar">
          <label className="field grow">
            <span>Search</span>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, email, phone…"
            />
          </label>
          <label className="field">
            <span>Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="locked">Locked</option>
            </select>
          </label>
        </div>

        {loading ? <p className="muted">Loading…</p> : null}
        {!loading && rows.length === 0 ? <p className="muted">No assistants yet.</p> : null}

        <ul className="assistants-rows">
          {rows.map((u) => {
            const otherChambers = u.chambers.filter((c) => !myChamberSet.has(c.id));
            return (
              <li key={u.id} className={!u.isActive ? "is-locked" : ""}>
                <div className="assistants-row-main">
                  <strong>{u.fullName}</strong>
                  <span className={`badge ${u.isActive ? "ok" : "bad"}`}>{u.isActive ? "Active" : "Locked"}</span>
                  <small className="muted">
                    {[u.email, u.phone].filter(Boolean).join(" · ") || "No email/phone"}
                  </small>
                  <small className="muted">
                    Chambers:{" "}
                    {u.chambers.length
                      ? u.chambers.map((c) => c.name).join(", ")
                      : "—"}
                    {otherChambers.length
                      ? ` (includes ${otherChambers.length} outside your chambers — kept when you save)`
                      : ""}
                  </small>
                </div>
                <div className="assistants-row-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busyId === u.id}
                    onClick={() => void lockToggle(u)}
                  >
                    {u.isActive ? "Lock" : "Unlock"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busyId === u.id}
                    onClick={() => void changePassword(u)}
                  >
                    Change password
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busyId === u.id || myChambers.length === 0}
                    onClick={() => openAssign(u)}
                  >
                    Assign chambers
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {assignFor ? (
        <div className="rxe-modal-root">
          <div className="rxe-backdrop" onClick={() => setAssignFor(null)} />
          <div className="card assistants-assign-dialog" role="dialog" aria-modal="true">
            <h2>Assign chambers — {assignFor.fullName}</h2>
            <p className="muted small">
              You can only toggle chambers you work in. Other clinic chambers already on this assistant stay
              unchanged.
            </p>
            <div className="chip-row">
              {myChambers.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`chip ${assignIds.includes(c.id) ? "active" : ""}`}
                  onClick={() => {
                    if (assignIds.includes(c.id)) {
                      setAssignIds((prev) => prev.filter((x) => x !== c.id));
                      return;
                    }
                    // Warn only when newly adding a chamber this assistant did not already have.
                    const alreadyHad = assignFor.chambers.some((x) => x.id === c.id);
                    if (!alreadyHad && !confirmSharedChamber(c.id, assignFor.id)) return;
                    setAssignIds((prev) => (prev.includes(c.id) ? prev : [...prev, c.id]));
                  }}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <div className="actions-row">
              <button type="button" className="btn btn-primary" disabled={busyId === assignFor.id} onClick={() => void saveAssign()}>
                Save
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setAssignFor(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
