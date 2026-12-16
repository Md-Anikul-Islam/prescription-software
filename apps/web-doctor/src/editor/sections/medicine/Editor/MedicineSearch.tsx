import { observer } from "mobx-react-lite";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { searchMedicines } from "../../../../api/client";
import type { MedicineHit } from "../../../../api/types";
import type { SectionEditorProps } from "../../types";
import { formLabel } from "../format";
import { normalizeForm, rankMedicineHits, rxLineFromPick } from "../model";

type Option = { hit?: MedicineHit; typed?: string };

/**
 * Medicine search over the catalogue: brand or generic, ↑ ↓ to move, Enter
 * to add. A name not in the catalogue can be added as typed.
 */
export const MedicineSearch = observer(function MedicineSearch({ doc, ui }: SectionEditorProps) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<MedicineHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const q = query.trim();

  useEffect(() => {
    if (q.length < 2) {
      setHits([]);
      setError("");
      return;
    }
    let live = true;
    setLoading(true);
    const t = window.setTimeout(() => {
      searchMedicines(q, 40)
        .then((rows) => live && (setHits(rankMedicineHits(rows, q)), setError("")))
        .catch((e) => live && (setHits([]), setError(e instanceof Error ? e.message : "Search failed")))
        .finally(() => live && setLoading(false));
    }, 180);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q]);

  const options: Option[] = q.length >= 2 ? [...hits.map((hit) => ({ hit })), { typed: q }] : [];
  const at = Math.min(cursor, Math.max(0, options.length - 1));

  const add = (o: Option) => {
    const line = o.hit
      ? rxLineFromPick({ id: o.hit.medicineId, brand: o.hit.brand, generic: o.hit.generic, form: o.hit.form, strength: o.hit.strength })
      : rxLineFromPick({ brand: o.typed ?? "", generic: "", form: "", strength: "" });
    if (!line.brand.trim()) return;
    ui.open("rx", "list", doc.addItem("rx", line));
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
      if (options[at]) add(options[at]);
    } else if (e.key === "Escape" && query) {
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
          autoFocus
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label="Search medicine by brand or generic"
          placeholder="Type a medicine (brand or generic), e.g. napa"
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(0);
          }}
          onKeyDown={onKeyDown}
        />
        {loading && <span className="rxe-muted rxe-addbox-status">Searching…</span>}
      </div>
      {error && <p className="rxe-error">Medicine search is not available: {error}. You can still add a name as typed.</p>}
      {options.length > 0 && (
        <ul id={listId} className="rxe-suggest is-meds" role="listbox">
          {options.map((o, i) => (
            <li
              key={o.hit ? o.hit.id : `typed:${o.typed}`}
              role="option"
              aria-selected={i === at}
              className={i === at ? "is-on" : ""}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setCursor(i)}
              onClick={() => add(o)}
            >
              {o.hit ? (
                <>
                  <span>
                    <strong>{[formLabel(normalizeForm(o.hit.form)), o.hit.brand].filter(Boolean).join(" ")}</strong> {o.hit.strength}
                  </span>
                  <small className="rxe-muted">
                    {[o.hit.generic, o.hit.company].filter(Boolean).join(" · ")}
                    {o.hit.priceBdt != null ? ` · ৳${o.hit.priceBdt}` : ""}
                  </small>
                </>
              ) : (
                <span>
                  Add “<strong>{o.typed}</strong>” as typed
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {q.length > 0 && q.length < 2 && <p className="rxe-muted">Type at least 2 letters.</p>}
    </div>
  );
});
