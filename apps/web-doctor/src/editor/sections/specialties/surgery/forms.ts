import type { DiagramId } from "../diagrams.ts";
import { named, val } from "../forms/text.ts";
import type { FormBlock, SpecialtyForm } from "../forms/types.ts";

const drawn = (id: string, title: string, diagram: DiagramId): FormBlock => ({
  id,
  title,
  fields: [
    { id: `${id}Diagram`, label: "Diagram", kind: "diagram", diagram },
    { id, label: "Finding", kind: "text" },
  ],
  text: (s) => named(title, val(s, id) || (val(s, `${id}Diagram`) && "see diagram")),
});

/** Surgical examination (DigitalRx's Others tab for surgeons). The breast is the breast form. */
export const surgeryExam: SpecialtyForm = {
  id: "surgery-exam",
  title: "Surgical exam",
  section: "oe",
  specialties: ["surgery"],
  lineBase: -1300,
  collapsed: true,
  blocks: [drawn("abdomen", "Abdomen", "abdomen"), drawn("perRectal", "Anus and rectum (P/R)", "anus")],
};
