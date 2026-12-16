import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { loadRecent, matchSuggestions, mergeSuggestions, rememberRecent, type Suggestion } from "./recentTerms";

/**
 * Type-to-add box for a section: matching quick picks under the input,
 * ↑ ↓ to move, Enter to add (the highlighted pick, or the typed text as is).
 * With an empty box it shows the doctor's recent and common terms as chips.
 */
export function AddBox({
  recentKey,
  common,
  placeholder,
  onAdd,
  chipsLabel = "Common",
  autoFocus = true,
}: {
  /** localStorage key for this section's recent terms. */
  recentKey: string;
  common: Suggestion[];
  placeholder: string;
  onAdd: (s: Suggestion) => void;
  chipsLabel?: string;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [recentTick, setRecentTick] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  // recentTick re-reads recents after each add.
  const all = useMemo(() => mergeSuggestions(loadRecent(recentKey), common), [recentKey, common, recentTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = query.trim();
  const matches = q ? matchSuggestions(all, q, 8) : [];
  const exact = matches.some((m) => m.label.toLowerCase() === q.toLowerCase());
  // The last option adds the text as typed.
  const options: Array<Suggestion & { typed?: boolean }> = q && !exact ? [...matches, { label: q, typed: true }] : matches;
  const at = Math.min(cursor, Math.max(0, options.length - 1));

  const add = (s: Suggestion) => {
    const label = s.label.trim();
    if (!label) return;
    onAdd({ ...s, label });
    rememberRecent(recentKey, { ...s, label });
    setRecentTick((n) => n + 1);
    setQuery("");
    setCursor(0);
    input.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && options.length) {
      e.preventDefault();
      setCursor((at + 1) % options.length);
    } else if (e.key === "ArrowUp" && options.length) {
      e.preventDefault();
      setCursor((at - 1 + options.length) % options.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = options[at];
      if (pick) add(pick);
    } else if (e.key === "Escape" && query) {
      // Clear first; a second Esc closes the panel.
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      setQuery("");
    }
  };

  return (
    <div className="rxe-addbox">
      <div className="rxe-addbox-field">
        <span className="rxe-addbox-plus" aria-hidden="true">
          +
        </span>
        <input
          ref={input}
          type="text"
          value={query}
          placeholder={placeholder}
          aria-label={placeholder}
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          role="combobox"
          autoFocus={autoFocus}
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(0);
          }}
          onKeyDown={onKeyDown}
        />
        {q && (
          <button type="button" className="rxe-btn is-primary rxe-addbox-go" onClick={() => options[at] && add(options[at])}>
            Add
          </button>
        )}
      </div>

      {options.length > 0 && (
        <ul id={listId} className="rxe-suggest" role="listbox">
          {options.map((o, i) => (
            <li
              key={`${o.typed ? "typed:" : ""}${o.label}`}
              role="option"
              aria-selected={i === at}
              className={i === at ? "is-on" : ""}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setCursor(i)}
              onClick={() => add(o)}
            >
              {o.typed ? (
                <span>
                  Add “<strong>{o.label}</strong>” as typed
                </span>
              ) : (
                <>
                  <span>{o.label}</span>
                  {o.labelBn && (
                    <small lang="bn" className="rxe-muted">
                      {o.labelBn}
                    </small>
                  )}
                  {o.hint && <small className="rxe-muted rxe-suggest-hint">{o.hint}</small>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {!q && all.length > 0 && (
        <div className="rxe-quick">
          <span className="rxe-quick-label">{chipsLabel}</span>
          <div className="rxe-chips">
            {all.slice(0, 14).map((s) => (
              <button key={s.label} type="button" className="rxe-chip" title={s.labelBn} onClick={() => add(s)}>
                + {s.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
