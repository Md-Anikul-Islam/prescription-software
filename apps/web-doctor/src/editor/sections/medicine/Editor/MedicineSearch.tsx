import { observer } from "mobx-react-lite";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { searchMedicines } from "../../../../api/client";
import { DictationMic } from "../../../../components/DictationMic";
import { BLOCKED_TEXT, catalogBlocker, isBlocked } from "../../../../catalog/blocklist";
import { useCatalog } from "../../../../catalog/catalog";
import { listUsage, onUsageChange } from "../../../../catalog/medicineDb";
import { withOwnMedicines } from "../../../../catalog/ownMedicines";
import { getDialog } from "../../../../lib/dialog";
import { sharedWith } from "../../../../lib/ingredients";
import { getOrgPublicCached, getOrgPublicVersion, subscribeOrgPublic } from "../../../../lib/orgControls";
import { useToast } from "../../../../lib/toast";
import type { RxLine } from "../../../content";
import type { SectionEditorProps } from "../../types";
import { FloatList } from "../../shared/FloatList";
import { PickMark } from "../../shared/PickMark";
import { capitalFirst, focusSelected, readTyped, useSelectOnClick } from "../../shared/searchBox";
import { formLabel, rxSigBn } from "../format";
import { normalizeForm, rxLineFromPick } from "../model";

type RecentMed = { id?: string; brand: string; generic: string; strength: string; form: string };
type Hit = RecentMed & { company?: string; priceBdt?: number | null; sponsored?: boolean };
type Generic = { generic: string; brands: number };
type Option = { hit?: Hit; typed?: string; generic?: Generic; recent?: RecentMed & { used?: number; sponsored?: boolean } };

/** Page sizes for "Load more". */
const QUICK_PAGE = 12;
const QUICK_MAX = 120;
const MATCH_PAGE = 20;
const MATCH_MAX_SERVER = 100; // API caps /medicines/search at 100
const MATCH_MAX_LOCAL = 200;
const GENERIC_PAGE = 30;
/** How many medicines the list shows when the empty box is clicked. */
const OPEN_LIMIT = 20;

/**
 * Medicine search, one box, two modes switched by the Generic toggle:
 *  - Brand (default): brand or generic, with strength or form ("napa 665"), from one
 *    letter; ↑ ↓ to move, Enter to add. The catalogue on this computer answers at once, with
 *    the same order as the API (pharma-bind, own scores). While online, `/medicines/search` is
 *    still asked, and its order replaces the local list so a newly bound brand stays first.
 *    The local list stays when the API cannot be reached.
 *    Empty box: most used, then platform-boosted medicines.
 *  - Generic (local catalogue): the box finds generics; pick one and the same box then
 *    filters that generic's medicines. Backspace on an empty box goes back to generics.
 * Every list loads more on demand. After a pick the list and the text stay, the
 * text selected; a picked generic goes back to all generics.
 */

