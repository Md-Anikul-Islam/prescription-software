import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { useCatalog } from "../catalog/catalog";
import { useAuth } from "../lib/auth";
import { LayoutDrawer } from "./components/LayoutDrawer";
import { Pad } from "./components/Pad";
import { SectionPanel } from "./components/SectionPanel";
import { getSection, sectionByShortcut } from "./sections";
import { EditorProvider, useEditor } from "./store/context";
import { ActionBar } from "./visit/ActionBar";
import { DraftBanner } from "./visit/DraftBanner";
import { TemplateBar } from "./visit/TemplateBar";
import { useVisitActions } from "./visit/actions";
import { VisitDialogs } from "./visit/Dialogs";
import { PatientBar } from "./visit/PatientBar";
import "./editor.css";

/**
 * Prescription editor: patient at the top, the pad with its sections, and
 * the save / print / SMS bar at the bottom. Starts blank; the patient is
 * picked from the drawer (today's serial, search, or a new registration).
 */
export function RxEditorPage() {
  const { session } = useAuth();
  const doctorId = session?.doctor?.id || "anon";
  return (
    <EditorProvider key={doctorId} init={{ doctorId }}>
      <EditorScreen />
    </EditorProvider>
  );
}

const EditorScreen = observer(function EditorScreen() {
  const { ui, visit } = useEditor();
  useEditorKeys();

  useEffect(() => {
    // Ask for the patient first, as a paper pad starts with the name.
    if (!visit.patient) visit.open("patient");
  }, [visit]);

  return (
    <div className="rxe">
      <TemplateBar />
      <header className="rxe-top">
        <PatientBar />
      </header>
      <DraftBanner />

      <div className="rxe-context">
        <span className="rxe-muted">
          Click <strong>+</strong> on a section, or press Alt 1 to 9. Type and press Enter to add. Alt G for groups, Alt T for templates. Esc closes.
        </span>
        <span className="rxe-context-right">
          <CatalogBadge />
          <span className="rxe-muted">F2 patient · Ctrl P preview · Ctrl Enter save & print</span>
          <button
            type="button"
            className={`rxe-btn${ui.layoutOpen ? " is-on" : ""}`}
            aria-expanded={ui.layoutOpen}
            onClick={() => ui.setLayoutOpen(!ui.layoutOpen)}
          >
            Layout
          </button>
        </span>
      </div>

      <div className="rxe-stage">
        <Pad />
        <SectionPanel />
        <LayoutDrawer />
      </div>

      <ActionBar />
      <VisitDialogs />

      <p className="sr-only" aria-live="polite">
        {ui.active ? `${getSection(ui.active.section).title} open` : ""}
      </p>
    </div>
  );
});

/**
 * Keys: Alt+1…9 opens a section, Alt+L / Alt+G switch its tabs, Esc closes it (FEATURE_PLAN §3.1, §3.2);
 * F2 patient, Ctrl+P print preview, Ctrl+Enter save and print.
 */
function useEditorKeys() {
  const { ui, visit } = useEditor();
  const { saveAndPrint } = useVisitActions();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The builder runs its own section editors; the prescription's keys wait.
      if (visit.dialog === "builder") return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "p") {
        e.preventDefault();
        visit.open("preview");
        return;
      }
      if (mod && e.key === "Enter") {
        e.preventDefault();
        if (!visit.busy) void saveAndPrint();
        return;
      }
      if (visit.dialog) return;
      if (e.key === "F2") {
        e.preventDefault();
        visit.open("patient");
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        // e.code works on macOS too, where Alt+digit types a symbol.
        const m = e.code.match(/^(?:Digit|Numpad)([1-9])$/);
        const def = m ? sectionByShortcut(Number(m[1])) : undefined;
        if (def) {
          e.preventDefault();
          ui.open(def.key);
          return;
        }
        // Alt+L / Alt+G: the open section's own tab and its groups.
        if (ui.active && (e.code === "KeyL" || e.code === "KeyG")) {
          e.preventDefault();
          ui.setTab(e.code === "KeyL" ? "list" : "groups");
          return;
        }
      }
      if (e.key === "Escape" && ui.active) {
        ui.close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ui, visit, saveAndPrint]);
}

/** Whether presets and medicines are on this computer (searchable offline). */
function CatalogBadge() {
  const { status } = useCatalog();
  const n = (x: number) => x.toLocaleString("en-US");
  if (status.busy) return <span className="rxe-catalog">{status.message}</span>;
  if (status.state === "ready") {
    return (
      <span className="rxe-catalog is-ready" title={status.message}>
        {n(status.terms)} presets · {n(status.medicines)} medicines on this computer
      </span>
    );
  }
  if (status.state === "loading") return <span className="rxe-catalog">{status.message}</span>;
  if (status.state === "error" || status.state === "unavailable") {
    return (
      <span className="rxe-catalog is-warn" title={status.message}>
        Using server search
      </span>
    );
  }
  return null;
}
