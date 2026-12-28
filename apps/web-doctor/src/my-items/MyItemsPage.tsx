import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { isBoundProduct } from "../catalog/medicineOrder";
import { movePlaces, placeOf } from "../doctorData/itemRules";
import { deleteItems, itemsReady, listItems, pullItems, putData, restoreItems, useItemsVersion, type DoctorItem } from "../doctorData/items";
import { shortDate } from "../editor/visit/pastVisit";
import { useT } from "../lib/i18n";
import { getOrgPublicCached, getOrgPublicVersion, subscribeOrgPublic } from "../lib/orgControls";
import { itemSections, removedText, searchRows, type ItemRow } from "./itemList";
import "./my-items.css";

/** Everything the editor remembers for this doctor, to take out what should not be suggested again. */
export function MyItemsPage() {
  const tr = useT();
  const version = useItemsVersion();
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState("cc");
  const [q, setQ] = useState("");
  const query = useDeferredValue(q.trim());
  const [removed, setRemoved] = useState<{ text: string; items: DoctorItem[] } | null>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    void itemsReady().then(() => live && setReady(true));
    void pullItems();
    return () => {
      live = false;
    };
  }, []);

  const sections = useMemo(
    () => itemSections({ terms: listItems("term"), notes: listItems("note"), meds: listItems("med"), doses: listItems("dose") }),
    [version], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const orgTick = useSyncExternalStore(subscribeOrgPublic, getOrgPublicVersion, () => 0);
  // Sponsored medicines are always first in the search, so here too; the doctor orders the others.
  const meds = useMemo(() => {
    const binds = getOrgPublicCached().pharmaBinds;
    const all = sections.find((s) => s.key === "med")?.rows ?? [];
    const locked = all.filter((r) => binds.some((b) => isBoundProduct(r.items[0].data as { brand: string; generic: string }, b)));
    return { locked, free: all.filter((r) => !locked.includes(r)) };
  }, [sections, orgTick]);
  const ordered = useMemo(() => sections.map((s) => (s.key === "med" ? { ...s, rows: [...meds.locked, ...meds.free] } : s)), [sections, meds]);
  const placed = meds.free.filter((r) => placeOf(r.items[0]) !== null);
  const move = (row: ItemRow, to: number) => {
    const list = meds.free.map((r) => r.items[0]);
    const from = meds.free.indexOf(row);
    if (from < 0 || to < 0 || to >= list.length || to === from) return;
    putData(movePlaces(list, from, to).map(({ it, pos }) => ({ it, data: { ...it.data, pos } })));
  };
  const resetOrder = () =>
    putData(
      placed.map(({ items: [it] }) => {
        const { pos: _pos, ...data } = it.data;
        return { it, data };
      }),
    );
  const found = useMemo(() => ordered.map((s) => ({ ...s, rows: searchRows(s.rows, query) })), [ordered, query]);
  const shown = query ? found.filter((s) => s.rows.length) : found.filter((s) => s.key === open);

  const remove = (text: string, items: DoctorItem[]) => {
    deleteItems(items);
    setRemoved({ text, items });
    // The pressed button is gone: keep the keyboard in the list.
    list.current?.focus();
  };
  // A search may show only some of a row's notes; removing the row removes all it holds.
  const removeRow = (row: ItemRow) => remove(removedText(row), row.items);

  return (
    <div className="mi">
      <header className="mi-head">
        <div>
          <h1>{tr("myItems")}</h1>
          <p>What the Rx editor remembers from your prescriptions, most suggested first. Remove what you do not want suggested. The ready-made lists and your saved prescriptions stay as they are.</p>
        </div>
        <input className="mi-search" type="search" value={q} placeholder="Search all items" aria-label="Search all items" onChange={(e) => setQ(e.target.value)} />
      </header>

      <div className="mi-body">
        <nav className="mi-nav" aria-label="Sections">
          {found.map((s) => (
            <button
              key={s.key}
              type="button"
              className={!query && s.key === open ? "is-on" : ""}
              aria-current={!query && s.key === open ? "true" : undefined}
              onClick={() => {
                setOpen(s.key);
                setQ("");
              }}
            >
              <span>{s.label}</span>
              <span className="mi-count">{s.rows.length}</span>
            </button>
          ))}
        </nav>

        <div className="mi-list" ref={list} tabIndex={-1}>
          {shown.map((s) => (
            <section key={s.key} aria-label={s.label}>
              <h2>{s.label}</h2>
              {s.key === "med" && s.rows.length > 0 && (
                <p className="mi-order">
                  Move a medicine up to have it suggested sooner. {meds.locked.length > 0 && "Sponsored medicines always come first and cannot be moved. "}
                  {placed.length > 0 && (
                    <button type="button" className="mi-link" onClick={resetOrder}>
                      Go back to most used first
                    </button>
                  )}
                </p>
              )}
              {s.rows.length === 0 && <p className="mi-empty">{ready ? "Nothing remembered here yet. Items appear after you save a prescription with them." : "Loading…"}</p>}
              <ul>
                {s.rows.map((r) => (
                  <li key={r.id}>
                    <div className={`mi-row${s.key === "med" ? " is-med" : ""}`}>
                      {s.key === "med" &&
                        (meds.locked.includes(r) ? (
                          <span className="mi-lock" role="img" aria-label="Sponsored: always first" title="Sponsored: always first">
                            <LockIcon />
                          </span>
                        ) : (
                          <MoveButtons label={r.label} at={meds.free.indexOf(r)} count={meds.free.length} onMove={(to) => move(meds.free[meds.free.indexOf(r)], to)} />
                        ))}
                      <span className="mi-label">
                        {r.label}
                        {r.sub && <small>{r.sub}</small>}
                        {s.key === "med" && meds.locked.includes(r) && <small className="mi-sponsored">Sponsored</small>}
                      </span>
                      <span className="mi-uses">{r.uses != null && `${r.uses} use${r.uses === 1 ? "" : "s"}`}</span>
                      <span className="mi-date">{r.at && shortDate(r.at)}</span>
                      <RemoveButton label={r.label} onClick={() => removeRow(r)} />
                    </div>
                    {r.notes.map((n) => (
                      <div key={n.id} className="mi-row is-note">
                        <span className="mi-label">{n.label}</span>
                        <RemoveButton label={n.label} onClick={() => remove(`Note “${n.label}” removed.`, [n.item])} />
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {query && shown.length === 0 && <p className="mi-empty">Nothing found for “{query}”.</p>}
        </div>
      </div>

      <div className="mi-undo" role="status">
        {removed && (
          <div>
            <span>{removed.text}</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                restoreItems(removed.items);
                setRemoved(null);
                list.current?.focus();
              }}
            >
              Undo
            </button>
            <button type="button" className="mi-x" aria-label="Close" onClick={() => setRemoved(null)}>
              ✕
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const LockIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
    <rect x="3" y="7" width="10" height="7" rx="1.5" />
    <path d="M5 7V5a3 3 0 0 1 6 0v2" />
  </svg>
);

function MoveButtons({ label, at, count, onMove }: { label: string; at: number; count: number; onMove: (to: number) => void }) {
  const button = (text: string, name: string, to: number, off: boolean) => (
    <button type="button" className="mi-move" aria-label={`${name}: ${label}`} title={name} disabled={off} onClick={() => onMove(to)}>
      {text}
    </button>
  );
  return (
    <span className="mi-moves">
      {button("⤒", "Move to the top", 0, at <= 0)}
      {button("↑", "Move up", at - 1, at <= 0)}
      {button("↓", "Move down", at + 1, at < 0 || at >= count - 1)}
    </span>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="mi-x" aria-label={`Remove ${label}`} title="Remove" onClick={onClick}>
      ✕
    </button>
  );
}
