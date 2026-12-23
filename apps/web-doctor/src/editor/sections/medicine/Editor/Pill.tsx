import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

export type PillOption = { value: string; label: string };

const EDGE = 8;

/**
 * Keeps an open popover on screen: flips it to the other side when it would
 * run past the right or left edge, and opens it upward when there is no room
 * below but more room above. Runs again when `deps` change (e.g. a tab switch).
 */
export function useFitPopover(ref: RefObject<HTMLElement | null>, open: boolean, deps: unknown[] = []) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    el.classList.remove("is-up", "is-flip-x");
    el.style.removeProperty("max-height");
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (r.right > vw - EDGE || r.left < EDGE) {
      el.classList.add("is-flip-x");
      const f = el.getBoundingClientRect();
      // Still off screen both ways: undo the flip and let max-width hold it.
      if (f.left < EDGE || f.right > vw - EDGE) el.classList.remove("is-flip-x");
    }
    const anchor = el.parentElement?.getBoundingClientRect();
    const below = vh - (anchor?.bottom ?? r.top) - EDGE;
    const above = (anchor?.top ?? r.top) - EDGE;
    if (r.height > below && above > below) {
      el.classList.add("is-up");
      if (r.height > above) el.style.maxHeight = `${above - 8}px`;
    } else if (r.height > below) {
      el.style.maxHeight = `${below - 8}px`;
    }
  }, [open, ...deps]);
}

/**
 * A compact value pill (DigitalRx-style): shows the current value with ▾;
 * a click opens a small popover of values to pick with one click, an optional
 * "More" page, and an optional "Type…" box for anything else.
 * Esc or a click outside closes only the popover, not the section panel.
 */
export function Pill({
  value,
  display,
  placeholder = "—",
  options,
  more,
  onPick,
  type,
  disabled,
  align = "left",
  label,
  lang,
  className = "",
  onOpen,
}: {
  value: string;
  /** What the pill shows; defaults to the matching option's label, else the value. */
  display?: ReactNode;
  placeholder?: string;
  options: PillOption[];
  more?: PillOption[];
  onPick: (v: string) => void;
  /** Free entry: placeholder text and how a typed value is cleaned up. */
  type?: { placeholder: string; normalize?: (s: string) => string };
  disabled?: boolean;
  align?: "left" | "right";
  label: string;
  lang?: string;
  className?: string;
  /** Called as the popover opens (not when it closes). */
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [draft, setDraft] = useState("");
  const box = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  useFitPopover(pop, open, [showMore]);

  useEffect(() => {
    if (!open) return;
    setShowMore(!!more?.some((o) => o.value === value));
    setDraft("");
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const pick = (v: string) => {
    onPick(v);
    setOpen(false);
  };
  const shown = display ?? [...options, ...(more ?? [])].find((o) => o.value === value)?.label ?? (value || placeholder);
  const chip = (o: PillOption) => (
    <button key={o.value} type="button" role="option" aria-selected={o.value === value} className={o.value === value ? "is-on" : ""} onClick={() => pick(o.value)} lang={lang}>
      {o.label}
    </button>
  );

  return (
    <span ref={box} className={`rxe-pill-wrap ${className}`}>
      <button
        type="button"
        className={`rxe-pill${open ? " is-open" : ""}${value ? "" : " is-empty"}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${typeof shown === "string" ? shown : value || "not set"}`}
        disabled={disabled}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
        lang={lang}
      >
        <span className="rxe-pill-val">{shown}</span>
        <span className="rxe-pill-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <span ref={pop} className={`rxe-pop is-${align}`} role="listbox" aria-label={label}>
          <span className="rxe-pop-grid">
            {options.map(chip)}
            {more && !showMore && (
              <button type="button" className="is-more" onClick={() => setShowMore(true)} aria-label="More values">
                …
              </button>
            )}
            {more && showMore && more.map(chip)}
          </span>
          {type && (
            <input
              className="rxe-pop-type"
              autoFocus
              value={draft}
              placeholder={type.placeholder}
              aria-label={`Type ${label.toLowerCase()}`}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && draft.trim()) {
                  e.preventDefault();
                  pick(type.normalize ? type.normalize(draft) : draft.trim());
                }
              }}
            />
          )}
        </span>
      )}
    </span>
  );
}
