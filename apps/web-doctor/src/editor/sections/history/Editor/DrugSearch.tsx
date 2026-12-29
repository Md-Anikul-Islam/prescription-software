import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { searchMedicines } from "../../../../api/client";
import { BLOCKED_TEXT, catalogBlocker, isBlocked } from "../../../../catalog/blocklist";
import { useCatalog } from "../../../../catalog/catalog";
import { listUsage } from "../../../../catalog/medicineDb";
import { withOwnMedicines } from "../../../../catalog/ownMedicines";
import { getOrgPublicCached, getOrgPublicVersion, subscribeOrgPublic } from "../../../../lib/orgControls";
import { FloatList } from "../../shared/FloatList";
import { PickMark } from "../../shared/PickMark";
import { focusSelected, readTyped, useSelectOnClick } from "../../shared/searchBox";
import { formLabel } from "../../medicine/format";
import { normalizeForm } from "../../medicine/model";

export type DrugPick = { id?: string; brand: string; generic: string; strength: string; form: string; company?: string; sponsored?: boolean };

const LIMIT = 20;
const QUICK = 12;
/** How many medicines the list shows when the empty box is clicked. */
const OPEN_LIMIT = 20;

/** "Tab. Napa 500 mg", as the Rx pad writes it. */
export function drugLabel(m: Pick<DrugPick, "brand" | "strength" | "form">): string {
  return [formLabel(normalizeForm(m.form)), m.brand, m.strength].filter(Boolean).join(" ");
}

/** The history line a pick becomes; a name typed by hand stays as typed. */
export function drugItemLabel(m: DrugPick): string {
  return m.generic ? drugLabel(m) : m.brand;
}

/**
 * History → Drug: the medicine catalogue, as in the Medicine section (DigitalRx
 * D/H): the catalogue on this computer answers at once, and the API is still
 * asked while online so the bound brand stays first. With an empty box: the
 * doctor's most used medicines. Enter
 * adds the highlighted medicine, or the text as typed; the search stays, selected.
 */
