import { observer } from "mobx-react-lite";
import { useEffect, useRef } from "react";
import type { RxContentV2 } from "../content";
import { getModule, type SectionKey } from "../sections";
import { contentForGroup } from "../../groups/apply";
import { hasSheet, SPECIALTY_FORMS, tabForms } from "../sections/specialties/forms";
import { ExamTab } from "../sections/specialties/forms/ExamTab";
import { useEditor } from "../store/context";
import type { RxDocument } from "../store/RxDocument";
import { contentFromPast } from "../visit/pastVisit";
import { useDoctorGroups } from "../../groups/store";
import { GroupsTab } from "./groups/GroupsTab";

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
  // The specialty histories (gynae, eye…), unless one is already being written.
  for (const f of SPECIALTY_FORMS) {
    if (f.section !== key || hasSheet(doc.content, f)) continue;
    for (const [id, v] of Object.entries(past.specialty?.[f.id] ?? {})) doc.setSpecialtyField(f.id, id, v);
  }
  return doc.count(key) - before;
}

const SHORT_TITLE: Partial<Record<SectionKey, string>> = { oe: "O/E", plan: "Plan" };

/**
 * The section editor: opens over the other column, so the section being
 * edited stays in view. Two tabs (FEATURE_PLAN §3.2): the section itself
 * (the section folder's `Editor`) and its groups (save and apply groups).
 * Alt+L and Alt+G switch between them. On examination, Treatment plan and
 * Diagnosis have a third for some specialties (ENT, eye, oncology…; Alt+E).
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

  // A click outside the panel closes it, like any popover. Clicks in the section
  // being edited, in dialogs, the Support dock, toasts or on a scrollbar do not.
  useEffect(() => {
    if (!sectionKey) return;
    const onDown = (e: PointerEvent) => {
      if (visit.dialog) return;
      const t = e.target;
      if (!(t instanceof Element) || t === document.documentElement) return;
      if (t.closest(OUTSIDE_IGNORE)) return;
      ui.close();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [sectionKey, ui, visit]);

  if (!active) return null;
  const mod = getModule(active.section);
  const { Editor } = mod;
  const count = mod.count(doc.content);
  const over = ui.layout.columns === 2 ? (ui.columnOf(active.section) === "left" ? "right" : "left") : "right";
  const titleId = `rxe-panel-${active.section}`;
  const last = visit.lastVisit;
  const pastCount = last ? mod.count(contentFromPast(last)) : 0;
  const exams = tabForms(active.section, ui.specialty, doc.content);
  const exam = exams.length > 0;
  // The specialty tab was open last time but is not offered now: show the section.
  const tab = active.tab === "exam" && !exam ? "list" : active.tab;
  // Three tabs need short names to fit beside the title.
  const tabTitle = (exam && SHORT_TITLE[active.section]) || mod.def.title;
  const tabId = (t: string) => `rxe-tab-${active.section}-${t}`;

  return (
    <>
    <div className="rxe-panel-scrim" aria-hidden="true" />
    <aside className={`rxe-panel is-over-${over}`} aria-labelledby={titleId} data-panel={active.section}>
      <header className="rxe-panel-head">
        <h2 id={titleId} ref={head} tabIndex={-1}>
          {mod.def.title}
          {count > 0 && <span className="rxe-count"> {count}</span>}
          <span className="rxe-muted"> · Alt {mod.def.shortcut}</span>
        </h2>
        <div className="rxe-panel-tabs" role="tablist" aria-label={`${mod.def.title} tabs`}>
          <button
            type="button"
            role="tab"
            id={tabId("list")}
            aria-selected={tab === "list"}
            aria-controls={`${tabId("list")}-panel`}
            aria-keyshortcuts="Alt+L"
            className={tab === "list" ? "is-on" : ""}
            onClick={() => ui.setTab("list")}
          >
            {tabTitle}
            {count > 0 && <span className="rxe-tab-count">{count}</span>}
          </button>
          <button
            type="button"
            role="tab"
            id={tabId("groups")}
            aria-selected={tab === "groups"}
            aria-controls={`${tabId("groups")}-panel`}
            aria-keyshortcuts="Alt+G"
            className={tab === "groups" ? "is-on" : ""}
            onClick={() => ui.setTab("groups")}
          >
            {tabTitle} groups
            <GroupCount section={active.section} />
          </button>
          {exam && (
            <button
              type="button"
              role="tab"
              id={tabId("exam")}
              aria-selected={tab === "exam"}
              aria-controls={`${tabId("exam")}-panel`}
              aria-keyshortcuts="Alt+E"
              className={tab === "exam" ? "is-on" : ""}
              onClick={() => ui.setTab("exam")}
            >
              {exams.length > 1 ? "Exams" : exams[0].title}
              {exams.some((f) => hasSheet(doc.content, f)) && <span className="rxe-tab-count">✓</span>}
            </button>
          )}
        </div>
        <button
          type="button"
          className="rxe-panel-close"
          aria-label={`Close ${mod.def.title}`}
          aria-keyshortcuts="Escape"
          title="Close (Esc)"
          onClick={ui.close}
        >
          <span aria-hidden="true">×</span>
          <kbd aria-hidden="true">Esc</kbd>
        </button>
      </header>
      <div className="rxe-panel-body" role="tabpanel" id={`${tabId(tab)}-panel`} aria-labelledby={tabId(tab)}>
        {tab === "groups" ? <GroupsTab section={active.section} /> : tab === "exam" && exam ? <ExamTab doc={doc} ui={ui} forms={exams} /> : <Editor doc={doc} ui={ui} />}
      </div>
      <footer className="rxe-panel-foot">
        <span className="rxe-muted">
          {count} {count === 1 ? "item" : "items"}
        </span>
        {tab === "list" && count > 0 && (
          <button
            type="button"
            className="rxe-link"
            onClick={() => visit.openBuilder({ section: active.section, content: contentForGroup(doc.content, active.section) })}
          >
            Save as group
          </button>
        )}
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
    </>
  );
});

/** Where a pointer-down does not count as "outside" the open section panel. */
const OUTSIDE_IGNORE = [
  ".rxe-panel",
  ".rxe-section.is-active",
  ".rxe-modal-root",
  "[role='dialog']",
  ".cos-dialog-root",
  ".helper-dock",
  ".helper-fab",
  ".toast-host",
].join(", ");

/** How many of the doctor's own groups this section has. */
function GroupCount({ section }: { section: SectionKey }) {
  const { list } = useDoctorGroups();
  const n = list.filter((g) => g.section === section).length;
  return n > 0 ? <span className="rxe-tab-count">{n}</span> : null;
}
