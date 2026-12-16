import type { CoreSectionModule } from "../types";
import { MedicineEditor } from "./Editor";
import { formatMedicine } from "./format";
import { medicineDef } from "./meta";
import { countMedicines } from "./model";

export { RX_DOSE_SLOTS, RX_DURATIONS, RX_FORMS, RX_TIMING, medicineDef } from "./meta";
export { formLabel, rxSigBn } from "./format";
export * from "./model";

export const medicine: CoreSectionModule = {
  def: medicineDef,
  format: formatMedicine,
  count: countMedicines,
  Editor: MedicineEditor,
};
