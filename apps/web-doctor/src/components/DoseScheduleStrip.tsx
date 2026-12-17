import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  DOSE_SCHEDULE_MORE,
  DOSE_SCHEDULE_MORE2,
  DOSE_SCHEDULE_PRIMARY,
  applyDoseSchedulePick,
  doseChipActive,
  formatDoseChip,
  normalizeDoseValue,
  type DoseLocale,
} from "../lib/doseSchedule";

type Props = {
  value: string;
  locale: DoseLocale;
  /** DGDA form — keeps tab/ml/amp units consistent when picking chips. */
  form?: string | null;
  onChange: (nextDose: string) => void;
};

export function DoseScheduleStrip({ value, locale, form, onChange }: Props) {
  const [custom, setCustom] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [more2Open, setMore2Open] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const n = normalizeDoseValue(value);
    const inPrimary = (DOSE_SCHEDULE_PRIMARY as readonly string[]).includes(n);
    const inMore = (DOSE_SCHEDULE_MORE as readonly string[]).includes(n);
    const inMore2 = (DOSE_SCHEDULE_MORE2 as readonly string[]).includes(n);
    if (!inPrimary && !inMore && !inMore2 && n) setCustom(n);
    else if (inPrimary || inMore || inMore2) setCustom("");
  }, [value]);

  useLayoutEffect(() => {
    if (!moreOpen && !more2Open) {
      setCoords(null);
      return;
    }
    const place = () => {
      const btn = moreBtnRef.current;
      const pop = popRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const pad = 8;
      const width = Math.min(420, Math.max(220, window.innerWidth - pad * 2));
      let left = r.right - width;
      if (left < pad) left = pad;
      if (left + width > window.innerWidth - pad) {
        left = Math.max(pad, window.innerWidth - pad - width);
      }
      let top = r.bottom + 6;
      const popH = pop?.offsetHeight || 48;
      if (top + popH > window.innerHeight - pad) {
        top = Math.max(pad, r.top - 6 - popH);
      }
      setCoords({ top, left });
    };
    place();
    const raf = requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [moreOpen, more2Open]);

  useEffect(() => {
    if (!moreOpen && !more2Open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (moreBtnRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setMoreOpen(false);
      setMore2Open(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [moreOpen, more2Open]);

  function pick(v: string) {
    onChange(applyDoseSchedulePick(value, v, form));
    setMoreOpen(false);
    setMore2Open(false);
  }

  function commitCustom() {
    const raw = custom.trim();
    if (!raw) return;
    pick(raw);
  }

  const extra = more2Open ? DOSE_SCHEDULE_MORE2 : moreOpen ? DOSE_SCHEDULE_MORE : null;

  return (
    <div className="dose-sched" role="group" aria-label="Dose schedule">
      <div className="dose-sched-track">
        {DOSE_SCHEDULE_PRIMARY.map((v) => {
          const active = doseChipActive(value, v);
          return (
            <button
              key={v}
              type="button"
              className={`dose-sched-chip ${active ? "active" : ""}`}
              title={v}
              onClick={() => pick(v)}
            >
              {formatDoseChip(v, locale)}
            </button>
          );
        })}
        <input
          className="dose-sched-input"
          aria-label="Custom dose amount"
          placeholder="…"
          title="Type a custom amount (e.g. 7.5 or 10 ml), then Enter"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commitCustom();
            }
          }}
          onBlur={() => {
            if (custom.trim()) commitCustom();
          }}
        />
        <button
          ref={moreBtnRef}
          type="button"
          className={`dose-sched-chip dose-sched-more ${moreOpen || more2Open ? "active" : ""}`}
          aria-expanded={moreOpen || more2Open}
          aria-label="More dose amounts (7–30)"
          title="More amounts (7–30)"
          onClick={() => {
            if (more2Open) {
              setMore2Open(false);
              setMoreOpen(true);
            } else {
              setMoreOpen((o) => !o);
              setMore2Open(false);
            }
          }}
        >
          …
        </button>
      </div>
      {extra
        ? createPortal(
            <div
              ref={popRef}
              className="dose-sched-popover"
              role="listbox"
              aria-label="More dose amounts"
              style={{
                top: coords?.top ?? 0,
                left: coords?.left ?? 0,
                visibility: coords ? "visible" : "hidden",
                width: Math.min(420, Math.max(220, window.innerWidth - 16)),
              }}
            >
              {extra.map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`dose-sched-chip ${doseChipActive(value, v) ? "active" : ""}`}
                  onClick={() => pick(v)}
                >
                  {formatDoseChip(v, locale)}
                </button>
              ))}
              {moreOpen && !more2Open ? (
                <button
                  type="button"
                  className="dose-sched-chip dose-sched-more"
                  onClick={() => setMore2Open(true)}
                  title="19–30"
                >
                  …
                </button>
              ) : null}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
