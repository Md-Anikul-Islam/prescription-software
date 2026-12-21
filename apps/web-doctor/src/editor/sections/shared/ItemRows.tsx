import { observer } from "mobx-react-lite";
import { TeethText } from "../specialties/dentistry/TeethText";
import type { SectionEditorProps, SectionModule } from "../types";
import { todayIso } from "./padFormat";

/**
 * The section's current items, as they read on the pad, with move and remove.
 * Shared by the scaffold editors until each section's item editor lands
 * (E-03 onward); the line the doctor clicked on the pad is highlighted.
 */
export const ItemRows = observer(function ItemRows({
  format,
  doc,
  ui,
  listKey,
  empty = "Nothing added yet.",
}: SectionEditorProps & {
  format: SectionModule["format"];
  /** Content list the rows edit; omit for sections with no plain list. */
  listKey?: Parameters<SectionEditorProps["doc"]["removeItem"]>[0];
  empty?: string;
}) {
  const groups = format(doc.content, todayIso()).filter((g) => g.lines.length);
  if (!groups.length) return <p className="rxe-muted rxe-panel-empty">{empty}</p>;
  return (
    <div className="rxe-rows">
      {groups.map((g, gi) => (
        <div key={g.label ?? gi}>
          {g.label && <div className="rxe-group-label">{g.label}</div>}
          <ul>
            {g.lines.map((line) => {
              const hl = ui.active?.itemIndex === line.index;
              const canEdit = listKey && line.index >= 0;
              return (
                <li key={line.index} className={`rxe-row${hl ? " is-highlighted" : ""}`}>
                  <span
                    className={`rxe-row-text${canEdit ? " is-clickable" : ""}`}
                    onClick={canEdit ? () => ui.open(ui.active?.section ?? listKey, "list", line.index) : undefined}
                    title={canEdit ? "Click to change" : undefined}
                  >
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
                  {canEdit && (
                    <span className="rxe-row-actions">
                      <button type="button" className="rxe-icon-btn" aria-label={`Move ${line.text} up`} onClick={() => doc.moveItem(listKey, line.index, -1)}>
                        ↑
                      </button>
                      <button type="button" className="rxe-icon-btn" aria-label={`Move ${line.text} down`} onClick={() => doc.moveItem(listKey, line.index, 1)}>
                        ↓
                      </button>
                      <button type="button" className="rxe-icon-btn" aria-label={`Remove ${line.text}`} onClick={() => doc.removeItem(listKey, line.index)}>
                        ×
                      </button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
});
