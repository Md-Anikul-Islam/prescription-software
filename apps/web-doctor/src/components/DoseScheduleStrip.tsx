import { useEffect, useRef, useState } from "react";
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
  onChange: (nextDose: string) => void;
};

export function DoseScheduleStrip({ value, locale, onChange }: Props) {
  const [custom, setCustom] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [more2Open, setMore2Open] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const n = normalizeDoseValue(value);
    const inPrimary = (DOSE_SCHEDULE_PRIMARY as readonly string[]).includes(n);
    const inMore = (DOSE_SCHEDULE_MORE as readonly string[]).includes(n);
    const inMore2 = (DOSE_SCHEDULE_MORE2 as readonly string[]).includes(n);
    if (!inPrimary && !inMore && !inMore2 && n) setCustom(n);
  }, [value]);

  useEffect(() => {
    if (!moreOpen && !more2Open) return;
    function onDoc(e: MouseEvent) {
      if (!moreRef.current) return;
      if (!moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
        setMore2Open(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [moreOpen, more2Open]);

  function pick(v: string) {
    onChange(applyDoseSchedulePick(value, v));
    setMoreOpen(false);
    setMore2Open(false);
  }

  function commitCustom() {
    const raw = custom.trim();
    if (!raw) return;
    pick(raw);
  }

  const extra =
    more2Open ? DOSE_SCHEDULE_MORE2 : moreOpen ? DOSE_SCHEDULE_MORE : null;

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
          aria-label="Custom dose"
          placeholder=""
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
        <div className="dose-sched-more-wrap" ref={moreRef}>
          <button
            type="button"
            className={`dose-sched-chip dose-sched-more ${moreOpen || more2Open ? "active" : ""}`}
            aria-expanded={moreOpen || more2Open}
            aria-label="More dose amounts"
            title="More"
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
          {extra ? (
            <div className="dose-sched-popover" role="listbox">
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
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
