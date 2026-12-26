import type { RxContentV2 } from "../../content";
import { note, type PadGroup } from "../shared/padFormat";
import { placed } from "../shared/place";
import { sectionFormLines } from "../specialties/forms";

/** "Essential hypertension" with the ICD code aside; provisional is marked (FEATURE_PLAN §5.2). */
export function formatDiagnosis(c: RxContentV2, today: string): PadGroup[] {
  const staging = sectionFormLines("dx", c, today).map((l) => ({ index: l.index, text: l.text }));
  return [
    {
      lines: c.dx.map((it, index) => ({
        index,
        text: it.status === "provisional" ? `${placed(it)} (provisional)` : placed(it),
        sub: note(it.note),
        aside: it.code ? { text: it.code, tone: "muted" as const } : undefined,
      })),
    },
    ...(staging.length ? [{ label: "Staging", lines: staging }] : []),
  ];
}
