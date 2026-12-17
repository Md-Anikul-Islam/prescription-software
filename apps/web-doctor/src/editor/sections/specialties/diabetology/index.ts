import type { RxContentV2 } from "../../../content";
import { createSpecialtySection } from "../createSpecialtySection";
import { formatSheet } from "../format";
import { specialtyModule } from "../model";

const m = specialtyModule("diabetology");
const base = formatSheet(m);

/** HbA1c at or above this is flagged on the pad (ADA target 6.5–7 %). */
export const HBA1C_HIGH = 7;

/** Diabetology sheet: like the shared one, plus an H flag on a high HbA1c. */
export const diabetology = createSpecialtySection(m, {
  format: (c: RxContentV2) =>
    base(c).map((g) => ({
      ...g,
      lines: g.lines.map((l) => {
        const field = m.fields[l.index];
        const n = Number(c.specialty?.[m.id]?.[field?.id ?? ""]);
        return field?.id === "hba1c" && n >= HBA1C_HIGH ? { ...l, aside: { text: "H", tone: "danger" as const } } : l;
      }),
    })),
});
