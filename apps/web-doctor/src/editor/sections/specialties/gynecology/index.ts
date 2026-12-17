import type { RxContentV2 } from "../../../content";
import { createSpecialtySection } from "../createSpecialtySection";
import { formatSheet } from "../format";
import { sheetOf, specialtyModule } from "../model";
import { eddLine } from "./edd";

export { eddFromLmp, gestationalAge } from "./edd";

const m = specialtyModule("gynecology");
const base = formatSheet(m);

/** Gynaecology sheet: like the shared one, plus EDD and gestational age from a dated LMP. */
export const gynecology = createSpecialtySection(m, {
  format: (c: RxContentV2, today: string) =>
    base(c).map((g) => ({
      ...g,
      lines: g.lines.map((l) => {
        if (m.fields[l.index]?.id !== "lmp") return l;
        const extra = eddLine(sheetOf(c, m.id).lmp ?? "", today);
        return extra ? { ...l, sub: [{ text: extra, kind: "meta" as const }] } : l;
      }),
    })),
});