export function DrugSearch({ onAdd, added, bare = false, prescribing = false, label = "Search a medicine the patient takes", placeholder = "Type a medicine the patient takes (brand or generic), e.g. amlodipine" }: {
  onAdd: (m: DrugPick) => void;
  /** Labels already in the drug history: their suggestions show ticked. */
  added: string[];
  /** The medicine is prescribed, so a blocked name cannot be typed either. History keeps it: what a patient takes must be recordable. */
  prescribing?: boolean;
  /** The search box alone, without the doctor's most used medicines. */
  bare?: boolean;
  label?: string;
  placeholder?: string;
}) {
  const { index } = useCatalog();
  const orgTick = useSyncExternalStore(subscribeOrgPublic, getOrgPublicVersion, () => 0);
  const local = !!index?.hasMedicines;
  const [query, setQuery] = useState("");
  const [server, setServer] = useState<DrugPick[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [cursor, setCursor] = useState(0);
  /** The list shows: matches while typing; most used, then suggested when the empty box is clicked. */
  const [open, setOpen] = useState(false);
  /** The text is left over from the last pick: the next typing replaces it. */
  const [done, setDone] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const selectOnClick = useSelectOnClick(input);
  const listId = useId();
  const q = query.trim();
  const addedKeys = new Set(added.map((l) => l.trim().toLowerCase()));
  const isAdded = (m: DrugPick) => addedKeys.has(drugItemLabel(m).trim().toLowerCase());

  const localHits = useMemo<DrugPick[]>(
    () => (local && q ? index!.searchMedicines(q, LIMIT, catalogBlocker(), getOrgPublicCached().pharmaBinds) : []),
    [q, local, index, orgTick], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const askServer = !!q;

  useEffect(() => {
    setServer(null);
    setLoading(false);
    if (!askServer || getOrgPublicCached().features.medicineSearch === false) return;
    let live = true;
    setLoading(true);
    const t = window.setTimeout(() => {
      searchMedicines(q, LIMIT)
        .then((rows) => live && setServer(rows.map((h) => ({ ...h, id: h.medicineId }))))
        .catch(() => live && setServer(null))
        .finally(() => live && setLoading(false));
    }, 180);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, askServer, orgTick]);

  const hits = useMemo<DrugPick[]>(() => {
    if (!q) return [];
    const rows = server ?? localHits;
    const seen = new Set<string>();
    return withOwnMedicines<DrugPick>(rows, q).filter((m) => {
      const k = `${m.brand}|${normalizeForm(m.form)}|${m.strength}`.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [q, server, localHits]);

  // Most used, then the platform's suggested medicines.
  const top = useMemo<DrugPick[]>(() => {
    if (bare) return [];
    const seen = new Set<string>();
    return [...listUsage(), ...(local ? index!.topMedicines(OPEN_LIMIT, catalogBlocker()) : [])]
      .filter((m) => {
        const k = `${m.brand}|${normalizeForm(m.form)}|${m.strength}`.toLowerCase();
        if (seen.has(k) || isBlocked(m)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, OPEN_LIMIT);
  }, [bare, local, index, orgTick]);
  const quick = listUsage().length ? top.slice(0, QUICK) : [];

  const typedBlocked = prescribing && !!q && isBlocked({ brand: q });
  const options: Array<DrugPick & { typed?: boolean }> = q
    ? [...hits, ...(typedBlocked ? [] : [{ brand: q, generic: "", strength: "", form: "", typed: true }])]
    : top;
  const at = Math.min(cursor, Math.max(0, options.length - 1));

  const add = (m: DrugPick) => {
    if (!m.brand.trim() || (prescribing && isBlocked(m))) return;
    onAdd(m);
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
      if (!open) setOpen(!!q);
      else if (options[at]) add(options[at]);
    } else if (e.key === "Escape" && (open || (query && !done))) {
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
          autoFocus={!bare}
          role="combobox"
          aria-expanded={open && options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={label}
          placeholder={placeholder}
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
        {loading && <span className="rxe-muted rxe-addbox-status">Searching…</span>}
      </div>
      {typedBlocked && <p className="rxe-muted">{BLOCKED_TEXT}</p>}
      {open && options.length > 0 && (
        <FloatList anchor={field} id={listId} className="is-search is-meds">
          {options.map((o, i) => (
            <li
              key={o.typed ? `typed:${o.brand}` : `${o.id ?? ""}|${o.brand}|${o.form}|${o.strength}`}
              role="option"
              aria-selected={i === at}
              className={`${i === at ? "is-on" : ""}${!o.typed && isAdded(o) ? " is-added" : ""}`}
              onMouseEnter={() => setCursor(i)}
              onClick={() => add(o)}
            >
              {o.typed ? (
                <span>
                  Add “<strong>{o.brand}</strong>” as typed
                </span>
              ) : (
                <>
                  <span>
                    {isAdded(o) && <PickMark added />}
                    <strong>{[formLabel(normalizeForm(o.form)), o.brand].filter(Boolean).join(" ")}</strong> {o.strength}
                    {o.sponsored && <small className="rxe-sponsored">Sponsored</small>}
                  </span>
                  <small className="rxe-muted">{[o.generic, o.company].filter(Boolean).join(" · ")}</small>
                </>
              )}
            </li>
          ))}
        </FloatList>
      )}
      {quick.length > 0 && (
        <div className="rxe-quick">
          <span className="rxe-quick-label">Your most used, then suggested</span>
          <div className="rxe-chips">
            {quick.map((m) => (
              <button key={`${m.brand}|${m.form}|${m.strength}`} type="button" className={`rxe-chip${isAdded(m) ? " is-added" : ""}`} title={m.generic} onClick={() => add(m)}>
                <PickMark added={isAdded(m)} />
                <span>{drugLabel(m)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
