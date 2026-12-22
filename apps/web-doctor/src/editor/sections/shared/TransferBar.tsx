import { useEffect, useState } from "react";

export type TransferItem = { index: number; label: string; hint?: string; ticked: boolean };

/**
 * A slim bar under a list: tick the items, then one button moves or copies
 * them to another section (Investigation → History, History drug → Rx).
 * Ticks start from each item's default and start again when the list changes.
 */
export function TransferBar({
  title,
  items,
  action,
  onApply,
}: {
  title: string;
  items: TransferItem[];
  /** Button text for n ticked items, e.g. "Move 2 to History". */
  action: (n: number) => string;
  onApply: (indexes: number[]) => void;
}) {
  const listKey = items.map((it) => `${it.index}:${it.label}:${it.ticked}`).join("|");
  const [ticked, setTicked] = useState<Set<number>>(() => new Set(items.filter((it) => it.ticked).map((it) => it.index)));
  useEffect(() => setTicked(new Set(items.filter((it) => it.ticked).map((it) => it.index))), [listKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!items.length) return null;
  const chosen = items.filter((it) => ticked.has(it.index)).map((it) => it.index);
  const toggle = (i: number) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  return (
    <div className="rxe-transfer" role="group" aria-label={title}>
      <span className="rxe-quick-label">{title}</span>
      <div className="rxe-transfer-items">
        {items.map((it) => (
          <label key={it.index} className="rxe-transfer-item">
            <input type="checkbox" checked={ticked.has(it.index)} onChange={() => toggle(it.index)} />
            <span>{it.label}</span>
            {it.hint && <small className="rxe-muted">{it.hint}</small>}
          </label>
        ))}
      </div>
      <button type="button" className="rxe-btn is-primary rxe-transfer-go" disabled={!chosen.length} onClick={() => onApply(chosen)}>
        {action(chosen.length)}
      </button>
    </div>
  );
}
