import type { SectionEditorProps } from "../../types";
import { dentalChart } from "../dentistry/chart";
import { DentalChartEditor } from "../dentistry/DentalChartEditor";
import { EntExamEditor } from "../ent/Editor";
import { entExam } from "../ent/exam";
import { FormEditor } from "./FormEditor";
import type { SpecialtyForm } from "./types";

/** Body of a specialty form's tab. A form with its own editor is named here. */
export function FormTab({ form, ...props }: SectionEditorProps & { form: SpecialtyForm }) {
  if (form.id === entExam.id) return <EntExamEditor {...props} />;
  if (form.id === dentalChart.id) return <DentalChartEditor {...props} />;
  return <FormEditor key={form.id} {...props} form={form} />;
}
