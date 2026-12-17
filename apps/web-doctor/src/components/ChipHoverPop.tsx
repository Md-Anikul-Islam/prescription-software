import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

type Props = {
  /** Shown in the hover popup. */
  expand: string;
  /** Optional short label above the expand text. */
  label?: string;
  children: ReactNode;
};

/** Hover/focus popover for abbreviation chips (e.g. NKDA → full form). */
export function ChipHoverPop({ expand, label, children }: Props) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const hideTimer = useRef<number | null>(null);

  const clearHide = () => {
    if (hideTimer.current != null) {
      window.clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  };

  const show = () => {
    clearHide();
    setOpen(true);
  };

  const scheduleHide = () => {
    clearHide();
    hideTimer.current = window.setTimeout(() => setOpen(false), 120);
  };

  useLayoutEffect(() => {
    if (!open || !wrapRef.current) {
      setCoords(null);
      return;
    }
    const place = () => {
      const anchor = wrapRef.current;
      const pop = popRef.current;
      if (!anchor) return;
      const r = anchor.getBoundingClientRect();
      const pad = 8;
      const width = Math.min(280, Math.max(200, window.innerWidth - pad * 2));
      let left = r.left;
      if (left + width > window.innerWidth - pad) {
        left = Math.max(pad, window.innerWidth - pad - width);
      }
      let top = r.bottom + 6;
      const popH = pop?.offsetHeight || 56;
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
  }, [open, expand]);

  return (
    <span
      className="chip-hover-wrap"
      ref={wrapRef}
      onMouseEnter={show}
      onMouseLeave={scheduleHide}
      onFocus={show}
      onBlur={scheduleHide}
    >
      {children}
      {open
        ? createPortal(
            <div
              ref={popRef}
              className="chip-hover-pop"
              role="tooltip"
              style={{
                top: coords?.top ?? 0,
                left: coords?.left ?? 0,
                visibility: coords ? "visible" : "hidden",
              }}
              onMouseEnter={show}
              onMouseLeave={scheduleHide}
            >
              {label ? <div className="chip-hover-pop-label">{label}</div> : null}
              <p className="chip-hover-pop-text">{expand}</p>
            </div>,
            document.body
          )
        : null}
    </span>
  );
}
