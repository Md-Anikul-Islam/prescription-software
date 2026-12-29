import type { PhysioItem, RxContentV2 } from "../../content";
import { durLong, note, type PadGroup } from "../shared/padFormat.ts";
import { physioPlace } from "./model.ts";

/** "Short wave diathermy: Knee (right), 15 min, once daily, 10 days" */
export function physioText(it: PhysioItem): string {
  const how = [physioPlace(it), it.dose, it.frequency, durLong(it.duration)].filter(Boolean).join(", ");
  return how ? `${it.label}: ${how}` : it.label;
}

export function formatPhysiotherapy(c: RxContentV2): PadGroup[] {
  return [{ lines: c.physio.map((it, index) => ({ index, text: physioText(it), sub: note(it.note) })) }];
}
