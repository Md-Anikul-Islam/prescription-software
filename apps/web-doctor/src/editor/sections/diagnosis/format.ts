import type { RxContentV2 } from "../../content";
import { note, type PadGroup } from "../shared/padFormat";

/** "Essential hypertension" with the ICD code aside; provisional is marked (FEATURE_PLAN §5.2). */
export function formatDiagnosis(c: RxContentV2): PadGroup[] {
  return [
    {
      lines: c.dx.map((it, index) => ({
        index,
        text: it.status === "provisional" ? `${it.label} (provisional)` : it.label,
        sub: note(it.note),
        aside: it.code ? { text: it.code, tone: "muted" as const } : undefined,
      })),
    },
  ];
}
