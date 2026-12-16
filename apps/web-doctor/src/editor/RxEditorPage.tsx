import { observer } from "mobx-react-lite";
import { useEffect } from "react";
import { useAuth } from "../lib/auth";
import { LayoutDrawer } from "./components/LayoutDrawer";
import { Pad } from "./components/Pad";
import { SectionPanel } from "./components/SectionPanel";
import { SAMPLE_CONTENT, SAMPLE_PATIENT, type EditorPatient } from "./fixtures";
import { getSection, sectionByShortcut } from "./sections";
import { EditorProvider, useEditor } from "./store/context";
import "./editor.css";

/**
 * Prescription editor preview (E-01, E-02 panel shell). Shows the new pad with sample data
 * from the primary design; wiring to a real visit comes with C-05 / P-02.
 */
export function RxEditorPage() {
  const { session } = useAuth();
  const doctorId = session?.doctor?.id || "anon";
  return (
    <EditorProvider key={doctorId} init={{ doctorId, content: SAMPLE_CONTENT }}>
      <EditorScreen patient={SAMPLE_PATIENT} />
    </EditorProvider>
  );
}

const EditorScreen = observer(function EditorScreen({ patient }: { patient: EditorPatient }) {
  const { ui } = useEditor();
  useEditorKeys();

  const facts = [
    patient.ageYears != null ? `${patient.ageYears} y` : "",
    patient.sex,
    patient.weightKg != null ? `${patient.weightKg} kg` : "",
  ].filter(Boolean);

  return (
    <div className="rxe">
      <header className="rxe-top">
        <div className="rxe-patient">
          <h1 className="rxe-patient-name">{patient.name}</h1>
          <span className="rxe-patient-facts">{facts.join(", ")}</span>
          {patient.allergies.length > 0 && (
            <span className="rxe-allergy">Allergic to {patient.allergies.join(", ")}</span>
          )}
        </div>
        <div className="rxe-actions">
          {patient.serial && (
            <span className="rxe-muted">
              Serial {patient.serial.n} of {patient.serial.of}
            </span>
          )}
          <button type="button" className="rxe-btn" disabled title="Comes with the visit flow">
            Next patient
          </button>
          <span className="rxe-divider" aria-hidden="true" />
          <button
            type="button"
            className={`rxe-btn${ui.layoutOpen ? " is-on" : ""}`}
            aria-expanded={ui.layoutOpen}
            onClick={() => ui.setLayoutOpen(!ui.layoutOpen)}
          >
            Layout
          </button>
          <button type="button" className="rxe-btn" disabled title="Comes with P-01">
            Print preview
          </button>
          <button type="button" className="rxe-btn is-primary" disabled title="Comes with P-02">
            Save and print
          </button>
        </div>
      </header>

      <div className="rxe-context">
        <span>
          {patient.summary}
          {patient.lastVisit && ` Last visit ${patient.lastVisit}`}
        </span>
        <button type="button" className="rxe-link" disabled title="Comes with E-04">
          Repeat last visit
        </button>
        <span className="rxe-context-right">
          <span className="rxe-preview-tag">Preview, sample data</span>
          <span className="rxe-muted">Alt 1 to 9 opens a section. Esc closes.</span>
        </span>
      </div>

      <div className="rxe-stage">
        <Pad />
        <SectionPanel />
        <LayoutDrawer />
      </div>

      <p className="sr-only" aria-live="polite">
        {ui.active ? `${getSection(ui.active.section).title} open` : ""}
      </p>
    </div>
  );
});

/** Alt+1…9 opens a section, Esc closes it (FEATURE_PLAN §3.1, §3.2). */
function useEditorKeys() {
  const { ui } = useEditor();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        // e.code works on macOS too, where Alt+digit types a symbol.
        const m = e.code.match(/^(?:Digit|Numpad)([1-9])$/);
        const def = m ? sectionByShortcut(Number(m[1])) : undefined;
        if (def) {
          e.preventDefault();
          ui.open(def.key);
          return;
        }
      }
      if (e.key === "Escape" && ui.active) {
        ui.close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ui]);
}
