import { observer } from "mobx-react-lite";
import { useState } from "react";
import type { SectionEditorProps } from "../../types";
import { EntExamEditor } from "../ent/Editor";
import { entExam } from "../ent/exam";
import { FormEditor } from "./FormEditor";
import { formAtLine, hasSheet } from "./index";
import type { SpecialtyForm } from "./types";

/**
 * Body of the specialty tab in On examination, Treatment plan and Diagnosis. With more than one form
 * (a surgeon's own and the breast), chips switch between them.
 */
export const ExamTab = observer(function ExamTab({ forms, ...props }: SectionEditorProps & { forms: SpecialtyForm[] }) {
  const { doc, ui } = props;
  const { section } = forms[0];
  const [picked, setPicked] = useState(forms[0].id);
  // The open pad line's form wins, so clicking a line shows its own fields.
  const wanted = formAtLine(section, ui.active?.itemIndex)?.id ?? picked;
  const form = forms.find((f) => f.id === wanted) ?? forms[0];
  return (
    <div className="rxe-panel-stack">
      {forms.length > 1 && (
        <div className="rxe-chips" role="radiogroup" aria-label="Specialty form">
          {forms.map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={f === form}
              className={`rxe-chip${f === form ? " is-on" : ""}`}
              onClick={() => {
                setPicked(f.id);
                ui.open(section, "exam");
              }}
            >
              {f.title}
              {hasSheet(doc.content, f) && <span className="rxe-chip-count">✓</span>}
            </button>
          ))}
        </div>
      )}
      {/* A form with its own editor is named here. */}
      {form.id === entExam.id ? <EntExamEditor {...props} /> : <FormEditor key={form.id} {...props} form={form} />}
    </div>
  );
});
