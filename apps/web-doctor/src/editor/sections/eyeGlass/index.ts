import { countForms } from "../specialties/forms";
import type { CoreSectionModule } from "../types";
import { EyeGlassEditor } from "./Editor";
import { formatEyeGlass } from "./format";
import { eyeGlassDef } from "./meta";

/** Glasses prescription: its own section, as DigitalRx's Eye Glass. The data and rules are in specialties/eye/glass.ts. */
export const eyeGlass: CoreSectionModule = {
  def: eyeGlassDef,
  format: formatEyeGlass,
  count: (c) => countForms("glass", c),
  Editor: EyeGlassEditor,
};
