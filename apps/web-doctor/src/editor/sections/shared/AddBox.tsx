import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useCatalog } from "../../../catalog/catalog";
import { termDetails } from "../../../catalog/clinicalRules";
import type { CatalogTerm, TermSection } from "../../../catalog/search";
import { DictationMic, type SttFieldMode } from "../../../components/DictationMic";
import type { DictationLang } from "../../../lib/dictationLang";
import { useItemsVersion } from "../../../doctorData/items";
import { FloatList } from "./FloatList";
import { PickMark } from "./PickMark";
import { rankTerms } from "./rankTerms";
import { loadRecent, mergeSuggestions, type Suggestion } from "./recentTerms";
import { capitalFirst, focusSelected, readTyped, useSelectOnClick } from "./searchBox";

/** How many quick-pick chips show with an empty box, and how many matches while typing. */
export const QUICK_LIMIT = 25;
export const MATCH_LIMIT = 100;
/** How many items the list shows when the empty box is clicked. */
export const OPEN_LIMIT = 20;

const SECTION_HINT: Partial<Record<TermSection, string>> = { physio: "Physiotherapy" };

/** A catalogue term as an add-box suggestion. */
export function termSuggestion(t: CatalogTerm): Suggestion {
  const synonyms = t.meta?.synonyms ? termDetails(t.meta).synonyms : [];
  return { label: t.label, ...(t.labelBn ? { labelBn: t.labelBn === t.label ? undefined : t.labelBn } : {}), hint: t.code ?? SECTION_HINT[t.section], ...(synonyms.length ? { synonyms } : {}) };
}

/**
 * Type-to-add box for a section: matching quick picks under the input,
 * ↑ ↓ to move, Enter to add (the highlighted pick, or the typed text as is).
 * With an empty box it shows the doctor's recent terms, then the top
 * catalogue presets (own specialty first, then score) as chips. While typing
 * it searches the catalogue; the built-in `common` list is the fallback until
 * the catalogue has loaded. After a pick the list stays open and the text stays,
 * selected (searchBox.ts); leaving the box closes the list.
 */
