import { observer } from "mobx-react-lite";
import { useEffect, useRef } from "react";
import { getSection, type PadColumn, type SectionKey } from "../sections";
import { useEditor } from "../store/context";

/**
 * Layout drawer (FEATURE_PLAN §3.1): one or two columns, show/hide, move
 * up/down and between columns, reset. Rx can't be hidden. Saved per doctor.
 */
export const LayoutDrawer = observer(function LayoutDrawer() {
  const { ui } = useEditor();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (ui.layoutOpen) ref.current?.focus({ preventScroll: true });
  }, [ui.layoutOpen]);

  if (!ui.layoutOpen) return null;

  return (
    <aside
      ref={ref}
      tabIndex={-1}
      className="rxe-drawer"
      role="dialog"
      aria-modal="false"
      aria-labelledby="rxe-layout-title"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          ui.setLayoutOpen(false);
        }
      }}
    >
      <header className="rxe-drawer-head">
        <h2 id="rxe-layout-title">Layout</h2>
        <button type="button" className="rxe-icon-btn" aria-label="Close layout" onClick={() => ui.setLayoutOpen(false)}>
          ×
        </button>
      </header>

      <div className="rxe-drawer-body">
        <fieldset className="rxe-seg">
          <legend>Columns</legend>
          {([2, 1] as const).map((n) => (
            <label key={n} className={ui.layout.columns === n ? "is-on" : ""}>
              <input
                type="radio"
                name="rxe-columns"
                checked={ui.layout.columns === n}
                onChange={() => ui.setColumns(n)}
              />
              {n === 2 ? "Two columns" : "One column"}
            </label>
          ))}
        </fieldset>

        <ColumnList column="left" title={ui.layout.columns === 2 ? "Left column" : "Top"} />
        <ColumnList column="right" title={ui.layout.columns === 2 ? "Right column" : "Then"} />

        <p className="rxe-hint">Changes apply straight away and are saved for your next visit.</p>
        <button type="button" className="rxe-btn" onClick={ui.resetLayout}>
          Reset to default
        </button>
      </div>
    </aside>
  );
});

const ColumnList = observer(function ColumnList({ column, title }: { column: PadColumn; title: string }) {
  const { ui } = useEditor();
  const keys = ui.layout[column];
  const other: PadColumn = column === "left" ? "right" : "left";
  return (
    <div className="rxe-layout-col">
      <h3>{title}</h3>
      <ul>
        {keys.map((k: SectionKey, i: number) => {
          const def = getSection(k);
          const hidden = ui.isHidden(k);
          return (
            <li key={k} className={hidden ? "is-hidden" : ""}>
              <label className="rxe-check">
                <input
                  type="checkbox"
                  checked={!hidden}
                  disabled={!def.hideable}
                  onChange={(e) => ui.setHidden(k, !e.target.checked)}
                />
                {def.title}
                {!def.hideable && <span className="rxe-muted"> (always shown)</span>}
              </label>
              <span className="rxe-layout-actions">
                <button
                  type="button"
                  className="rxe-icon-btn"
                  aria-label={`Move ${def.title} up`}
                  disabled={i === 0}
                  onClick={() => ui.move(k, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="rxe-icon-btn"
                  aria-label={`Move ${def.title} down`}
                  disabled={i === keys.length - 1}
                  onClick={() => ui.move(k, 1)}
                >
                  ↓
                </button>
                {ui.layout.columns === 2 && (
                  <button
                    type="button"
                    className="rxe-icon-btn"
                    aria-label={`Move ${def.title} to the ${other} column`}
                    onClick={() => ui.moveToColumn(k, other)}
                  >
                    {column === "left" ? "→" : "←"}
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
});
