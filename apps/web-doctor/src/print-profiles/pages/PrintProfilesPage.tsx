import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { useToast } from "../../lib/toast";
import { createProfile, deleteProfile, listProfiles, setDefaultProfile } from "../api";
import { defaultConfig } from "../defaults";
import type { PrintProfile } from "../types";
import "../print-profiles.css";

/** Print profiles for each of the doctor's chambers: list, create, default, duplicate, delete. */
export function PrintProfilesPage() {
  const { session } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const chambers = session?.chambers ?? [];
  const [chamberId, setChamberId] = useState(session?.activeChamberId || chambers[0]?.id || "");
  const [profiles, setProfiles] = useState<PrintProfile[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!chamberId) return;
    setError("");
    try {
      setProfiles(await listProfiles(chamberId));
    } catch (e) {
      setProfiles([]);
      setError(e instanceof Error ? e.message : "Could not load print profiles");
    }
  }, [chamberId]);

  useEffect(() => {
    setProfiles(null);
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>, done?: string) {
    setBusy(true);
    try {
      await action();
      if (done) toast(done, "ok");
      await load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Something went wrong", "err");
    } finally {
      setBusy(false);
    }
  }

  async function createNew(from?: PrintProfile) {
    setBusy(true);
    try {
      const chamber = chambers.find((c) => c.id === chamberId);
      const cfg = from ? structuredClone(from.config) : defaultConfig();
      if (!from && chamber?.paperDefault?.toLowerCase() === "a4") cfg.page.paper = "A4";
      const p = await createProfile({
        chamberId,
        name: from ? `${from.name} (copy)` : `${chamber?.name || "Chamber"} profile`,
        config: cfg,
      });
      navigate(`/print-profiles/${p.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not create the profile", "err");
      setBusy(false);
    }
  }

  return (
    <div className="pp-page">
      <header className="pp-page-head">
        <div>
          <h1>Print profiles</h1>
          <p className="pp-muted">
            How your prescription prints in each chamber: paper, header, patient section, body and footer. The default
            profile is used when you print from the workbench.
          </p>
        </div>
        <div className="pp-row">
          <label className="pp-inline">
            Chamber
            <select className="pp-input" value={chamberId} onChange={(e) => setChamberId(e.target.value)}>
              {chambers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="pp-btn is-primary" disabled={!chamberId || busy} onClick={() => void createNew()}>
            New profile
          </button>
        </div>
      </header>

      {error && (
        <p className="pp-error" role="alert">
          {error}
        </p>
      )}
      {profiles === null && <p className="pp-muted">Loading…</p>}
      {profiles?.length === 0 && !error && (
        <div className="pp-empty-state">
          <p>No print profile for this chamber yet. Prescriptions print with the classic pad until you add one.</p>
          <button type="button" className="pp-btn is-primary" disabled={busy} onClick={() => void createNew()}>
            Create the first profile
          </button>
        </div>
      )}

      {!!profiles?.length && (
        <ul className="pp-profile-list">
          {profiles.map((p) => (
            <li key={p.id}>
              <div className="pp-profile-main">
                <strong>{p.name}</strong>
                {p.isDefault && <span className="pp-badge">Default</span>}
                <span className="pp-muted">
                  {p.config.page.paper === "custom" ? `${p.config.page.widthMm}×${p.config.page.heightMm} mm` : p.config.page.paper}
                  {" · "}
                  {p.config.page.mode === "pad" ? "pre-printed pad" : "blank page"}
                  {" · "}updated {new Date(p.updatedAt).toLocaleDateString()}
                </span>
              </div>
              <div className="pp-row">
                <button type="button" className="pp-btn is-primary" onClick={() => navigate(`/print-profiles/${p.id}`)}>
                  Edit
                </button>
                {!p.isDefault && (
                  <button type="button" className="pp-btn" disabled={busy} onClick={() => void run(() => setDefaultProfile(p), `${p.name} is now the default`)}>
                    Make default
                  </button>
                )}
                <button type="button" className="pp-btn" disabled={busy} onClick={() => void createNew(p)}>
                  Duplicate
                </button>
                <button
                  type="button"
                  className="pp-btn is-danger"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(`Delete the print profile "${p.name}"?`)) void run(() => deleteProfile(p), "Profile deleted");
                  }}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
