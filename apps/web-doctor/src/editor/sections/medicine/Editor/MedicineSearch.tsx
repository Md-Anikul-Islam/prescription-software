import { observer } from "mobx-react-lite";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { searchMedicines } from "../../../../api/client";
import { DictationMic } from "../../../../components/DictationMic";
import { useCatalog } from "../../../../catalog/catalog";
import { listUsage, onUsageChange, recordUsage, usageKey } from "../../../../catalog/medicineDb";
import { getOrgPublicCached } from "../../../../lib/orgControls";
import { MATCH_LIMIT, QUICK_LIMIT } from "../../shared/AddBox";
import type { SectionEditorProps } from "../../types";
import { formLabel } from "../format";
import { normalizeForm, rankMedicineHits, rxLineFromPick } from "../model";

type RecentMed = { id?: string; brand: string; generic: string; strength: string; form: string };
type Hit = RecentMed & { id: string; company?: string; priceBdt?: number | null };
type Option = { hit?: Hit; typed?: string };

/**
 * Medicine search: brand or generic, ↑ ↓ to move, Enter to add.
 * Online: API `/medicines/search` (JWT + Super Admin pharma-bind / ranking).
 * Offline / API down: local IndexedDB catalogue. Empty box shows most-used
 * then platform-boosted medicines, then common generics.
 */

let usageVersion = 0;
onUsageChange(() => usageVersion++);
const subscribeUsage = (l: () => void) => onUsageChange(l);
const getUsageVersion = () => usageVersion;
export const MedicineSearch = observer(function MedicineSearch({ doc, ui }: SectionEditorProps) {
  const { index } = useCatalog();
  const local = !!index?.hasMedicines;
  const searchAllowed = getOrgPublicCached().features.medicineSearch !== false;
  const [query, setQuery] = useState("");
  const [serverHits, setServerHits] = useState<Hit[]>([]);
  const [preferServer, setPreferServer] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cursor, setCursor] = useState(0);
  const usageTick = useSyncExternalStore(subscribeUsage, getUsageVersion);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const q = query.trim();

  const localHits = useMemo<Hit[]>(() => {
    if (!local || q.length < 2) return [];
    return index!.searchMedicines(q, MATCH_LIMIT, getOrgPublicCached().searchBlocklist);
  }, [local, index, q]);

  // Prefer live API so pharma-bind / doctor-targeted ranking stay intact.
  // Fall back to IndexedDB when offline or the request fails.
  useEffect(() => {
    if (!searchAllowed || q.length < 2) {
      setServerHits([]);
      setPreferServer(false);
      setError("");
      setLoading(false);
      return;
    }
    let live = true;
    setLoading(true);
    const t = window.setTimeout(() => {
      searchMedicines(q, 40)
        .then((rows) => {
          if (!live) return;
          setServerHits(rankMedicineHits(rows, q, MATCH_LIMIT).map((h) => ({ ...h, id: h.medicineId })));
          setPreferServer(true);
          setError("");
        })
        .catch((e) => {
          if (!live) return;
          setServerHits([]);
          setPreferServer(false);
          if (!local) setError(e instanceof Error ? e.message : "Search failed");
        })
        .finally(() => live && setLoading(false));
    }, 180);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, local, searchAllowed]);

  const quick = useMemo(() => {
    const used = listUsage().map((u) => ({ ...u, used: u.count }));
    const boosted = local ? index!.topMedicines(QUICK_LIMIT).map((m) => ({ ...m, used: 0 })) : [];
    const seen = new Set<string>();
    return [...used, ...boosted]
      .filter((m) => {
        const k = usageKey(m);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, QUICK_LIMIT);
  }, [local, index, usageTick]);

  const generics = useMemo(() => (local ? index!.commonGenerics(QUICK_LIMIT) : []), [local, index]);

  const hits = preferServer ? serverHits : localHits;
  const options: Option[] = q.length >= 2 ? [...hits.map((hit) => ({ hit })), { typed: q }] : [];
  const at = Math.min(cursor, Math.max(0, options.length - 1));

  const add = (o: Option | { hit: RecentMed }) => {
    const h = o.hit;
    const line = h
      ? rxLineFromPick({ id: h.id, brand: h.brand, generic: h.generic, form: h.form, strength: h.strength })
      : rxLineFromPick({ brand: (o as Option).typed ?? "", generic: "", form: "", strength: "" });
    if (!line.brand.trim()) return;
    if (h) recordUsage({ id: h.id, brand: h.brand, generic: h.generic, strength: h.strength, form: h.form });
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

  const name = (m: RecentMed) => [formLabel(normalizeForm(m.form)), m.brand].filter(Boolean).join(" ");

  if (!searchAllowed) {
    return (
      <p className="rxe-muted">Medicine search is locked by Super Admin. You can still type a name if the line editor allows it.</p>
    );
  }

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
        <DictationMic
          value={query}
          onTranscript={setQuery}
          label="Dictate medicine search"
          sttMode="drug"
          preferLang="en-US"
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
          <span className="rxe-quick-label">{quick.some((m) => m.used) ? "Your most used, then suggested" : "Suggested"}</span>
          <div className="rxe-chips">
            {quick.map((m) => (
              <button
                key={usageKey(m)}
                type="button"
                className="rxe-chip"
                title={[m.generic, m.used ? `prescribed ${m.used}×` : ""].filter(Boolean).join(" · ")}
                onClick={() => add({ hit: m })}
              >
                + {name(m)} {m.strength}
              </button>
            ))}
          </div>
        </div>
      )}
      {!q && generics.length > 0 && (
        <div className="rxe-quick">
          <span className="rxe-quick-label">Common generics (click to see brands)</span>
          <div className="rxe-chips">
            {generics.map((g) => (
              <button
                key={g.generic}
                type="button"
                className="rxe-chip is-generic"
                title={`${g.brands} brands`}
                onClick={() => {
                  setQuery(g.generic);
                  setCursor(0);
                  input.current?.focus();
                }}
              >
                {g.generic}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});
