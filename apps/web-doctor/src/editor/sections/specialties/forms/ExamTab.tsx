import type { SectionEditorProps } from "../../types";
import { EntExamEditor } from "../ent/Editor";
import { entExam } from "../ent/exam";
import { FormEditor } from "./FormEditor";
import type { SpecialtyForm } from "./types";

/** Body of the specialty tab in On examination. A form with its own editor is named here. */
export function ExamTab({ form, ...props }: SectionEditorProps & { form: SpecialtyForm }) {
  return form.id === entExam.id ? <EntExamEditor {...props} /> : <FormEditor {...props} form={form} />;
}
