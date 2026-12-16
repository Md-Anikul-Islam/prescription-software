import type { DoseSource, RxContentV2, RxLine } from "../../content";

export type { DoseSource, RxLine };

/** A new Rx line for a picked medicine; dose fields come from the default resolution order (E-12). */
export function newRxLine(med: { id?: string; brand: string; generic: string; form: string; strength: string }): RxLine {
  return {
    ...(med.id ? { medicineId: med.id } : {}),
    brand: med.brand,
    generic: med.generic,
    form: med.form,
    strength: med.strength,
    dose: "",
    unit: "tablet",
    timing: "after_food",
    duration: "",
    doseSource: "manual",
    confirmed: false,
  };
}

export function countMedicines(c: RxContentV2): number {
  return c.rx.length;
}

/** A dose taken from the standard rule must be confirmed by the doctor (FEATURE_PLAN §5.6). */
export function needsDoseCheck(line: RxLine): boolean {
  return line.doseSource === "standard" && !line.confirmed;
}
