import { observer } from "mobx-react-lite";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useEditor } from "../../store/context";
import type { SectionKey } from "../types";
import { MARK_COLORS, type MarkPart } from "./highlight";

const GAP = 4;

/**
 * A marker pen for one text: a click marks it in the section's own colour, or
 * takes the mark off. The arrow offers other colours, for this time only
 * unless "Make this my default" is pressed.
 */
export const HighlightMark = observer(function HighlightMark({
  section,
  part,
  item,
  value,
  onChange,
}: {
  section: SectionKey;
  part: MarkPart;
  /** What is marked, for screen readers. */
  item: string;
  value: string | undefined;
  onChange: (color: string | undefined) => void;
}) {
  const { ui } = useEditor();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();
  const own = ui.markColor(section, part);
  const what = part === "name" ? item : `the note of ${item}`;

  useLayoutEffect(() => {
    const el = pop.current;
    if (!open || !el) return;
    if (el.showPopover && !el.matches(":popover-open")) el.showPopover();
    const place = () => {
      const a = root.current?.getBoundingClientRect();
      if (!a) return;
      const { offsetHeight: h, offsetWidth: w } = el;
      const up = a.bottom + GAP + h > window.innerHeight && a.top - GAP - h > 0;
      el.style.top = `${up ? a.top - GAP - h : a.bottom + GAP}px`;
      el.style.left = `${Math.max(GAP, Math.min(a.left, window.innerWidth - w - GAP))}px`;
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    // Before the panel's own Esc, which would close the section.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const choose = (color: string | undefined) => {
    onChange(color);
    setOpen(false);
  };

  return (
    <span className={`rxe-mark${value ? " is-on" : ""}`} ref={root}>
      <button
        type="button"
        className="rxe-mark-pen"
        aria-pressed={!!value}
        aria-label={value ? `Remove the highlight from ${what}` : `Highlight ${what}`}
        title={value ? "Remove highlight" : part === "name" ? "Highlight" : "Highlight the note"}
        onClick={() => onChange(value ? undefined : own)}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
          <path d="m9.5 2.5 4 4-5.5 5.5H5.5L4 10.5V8z" />
        </svg>
        <span className="rxe-mark-ink" style={{ background: value ?? own }} />
      </button>
      <button type="button" className="rxe-mark-more" aria-label={`Highlight colours for ${what}`} title="Colours" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 10 10" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m2 3.5 3 3 3-3" />
        </svg>
      </button>
      {open && (
        <div ref={pop} id={id} className="rxe-mark-pop" role="group" aria-label={`Highlight ${what}`} {...{ popover: "manual" }}>
          <div className="rxe-mark-swatches">
            {MARK_COLORS.map((c) => (
              <button key={c.value} type="button" className={value === c.value ? "is-on" : ""} style={{ background: c.value }} aria-label={c.label} aria-pressed={value === c.value} title={c.label} onClick={() => choose(c.value)} />
            ))}
          </div>
          <button type="button" className="rxe-mark-row" onClick={() => choose(own)}>
            <span className="rxe-mark-dot" style={{ background: own }} /> Default
          </button>
          <label className="rxe-mark-row">
            <input type="color" className="rxe-mark-dot" value={value ?? own} onChange={(e) => onChange(e.target.value)} /> Custom colour…
          </label>
          <button type="button" className="rxe-mark-row" disabled={!value} onClick={() => choose(undefined)}>
            <span className="rxe-mark-dot is-none" /> No highlight
          </button>
          <button
            type="button"
            className="rxe-mark-row is-default"
            disabled={!value || value === own}
            title="One click uses this colour from now on, in this section"
            onClick={() => {
              if (value) ui.setMarkColor(section, part, value);
              setOpen(false);
            }}
          >
            Make this my default
          </button>
        </div>
      )}
    </span>
  );
});
