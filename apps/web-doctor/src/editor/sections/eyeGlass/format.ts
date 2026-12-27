import type { RxContentV2 } from "../../content";
import type { PadGroup } from "../shared/padFormat";
import { eyeGlassForm, glassTable } from "../specialties/eye/glass.ts";
import { formLines, formSheet } from "../specialties/forms/index.ts";

/** The powers as a table, then PD, lens and remarks, one line each. */
export function formatEyeGlass(c: RxContentV2, today: string): PadGroup[] {
  const table = glassTable(formSheet(c, eyeGlassForm));
  return [{ lines: formLines(c, eyeGlassForm, today).map((l) => ({ index: l.index, text: l.text, ...(table && l.index === eyeGlassForm.lineBase ? { table } : {}) })) }];
}
