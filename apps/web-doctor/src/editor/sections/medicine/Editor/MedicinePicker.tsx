import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BLOCKED_TEXT, catalogBlocker, isBlocked } from "../../../../catalog/blocklist";
import { useCatalog } from "../../../../catalog/catalog";
import { getOrgPublicCached, getOrgPublicVersion, subscribeOrgPublic } from "../../../../lib/orgControls";
import type { CatalogMedicine } from "../../../../catalog/search";
import type { RxMed } from "../../../content";
import { formLabel } from "../format";
import { normalizeForm } from "../model";
import { sameMed } from "../steps";
import { readTyped } from "../../shared/searchBox";
import { useFitPopover } from "./Pill";

const toMed = (m: CatalogMedicine): RxMed => ({ medicineId: m.id, brand: m.brand, generic: m.generic, form: normalizeForm(m.form), strength: m.strength });

/**
 * A small "+ Or" / "+ Medicine" button that opens a medicine search: with an
 * empty box it lists other brands of `generic` first (what a doctor usually
 * allows instead), typing searches the whole catalogue, and a name not in the
 * catalogue can be used as typed. Medicines in `exclude` are not offered.
 */
export function MedicinePicker({
  label,
  title,
  generic,
  strength,
  exclude,
  onPick,
  className = "",
}: {
  label: string;
  title: string;
  generic?: string;
  strength?: string;
  exclude: RxMed[];
  onPick: (m: RxMed) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    // Esc closes only the picker, not the section panel around it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <span ref={box} className={`rxe-pill-wrap ${className}`}>
      <button type="button" className={`rxe-addlink${open ? " is-open" : ""}`} aria-expanded={open} title={title} onClick={() => setOpen((o) => !o)}>
        {label}
      </button>
      {open && (
        <PickerBody
          generic={generic}
          strength={strength}
          exclude={exclude}
          title={title}
          onPick={(m) => {
            if (!isBlocked(m)) onPick(m);
            setOpen(false);
          }}
        />
      )}
    </span>
  );
}

function PickerBody({
  generic,
  strength,
  exclude,
  title,
  onPick,
}: {
  generic?: string;
  strength?: string;
  exclude: RxMed[];
  title: string;
  onPick: (m: RxMed) => void;
}) {
  const { index: catalog } = useCatalog();
  const orgTick = useSyncExternalStore(subscribeOrgPublic, getOrgPublicVersion, () => 0);
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const pop = useRef<HTMLSpanElement>(null);
  const query = q.trim();
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");

  const used = (m: RxMed) => exclude.some((e) => sameMed(e, m));
  const sponsored = (m: RxMed) => pool.some((p) => p.sponsored && p.id === m.medicineId);
  void orgTick;
  const pool: CatalogMedicine[] = !catalog
    ? []
    : query
      ? catalog.searchMedicines(query, 30, catalogBlocker(), getOrgPublicCached().pharmaBinds)
      : generic
        ? catalog
            .medicinesForGeneric(generic, 300, getOrgPublicCached().pharmaBinds, catalogBlocker())
            // Sponsored first, then the same strength, then the rest of the generic.
            .sort((a, b) => Number(!!b.sponsored) - Number(!!a.sponsored) || Number(!!strength && norm(b.strength) === norm(strength)) - Number(!!strength && norm(a.strength) === norm(strength)))
        : [];
  const hits = pool.map(toMed).filter((m) => !used(m)).slice(0, 12);
  const typedBlocked = !!query && isBlocked({ brand: query });
  const typed: RxMed | null = query && !typedBlocked && !hits.some((h) => norm(h.brand) === norm(query)) ? { brand: query, generic: "", form: "", strength: "" } : null;
  const list = [...hits, ...(typed ? [typed] : [])];
  const at = Math.min(cursor, Math.max(0, list.length - 1));
  useFitPopover(pop, true, [list.length]);

  return (
    <span ref={pop} className="rxe-pop is-left is-panel rxe-picker" role="dialog" aria-label={title}>
      <input
        autoFocus
        className="rxe-pop-type"
        value={q}
        placeholder="Search brand or generic…"
        aria-label={title}
        role="combobox"
        aria-expanded={list.length > 0}
        onChange={(e) => {
          setQ(readTyped(e));
          setCursor(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && list.length) {
            e.preventDefault();
            setCursor((at + 1) % list.length);
          } else if (e.key === "ArrowUp" && list.length) {
            e.preventDefault();
            setCursor((at - 1 + list.length) % list.length);
          } else if (e.key === "Enter" && list[at]) {
            e.preventDefault();
            onPick(list[at]);
          }
        }}
      />
      {!query && generic && hits.length > 0 && <span className="rxe-muted rxe-picker-hint">Other brands of {generic}</span>}
      {list.length === 0 && <span className="rxe-muted rxe-picker-hint">{typedBlocked ? BLOCKED_TEXT : query ? "No medicine found." : "Type a brand or generic name."}</span>}
      <span className="rxe-picker-list" role="listbox">
        {list.map((m, i) => (
          <button
            key={`${m.medicineId ?? "typed"}-${m.brand}-${m.strength}`}
            type="button"
            role="option"
            aria-selected={i === at}
            className={`rxe-menu-row${i === at ? " is-cursor" : ""}`}
            onMouseEnter={() => setCursor(i)}
            onClick={() => onPick(m)}
          >
            {m === typed ? (
              <span>
                Use “<strong>{m.brand}</strong>”
              </span>
            ) : (
              <>
                <span>
                  <strong>{[formLabel(m.form), m.brand].filter(Boolean).join(" ")}</strong> {m.strength}
                  {sponsored(m) && <small className="rxe-sponsored">Sponsored</small>}
                </span>
                {m.generic && <small className="rxe-muted">{m.generic}</small>}
              </>
            )}
          </button>
        ))}
      </span>
    </span>
  );
}
