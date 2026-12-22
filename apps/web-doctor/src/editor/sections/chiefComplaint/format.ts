import type { RxContentV2 } from "../../content";
import { durLong, note, type PadGroup } from "../shared/padFormat";
import { placed } from "../shared/place";

/** "Chest pain, 2 days" / "Knee pain (left), 1 week" (FEATURE_PLAN §5.1). */
export function formatChiefComplaint(c: RxContentV2): PadGroup[] {
  return [
    {
      lines: c.cc.map((it, index) => {
        const parts = [placed(it), durLong(it.duration)];
        return { index, text: parts.filter(Boolean).join(", "), sub: note(it.note) };
      }),
    },
  ];
}
