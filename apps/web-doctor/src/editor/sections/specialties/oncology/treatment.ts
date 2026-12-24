import type { RxContentV2, SpecialtySheet } from "../../../content.ts";
import { dateDmy } from "../../shared/padFormat.ts";
import { dateRange, filledRepeats, join, repeated, val } from "../forms/text.ts";
import type { FormBlock, FormField, SpecialtyForm } from "../forms/types.ts";
import { radioFields, radioText, SYSTEMIC } from "./forms.ts";

/** Medicines in one therapy; four therapies must stay inside the server's limit of fields. */
const MAX_DRUGS = 5;

const HINTS: Record<(typeof SYSTEMIC)[number][0], [dose: string, when: string]> = {
  chemo: ["175 mg/m2", "Day 1, every 21 days"],
  immuno: ["200 mg", "every 3 weeks"],
  targeted: ["150 mg", "once daily"],
  hormonal: ["20 mg", "once daily"],
};

const drugFields = (prefix: string): FormField[] =>
  repeated(prefix, MAX_DRUGS, [
    { id: "name", label: "Medicine", kind: "result" },
    // Not printed: the safety checks read it.
    { id: "generic", label: "Generic", kind: "result" },
    { id: "dose", label: "Dose", kind: "text" },
    { id: "when", label: "Schedule", kind: "text" },
    // Why it is given despite a serious alert. Not printed, and asked again at the next visit.
    { id: "reason", label: "Override reason", kind: "result", visit: true },
  ]);

type TreatmentDrug = {
  name: string;
  generic: string;
  dose: string;
  when: string;
  reason: string;
  /** Sheet field that keeps the override reason. */
  reasonField: string;
};

function drugsOf(s: SpecialtySheet, prefix: string): TreatmentDrug[] {
  return filledRepeats(drugFields(prefix), s)
    .map((n) => {
      const get = (part: string) => val(s, `${prefix}${n}${part}`);
      return { name: get("name"), generic: get("generic"), dose: get("dose"), when: get("when"), reason: get("reason"), reasonField: `${prefix}${n}reason` };
    })
    .filter((d) => d.name);
}

const therapy = ([id, title]: (typeof SYSTEMIC)[number]): FormBlock => {
  const prefix = `${id}Med`;
  const items = (s: SpecialtySheet) => drugsOf(s, prefix).map((d) => join([d.name, d.dose, d.when]));
  return {
    id,
    title,
    drugs: { prefix, max: MAX_DRUGS, dose: HINTS[id][0], when: HINTS[id][1] },
    fields: [
      ...drugFields(prefix),
      { id: `${id}Cycle`, label: "Cycle", kind: "text", placeholder: "e.g. 2 of 6", row: "Course", visit: true },
      { id: `${id}From`, label: "From", kind: "date", row: "Course", visit: true },
      { id: `${id}To`, label: "To", kind: "date", row: "Course", visit: true },
    ],
    items,
    text: (s) => {
      const course = join([val(s, `${id}Cycle`) && `cycle ${val(s, `${id}Cycle`)}`, dateRange(s, `${id}From`, `${id}To`)]);
      return items(s).length || course ? join([title, course && `(${course})`], " ") : "";
    },
  };
};

/** The treatment given or planned now (DigitalRx's Oncological Treatment section). Past treatment is in the history form. */
export const oncologyTreatment: SpecialtyForm = {
  id: "oncology-treatment",
  title: "Oncology treatment",
  section: "plan",
  specialties: ["oncology"],
  lineBase: -640,
  collapsed: true,
  blocks: [
    ...SYSTEMIC.map(therapy),
    { id: "radio", title: "Radiotherapy", fields: radioFields(true), text: (s) => join(["Radiotherapy:", radioText(s)], " ").replace(/^Radiotherapy:$/, "") },
    {
      id: "surgery",
      title: "Surgery",
      fields: [
        { id: "surgery", label: "Operation", kind: "text", visit: true },
        { id: "surgeryDate", label: "Date", kind: "date", visit: true },
      ],
      text: (s) => {
        const t = join([val(s, "surgery"), dateDmy(val(s, "surgeryDate"))]);
        return t && `Surgery: ${t}`;
      },
    },
  ],
};

/** Every medicine in the oncology treatment with its pad line, for the safety checks. */
export function treatmentDrugs(c: Pick<RxContentV2, "specialty">): (TreatmentDrug & { line: number })[] {
  const s = c.specialty?.[oncologyTreatment.id];
  return s ? SYSTEMIC.flatMap(([id], i) => drugsOf(s, `${id}Med`).map((d) => ({ ...d, line: oncologyTreatment.lineBase - i }))) : [];
}
