import type { RxContentV2, SpecialtySheet } from "../../../content.ts";
import { dateDmy } from "../../shared/padFormat.ts";
import { dateRange, filledRepeats, join, repeated, val } from "../forms/text.ts";
import type { FormBlock, FormField, SpecialtyForm } from "../forms/types.ts";
import { bsaOf, perSizeDose } from "./dose.ts";
import { radioFields, radioText, SYSTEMIC } from "./forms.ts";

/** Medicines in one therapy; four therapies must stay inside the server's limit of fields. */
const MAX_DRUGS = 5;

const HINTS: Record<(typeof SYSTEMIC)[number][0], [dose: string, when: string]> = {
  chemo: ["175 mg/m2", "Day 1, every 21 days"],
  immuno: ["200 mg", "every 3 weeks"],
  targeted: ["150 mg", "once daily"],
  hormonal: ["20 mg", "once daily"],
};

/** Therapies dosed by body size: the mg is worked out, and may be reduced with a reason. */
const PER_SIZE: readonly string[] = ["chemoMed"];

const drugFields = (prefix: string): FormField[] =>
  repeated(prefix, MAX_DRUGS, [
    { id: "name", label: "Medicine", kind: "result" },
    // Not printed: the safety checks read it.
    { id: "generic", label: "Generic", kind: "result" },
    { id: "dose", label: "Dose", kind: "text" },
    { id: "when", label: "Schedule", kind: "text" },
    // Why it is given despite a serious alert. Not printed, and asked again at the next visit.
    { id: "reason", label: "Override reason", kind: "result", visit: true },
    ...(PER_SIZE.includes(prefix)
      ? [
          { id: "percent", label: "Give", kind: "number" as const, unit: "%" },
          { id: "why", label: "Reason for the reduction", kind: "text" as const },
          // This visit's height and weight, so the next visit asks for it again.
          { id: "mg", label: "Worked-out dose", kind: "result" as const, visit: true },
        ]
      : []),
  ]);

type TreatmentDrug = {
  name: string;
  generic: string;
  dose: string;
  /** The dose as printed: with the mg worked out and any reduction. */
  doseText: string;
  when: string;
  reason: string;
  /** Sheet field that keeps the override reason. */
  reasonField: string;
};

/** "dose 227 mg (175 mg/m2, 80%: neuropathy)"; a reduction prints even before the mg is worked out. */
function doseText(dose: string, mg: string, percent: string, why: string): string {
  const share = percent && percent !== "100" ? join([`${percent}%`, why], ": ") : "";
  return mg ? `dose ${mg} (${join([dose, share])})` : join([dose, share && `give ${share}`]);
}

function drugsOf(s: SpecialtySheet, prefix: string): TreatmentDrug[] {
  return filledRepeats(drugFields(prefix), s)
    .map((n) => {
      const get = (part: string) => val(s, `${prefix}${n}${part}`);
      return { name: get("name"), generic: get("generic"), dose: get("dose"), doseText: doseText(get("dose"), get("mg"), get("percent"), get("why")), when: get("when"), reason: get("reason"), reasonField: `${prefix}${n}reason` };
    })
    .filter((d) => d.name);
}

const therapy = ([id, title]: (typeof SYSTEMIC)[number]): FormBlock => {
  const prefix = `${id}Med`;
  const perSize = PER_SIZE.includes(prefix);
  const items = (s: SpecialtySheet) => drugsOf(s, prefix).map((d) => join([d.name, d.doseText, d.when]));
  return {
    id,
    title,
    drugs: {
      prefix,
      max: MAX_DRUGS,
      dose: HINTS[id][0],
      when: HINTS[id][1],
      ...(perSize ? { basis: (p) => (bsaOf(p) ? `BSA ${bsaOf(p)!.toFixed(2)} m² (${p.heightCm} cm, ${p.weightKg} kg)` : "Write height and weight in the vitals to work out mg/m2 doses."), work: (s, n, p) => perSizeDose(val(s, `${prefix}${n}dose`), val(s, `${prefix}${n}percent`), val(s, `${prefix}${n}generic`) || val(s, `${prefix}${n}name`), p) } : {}),
    },
    fields: [
      ...drugFields(prefix),
      ...(perSize ? [{ id: `${id}Regimen`, label: "Regimen", kind: "text" as const, placeholder: "e.g. AC-T", row: "Course", named: true }] : []),
      { id: `${id}Cycle`, label: "Cycle", kind: "text", placeholder: "e.g. 2 of 6", row: "Course", named: perSize, visit: true },
      ...(perSize ? [{ id: `${id}Day`, label: "Day", kind: "text" as const, placeholder: "e.g. 1", row: "Course", named: true, visit: true }] : []),
      { id: `${id}From`, label: "From", kind: "date", row: "Course", visit: true },
      { id: `${id}To`, label: "To", kind: "date", row: "Course", visit: true },
    ],
    items,
    text: (s) => {
      const course = join([val(s, `${id}Regimen`), val(s, `${id}Cycle`) && `cycle ${val(s, `${id}Cycle`)}`, val(s, `${id}Day`) && `day ${val(s, `${id}Day`).replace(/^day\s+/i, "")}`, dateRange(s, `${id}From`, `${id}To`)]);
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
