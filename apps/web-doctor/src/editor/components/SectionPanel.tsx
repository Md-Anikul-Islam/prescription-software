import { observer } from "mobx-react-lite";
import { useEffect, useRef } from "react";
import { getModule } from "../sections";
import { Planned } from "../sections/shared/Planned";
import { useEditor } from "../store/context";
import type { EditorTab } from "../store/editorPrefs";

const TABS: { key: EditorTab; label: string }[] = [
  { key: "list", label: "List" },
  { key: "groups", label: "Groups" },
];

/**
 * Editor panel shell (E-02): opens over the other column, so the section being
 * edited stays in view. Its List tab is the section folder's `Editor`; the
 * Groups tab comes with E-04.
 */
export const SectionPanel = observer(function SectionPanel() {
  const { doc, ui } = useEditor();
  const head = useRef<HTMLHeadingElement>(null);
  const active = ui.active;
  const sectionKey = active?.section;

  useEffect(() => {
    if (sectionKey) head.current?.focus({ preventScroll: true });
  }, [sectionKey]);

  if (!active) return null;
  const mod = getModule(active.section);
  const { Editor } = mod;
  const count = mod.count(doc.content);
  const over = ui.layout.columns === 2 ? (ui.columnOf(active.section) === "left" ? "right" : "left") : "right";
  const titleId = `rxe-panel-${active.section}`;

  return (
    <aside className={`rxe-panel is-over-${over}`} aria-labelledby={titleId} data-panel={active.section}>
      <header className="rxe-panel-head">
        <h2 id={titleId} ref={head} tabIndex={-1}>
          {mod.def.title}
          <span className="rxe-muted"> · Alt {mod.def.shortcut}</span>
        </h2>
        <div className="rxe-panel-tabs" role="tablist" aria-label={`${mod.def.title} editor`}>
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active.tab === t.key}
              className={active.tab === t.key ? "is-on" : ""}
              onClick={() => ui.open(active.section, t.key)}
            >
              {t.label}
              {t.key === "list" && count > 0 && <span className="rxe-count">{count}</span>}
            </button>
          ))}
        </div>
        <button type="button" className="rxe-icon-btn" aria-label={`Close ${mod.def.title}`} onClick={ui.close}>
          ×
        </button>
      </header>
      <div className="rxe-panel-body" role="tabpanel">
        {active.tab === "list" ? (
          <Editor doc={doc} ui={ui} />
        ) : (
          <Planned task="E-04">
            {mod.def.title} groups: search, preview with ticks, Add selected / Replace, Save list as group.
          </Planned>
        )}
      </div>
      <footer className="rxe-panel-foot">
        <span className="rxe-muted">
          {count} {count === 1 ? "item" : "items"}
        </span>
        <button type="button" className="rxe-link" disabled title="Comes with E-04">
          Copy from last visit
        </button>
        <button type="button" className="rxe-btn is-primary" onClick={ui.close}>
          Done
        </button>
      </footer>
    </aside>
  );
});
