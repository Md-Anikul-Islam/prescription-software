import { useCallback, useEffect, useId, useRef, useState } from "react";
import { closeDay, getDesk, reopenDay, type DeskSnapshot } from "./api";
import { useAuth } from "../lib/auth";
import { useDialog } from "../lib/dialog";
import { useToast } from "../lib/toast";
import { getOrgPublicCached } from "../lib/orgControls";
import "./accounts.css";

function money(n: number) {
  return `৳${Number(n || 0).toLocaleString("en-BD")}`;
}

const INFO_TITLE = "Close chamber day";
const INFO_BODY =
  "This button stores today’s visit-fee total in Accounts and locks further collection until the doctor reopens the day. It sits on the prescription screen so you can close the chamber day without leaving Rx.";

export function ChamberDayCloseControl({
  chamberId,
  desk: deskProp,
  onChanged,
  showInfo = false,
  compact = false,
}: {
  chamberId: string;
  desk?: DeskSnapshot | null;
  onChanged?: () => void | Promise<void>;
  showInfo?: boolean;
  compact?: boolean;
}) {
  const { session } = useAuth();
  const { toast } = useToast();
  const dialog = useDialog();
  const infoId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [desk, setDesk] = useState<DeskSnapshot | null>(deskProp ?? null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const loadGen = useRef(0);

  const load = useCallback(async () => {
    if (!chamberId) return;
    const gen = ++loadGen.current;
    const next = await getDesk(chamberId);
    if (gen !== loadGen.current) return;
    setDesk(next);
  }, [chamberId]);

  useEffect(() => {
    setDesk(deskProp ?? null);
  }, [chamberId, deskProp]);

  useEffect(() => {
    if (deskProp) setDesk(deskProp);
  }, [deskProp]);

  useEffect(() => {
    if (deskProp || !chamberId) return;
    void load().catch((err) => toast(err instanceof Error ? err.message : "Could not load chamber day", "err"));
  }, [chamberId, deskProp, load, toast]);

  useEffect(() => {
    if (!infoOpen) return;
    const onDoc = (ev: MouseEvent) => {
      if (!wrapRef.current?.contains(ev.target as Node)) setInfoOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setInfoOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [infoOpen]);

  const closed = !!desk?.dayClosed;
  const count = desk?.totals.receiptCount ?? 0;
  const total = desk?.totals.feeTotalBdt ?? 0;

  const onClose = async () => {
    if (getOrgPublicCached().features.dayClose === false) {
      toast("Day close is locked by the administrator", "err");
      return;
    }
    if (!chamberId || closed) return;
    const ok = await dialog.confirm(
      `Close today's till for this chamber? Total ${money(total)} will be stored in Accounts.`,
      { title: INFO_TITLE, confirmText: "Close day" }
    );
    if (!ok) return;
    setBusy(true);
    try {
      await closeDay(chamberId, desk?.day);
      toast("Chamber day closed", "ok");
      await load();
      await onChanged?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not close day", "err");
    } finally {
      setBusy(false);
    }
  };

  const onReopen = async () => {
    if (getOrgPublicCached().features.dayClose === false) {
      toast("Day close is locked by the administrator", "err");
      return;
    }
    if (!chamberId) return;
    const ok = await dialog.confirm("Reopen today’s chamber day so visit fees can be collected again?", {
      title: "Reopen chamber day",
      confirmText: "Reopen",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await reopenDay(chamberId, desk?.day);
      toast("Chamber day reopened", "ok");
      await load();
      await onChanged?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not reopen", "err");
    } finally {
      setBusy(false);
    }
  };

  if (!chamberId) return null;

  return (
    <div className={`accounts-dayclose${compact ? " is-compact" : ""}`} ref={wrapRef}>
      {compact ? (
        <div className="accounts-dayclose-copy">
          <strong>Chamber day</strong>
          <span>
            {desk
              ? closed
                ? `Closed · ${money(desk.dayClose?.feeTotalBdt || total)} stored`
                : `${count} receipt${count === 1 ? "" : "s"} · ${money(total)}`
              : "Loading today’s till…"}
          </span>
        </div>
      ) : null}
      {getOrgPublicCached().features.dayClose === false ? (
        <p className="muted">Day close is locked by the administrator.</p>
      ) : (
      <div className="accounts-dayclose-actions">
        {closed ? (
          <button type="button" className="accounts-close-day is-reopen" disabled={busy} onClick={() => void onReopen()}>
            Reopen today
          </button>
        ) : (
          <button type="button" className="accounts-close-day" disabled={busy || !desk} onClick={() => void onClose()}>
            {busy ? "Closing…" : "Close today’s chamber day"}
          </button>
        )}
        {showInfo ? (
          <button
            type="button"
            className="accounts-info-btn"
            aria-label="About closing the chamber day"
            aria-expanded={infoOpen}
            aria-controls={infoId}
            onClick={() => setInfoOpen((v) => !v)}
          >
            i
          </button>
        ) : null}
      </div>
      )}
      {showInfo && infoOpen ? (
        <div className="accounts-info-pop" id={infoId} role="dialog" aria-label={INFO_TITLE}>
          <strong>{INFO_TITLE}</strong>
          <p>{INFO_BODY}</p>
          <p>
            After you close, the day total is stored for income. Collection stops until you reopen the day from this
            bar. Chamber: {session?.chambers.find((c) => c.id === chamberId)?.name || "this chamber"}.
          </p>
        </div>
      ) : null}
    </div>
  );
}