let usageVersion = 0;
onUsageChange(() => usageVersion++);
const subscribeUsage = (l: () => void) => onUsageChange(l);
const getUsageVersion = () => usageVersion;
/** The mode the doctor used last, kept while the app is open. */
let lastGenericMode = false;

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
  const [limit, setLimit] = useState(MATCH_PAGE);
  const [quickShown, setQuickShown] = useState(QUICK_PAGE);
  const [genericModeState, setGenericModeState] = useState(lastGenericMode);
  const [picked, setPicked] = useState<Generic | null>(null);
  /** The list shows: matches while typing; most used, then suggested when the empty box is clicked. */
  const [open, setOpen] = useState(false);
  /** The text is left over from the last pick: the next typing or dictation replaces it. */
  const [done, setDone] = useState(false);
  const usageTick = useSyncExternalStore(subscribeUsage, getUsageVersion);
  const orgTick = useSyncExternalStore(subscribeOrgPublic, getOrgPublicVersion, () => 0);
  const input = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const selectOnClick = useSelectOnClick(input);
  /** True while the same-generic question is open, so a second Enter adds nothing. */
  const asking = useRef(false);
  const { toast } = useToast();
  const listId = useId();
  const q = query.trim();
  const genericMode = genericModeState && local;
  const brandSearch = !genericMode && q.length >= 1;

  const focusBox = () => focusSelected(input);
  const reset = () => {
    setQuery("");
    setCursor(0);
  };
  const toggleGeneric = () => {
    lastGenericMode = !genericMode;
    setGenericModeState(!genericMode);
    setPicked(null);
    reset();
    focusBox();
  };
  const pickGeneric = (g: Generic) => {
    setPicked(g);
    reset();
    setOpen(true);
    focusBox();
  };

  // A new query, mode or generic starts from the first page again.
  useEffect(() => setLimit(genericMode && !picked ? GENERIC_PAGE : MATCH_PAGE), [q, genericMode, picked]);

  const localHits = useMemo<Hit[]>(() => {
    if (!local || !brandSearch) return [];
    return index!.searchMedicines(q, limit, catalogBlocker(), getOrgPublicCached().pharmaBinds);
  }, [local, index, q, brandSearch, limit, orgTick]);

  const askServer = brandSearch;
  const matchMax = preferServer ? MATCH_MAX_SERVER : MATCH_MAX_LOCAL;

  // Online, the API still decides the order. The local catalogue covers the wait and the offline case.
  useEffect(() => {
    if (!searchAllowed || !askServer) {
      setServerHits([]);
      setPreferServer(false);
      setError("");
      setLoading(false);
      return;
    }
    let live = true;
    setLoading(true);
    setPreferServer(false);
    setServerHits([]);
    const n = Math.min(limit, MATCH_MAX_SERVER);
    const t = window.setTimeout(() => {
      searchMedicines(q, n)
        .then((rows) => {
          if (!live) return;
          // The API ranks like the local catalogue (medicineOrder.ts); only drop duplicate brand/form/strength.
          const seen = new Set<string>();
          const hits = rows.filter((h) => {
            const k = `${h.brand}|${h.form}|${h.strength}`.toLowerCase();
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });
          setServerHits(hits.slice(0, n).map((h) => ({ ...h, id: h.medicineId })));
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
  }, [q, local, searchAllowed, askServer, limit, orgTick]);

  const quickAll = useMemo(() => {
    const { pharmaBinds } = getOrgPublicCached();
    // Sponsored medicines keep the first places, whatever the doctor's own scores are.
    const sponsored = local ? index!.sponsoredMedicines(pharmaBinds, catalogBlocker()).map((m) => ({ ...m, used: 0 })) : [];
    const used = listUsage().map((u) => ({ ...u, used: u.count, sponsored: false }));
    const boosted = local ? index!.topMedicines(QUICK_MAX, catalogBlocker()).map((m) => ({ ...m, used: 0 })) : [];
    const seen = new Set<string>();
    const chipKey = (m: { brand: string; strength: string; form: string }) =>
      `${m.brand}|${normalizeForm(m.form)}|${m.strength}`.toLowerCase();
    return [...sponsored, ...used, ...boosted]
      .filter((m) => {
        const k = chipKey(m);
        if (seen.has(k) || isBlocked(m)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, QUICK_MAX);
  }, [local, index, usageTick, orgTick]);

  // Generic mode, nothing picked: generics matching the box (all of them when empty).
  const generics = useMemo<Generic[]>(
    () => (genericMode && !picked ? index!.findGenerics(q, limit + 1, catalogBlocker()) : []),
    [genericMode, picked, index, q, limit, orgTick],
  );

  // Generic mode, a generic picked: its medicines, filtered by every word in the box.
  const genericMeds = useMemo<Hit[]>(() => {
    if (!genericMode || !picked) return [];
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return index!
      .medicinesForGeneric(picked.generic, MATCH_MAX_LOCAL, getOrgPublicCached().pharmaBinds, catalogBlocker())
      .filter((m) => {
        const hay = `${m.brand} ${formLabel(normalizeForm(m.form))} ${m.form} ${m.strength} ${m.company}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      });
  }, [genericMode, picked, index, q, orgTick]);

  let options: Option[] = [];
  let more = false;
  const typedBlocked = brandSearch && isBlocked({ brand: q });
  if (brandSearch) {
    // Both get this computer's latest scores. The API order replaces the local list when it arrives.
    const hits = preferServer ? serverHits : localHits;
    options = [...withOwnMedicines<Hit>(hits, q).map((hit) => ({ hit })), ...(typedBlocked ? [] : [{ typed: q }])];
    more = hits.length >= limit && limit < matchMax;
  } else if (genericMode && picked) {
    options = genericMeds.slice(0, limit).map((hit) => ({ hit }));
    more = genericMeds.length > limit;
  } else if (genericMode && q) {
    options = generics.slice(0, limit).map((generic) => ({ generic }));
    more = generics.length > limit;
  } else if (!q && !genericMode) {
    options = quickAll.slice(0, OPEN_LIMIT).map((recent) => ({ recent }));
  }
  const at = Math.min(cursor, Math.max(0, options.length - 1));
  const loadMore = () => setLimit((n) => n + (genericMode && !picked ? GENERIC_PAGE : MATCH_PAGE));

  /** In Rx already: same brand and strength, as RxDocument.addItem compares them. */
  const isAdded = (m: { brand: string; strength: string }) => {
    const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    return doc.content.rx.some((l) => same(l.brand, m.brand) && same(l.strength, m.strength));
  };
  const optionAdded = (o: Option) => {
    const m = o.hit ?? o.recent;
    return !!m && isAdded(m);
  };

  /** A name typed by hand has no generic: the catalogue knows it when the brand is the same. */
  const genericOf = (m: { brand: string; generic: string }) =>
    m.generic || index?.searchMedicines(m.brand, 5).find((c) => c.b === m.brand.trim().toLowerCase())?.generic || "";

  /** Asks before a second medicine with the same generic is added. True to go on. */
  const confirmGeneric = async (line: RxLine): Promise<boolean> => {
    const there = doc.content.rx.map((l) => ({ line: l, generic: genericOf(l) }));
    const shared = sharedWith(genericOf(line), there);
    if (!shared.lines.length) return true;
    const names = shared.names.join(", ");
    const describe = (l: RxLine) => `•  ${[formLabel(l.form), l.brand, l.strength].filter(Boolean).join(" ")}`;
    const before = shared.lines.map(({ line: l }) => [describe(l), rxSigBn(l)].filter(Boolean).join("  —  "));
    return getDialog().confirm(
      `${names} is already added:\n${before.join("\n")}\n\nYou are adding:\n${describe(line)}\n\nDo you want to add it anyway?`,
      { title: `Same generic: ${names}`, confirmText: "Add anyway", cancelText: "Don't add", focusCancel: true },
    );
  };

  const add = async (o: Option | { hit: RecentMed }) => {
    const h = o.hit;
    const line = h
      ? rxLineFromPick({ id: h.id, brand: h.brand, generic: h.generic, form: h.form, strength: h.strength })
      : rxLineFromPick({ brand: (o as Option).typed ?? "", generic: "", form: "", strength: "" });
    if (!line.brand.trim() || asking.current) return;
    if (isBlocked(h ?? line)) {
      toast(BLOCKED_TEXT, "err");
      return;
    }
    if (isAdded(line)) {
      // Never listed twice: the one already there is shown instead.
      toast(`${[line.brand, line.strength].filter(Boolean).join(" ")} is already added`, "ok");
      focusBox();
      return;
    }
    asking.current = true;
    const listed = open;
    const go = await confirmGeneric(line).finally(() => (asking.current = false));
    if (!go) {
      // The search stays, to choose another. The question had closed the list.
      setOpen(listed);
      focusBox();
      return;
    }
    ui.open("rx", "list", doc.addItem("rx", line));
    setOpen(listed);
    if (picked) {
      setPicked(null);
      reset();
    } else setDone(true);
    focusBox();
  };

  const choose = (o: Option) => (o.generic ? pickGeneric(o.generic) : o.recent ? void add({ hit: o.recent }) : void add(o));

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
      else if (options[at]) choose(options[at]);
      else if (typedBlocked) toast(BLOCKED_TEXT, "err");
    } else if (e.key === "Backspace" && !query && picked) {
      e.preventDefault();
      setPicked(null);
    } else if (e.key === "Escape" && ((query && !done) || picked || (open && options.length))) {
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      setOpen(false);
      if (query) setQuery("");
      else setPicked(null);
    }
  };

  if (!searchAllowed) {
    return (
      <p className="rxe-muted">Medicine search is locked by Super Admin. You can still type a name if the line editor allows it.</p>
    );
  }

  const placeholder = !genericMode
    ? "Type a medicine (brand or generic), e.g. napa"
    : picked
      ? `Filter ${picked.generic} medicines, e.g. 500 or syrup`
      : "Type a generic, e.g. paracetamol";

  return (
    <div className={`rxe-addbox${genericMode ? " is-generic-mode" : ""}`}>
      <div ref={field} className="rxe-addbox-field">
        <span className="rxe-addbox-plus" aria-hidden="true">
          +
        </span>
        {picked && (
          <button
            type="button"
            className="rxe-addbox-token"
            title="Back to all generics (Backspace)"
            onClick={() => {
              setPicked(null);
              focusBox();
            }}
          >
            {picked.generic}
            <span aria-hidden="true">×</span>
            <span className="sr-only">, back to all generics</span>
          </button>
        )}
        <input
          ref={input}
          type="text"
          value={query}
          autoFocus
          role="combobox"
          aria-expanded={open && options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={genericMode ? (picked ? `Search ${picked.generic} medicines` : "Search generic") : "Search medicine by brand or generic"}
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
        {local && (
          <button
            type="button"
            className={`rxe-mode-toggle${genericMode ? " is-generic" : ""}`}
            aria-label={genericMode ? "Switch to medicine search" : "Switch to generic search"}
            title={genericMode ? "Searching by generic. Click to search medicines." : "Searching medicines. Click to search by generic."}
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggleGeneric}
          >
            {genericMode ? "Medicine" : "Generic"}
          </button>
        )}
        <DictationMic
          value={done ? "" : query}
          onTranscript={(next) => {
            setQuery(capitalFirst(next));
            setDone(false);
            setOpen(true);
            setCursor(0);
            input.current?.focus();
          }}
          label="Dictate medicine search"
          sttMode="drug"
          preferLang="en-US"
        />
      </div>
      {error && <p className="rxe-error">Medicine search is not available: {error}. You can still add a name as typed.</p>}
      {open && options.length > 0 && (
          <FloatList anchor={field} id={listId} className="is-search is-meds">
            {genericMode && picked && (
              <li role="presentation" className="rxe-quick-label">
                {picked.generic} · {genericMeds.length} {genericMeds.length === 1 ? "medicine" : "medicines"}
              </li>
            )}
            {options.map((o, i) => (
              <li
                key={o.hit ? o.hit.id || `own:${o.hit.brand}|${o.hit.form}|${o.hit.strength}` : o.recent ? `r:${o.recent.brand}|${o.recent.form}|${o.recent.strength}` : o.generic ? `g:${o.generic.generic}` : `typed:${o.typed}`}
                role="option"
                aria-selected={i === at}
                className={`${i === at ? "is-on" : ""}${optionAdded(o) ? " is-added" : ""}`}
                onMouseEnter={() => setCursor(i)}
                onClick={() => choose(o)}
              >
                {o.hit ? (
                  <MedLine m={o.hit} added={optionAdded(o)} />
                ) : o.recent ? (
                  <MedLine m={o.recent} used={o.recent.used} added={optionAdded(o)} />
                ) : o.generic ? (
                  <>
                    <span>
                      <strong>{o.generic.generic}</strong>
                    </span>
                    <small className="rxe-muted">{o.generic.brands} brands · Enter to see them</small>
                  </>
                ) : (
                  <span>
                    Add “<strong>{o.typed}</strong>” as typed
                  </span>
                )}
              </li>
            ))}
            {more && (
              <li role="presentation">
                <LoadMore busy={loading} onClick={loadMore}>
                  {genericMode && !picked ? "Load more generics" : "Load more medicines"}
                </LoadMore>
              </li>
            )}
          </FloatList>
      )}
      {genericMode && picked && options.length === 0 && <p className="rxe-muted">No {picked.generic} medicine matches “{q}”.</p>}
      {genericMode && !picked && q && options.length === 0 && (
        <p className="rxe-muted">{isBlocked({ brand: q, generic: q }) ? BLOCKED_TEXT : `No generic matches “${q}”.`}</p>
      )}
      {typedBlocked && !loading && <p className="rxe-muted">{BLOCKED_TEXT}</p>}

      {/* Empty box: suggested medicines (brand mode) or common generics (generic mode). */}
      {!genericMode && quickAll.length > 0 && (
        <div className="rxe-quick">
          <span className="rxe-quick-label">{quickAll.some((m) => m.used) ? "Your most used, then suggested" : "Suggested"}</span>
          <div className="rxe-chips">
            {quickAll.slice(0, quickShown).map((m) => (
              <button
                key={`${m.brand}|${m.form}|${m.strength}`.toLowerCase()}
                type="button"
                className={`rxe-chip${isAdded(m) ? " is-added" : ""}`}
                title={[m.generic, m.used ? `prescribed ${m.used}×` : ""].filter(Boolean).join(" · ")}
                onClick={() => void add({ hit: m })}
              >
                <PickMark added={isAdded(m)} />
                <span>
                  {medName(m)} {m.strength}
                  {m.sponsored && <small className="rxe-sponsored">Sponsored</small>}
                </span>
              </button>
            ))}
          </div>
          {quickShown < quickAll.length && (
            <LoadMore onClick={() => setQuickShown((n) => n + QUICK_PAGE)}>Load more ({quickAll.length - quickShown} more)</LoadMore>
          )}
        </div>
      )}
      {!q && genericMode && !picked && generics.length > 0 && (
        <div className="rxe-quick">
          <span className="rxe-quick-label">Common generics: pick one to see its medicines</span>
          <div className="rxe-chips">
            {generics.slice(0, limit).map((g) => (
              <button key={g.generic} type="button" className="rxe-chip is-generic" title={`${g.generic} · ${g.brands} brands`} onClick={() => pickGeneric(g)}>
                <span className="rxe-chip-text">{g.generic}</span>
                <span className="rxe-chip-count">{g.brands}</span>
              </button>
            ))}
          </div>
          {generics.length > limit && <LoadMore onClick={loadMore}>Load more generics</LoadMore>}
        </div>
      )}
    </div>
  );
});

const medName = (m: RecentMed) => [formLabel(normalizeForm(m.form)), m.brand].filter(Boolean).join(" ");

function MedLine({ m, used, added }: { m: Hit; used?: number; added: boolean }) {
  return (
    <>
      <span>
        {added && <PickMark added />}
        <strong>{medName(m)}</strong> {m.strength}
        {m.sponsored && <small className="rxe-sponsored">Sponsored</small>}
      </span>
      <small className="rxe-muted">
        {[m.generic, m.company].filter(Boolean).join(" · ")}
        {m.priceBdt != null ? ` · ৳${m.priceBdt}` : ""}
        {used ? ` · prescribed ${used}×` : ""}
      </small>
    </>
  );
}

function LoadMore({ onClick, busy, children }: { onClick: () => void; busy?: boolean; children: ReactNode }) {
  return (
    <button type="button" className="rxe-loadmore" onClick={onClick} disabled={busy} onMouseDown={(e) => e.preventDefault()}>
      {busy ? "Loading…" : children}
    </button>
  );
}
