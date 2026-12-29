import { observer } from "mobx-react-lite";
import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { useItemsVersion } from "../../../doctorData/items";
import { hasNote, noteOptions, toggleNote } from "../../../doctorData/notes";
import { FloatList } from "./FloatList";
import { notesFor, notesInSection } from "./recentTerms";

/**
 * A one-line note for the open item. Keeps its own text while typing and
 * saves on blur or Enter, so each keystroke is not a store write.
 *
 * With `suggest`, it lists the notes this doctor wrote before when opened:
 * for this item first, then for others in the section. Tick one or several
 * (joined with commas, as in DigitalRx), or type freely: Enter keeps the text
 * as typed unless a note was chosen with ↑ ↓.
 *
 * `compact` is the box alone, for an item row; a note there grows with its text.
 */
export const NoteInput = observer(function NoteInput({
  value,
  onSave,
  label = "Note",
  placeholder = "Optional note, prints under the item",
  suggest,
  compact = false,
  width,
  tint,
}: {
  value: string | undefined;
  onSave: (v: string) => void;
  label?: string;
  placeholder?: string;
  /** Section key (as in doctorData/learn.ts) and item whose notes to offer. */
  suggest?: { section: string; item: string };
  compact?: boolean;
  /** Fixed width in a row; without it the box takes the room left. */
  width?: number;
  /** The note's highlight colour. */
  tint?: string;
}) {
  const [text, setText] = useState(value ?? "");
  const [open, setOpen] = useState(false);
  /** Typing since the list opened filters it by the words after the last comma. */
  const [typing, setTyping] = useState(false);
  const [cursor, setCursor] = useState(-1);
  const id = useId();
  const box = useRef<HTMLElement>(null);
  const Box = (compact && suggest ? "textarea" : "input") as "input";
  const itemsVersion = useItemsVersion();
  useEffect(() => setText(value ?? ""), [value]);

  const [section, item] = [suggest?.section, suggest?.item];
  const known = useMemo(
    () => (open && section && item ? { mine: notesFor(section, item), all: notesInSection(section) } : null),
    [open, section, item, itemsVersion], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const cut = text.lastIndexOf(",") + 1;
  const options = known ? noteOptions(known.mine, known.all, typing ? text.slice(cut) : "") : [];

  const save = (next = text) => {
    if (next.trim() !== (value ?? "").trim()) onSave(next.trim());
  };
  const close = () => {
    setOpen(false);
    setTyping(false);
    setCursor(-1);
  };
  const pick = (note: string) => {
    // The half-typed words that found the note give way to it.
    const base = typing ? text.slice(0, cut).replace(/,\s*$/, "") : text;
    const next = typing && hasNote(base, note) ? base : toggleNote(base, note);
    setText(next);
    save(next);
    setTyping(false);
    setCursor(-1);
  };

  return (
    <div className={compact ? "rxe-notecell" : "rxe-field"} style={width ? { flex: `0 0 ${width}px` } : undefined}>
      {!compact && <label htmlFor={id}>{label}</label>}
      <Box
        id={id}
        ref={box as RefObject<HTMLInputElement>}
        className={`rxe-input${compact && value ? " is-set" : ""}`}
        aria-label={compact ? (suggest ? `${label} for ${suggest.item}` : label) : undefined}
        {...(compact && suggest ? { rows: 1 } : {})}
        style={tint ? { backgroundColor: tint } : undefined}
        value={text}
        placeholder={placeholder}
        autoComplete="off"
        {...(suggest ? { role: "combobox", "aria-expanded": options.length > 0, "aria-controls": `${id}-list`, "aria-autocomplete": "list" as const } : {})}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setTyping(true);
          setCursor(-1);
        }}
        onBlur={() => {
          save();
          close();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (options[cursor]) pick(options[cursor].note);
            else {
              save();
              close();
            }
          } else if (e.key === "ArrowDown" && options.length) {
            e.preventDefault();
            setCursor((cursor + 1) % options.length);
          } else if (e.key === "ArrowUp" && options.length) {
            e.preventDefault();
            setCursor(cursor <= 0 ? options.length - 1 : cursor - 1);
          } else if (e.key === "Escape" && options.length) {
            // Close the list first; a second Esc closes the panel.
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
            close();
          }
        }}
      />
      {options.length > 0 && (
        <FloatList anchor={box} id={`${id}-list`} className="is-notes" aria-multiselectable="true">
          {options.flatMap((o, i) => {
            const on = hasNote(text, o.note);
            const head = i === 0 || options[i - 1].mine !== o.mine ? (o.mine ? `Your notes for ${item}` : "Your other notes here") : null;
            return [
              ...(head ? [<li key={`head:${head}`} role="presentation" className="is-head">{head}</li>] : []),
              <li key={o.note} role="option" aria-selected={on} className={i === cursor ? "is-on" : ""} onClick={() => pick(o.note)}>
                <span className="rxe-tick" aria-hidden="true">
                  {on ? "✓" : ""}
                </span>
                <span>{o.note}</span>
              </li>,
            ];
          })}
        </FloatList>
      )}
    </div>
  );
});
