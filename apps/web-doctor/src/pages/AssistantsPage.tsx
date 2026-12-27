import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  createAssistant,
  listAssistants,
  updateAssistant,
  type StaffUser,
} from "../api/client";
import { useAuth } from "../lib/auth";
import { getDialog, useDialog } from "../lib/dialog";
import { useT } from "../lib/i18n";
import { useToast } from "../lib/toast";

type ChamberOpt = { id: string; name: string };

/**
 * Multi-select dropdown for chambers. Ctrl/Cmd-click (or Shift) to pick several.
 * Confirms when newly selecting a chamber that already has other assistants.
 */
function ChamberMultiSelect({
  chambers,
  value,
  onChange,
  disabled,
  exceptUserId,
  knownOnUser,
  assistantsAlreadyOnChamber,
}: {
  chambers: ChamberOpt[];
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  exceptUserId?: string;
  /** Chamber ids this assistant already had (skip confirm for those). */
  knownOnUser?: string[];
  assistantsAlreadyOnChamber: (chamberId: string, exceptUserId?: string) => string[];
}) {
  const myChambers = chambers;

  const confirmShared = async (chamberId: string) => {
    const names = assistantsAlreadyOnChamber(chamberId, exceptUserId);
    if (!names.length) return true;
    const chamberName = myChambers.find((c) => c.id === chamberId)?.name || "This chamber";
    const who =
      names.length === 1
        ? names[0]
        : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    return getDialog().confirm(
      `${chamberName} already has assistant${names.length > 1 ? "s" : ""}: ${who}. Assign another assistant to this chamber anyway?`,
      { title: "Chamber already assigned", confirmText: "Assign anyway" }
    );
  };

  const onSelectChange = (e: ChangeEvent<HTMLSelectElement>) => {
    const next = Array.from(e.target.selectedOptions).map((o) => o.value);
    const known = new Set(knownOnUser || []);
    const added = next.filter((id) => !value.includes(id));
    const selectEl = e.target;
    void (async () => {
      for (const id of added) {
        if (known.has(id)) continue;
        if (!(await confirmShared(id))) {
          for (const opt of Array.from(selectEl.options)) {
            opt.selected = value.includes(opt.value);
          }
          return;
        }
      }
      onChange(next);
    })();
  };

  if (!chambers.length) {
    return (
      <p className="muted small">No chambers on your account — add chambers first, then assign.</p>
    );
  }

  return (
    <div className="chamber-multi">
      <select
        multiple
        className="chamber-multi-select"
        value={value}
        disabled={disabled}
        onChange={onSelectChange}
        aria-label="Chambers"
        size={Math.min(6, Math.max(3, chambers.length))}
      >
        {chambers.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <p className="muted small">
        Hold Ctrl (Windows) or ⌘ (Mac) to select multiple.
        {value.length ? ` Selected: ${value.length}.` : " None selected."}
      </p>
    </div>
  );
}

/**
 * Doctor manages clinic assistants: create, assign chambers (own chambers only),
 * lock/unlock, set password. Same tasks exist on admin Users.
 */
export function AssistantsPage() {
  const { session, refresh: refreshSession } = useAuth();
  const { toast } = useToast();
  const dialog = useDialog();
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

  // Keep list + chamber options in sync across web/desktop (same as chambers).
  useEffect(() => {
    let last = 0;
    const pull = () => {
      const now = Date.now();
      if (now - last < 1500) return;
      last = now;
      void refreshSession();
      void refresh();
    };
    const onVis = () => {
      if (document.visibilityState === "visible") pull();
    };
    const onAssistants = () => pull();
    window.addEventListener("focus", pull);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("cos:assistants-changed", onAssistants);
    const timer = window.setInterval(pull, 12000);
    return () => {
      window.removeEventListener("focus", pull);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("cos:assistants-changed", onAssistants);
      window.clearInterval(timer);
    };
  }, [refresh, refreshSession]);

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
    if (!createChambers.length) {
      toast("Assign at least one chamber", "err");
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
      window.dispatchEvent(new CustomEvent("cos:assistants-changed"));
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not create assistant", "err");
    } finally {
      setCreating(false);
    }
  };

  const lockToggle = async (u: StaffUser) => {
    const locking = u.isActive;
    if (locking) {
      const ok = await dialog.confirm(
        `Lock ${u.fullName}? They cannot sign in until unlocked. The account is not deleted.`,
        { title: "Lock assistant", confirmText: "Lock", danger: true }
      );
      if (!ok) return;
    }
    setBusyId(u.id);
    try {
      await updateAssistant(u.id, { isActive: !locking });
      toast(locking ? "Assistant locked" : "Assistant unlocked", "ok");
      await refresh();
      window.dispatchEvent(new CustomEvent("cos:assistants-changed"));
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Update failed", "err");
    } finally {
      setBusyId(null);
    }
  };

  const changePassword = async (u: StaffUser) => {
    const pwd = await dialog.prompt(`New password for ${u.fullName} (min 6 characters)`, {
      title: "Change password",
      confirmText: "Next",
      placeholder: "Min 6 characters",
    });
    if (pwd == null) return;
    const trimmed = pwd.trim();
    if (trimmed.length < 6) {
      toast("Password must be at least 6 characters", "err");
      return;
    }
    const again = await dialog.prompt("Confirm new password", {
      title: "Confirm password",
      confirmText: "Save",
      placeholder: "Repeat password",
    });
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
    setAssignIds(u.chambers.filter((c) => myChamberSet.has(c.id)).map((c) => c.id));
  };

  const saveAssign = async () => {
    if (!assignFor) return;
    const keptOutside = assignFor.chambers.filter((c) => !myChamberSet.has(c.id));
    if (!assignIds.length && !keptOutside.length) {
      toast("Assistants must keep at least one chamber", "err");
      return;
    }
    setBusyId(assignFor.id);
    try {
      const updated = await updateAssistant(assignFor.id, { chamberIds: assignIds });
      // Optimistic row update so multi-chamber names show immediately (no manual refresh).
      setRows((prev) =>
        prev.map((row) =>
          row.id === updated.id
            ? { ...row, chambers: updated.chambers || row.chambers }
            : row
        )
      );
      toast("Chambers updated", "ok");
      setAssignFor(null);
      await refresh();
      window.dispatchEvent(new CustomEvent("cos:assistants-changed"));
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not assign chambers", "err");
    } finally {
      setBusyId(null);
    }
  };

  const deassignChamber = async (u: StaffUser, chamberId: string) => {
    const chamberName =
      u.chambers.find((c) => c.id === chamberId)?.name ||
      myChambers.find((c) => c.id === chamberId)?.name ||
      "this chamber";
    const ok = await dialog.confirm(
      `De-assign ${u.fullName} from “${chamberName}”?`,
      { title: "De-assign chamber", confirmText: "De-assign", danger: true }
    );
    if (!ok) return;
    const remaining = u.chambers.filter((c) => c.id !== chamberId);
    if (!remaining.length) {
      toast("Assistants must keep at least one chamber", "err");
      return;
    }
    const nextMine = u.chambers
      .filter((c) => myChamberSet.has(c.id) && c.id !== chamberId)
      .map((c) => c.id);
    setBusyId(u.id);
    try {
      const updated = await updateAssistant(u.id, { chamberIds: nextMine });
      setRows((prev) =>
        prev.map((row) =>
          row.id === updated.id ? { ...row, chambers: updated.chambers || row.chambers } : row
        )
      );
      toast(`De-assigned from ${chamberName}`, "ok");
      await refresh();
      window.dispatchEvent(new CustomEvent("cos:assistants-changed"));
    } catch (ex) {
      toast(ex instanceof Error ? ex.message : "Could not de-assign chamber", "err");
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
          <ChamberMultiSelect
            chambers={myChambers}
            value={createChambers}
            onChange={setCreateChambers}
            disabled={creating}
            assistantsAlreadyOnChamber={assistantsAlreadyOnChamber}
          />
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
                  {u.isActive && u.online && <span className="badge ok">Online now</span>}
                  <small className="muted">
                    {[u.email, u.phone].filter(Boolean).join(" · ") || "No email/phone"}
                  </small>
                  <div className="assistants-chamber-chips">
                    {u.chambers.filter((c) => myChamberSet.has(c.id)).length === 0 ? (
                      <small className="muted">No chambers assigned (yours)</small>
                    ) : (
                      u.chambers
                        .filter((c) => myChamberSet.has(c.id))
                        .map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            className="chip assistants-deassign-chip"
                            disabled={busyId === u.id}
                            title={`De-assign from ${c.name}`}
                            onClick={() => void deassignChamber(u, c.id)}
                          >
                            {c.name}
                            <span aria-hidden="true"> ×</span>
                          </button>
                        ))
                    )}
                    {otherChambers.length ? (
                      <small className="muted">
                        +{otherChambers.length} outside your chambers (kept)
                      </small>
                    ) : null}
                  </div>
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
              Choose one or more chambers you work in. Other clinic chambers already on this assistant stay
              unchanged.
            </p>
            <ChamberMultiSelect
              chambers={myChambers}
              value={assignIds}
              onChange={setAssignIds}
              disabled={busyId === assignFor.id}
              exceptUserId={assignFor.id}
              knownOnUser={assignFor.chambers.map((c) => c.id)}
              assistantsAlreadyOnChamber={assistantsAlreadyOnChamber}
            />
            <div className="actions-row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={busyId === assignFor.id}
                onClick={() => void saveAssign()}
              >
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
