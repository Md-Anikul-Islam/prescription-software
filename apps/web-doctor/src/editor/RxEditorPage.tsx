import { observer } from "mobx-react-lite";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { ChamberDayCloseControl } from "../accounts/ChamberDayCloseControl";
import { PharmaSpotlight } from "../components/PharmaSpotlight";
import { useAuth } from "../lib/auth";
import { LayoutDrawer } from "./components/LayoutDrawer";
import { Pad } from "./components/Pad";
import { SectionPanel } from "./components/SectionPanel";
import { getSection, sectionByShortcut } from "./sections";
import { sectionTabs } from "./components/tabs";
import { EditorProvider, useEditor } from "./store/context";
import { ActionBar } from "./visit/ActionBar";
import { DraftBanner } from "./visit/DraftBanner";
import { TemplateBar } from "./visit/TemplateBar";
import { useVisitActions } from "./visit/actions";
import { takeHandoff } from "./visit/handoff";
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
    <EditorProvider key={doctorId} init={{ doctorId, specialty: session?.doctor?.specialty }}>
      <EditorScreen />
    </EditorProvider>
  );
}

const EditorScreen = observer(function EditorScreen() {
  const { ui, visit } = useEditor();
  const { session } = useAuth();
  const { startFromChart, resumeVisit, leaveOpenVisit } = useVisitActions();
  const chamberId = session?.activeChamberId || session?.chambers[0]?.id || "";
  const [handoff] = useState(takeHandoff);
  useEditorKeys();

  useEffect(() => {
    if (visit.patient) return;
    if (handoff) void startFromChart(handoff);
    // Keep the patient who was open. Ask only when this tab has no visit yet.
    else void resumeVisit();
  }, [visit, handoff]); // eslint-disable-line react-hooks/exhaustive-deps

  const boundChamber = useRef(chamberId);
  useEffect(() => {
    if (boundChamber.current === chamberId) return;
    boundChamber.current = chamberId;
    // An open Rx belongs to the chamber it was opened in. Switching the header
    // must not keep that serial while the till and pad follow the new chamber.
    if (visit.patient) leaveOpenVisit();
    void resumeVisit();
  }, [chamberId]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Open prescription" pressed in the header's queue while the editor is already open.
  const { key } = useLocation();
  const openedWith = useRef(key);
  useEffect(() => {
    if (openedWith.current === key) return;
    openedWith.current = key;
    const next = takeHandoff();
    if (next) void startFromChart(next);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="rxe">
      <TemplateBar />
      <header className="rxe-top">
        <PatientBar />
      </header>
      <DraftBanner />
      {chamberId ? <ChamberDayCloseControl chamberId={chamberId} showInfo compact /> : null}

      <div className="rxe-stage">
        <Pad chamberId={chamberId} />
        {/* Right after the pad, so the Rx is reached without scrolling past an ad. */}
        <div className="rxe-spotlight">
          <PharmaSpotlight variant="editor" />
        </div>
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
  const { doc, ui, visit } = useEditor();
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
        // Alt+M: the Mic next to the focused field, else the open section's Mic.
        if (e.code === "KeyM") {
          const focused = document.activeElement as HTMLElement | null;
          const near = focused?.closest(".rxe-addbox-field, .rxe-addbox, .field")?.querySelector<HTMLButtonElement>(".voice-mic");
          const mic = near ?? focused?.parentElement?.querySelector<HTMLButtonElement>(".voice-mic") ?? document.querySelector<HTMLButtonElement>(".voice-mic");
          if (mic && !mic.disabled) {
            e.preventDefault();
            mic.click();
            return;
          }
        }
        // Alt+E: the specialty's first tab (examination, eye history, dental chart…).
        const own = ui.active && e.code === "KeyE" && sectionTabs(ui.active.section, ui.specialty, doc.content).find((t) => t.form ?? t.id === "teeth");
        if (own) {
          e.preventDefault();
          ui.setTab(own.id);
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
