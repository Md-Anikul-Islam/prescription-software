import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { tipText, type SectionTipId } from "../lib/sectionTips";

type Props = {
  tipId: SectionTipId;
  locale: "en" | "bn";
};

/** Speech-bubble “i” — click for EN/BN how-to for this section. */
export function SectionTip({ tipId, locale }: Props) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();
  const text = tipText(tipId, locale);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) {
      setCoords(null);
      return;
    }
    const place = () => {
      const btn = btnRef.current;
      const pop = popRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const pad = 8;
      const width = Math.min(320, Math.max(220, window.innerWidth - pad * 2));
      let left = r.left;
      if (left + width > window.innerWidth - pad) {
        left = Math.max(pad, window.innerWidth - pad - width);
      }
      let top = r.bottom + 8;
      const popH = pop?.offsetHeight || 96;
      if (top + popH > window.innerHeight - pad) {
        top = Math.max(pad, r.top - 8 - popH);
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
  }, [open, text]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node) && !popRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    setOpen(false);
  }, [locale, tipId]);

  return (
    <span className="section-tip" ref={rootRef}>
      <button
        ref={btnRef}
        type="button"
        className={`section-tip-btn ${open ? "is-open" : ""}`}
        aria-label={locale === "bn" ? "নির্দেশনা" : "Instructions"}
        aria-expanded={open}
        aria-controls={panelId}
        title={locale === "bn" ? "কীভাবে ব্যবহার করবেন" : "How to use"}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <svg
          className="section-tip-icon"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          aria-hidden="true"
          focusable="false"
        >
          {/* Speech bubble: circle + tail — “i” as paths so CSS never warps the letter */}
          <circle cx="8" cy="7.25" r="5.75" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path
            d="M4.2 12.2 L5.4 10.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <circle cx="8" cy="4.85" r="0.85" fill="currentColor" />
          <path
            d="M8 6.55 v4.1"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </svg>
      </button>
      {open
        ? createPortal(
            <div
              ref={popRef}
              id={panelId}
              className="section-tip-pop"
              role="dialog"
              aria-label={locale === "bn" ? "নির্দেশনা" : "Instructions"}
              style={{
                top: coords?.top ?? 0,
                left: coords?.left ?? 0,
                width: Math.min(320, Math.max(220, window.innerWidth - 16)),
                visibility: coords ? "visible" : "hidden",
              }}
            >
              <p className="section-tip-text">{text}</p>
            </div>,
            document.body
          )
        : null}
    </span>
  );
}
