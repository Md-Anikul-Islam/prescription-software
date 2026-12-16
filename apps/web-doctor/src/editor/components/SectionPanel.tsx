import { observer } from "mobx-react-lite";
import { useEffect, useRef } from "react";
import type { RxContentV2 } from "../content";
import { getModule, type SectionKey } from "../sections";
import { useEditor } from "../store/context";
import type { RxDocument } from "../store/RxDocument";
import { contentFromPast } from "../visit/pastVisit";

/** Adds one section's items from a past prescription; returns how many were added. */
function copySection(doc: RxDocument, key: SectionKey, past: RxContentV2): number {
  if (key === "fu") {
    if (!past.fu) return 0;
    doc.setFollowUp(past.fu);
    return 1;
  }
  const items = key === "oe" ? past.oe.findings : past[key];
  const before = doc.count(key);
  for (const it of items) doc.addItem(key, JSON.parse(JSON.stringify(it)) as never);
  return doc.count(key) - before;
}

/**
 * The section editor: opens over the other column, so the section being
 * edited stays in view. Its body is the section folder's `Editor`.
 * The Groups tab (E-04) is left out until it does something.
 */
export const SectionPanel = observer(function SectionPanel() {
  const { doc, ui, visit } = useEditor();
  const head = useRef<HTMLHeadingElement>(null);
  const active = ui.active;
  const sectionKey = active?.section;

  useEffect(() => {
    // Focus the heading only when nothing inside the panel took focus (the add box does).
    if (sectionKey && !head.current?.closest(".rxe-panel")?.contains(document.activeElement)) {
      head.current?.focus({ preventScroll: true });
    }
  }, [sectionKey]);

  if (!active) return null;
  const mod = getModule(active.section);
  const { Editor } = mod;
  const count = mod.count(doc.content);
  const over = ui.layout.columns === 2 ? (ui.columnOf(active.section) === "left" ? "right" : "left") : "right";
  const titleId = `rxe-panel-${active.section}`;
  const last = visit.lastVisit;
  const pastCount = last ? mod.count(contentFromPast(last)) : 0;

  return (
    <aside className={`rxe-panel is-over-${over}`} aria-labelledby={titleId} data-panel={active.section}>
      <header className="rxe-panel-head">
        <h2 id={titleId} ref={head} tabIndex={-1}>
          {mod.def.title}
          {count > 0 && <span className="rxe-count"> {count}</span>}
          <span className="rxe-muted"> · Alt {mod.def.shortcut}</span>
        </h2>
        <button type="button" className="rxe-icon-btn" aria-label={`Close ${mod.def.title}`} onClick={ui.close}>
          ×
        </button>
      </header>
      <div className="rxe-panel-body">
        <Editor doc={doc} ui={ui} />
      </div>
      <footer className="rxe-panel-foot">
        <span className="rxe-muted">
          {count} {count === 1 ? "item" : "items"}
        </span>
        {last && pastCount > 0 && active.section !== "oe" && (
          <button type="button" className="rxe-link" onClick={() => copySection(doc, active.section, contentFromPast(last))}>
            Copy from last visit ({pastCount})
          </button>
        )}
        <button type="button" className="rxe-btn is-primary" onClick={ui.close}>
          Done
        </button>
      </footer>
    </aside>
  );
});
