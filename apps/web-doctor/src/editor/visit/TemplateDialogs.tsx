import { observer } from "mobx-react-lite";
import { useMemo, useState } from "react";
import { useAuth } from "../../lib/auth";
import { useToast } from "../../lib/toast";
import { useEditor } from "../store/context";
import { Modal } from "./Modal";
import { deleteTemplate, loadTemplates, saveTemplate, templateContent, templateSummary, type EditorTemplate } from "./templates";

function useDoctorId() {
  const { session } = useAuth();
  return session?.doctor?.id || "anon";
}

/** Name the current prescription and keep it as a template. */
export const SaveTemplateDialog = observer(function SaveTemplateDialog() {
  const { visit, doc } = useEditor();
  const doctorId = useDoctorId();
  const { toast } = useToast();
  const suggested = doc.content.dx[0]?.label ?? "";
  const [name, setName] = useState(suggested);
  const existing = useMemo(() => loadTemplates(doctorId), [doctorId]);
  const replaces = existing.some((t) => t.name.toLowerCase() === name.trim().toLowerCase());
  const summary = templateSummary(templateContent(doc.toContent()));

  const save = () => {
    if (!name.trim()) return;
    saveTemplate(doctorId, name, doc.toContent());
    toast(`Template “${name.trim()}” saved`, "ok");
    visit.close();
  };

  return (
    <Modal
      title="Save as template"
      onClose={visit.close}
      footer={
        <>
          <button type="button" className="rxe-btn" onClick={visit.close}>
            Cancel
          </button>
          <button type="button" className="rxe-btn is-primary" disabled={!name.trim() || doc.isEmpty} onClick={save}>
            {replaces ? "Replace template" : "Save template"}
          </button>
        </>
      }
    >
      <div className="rxe-panel-stack">
        {doc.isEmpty ? (
          <p className="rxe-error">Write the prescription first, then save it as a template.</p>
        ) : (
          <>
            <label className="rxe-field">
              <span>Template name</span>
              <input
                className="rxe-input rxe-input-lg"
                autoFocus
                value={name}
                placeholder="e.g. Viral fever adult"
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && save()}
              />
            </label>
            <p className="rxe-muted">Keeps: {summary || "the sections written"}. Vitals, reports and dates are left out.</p>
            {replaces && <p className="rxe-warn">A template with this name exists and will be replaced.</p>}
          </>
        )}
      </div>
    </Modal>
  );
});

/** Pick a saved template to fill the prescription. */
export const TemplatesDialog = observer(function TemplatesDialog() {
  const { visit, doc } = useEditor();
  const doctorId = useDoctorId();
  const { toast } = useToast();
  const [list, setList] = useState<EditorTemplate[]>(() => loadTemplates(doctorId));
  const [q, setQ] = useState("");
  const shown = list.filter((t) => `${t.name} ${templateSummary(t.content)}`.toLowerCase().includes(q.trim().toLowerCase()));

  const apply = (t: EditorTemplate) => {
    if (!doc.isEmpty && !window.confirm(`Replace what is written now with “${t.name}”?`)) return;
    const vitals = { ...doc.content.oe.vitals };
    doc.replace(templateContent(t.content));
    for (const [k, v] of Object.entries(vitals)) if (v) doc.setVital(k as never, v);
    toast(`“${t.name}” applied`, "ok");
    visit.close();
  };

  return (
    <Modal title="My templates" onClose={visit.close} wide>
      <div className="rxe-panel-stack">
        {list.length === 0 ? (
          <div className="rxe-empty-box">
            <p>No templates yet.</p>
            <p className="rxe-muted">Write a prescription you use often, then press “Save as template” at the bottom.</p>
          </div>
        ) : (
          <>
            <input className="rxe-input" type="search" autoFocus value={q} placeholder="Search templates" onChange={(e) => setQ(e.target.value)} />
            <ul className="rxe-patient-list">
              {shown.map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => apply(t)}>
                    <span className="rxe-patient-row-main">
                      <strong>{t.name}</strong>
                      <small className="rxe-muted">{templateSummary(t.content)}</small>
                    </span>
                    <span className="rxe-link">Use</span>
                  </button>
                  <button
                    type="button"
                    className="rxe-icon-btn"
                    aria-label={`Delete ${t.name}`}
                    onClick={() => window.confirm(`Delete template “${t.name}”?`) && setList(deleteTemplate(doctorId, t.id))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
});
