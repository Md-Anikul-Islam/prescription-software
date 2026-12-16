import type { RxContentV2 } from "../../content";
import { note, type PadGroup } from "../shared/padFormat";

/** Bangla wording when the term has it (FEATURE_PLAN §5.7). */
export function formatAdvice(c: RxContentV2): PadGroup[] {
  return [{ lines: c.adv.map((it, index) => ({ index, text: it.labelBn || it.label, sub: note(it.note) })) }];
}
