import { observer } from "mobx-react-lite";
import { useEffect, useRef, type ReactNode } from "react";
import { TeethText } from "../specialties/dentistry/TeethText";
import type { SectionEditorProps, SectionModule } from "../types";
import { markAt, withMark, type MarkPart } from "./highlight";
import { HighlightMark } from "./HighlightMark";
import { NoteInput } from "./NoteInput";
import { todayIso, type PadLine } from "./padFormat";

/** What one item's row holds besides move and remove. */
export type ItemRow = {
  label: ReactNode;
  /** Small grey text after the name: ICD code, generic name. */
  sub?: string;
  /** The section's own boxes (PickInput, DateCell…). */
  fields?: ReactNode;
  note?: { section: string; item: string; value: string | undefined; onSave: (note: string) => void };
  /** A full-width part under the row. */
  below?: ReactNode;
};

/**
 * The section's items, one row each, filled in directly: name, the section's
 * boxes and a note (as DigitalRx). Lines that are not list items (vitals, a
 * specialty form) show as text.
 */
export const ItemRows = observer(function ItemRows({
  format,
  doc,
  ui,
  listKey,
  row,
  heads,
  empty = "Nothing added yet.",
}: SectionEditorProps & {
  format: SectionModule["format"];
  /** Content list the rows edit; omit for sections with no plain list. */
  listKey?: Parameters<SectionEditorProps["doc"]["removeItem"]>[0];
  row?: (index: number) => ItemRow | null;
  /** Column titles, for sections whose rows all have the same boxes: the name, then [title, width]. */
  heads?: { name: string; cells: [string, number][] };
  empty?: string;
}) {
  const groups = format(doc.content, todayIso()).filter((g) => g.lines.length);
  const root = useRef<HTMLDivElement>(null);
  const at = ui.active?.itemIndex;
  const total = groups.reduce((n, g) => n + g.lines.length, 0);
  const lastTotal = useRef<number | null>(null);

  // Opened from a line on the pad: bring its row into view. Not after adding, or the list being picked from would move.
  useEffect(() => {
    const added = lastTotal.current !== null && total > lastTotal.current;
    lastTotal.current = total;
    if (at != null && !added) root.current?.querySelector(".is-highlighted")?.scrollIntoView({ block: "nearest" });
  }, [at, total]);

  if (!groups.length) return <p className="rxe-muted rxe-panel-empty">{empty}</p>;

  const remove = (index: number) => {
    if (!listKey) return;
    doc.removeItem(listKey, index);
    ui.itemRemoved(listKey, index);
  };

  const item = (line: PadLine, n: number, lines: PadLine[]) => {
    const r = listKey && line.index >= 0 ? row?.(line.index) : null;
    const hl = at === line.index ? " is-highlighted" : "";
    if (!r || !listKey) {
      return (
        <li key={line.index} className={`rxe-row${hl}`}>
          <span className="rxe-row-text">
            <span>
              {line.num != null && <span className="rxe-line-num">{line.num}</span>}
              <TeethText text={line.text} />
            </span>
            {line.sub?.map((s, i) => (
              <small key={i} className={`is-${s.kind}`} lang={s.kind === "sig" ? "bn" : undefined}>
                {s.text}
              </small>
            ))}
          </span>
        </li>
      );
    }
    const [up, down] = [lines[n - 1], lines[n + 1]];
    const marks = markAt(listKey, doc.content, line.index);
    const marker = (part: MarkPart) => (
      <HighlightMark section={listKey} part={part} item={line.text} value={marks?.[part]} onChange={(color) => doc.updateItem(listKey, line.index, { hl: withMark(marks, part, color) })} />
    );
    return (
      <li key={line.index} className={`rxe-row is-item${hl}`}>
        <div className="rxe-row-cells">
          <span className="rxe-row-name">
            <span className="rxe-row-num">{n + 1}</span>
            <span>
              <span className={marks?.name ? "rxe-hl" : undefined} style={{ background: marks?.name }}>
                {r.label}
              </span>
              {r.sub && <small>{r.sub}</small>}
            </span>
            {marker("name")}
          </span>
          {r.fields}
          {r.note && <NoteInput compact placeholder="Add note" suggest={{ section: r.note.section, item: r.note.item }} value={r.note.value} onSave={r.note.onSave} tint={marks?.note} />}
          {r.note?.value && marker("note")}
          {r.below}
        </div>
        <span className="rxe-row-actions">
          {lines.length > 1 && (
            <span className="rxe-row-move">
              <button type="button" aria-label={`Move ${line.text} up`} title="Move up" disabled={!up} onClick={() => doc.swapItems(listKey, line.index, up.index)}>
                ▲
              </button>
              <button type="button" aria-label={`Move ${line.text} down`} title="Move down" disabled={!down} onClick={() => doc.swapItems(listKey, line.index, down.index)}>
                ▼
              </button>
            </span>
          )}
          <button type="button" className="rxe-icon-btn is-remove" aria-label={`Remove ${line.text}`} title="Remove" onClick={() => remove(line.index)}>
            ×
          </button>
        </span>
      </li>
    );
  };

  return (
    <div className="rxe-rows" ref={root}>
      {/* A dentist's rows also carry a Teeth button of changing width, so titles would not line up. */}
      {heads && ui.specialty !== "dental" && (
        <div className="rxe-row-heads" aria-hidden="true">
          <span className="rxe-row-name">{heads.name}</span>
          {heads.cells.map(([title, width]) => (
            <span key={title} className="rxe-pick" style={{ flexBasis: width }}>
              {title}
            </span>
          ))}
          <span className="rxe-notecell">Note</span>
        </div>
      )}
      {groups.map((g, gi) => (
        <div key={g.label ?? gi}>
          {g.label && <div className="rxe-group-label">{g.label}</div>}
          <ul>{g.lines.map(item)}</ul>
        </div>
      ))}
    </div>
  );
});
