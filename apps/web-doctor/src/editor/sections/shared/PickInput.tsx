import { useEffect, useId, useRef, useState } from "react";
import { durationOptions, durText, type PickOption } from "./durations";
import { FloatList } from "./FloatList";

/**
 * A small box in an item row: click to choose from a list, or type to find a
 * choice. With `free`, text of one's own is kept too.
 */
export function PickInput({
  label,
  value,
  display,
  options,
  onPick,
  placeholder = label,
  width = 112,
  free = false,
  snap = !free,
  required = false,
  columns = 1,
}: {
  label: string;
  value: string | undefined;
  /** How the value reads in the box, when it is not one of the options. */
  display?: string;
  /** Choices for the typed text ("" = all). */
  options: (typed: string) => PickOption[];
  /** The chosen value; "" when cleared. */
  onPick: (value: string) => void;
  placeholder?: string;
  width?: number;
  free?: boolean;
  /** Typed text takes the first choice it matches (shown highlighted). */
  snap?: boolean;
  /** Always has a value: no Clear. */
  required?: boolean;
  columns?: 1 | 2;
}) {
  const shown = value ? display ?? options("").find((o) => o.value === value)?.label ?? value : "";
  const [text, setText] = useState(shown);
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [cursor, setCursor] = useState(-1);
  const box = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => setText(shown), [shown]);

  const list = open ? options(typing ? text : "") : [];
  const at = cursor >= 0 ? Math.min(cursor, list.length - 1) : typing && snap && text.trim() ? 0 : -1;

  const close = () => {
    setOpen(false);
    setTyping(false);
    setCursor(-1);
  };
  const pick = (v: string, as: string) => {
    if (v || !required) {
      setText(as);
      if (v !== (value ?? "")) onPick(v);
    } else setText(shown);
    close();
  };
  /** Keeps what was typed when the doctor presses Enter or leaves the box. */
  const commit = () => {
    if (!typing) return close();
    const t = text.trim();
    const same = (s: string) => s.toLowerCase() === t.toLowerCase();
    const hit = list.find((o) => same(o.label) || same(o.value)) ?? (snap && t ? list[0] : undefined);
    if (!t) pick("", "");
    else if (hit) pick(hit.value, hit.label);
    else if (free) pick(t, t);
    else {
      setText(shown);
      close();
    }
  };

  return (
    <span className="rxe-pick" style={{ flexBasis: width }}>
      <input
        ref={box}
        className={`rxe-input${value ? " is-set" : ""}`}
        value={text}
        placeholder={placeholder}
        title={shown || undefined}
        aria-label={label}
        autoComplete="off"
        role="combobox"
        aria-expanded={list.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={at >= 0 ? `${id}-${at}` : undefined}
        onFocus={(e) => {
          setOpen(true);
          e.target.select();
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setTyping(true);
          setCursor(-1);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (cursor >= 0 && list[at]) pick(list[at].value, list[at].label);
            else commit();
          } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!open) setOpen(true);
            else if (list.length) setCursor(e.key === "ArrowDown" ? (at + 1) % list.length : at <= 0 ? list.length - 1 : at - 1);
          } else if (e.key === "Escape" && open) {
            // Close the list first; a second Esc closes the panel.
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
            setText(shown);
            close();
          }
        }}
      />
      {list.length > 0 && (
        <FloatList anchor={box} id={`${id}-list`} aria-label={label} className={columns === 2 ? "is-two" : ""}>
          {list.map((o, i) => (
            <li key={o.value} id={`${id}-${i}`} role="option" aria-selected={o.value === value} className={i === at ? "is-on" : ""} onClick={() => pick(o.value, o.label)}>
              <span>{o.label}</span>
              {o.value === value && (
                <span className="rxe-pick-tick" aria-hidden="true">
                  ✓
                </span>
              )}
            </li>
          ))}
          {value && !typing && !required && (
            <li role="option" aria-selected={false} className="is-clear" onClick={() => pick("", "")}>
              Clear
            </li>
          )}
        </FloatList>
      )}
    </span>
  );
}

/** Options that do not depend on what is typed, found by any part of their name. */
export const fixedOptions = (options: readonly PickOption[]) => (typed: string) => {
  const t = typed.trim().toLowerCase();
  return options.filter((o) => o.label.toLowerCase().includes(t));
};

/** "5 days": pick a usual one, or type a number and choose the unit. Values are "5d", "2w"… */
export function DurationInput({ value, presets, onPick, label = "How long", placeholder = "How long?", free }: { value: string | undefined; presets: readonly string[]; onPick: (v: string) => void; label?: string; placeholder?: string; free?: boolean }) {
  return <PickInput label={label} placeholder={placeholder} value={value} display={durText(value)} options={(t) => durationOptions(t, presets)} onPick={onPick} free={free} snap columns={2} />;
}

/** A date box in an item row. */
export function DateCell({ label, value, onChange }: { label: string; value: string | undefined; onChange: (v: string | undefined) => void }) {
  return <input className="rxe-input rxe-datecell" type="date" aria-label={label} title={label} value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)} />;
}
