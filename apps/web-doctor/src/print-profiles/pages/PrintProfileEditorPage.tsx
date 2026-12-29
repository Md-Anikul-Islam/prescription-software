import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { SIGNATURE_EVENT } from "../../lib/doctorSignature";
import { useToast } from "../../lib/toast";
import { getProfile, setDefaultProfile, updateProfile } from "../api";
import { BandTab, PageTab, PatientTab } from "../components/tabs";
import { BodyTab } from "../components/BodyTab";
import type { Update } from "../components/fields";
import { SheetPreview } from "../components/SheetPreview";
import { pageSizeMm } from "../defaults";
import { printWithProfile } from "../print";
import { samplePayload } from "../sample";
import type { PrintProfile, PrintProfileConfig } from "../types";
import { adminHost } from "../host";
import "../print-profiles.css";

const TABS = [
  { key: "page", label: "1. Page" },
  { key: "header", label: "2. Header" },
  { key: "patient", label: "3. Patient" },
  { key: "body", label: "4. Body" },
  { key: "footer", label: "5. Footer" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

/** Five-tab print profile editor with a live preview of the printed page. */
export function PrintProfileEditorPage() {
  const { id = "" } = useParams();
  const { session } = useAuth();
  const { toast } = useToast();
  const [profile, setProfile] = useState<PrintProfile | null>(null);
  const [cfg, setCfg] = useState<PrintProfileConfig | null>(null);
  const [name, setName] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<TabKey>("page");
  /** Body section open in the drawer (also outlined in the preview). */
  const [editingId, setEditingId] = useState<string | null>(null);
  /** Part being styled (title, note…), marked in the preview: in the open section, or in every section. */
  const [partHl, setPartHl] = useState<string | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    let alive = true;
    getProfile(id)
      .then((p) => {
        if (!alive) return;
        setProfile(p);
        setCfg(p.config);
        setName(p.name);
        setDirty(false);
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Could not load the profile"));
    return () => {
      alive = false;
    };
  }, [id]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const update: Update = useCallback((mutate) => {
    setCfg((prev) => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      mutate(next);
      return next;
    });
    setDirty(true);
  }, []);

  const chamber = session?.chambers.find((c) => c.id === profile?.chamberId);
  // The signature is uploaded from its section's drawer; show the new one at once.
  const [signatureRev, setSignatureRev] = useState(0);
  useEffect(() => {
    const onChange = () => setSignatureRev((n) => n + 1);
    window.addEventListener(SIGNATURE_EVENT, onChange);
    return () => window.removeEventListener(SIGNATURE_EVENT, onChange);
  }, []);
  const sample = useMemo(() => samplePayload(session?.doctor, chamber), [session?.doctor, chamber, signatureRev]);

  async function save() {
    if (!profile || !cfg) return;
    if (!name.trim()) {
      setTab("page");
      toast("Give the profile a name", "err");
      return;
    }
    setSaving(true);
    try {
      const p = await updateProfile(profile.id, { name: name.trim(), config: cfg });
      setProfile(p);
      setDirty(false);
      toast("Print profile saved", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed", "err");
    } finally {
      setSaving(false);
    }
  }

  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    const i = TABS.findIndex((t) => t.key === tab);
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const k = TABS[(next + TABS.length) % TABS.length].key;
    setTab(k);
    tabRefs.current[k]?.focus();
  }

  if (error) {
    return (
      <div className="pp-page">
        <p className="pp-error" role="alert">
          {error}
        </p>
        <Link to="/print-profiles">Back to print profiles</Link>
      </div>
    );
  }
  if (!profile || !cfg) return <div className="pp-page pp-muted">Loading…</div>;

  const [w, h] = pageSizeMm(cfg.page);

  return (
    <div className="pp-page pp-editor">
      <header className="pp-page-head">
        <div>
          <Link
            to="/print-profiles"
            className="pp-back"
            onClick={(e) => {
              if (adminHost() && dirty && !window.confirm("Leave without saving your changes?")) e.preventDefault();
            }}
          >
            ← Print profiles
          </Link>
          <h1>
            {name || "Untitled profile"}
            {profile.isDefault && <span className="pp-badge">Default for {chamber?.name ?? "chamber"}</span>}
          </h1>
        </div>
        <div className="pp-row">
          <span className="pp-muted" aria-live="polite">
            {dirty ? "Unsaved changes" : "All changes saved"}
          </span>
          {!profile.isDefault && (
            <button
              type="button"
              className="pp-btn"
              disabled={dirty}
              title={dirty ? "Save first" : undefined}
              onClick={() =>
                void setDefaultProfile(profile)
                  .then(() => setProfile({ ...profile, isDefault: true }))
                  .then(() => toast("Now the default for this chamber", "ok"))
                  .catch((e) => toast(e instanceof Error ? e.message : "Failed", "err"))
              }
            >
              Make default
            </button>
          )}
          <button type="button" className="pp-btn" onClick={() => void printWithProfile(cfg, sample)}>
            Print test page
          </button>
          <button type="button" className="pp-btn is-primary" disabled={!dirty || saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </header>

      <div className="pp-editor-grid">
        <section className="pp-editor-form">
          <div className="pp-tabs" role="tablist" aria-label="Print profile parts" onKeyDown={onTabKey}>
            {TABS.map((t) => (
              <button
                key={t.key}
                ref={(el) => {
                  tabRefs.current[t.key] = el;
                }}
                type="button"
                role="tab"
                id={`pp-tab-${t.key}`}
                aria-selected={tab === t.key}
                aria-controls={`pp-panel-${t.key}`}
                tabIndex={tab === t.key ? 0 : -1}
                className={tab === t.key ? "is-on" : ""}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`pp-panel-${tab}`} aria-labelledby={`pp-tab-${tab}`} className="pp-panel">
            {tab === "page" && (
              <PageTab
                cfg={cfg}
                update={update}
                name={name}
                onName={(n) => {
                  setName(n);
                  setDirty(true);
                }}
              />
            )}
            {tab === "header" && <BandTab cfg={cfg} update={update} which="header" />}
            {tab === "patient" && <PatientTab cfg={cfg} update={update} />}
            {tab === "body" && <BodyTab cfg={cfg} update={update} editingId={editingId} onEdit={setEditingId} onPart={setPartHl} />}
            {tab === "footer" && <BandTab cfg={cfg} update={update} which="footer" />}
          </div>
        </section>

        <aside className="pp-editor-preview" aria-label="Live preview">
          <div className="pp-preview-head">
            <strong>Live preview</strong>
            <span className="pp-muted">
              {cfg.page.paper === "custom" ? "Custom" : cfg.page.paper} · {w} × {h} mm · sample patient · click a section to edit it
            </span>
          </div>
          <SheetPreview
            cfg={cfg}
            data={sample}
            highlightId={tab === "body" ? editingId : null}
            highlightPart={tab === "body" ? partHl : null}
            onSectionClick={(sid) => {
              setTab("body");
              setEditingId(sid);
            }}
          />
        </aside>
      </div>
    </div>
  );
}
