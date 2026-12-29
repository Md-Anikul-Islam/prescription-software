import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { DoctorSession } from "../api/types";
import { useLocale, useT } from "../lib/i18n";
import { labelForChip, type SyncStatus } from "../sync/engine";
import { getOrgPublicCached } from "../lib/orgControls";

/**
 * The right side of the app header: sync, chamber and doctor. Each is one
 * button that opens a small popover, so the bar shows only what a visit needs.
 */

/** A button with a popover under it. Closes on Esc, an outside click, or leaving it with Tab. */
export function HeaderMenu({
  label,
  className = "",
  button,
  children,
}: {
  label: string;
  className?: string;
  button: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // This popover only: not the section panel or dialog behind it.
      e.stopPropagation();
      close();
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div
      className="hdr-menu"
      ref={root}
      onBlur={(e) => {
        if (e.relatedTarget && !root.current?.contains(e.relatedTarget as Node)) close();
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={`hdr-btn ${className}${open ? " is-open" : ""}`}
        aria-label={label}
        title={open ? undefined : label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        {button}
      </button>
      {open && (
        <div id={id} className="hdr-pop" role="dialog" aria-label={label}>
          {children(close)}
        </div>
      )}
    </div>
  );
}

export const Caret = () => (
  <svg className="hdr-caret" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
    <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const CheckMark = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const CLOUD = "M6.5 18a4.5 4.5 0 0 1-.6-8.96 6 6 0 0 1 11.6 1.1A4 4 0 0 1 17.5 18z";

/** Green: all saved. Amber: changes waiting or to review. Red: offline or failed. */
function syncLook(s: SyncStatus): "ok" | "wait" | "bad" {
  if (s.state === "offline" || s.state === "error") return "bad";
  return s.pendingOps > 0 || s.lastConflicts > 0 ? "wait" : "ok";
}

export function SyncMenu({ sync, onSync }: { sync: SyncStatus; onSync: () => Promise<void> }) {
  const tr = useT();
  const [busy, setBusy] = useState(false);
  const look = syncLook(sync);
  const count = sync.pendingOps || (look === "wait" ? sync.lastConflicts : 0);
  const at = sync.lastSyncedAt ? new Date(sync.lastSyncedAt) : null;

  return (
    <HeaderMenu
      label={labelForChip(sync)}
      className={`hdr-sync is-${look}`}
      button={
        <>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d={CLOUD} />
            {look === "bad" ? <path d="M4 4l16 16" /> : look === "wait" ? <path d="M12 15.5v-4m-1.8 1.6L12 11.3l1.8 1.8" /> : <path d="m9.5 13.3 1.8 1.8 3.4-3.6" />}
          </svg>
          {count > 0 && <span className="hdr-count">{count > 99 ? "99+" : count}</span>}
        </>
      }
    >
      {() => (
        <>
          <div className="hdr-pop-head">
            <strong className={`hdr-state is-${look}`}>{labelForChip(sync)}</strong>
            {at && !Number.isNaN(at.getTime()) && (
              <small>
                {tr("lastSynced")} {at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
              </small>
            )}
            {look === "bad" && <small>{tr("offlineSafe")}</small>}
          </div>
          <div className="hdr-pop-foot">
            <button
              type="button"
              className="btn btn-header hdr-wide"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void onSync().finally(() => setBusy(false));
              }}
            >
              {busy ? tr("syncing") : tr("syncNow")}
            </button>
          </div>
        </>
      )}
    </HeaderMenu>
  );
}

export function ChamberMenu({
  session,
  auto,
  locked,
  here,
  locationLabel,
  onPick,
  onAuto,
}: {
  session: DoctorSession;
  /** Location picks the chamber. */
  auto: boolean;
  /** Location has matched a chamber, so it cannot be changed by hand. */
  locked: boolean;
  /** The chamber the doctor is at now, when location knows. */
  here: string | null;
  locationLabel: string;
  onPick: (id: string) => void;
  onAuto: (on: boolean) => void;
}) {
  const tr = useT();
  const hintId = useId();
  const active = session.chambers.find((c) => c.id === session.activeChamberId) ?? session.chambers[0];

  return (
    <HeaderMenu
      label={`${tr("activeChamber")}: ${active?.name ?? "—"}`}
      className="hdr-chamber"
      button={
        <>
          <svg className={here && here === active?.id ? "is-here" : ""} viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path d="M10 17.5s5.5-4.7 5.5-9a5.5 5.5 0 0 0-11 0c0 4.3 5.5 9 5.5 9z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            <circle cx="10" cy="8.5" r="2" fill="currentColor" />
          </svg>
          <span className="hdr-label">{active?.name ?? tr("chooseChamber")}</span>
          <Caret />
        </>
      }
    >
      {(close) => (
        <>
          {session.chambers.length > 0 ? (
            <ul className="hdr-list" aria-label={tr("navChambers")}>
              {session.chambers.map((c) => {
                const on = c.id === active?.id;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      className={`hdr-item${on ? " is-on" : ""}`}
                      aria-pressed={on}
                      disabled={locked && !on}
                      onClick={() => {
                        if (!on) onPick(c.id);
                        close();
                      }}
                    >
                      <span className="hdr-tick">{on && <CheckMark />}</span>
                      <span className="hdr-item-text">
                        {c.name}
                        {c.address && <small>{c.address}</small>}
                      </span>
                      {here === c.id && <span className="hdr-here">{tr("youAreHere")}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="hdr-note">{tr("noChamber")}</p>
          )}
          <div className="hdr-pop-foot">
            <label className="hdr-switch-row">
              <span>
                {tr("chamberAuto")}
                <small id={hintId}>{locked ? tr("chamberLockedHint") : auto ? locationLabel : tr("chamberManualHint")}</small>
              </span>
              <input type="checkbox" role="switch" className="hdr-switch" checked={auto} aria-describedby={hintId} onChange={(e) => onAuto(e.target.checked)} />
            </label>
          </div>
        </>
      )}
    </HeaderMenu>
  );
}

const initials = (name: string) =>
  name
    .replace(/^\s*(dr|prof)\.?\s+/i, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("") || "?";

export function DoctorMenu({ session, onSignOut }: { session: DoctorSession; onSignOut: () => void }) {
  const tr = useT();
  const { locale, setLocale } = useLocale();
  const d = session.doctor;
  const avatar = <span className="hdr-avatar">{d.avatarUrl ? <img src={d.avatarUrl} alt="" /> : <span aria-hidden="true">{initials(d.name)}</span>}</span>;

  return (
    <HeaderMenu
      label={d.name}
      className="hdr-doctor"
      button={
        <>
          {avatar}
          <Caret />
        </>
      }
    >
      {(close) => (
        <>
          <div className="hdr-pop-head hdr-who">
            {avatar}
            <span>
              <strong>{d.name}</strong>
              {d.bmdc && <small>BMDC {d.bmdc}</small>}
            </span>
          </div>
          <Link to="/profile" className="hdr-item" onClick={close}>
            {tr("myProfile")}
          </Link>
          {getOrgPublicCached().features.doctorItems !== false ? (
            <Link to="/my-items" className="hdr-item" onClick={close}>
              {tr("myItems")}
            </Link>
          ) : null}
          <Link to="/billing" className="hdr-item" onClick={close}>
            {tr("clinicPlan")}
          </Link>
          <div className="hdr-item is-static">
            <span>{tr("language")}</span>
            <span className="hdr-seg" role="radiogroup" aria-label={tr("language")}>
              {(["en", "bn"] as const).map((l) => (
                <button key={l} type="button" role="radio" aria-checked={locale === l} lang={l} className={locale === l ? "is-on" : ""} onClick={() => setLocale(l)}>
                  {l === "en" ? tr("langEn") : tr("langBn")}
                </button>
              ))}
            </span>
          </div>
          <div className="hdr-pop-foot">
            <button type="button" className="hdr-item is-danger" onClick={onSignOut}>
              {tr("signOut")}
            </button>
          </div>
        </>
      )}
    </HeaderMenu>
  );
}
