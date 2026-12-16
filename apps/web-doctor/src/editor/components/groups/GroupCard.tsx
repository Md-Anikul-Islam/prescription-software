import { useMemo, useState } from "react";
import { groupItems, pickContent, summary, type GroupContent } from "../../../groups/apply";

/** A group or template as the cards show it: the doctor's own, or a platform preset. */
export type GroupView = {
  id: string;
  name: string;
  owner: "mine" | "preset";
  content: GroupContent;
  useCount?: number;
  /** Preset groups: the specialty list they come from. */
  specialty?: string;
};

/**
 * One group: name, what it holds and how often it was used. Opening it shows
 * every item with a tick, so the doctor can leave some out, then
 * "Add" (keeps what is written) or "Replace" (empties the section first).
 */
export function GroupCard({
  group,
  open,
  onToggle,
  addLabel = "Add",
  replaceLabel,
  onApply,
  onRename,
  onDelete,
}: {
  group: GroupView;
  open: boolean;
  onToggle: () => void;
  addLabel?: string;
  /** Omit to hide Replace. */
  replaceLabel?: string;
  onApply: (content: GroupContent, replace: boolean) => void;
  onRename?: (name: string) => void;
  onDelete?: () => void;
}) {
  const items = useMemo(() => groupItems(group.content), [group.content]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(items.map((i) => i.ref)));
  const [renaming, setRenaming] = useState<string | null>(null);
  const many = new Set(items.map((i) => i.key)).size > 1;
  const all = picked.size === items.length;
  const bodyId = `rxe-gcard-${group.id}`;

  const toggle = (ref: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(ref)) next.delete(ref);
      else next.add(ref);
      return next;
    });

  const apply = (replace: boolean) => onApply(all ? group.content : pickContent(group.content, picked), replace);

  const saveName = () => {
    if (renaming?.trim() && renaming.trim() !== group.name) onRename?.(renaming);
    setRenaming(null);
  };

  return (
    <li className={`rxe-gcard${open ? " is-open" : ""}`}>
      <div className="rxe-gcard-head">
        {renaming != null ? (
          <input
            className="rxe-input"
            autoFocus
            value={renaming}
            aria-label="Group name"
            onChange={(e) => setRenaming(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") saveName();
              if (e.key === "Escape") {
                e.stopPropagation();
                e.nativeEvent.stopImmediatePropagation();
                setRenaming(null);
              }
            }}
            onBlur={saveName}
          />
        ) : (
          <button type="button" className="rxe-gcard-title" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
            <span className="rxe-gcard-name">
              {group.name}
              <span className={`rxe-gcard-owner is-${group.owner}`}>{group.owner === "mine" ? "Mine" : "Preset"}</span>
            </span>
            <small className="rxe-muted">
              {summary(group.content)}
              {group.useCount ? ` · used ${group.useCount}×` : ""}
              {group.specialty ? ` · ${group.specialty}` : ""}
            </small>
          </button>
        )}
        {!open && renaming == null && (
          <button type="button" className="rxe-btn" onClick={() => onApply(group.content, false)} title={`${addLabel} all ${items.length} items`}>
            {addLabel}
          </button>
        )}
      </div>

      {open && (
        <div id={bodyId} className="rxe-gcard-body">
          <div className="rxe-gcard-tools">
            <button type="button" className="rxe-link" onClick={() => setPicked(all ? new Set() : new Set(items.map((i) => i.ref)))}>
              {all ? "Untick all" : "Tick all"}
            </button>
            <span className="rxe-muted">
              {picked.size} of {items.length} ticked
            </span>
          </div>
          <ul className="rxe-gcard-items">
            {items.map((it) => (
              <li key={it.ref}>
                <label>
                  <input type="checkbox" checked={picked.has(it.ref)} onChange={() => toggle(it.ref)} />
                  <span>
                    {many && <small className="rxe-muted">{it.sectionLabel} · </small>}
                    {it.text}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="rxe-gcard-actions">
            <button type="button" className="rxe-btn is-primary" disabled={!picked.size} onClick={() => apply(false)}>
              {addLabel} {all ? "all" : picked.size}
            </button>
            {replaceLabel && (
              <button type="button" className="rxe-btn" disabled={!picked.size} onClick={() => apply(true)}>
                {replaceLabel}
              </button>
            )}
            <span className="rxe-actionbar-spacer" />
            {onRename && (
              <button type="button" className="rxe-link" onClick={() => setRenaming(group.name)}>
                Rename
              </button>
            )}
            {onDelete && (
              <button type="button" className="rxe-link is-danger" onClick={onDelete}>
                Delete
              </button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
