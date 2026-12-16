import { observer } from "mobx-react-lite";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { searchMedicines } from "../../../../api/client";
import { useCatalog } from "../../../../catalog/catalog";
import { getOrgPublicCached } from "../../../../lib/orgControls";
import { MATCH_LIMIT, QUICK_LIMIT } from "../../shared/AddBox";
import type { SectionEditorProps } from "../../types";
import { formLabel } from "../format";
import { normalizeForm, rankMedicineHits, rxLineFromPick } from "../model";
import { loadRecentMeds, rememberMed, type RecentMed } from "../recentMeds";

type Hit = RecentMed & { id: string; company?: string; priceBdt?: number | null };
type Option = { hit?: Hit; typed?: string };

/**
 * Medicine search: brand or generic, ↑ ↓ to move, Enter to add. Searches the
 * medicine list stored on this computer (instant, works offline), ranked by
 * match, then the platform boost and order; the server answers until that
 * list has loaded. A name not in the list can be added as typed. With an
 * empty box, the doctor's recent medicines and boosted ones are chips.
 */
export const MedicineSearch = observer(function MedicineSearch({ doc, ui }: SectionEditorProps) {
  const { index } = useCatalog();
  const local = !!index?.hasMedicines;
  const [query, setQuery] = useState("");
  const [serverHits, setServerHits] = useState<Hit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cursor, setCursor] = useState(0);
  const [tick, setTick] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const q = query.trim();

  const localHits = useMemo<Hit[]>(() => {
    if (!local || q.length < 2) return [];
    return index!.searchMedicines(q, MATCH_LIMIT, getOrgPublicCached().searchBlocklist);
  }, [local, index, q]);

  // Server search only while the local list is not ready.
  useEffect(() => {
    if (local || q.length < 2) {
      setServerHits([]);
      setError("");
      setLoading(false);
      return;
    }
    let live = true;
    setLoading(true);
    const t = window.setTimeout(() => {
      searchMedicines(q, 40)
        .then((rows) => live && (setServerHits(rankMedicineHits(rows, q, MATCH_LIMIT).map((h) => ({ ...h, id: h.medicineId }))), setError("")))
        .catch((e) => live && (setServerHits([]), setError(e instanceof Error ? e.message : "Search failed")))
        .finally(() => live && setLoading(false));
    }, 180);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, local]);

  const quick = useMemo(() => {
    const recent = loadRecentMeds();
    const boosted = local ? index!.topMedicines(QUICK_LIMIT) : [];
    const seen = new Set<string>();
    return [...recent, ...boosted].filter((m) => {
      const k = `${m.brand}|${m.strength}|${m.form}`.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, QUICK_LIMIT);
  }, [local, index, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const hits = local ? localHits : serverHits;
  const options: Option[] = q.length >= 2 ? [...hits.map((hit) => ({ hit })), { typed: q }] : [];
  const at = Math.min(cursor, Math.max(0, options.length - 1));

  const add = (o: Option | { hit: RecentMed }) => {
    const h = o.hit;
    const line = h
      ? rxLineFromPick({ id: h.id, brand: h.brand, generic: h.generic, form: h.form, strength: h.strength })
      : rxLineFromPick({ brand: (o as Option).typed ?? "", generic: "", form: "", strength: "" });
    if (!line.brand.trim()) return;
    if (h) rememberMed({ id: h.id, brand: h.brand, generic: h.generic, strength: h.strength, form: h.form });
    ui.open("rx", "list", doc.addItem("rx", line));
    setQuery("");
    setCursor(0);
    setTick((n) => n + 1);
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

  const name = (m: RecentMed) => [formLabel(normalizeForm(m.form)), m.brand].filter(Boolean).join(" ");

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
                    <strong>{name(o.hit)}</strong> {o.hit.strength}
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
      {!q && quick.length > 0 && (
        <div className="rxe-quick">
          <span className="rxe-quick-label">Your recent medicines</span>
          <div className="rxe-chips">
            {quick.map((m) => (
              <button key={`${m.brand}|${m.strength}|${m.form}`} type="button" className="rxe-chip" title={m.generic} onClick={() => add({ hit: m })}>
                + {name(m)} {m.strength}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});
