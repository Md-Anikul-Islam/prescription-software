import type { PlanItem, RxContentV2 } from "../../content";
import { dateDmy, durLong, note, type PadGroup, type PadLine } from "../shared/padFormat";
import { placed } from "../shared/place";
import { sectionFormLines } from "../specialties/forms";

function planLine(it: PlanItem, index: number): PadLine {
  const next = [it.nextPlan, dateDmy(it.nextDate)].filter(Boolean).join(", ");
  const sub = [...(note(it.note) ?? []), ...(note(next && `Next: ${next}`) ?? [])];
  return {
    index,
    text: [placed(it), durLong(it.duration), dateDmy(it.date)].filter(Boolean).join(", "),
    sub: sub.length ? sub : undefined,
  };
}

/** Heading of the oncology treatment on the pad and in print. */
export const ONCOLOGY_TREATMENT = "Oncological treatment";

/** Plan items, then physiotherapy and the oncology treatment under their own headings. */
export function formatTreatmentPlan(c: RxContentV2, today: string): PadGroup[] {
  const lines = c.plan.map(planLine);
  const physio = lines.filter((l) => c.plan[l.index].kind === "physio");
  const rest = lines.filter((l) => c.plan[l.index].kind !== "physio");
  // One line per medicine under its therapy.
  const treatment = sectionFormLines("plan", c, today).map((l): PadLine => ({ index: l.index, text: l.head, sub: l.items.length ? l.items.map((text) => ({ text, kind: "med" as const })) : undefined }));
  return [
    { lines: rest },
    ...(physio.length ? [{ label: "Physiotherapy", lines: physio }] : []),
    ...(treatment.length ? [{ label: ONCOLOGY_TREATMENT, lines: treatment }] : []),
  ];
}
