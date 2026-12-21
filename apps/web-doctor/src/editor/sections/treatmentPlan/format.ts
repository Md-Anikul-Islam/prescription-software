import type { PlanItem, RxContentV2 } from "../../content";
import { dateDmy, durLong, note, type PadGroup, type PadLine } from "../shared/padFormat";
import { placed } from "../shared/place";

function planLine(it: PlanItem, index: number): PadLine {
  const next = [it.nextPlan, dateDmy(it.nextDate)].filter(Boolean).join(", ");
  const sub = [...(note(it.note) ?? []), ...(note(next && `Next: ${next}`) ?? [])];
  return {
    index,
    text: [placed(it), durLong(it.duration), dateDmy(it.date)].filter(Boolean).join(", "),
    sub: sub.length ? sub : undefined,
  };
}

/** Plan items, then physiotherapy under its own heading. */
export function formatTreatmentPlan(c: RxContentV2): PadGroup[] {
  const lines = c.plan.map(planLine);
  const physio = lines.filter((l) => c.plan[l.index].kind === "physio");
  const rest = lines.filter((l) => c.plan[l.index].kind !== "physio");
  return [{ lines: rest }, ...(physio.length ? [{ label: "Physiotherapy", lines: physio }] : [])];
}
