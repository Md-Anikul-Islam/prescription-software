import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { onSignal } from "../../lib/realtime";
import { useToast } from "../../lib/toast";
import { createProfile, deleteProfile, listProfiles, setDefaultProfile } from "../api";
import { SheetPreview } from "../components/SheetPreview";
import { STARTERS } from "../defaults";
import { isShared, pickDefault } from "../pick";
import { samplePayload } from "../sample";
import type { PrintProfile, PrintProfileConfig } from "../types";
import { adminHost } from "../host";
import "../print-profiles.css";

/** Print profiles for each of the doctor's chambers: cards with a thumbnail, create, default, duplicate, delete. */
export function PrintProfilesPage() {
  const { session } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const chambers = useMemo(() => session?.chambers ?? [], [session?.chambers]);
  const [chamberId, setChamberId] = useState(session?.activeChamberId || chambers[0]?.id || "");
  const [profiles, setProfiles] = useState<PrintProfile[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);

  const chamber = chambers.find((c) => c.id === chamberId);
  const sample = useMemo(() => samplePayload(session?.doctor, chamber), [session?.doctor, chamber]);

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
    return onSignal(["layout"], () => void load());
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

  async function create(input: { chamberId: string; name: string; config: PrintProfileConfig }) {
    setBusy(true);
    try {
      const p = await createProfile(input);
      navigate(`/print-profiles/${p.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not create the profile", "err");
      setBusy(false);
    }
  }

  const inUse = profiles ? pickDefault(profiles) : null;
  const sorted = profiles ? [...profiles].sort((a, b) => Number(b === inUse) - Number(a === inUse)) : null;

  return (
    <div className="pp-page">
      <header className="pp-page-head">
        <div>
          <h1>Print profiles</h1>
          <p className="pp-muted">
            {adminHost() ? (
              <>How this doctor's prescriptions print: paper, header, patient section, body and footer. The default profile is used when they print.</>
            ) : (
              <>
                How your prescription prints in each chamber: paper, header, patient section, body and footer. The default profile is used when you
                print from the workbench.
              </>
            )}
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
          <button type="button" className="pp-btn is-primary" disabled={!chamberId || busy} onClick={() => setCreating(true)}>
            New profile
          </button>
        </div>
      </header>

      {error && (
        <p className="pp-error" role="alert">
          {error}
        </p>
      )}
      {sorted === null && <p className="pp-muted">Loading…</p>}
      {sorted?.length === 0 && !error && (
        <div className="pp-empty-state">
          <p>
            <strong>{chamber?.name ?? "This chamber"}</strong> has no print profile yet. Prescriptions print with the standard layout until {adminHost() ? "one is added" : "you add one"}.
          </p>
          <button type="button" className="pp-btn is-primary" disabled={busy} onClick={() => setCreating(true)}>
            Create the first profile
          </button>
        </div>
      )}

      {!!sorted?.length && (
        <ul className="pp-cards">
          {sorted.map((p) => {
            const shown = p.config.body.sections.filter((s) => s.show).length;
            const shared = isShared(p);
            const thumb = <SheetPreview cfg={p.config} data={sample} maxScale={0.6} />;
            return (
              <li key={p.id} className={`pp-card${p === inUse ? " is-default" : ""}`}>
                {shared ? (
                  <div className="pp-card-thumb is-static">{thumb}</div>
                ) : (
                  <button type="button" className="pp-card-thumb" aria-label={`Edit ${p.name}`} onClick={() => navigate(`/print-profiles/${p.id}`)}>
                    {thumb}
                  </button>
                )}
                <div className="pp-card-body">
                  <div className="pp-card-title">
                    <strong>{p.name}</strong>
                    {p === inUse && <span className="pp-badge">Default</span>}
                  </div>
                  {shared && (
                    <p className="pp-muted">
                      {adminHost() ? (
                        <>Shared profile of this chamber. {p === inUse ? "This doctor prints with it until they have their own." : "This doctor prints with their own default instead."}</>
                      ) : (
                        <>Set by the admin for this chamber. {p === inUse ? "You print with it until you make your own." : "You print with your own default instead."}</>
                      )}
                    </p>
                  )}
                  <p className="pp-muted">
                    {chamber?.name} · {p.config.page.paper === "custom" ? `${p.config.page.widthMm}×${p.config.page.heightMm} mm` : p.config.page.paper}{" "}
                    {p.config.page.orientation} · {p.config.page.mode === "pad" ? "pre-printed pad" : "blank page"}
                  </p>
                  <p className="pp-muted">
                    {p.config.body.columns === 2 ? "Two columns" : "One column"} · {shown} sections · updated {new Date(p.updatedAt).toLocaleDateString()}
                  </p>
                  <div className="pp-row">
                    {!shared && (
                      <button type="button" className="pp-btn is-primary is-small" onClick={() => navigate(`/print-profiles/${p.id}`)}>
                        Customise
                      </button>
                    )}
                    {!shared && !p.isDefault && (
                      <button
                        type="button"
                        className="pp-btn is-small"
                        disabled={busy}
                        onClick={() => void run(() => setDefaultProfile(p), `${p.name} is now the default`)}
                      >
                        Make default
                      </button>
                    )}
                    <button
                      type="button"
                      className="pp-btn is-small"
                      disabled={busy}
                      onClick={() => void create({ chamberId: p.chamberId, name: `${p.name} (copy)`, config: structuredClone(p.config) })}
                    >
                      {shared ? "Copy and customise" : "Duplicate"}
                    </button>
                    {!shared && (
                      <button
                        type="button"
                        className="pp-btn is-small is-danger"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm(`Delete the print profile "${p.name}"?`)) void run(() => deleteProfile(p), "Profile deleted");
                        }}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {creating && (
        <NewProfileDialog
          chambers={chambers}
          chamberId={chamberId}
          profiles={sorted ?? []}
          busy={busy}
          onCancel={() => setCreating(false)}
          onCreate={(input) => void create(input)}
        />
      )}
    </div>
  );
}

/**
 * Name the profile, pick the chamber and a starting point: a copy of an
 * existing profile (the chamber's default is picked first) or a starter layout.
 */
function NewProfileDialog({
  chambers,
  chamberId: initialChamber,
  profiles,
  busy,
  onCancel,
  onCreate,
}: {
  chambers: { id: string; name: string; paperDefault?: string | null }[];
  chamberId: string;
  profiles: PrintProfile[];
  busy: boolean;
  onCancel: () => void;
  onCreate: (input: { chamberId: string; name: string; config: PrintProfileConfig }) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [chamberId, setChamberId] = useState(initialChamber);
  const chamberName = chambers.find((c) => c.id === chamberId)?.name ?? "Chamber";
  const [name, setName] = useState(`${chamberName} profile`);
  const [nameTouched, setNameTouched] = useState(false);
  // Profiles are listed for the chamber on the page; copying works into any chamber.
  const defaultProfile = pickDefault(profiles);
  const [from, setFrom] = useState<string>(defaultProfile ? `p:${defaultProfile.id}` : "s:standard");

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  useEffect(() => {
    if (!nameTouched) setName(`${chamberName} profile`);
  }, [chamberName, nameTouched]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    let config: PrintProfileConfig;
    if (from.startsWith("p:")) {
      const p = profiles.find((x) => `p:${x.id}` === from);
      config = structuredClone(p!.config);
    } else {
      const starter = STARTERS.find((s) => `s:${s.key}` === from) ?? STARTERS[0];
      config = starter.build();
      const paper = chambers.find((c) => c.id === chamberId)?.paperDefault?.toLowerCase();
      if (starter.key === "standard" && paper === "a4") config.page.paper = "A4";
    }
    onCreate({ chamberId, name: name.trim(), config });
  }

  return (
    <dialog ref={ref} className="pp-dialog" aria-labelledby="pp-new-title" onCancel={onCancel} onClose={onCancel}>
      <form onSubmit={submit}>
        <h2 id="pp-new-title">New print profile</h2>
        <div className="pp-row pp-align-start">
          <label className="pp-field pp-grow">
            <span>Profile name</span>
            <input
              className="pp-input"
              value={name}
              maxLength={80}
              required
              autoFocus
              onChange={(e) => {
                setName(e.target.value);
                setNameTouched(true);
              }}
            />
          </label>
          <label className="pp-field">
            <span>Chamber</span>
            <select className="pp-input" value={chamberId} onChange={(e) => setChamberId(e.target.value)}>
              {chambers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <fieldset className="pp-starters">
          <legend>Start from</legend>
          {profiles.map((p) => (
            <label key={p.id} className={from === `p:${p.id}` ? "is-on" : ""}>
              <input type="radio" name="pp-from" checked={from === `p:${p.id}`} onChange={() => setFrom(`p:${p.id}`)} />
              <span>
                <strong>
                  Copy of {p.name}
                  {p === defaultProfile ? " (default)" : ""}
                </strong>
                <small>{isShared(p) ? "The chamber's shared profile, ready to customise" : `${adminHost() ? "This doctor's" : "Your"} existing profile, ready to customise`}</small>
              </span>
            </label>
          ))}
          {STARTERS.map((s) => (
            <label key={s.key} className={from === `s:${s.key}` ? "is-on" : ""}>
              <input type="radio" name="pp-from" checked={from === `s:${s.key}`} onChange={() => setFrom(`s:${s.key}`)} />
              <span>
                <strong>{s.label}</strong>
                <small>{s.hint}</small>
              </span>
            </label>
          ))}
        </fieldset>

        <div className="pp-dialog-foot">
          <button type="button" className="pp-btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="pp-btn is-primary" disabled={busy || !name.trim()}>
            {busy ? "Creating…" : "Create and customise"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
