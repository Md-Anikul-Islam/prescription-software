import type { RxContentV2 } from "../../content";
import type { PadGroup, PadLine } from "../shared/padFormat";
import { sheetOf, type SpecialtyModule } from "./model";

/** One line per filled field, in the module's field order: "NYHA class: II". */
export function formatSheet(m: SpecialtyModule) {
  return (c: RxContentV2): PadGroup[] => {
    const sheet = sheetOf(c, m.id);
    const lines: PadLine[] = [];
    m.fields.forEach((f, index) => {
      const v = sheet[f.id]?.trim();
      if (v) lines.push({ index, text: `${f.label}: ${v}` });
    });
    return [{ lines }];
  };
}