export function AddBox({
  recentKey,
  common,
  placeholder,
  onAdd,
  chipsLabel = "Common",
  autoFocus = true,
  catalog,
  dictate,
  added,
}: {
  /** Section key of the doctor's own terms here (doctorData/learn.ts counts under the same keys). */
  recentKey: string;
  common: Suggestion[];
  placeholder: string;
  onAdd: (s: Suggestion) => void;
  chipsLabel?: string;
  autoFocus?: boolean;
  /** Catalogue sections to suggest from (FEATURE_PLAN §7.3). */
  catalog?: { sections: TermSection[]; subType?: string };
  /** Optional clinical Mic — fills the type-to-add box (same stack as classic workbench). */
  dictate?: { label: string; sttMode?: SttFieldMode; preferLang?: DictationLang };
  /** Labels already in the section: their suggestions show ticked. */
  added: string[];
}) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  /** The list shows: matches while typing, the top items when the empty box is clicked. */
  const [open, setOpen] = useState(false);
  /** The text is left over from the last pick: the next typing or dictation replaces it. */
  const [done, setDone] = useState(false);
  const itemsVersion = useItemsVersion();
  const input = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const selectOnClick = useSelectOnClick(input);
  const listId = useId();

  const { index } = useCatalog();
  const sections = catalog?.sections.join(",") ?? "";
  // The catalogue is used when it has terms here (for this sub-type, when one is given).
  const useCat = !!(catalog && index?.hasTerms && index.hasIn(catalog.sections, catalog.subType));
  const recent = useMemo(() => loadRecent(recentKey), [recentKey, itemsVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = query.trim();
  const addedKeys = new Set(added.map((l) => l.trim().toLowerCase()));
  const isAdded = (s: Suggestion) => addedKeys.has(s.label.trim().toLowerCase());

  // Empty box: recents, then the section's top presets (or the built-in list).
  const quick = useMemo(() => {
    // The built-in list follows the catalogue presets, so a short preset list is filled up.
    const base = useCat ? mergeSuggestions(index!.top(catalog!.sections, QUICK_LIMIT, catalog!.subType).map(termSuggestion), common) : common;
    return mergeSuggestions(recent, base).slice(0, QUICK_LIMIT);
  }, [useCat, index, sections, catalog?.subType, common, recent]); // eslint-disable-line react-hooks/exhaustive-deps

  // Typing: the full text, then the doctor's own by score, then catalogue matches.
  const matches = useMemo(() => {
    if (!q) return [];
    const presets = useCat ? index!.search(catalog!.sections, q, MATCH_LIMIT, catalog!.subType).map(termSuggestion) : [];
    return rankTerms(recent, mergeSuggestions(presets, common), q, MATCH_LIMIT);
  }, [q, useCat, index, sections, catalog?.subType, common, recent]); // eslint-disable-line react-hooks/exhaustive-deps

  const exact = matches.some((m) => m.label.toLowerCase() === q.toLowerCase());
  // The last option adds the text as typed. An empty box lists the top items.
  const options: Array<Suggestion & { typed?: boolean }> = !q
    ? quick.slice(0, OPEN_LIMIT)
    : !exact
      ? [...matches, { label: q, typed: true }]
      : matches;
  const at = Math.min(cursor, Math.max(0, options.length - 1));

  const add = (s: Suggestion) => {
    const label = s.label.trim();
    if (!label) return;
    const picked = { ...s, label };
    delete picked.synonyms;
    onAdd(picked);
    setDone(true);
    focusSelected(input);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && !open) {
      e.preventDefault();
      setOpen(true);
      setCursor(0);
    } else if (e.key === "ArrowDown" && options.length) {
      e.preventDefault();
      setCursor((at + 1) % options.length);
    } else if (e.key === "ArrowUp" && options.length) {
      e.preventDefault();
      setCursor((at - 1 + options.length) % options.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = options[at];
      if (!open) setOpen(!!q);
      else if (pick) {
        add(pick);
        // The picked name, so a second Enter finds the same item and adds nothing.
        setQuery(pick.label);
        setCursor(0);
      }
    } else if (e.key === "Escape" && (open || (query && !done))) {
      // Clear (or close the list) first; a second Esc closes the panel.
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      setQuery("");
      setOpen(false);
    }
  };

  return (
    <div className="rxe-addbox">
      <div ref={field} className="rxe-addbox-field">
        <span className="rxe-addbox-plus" aria-hidden="true">
          +
        </span>
        <input
          ref={input}
          type="text"
          value={query}
          placeholder={placeholder}
          aria-label={placeholder}
          aria-expanded={open && options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          role="combobox"
          autoFocus={autoFocus}
          {...selectOnClick}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            setQuery(readTyped(e));
            setDone(false);
            setOpen(true);
            setCursor(0);
          }}
          onKeyDown={onKeyDown}
        />
        {dictate ? (
          <DictationMic
            value={done ? "" : query}
            onTranscript={(next) => {
              setQuery(capitalFirst(next));
              setDone(false);
              setOpen(true);
              setCursor(0);
              input.current?.focus();
            }}
            label={dictate.label}
            sttMode={dictate.sttMode ?? "chrome"}
            preferLang={dictate.preferLang}
          />
        ) : null}
        {q && !done && (
          <button type="button" className="rxe-btn is-primary rxe-addbox-go" onMouseDown={(e) => e.preventDefault()} onClick={() => options[at] && add(options[at])}>
            Add
          </button>
        )}
      </div>

      {open && options.length > 0 && (
        <FloatList anchor={field} id={listId} className="is-search">
          {options.map((o, i) => (
            <li
              key={`${o.typed ? "typed:" : ""}${o.label}`}
              role="option"
              aria-selected={i === at}
              className={`${i === at ? "is-on" : ""}${!o.typed && isAdded(o) ? " is-added" : ""}`}
              onMouseEnter={() => setCursor(i)}
              onClick={() => add(o)}
            >
              {o.typed ? (
                <span>
                  Add “<strong>{o.label}</strong>” as typed
                </span>
              ) : (
                <>
                  {isAdded(o) && <PickMark added />}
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
        </FloatList>
      )}

      {quick.length > 0 && (
        <div className="rxe-quick">
          <span className="rxe-quick-label">
            {useCat ? (recent.length ? "Your recent, then top presets" : "Top presets") : chipsLabel}
          </span>
          <div className="rxe-chips">
            {quick.map((s) => (
              <button key={s.label} type="button" className={`rxe-chip${isAdded(s) ? " is-added" : ""}`} title={s.labelBn} onClick={() => add(s)}>
                <PickMark added={isAdded(s)} />
                <span>{s.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
