import type { RxContentV2 } from "../../content";
import { note, type PadGroup } from "../shared/padFormat";

export function formatTreatmentPlan(c: RxContentV2): PadGroup[] {
  return [{ lines: c.plan.map((it, index) => ({ index, text: it.label, sub: note(it.note) })) }];
}
