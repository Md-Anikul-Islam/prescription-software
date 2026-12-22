import type { HxItem, InvItem } from "../../content.ts";

/**
 * Moving items between sections: an investigation report the patient brought
 * goes to History → Investigation, and a medicine the patient takes
 * (History → Drug) is copied to Rx.
 */

/** An investigation as an investigation history line: result, unit, date and flag kept. */
export function invToHistory(it: InvItem): HxItem {
  const fields: Record<string, string> = {};
  if (it.value) fields.result = it.value;
  if (it.unit) fields.unit = it.unit;
  if (it.date) fields.date = it.date;
  if (it.flag) fields.flag = it.flag;
  return {
    subType: "investigation",
    label: it.label,
    fields,
    ...(it.termId ? { termId: it.termId } : {}),
    ...(it.note ? { note: it.note } : {}),
  };
}

/** Every test starts ticked to move; the doctor unticks what stays. */
export function defaultInvTicks(inv: InvItem[]): number[] {
  return inv.map((_, i) => i);
}

export type DrugFromHistory = { id?: string; brand: string; generic: string; form: string; strength: string; dose: string };

/**
 * The medicine behind a drug history line. Lines picked from the catalogue
 * keep brand, form and strength in their fields; a typed line is its label.
 */
export function historyDrug(it: HxItem): DrugFromHistory {
  const f = it.fields;
  return {
    ...(f.medicineId ? { id: f.medicineId } : {}),
    brand: f.brand || it.label,
    generic: f.generic ?? "",
    form: f.form ?? "",
    strength: f.brand ? (f.strength ?? "") : "",
    dose: f.dose ?? "",
  };
}

/** Drug history lines, with the ones still taken ticked to copy. */
export function drugLines(hx: HxItem[]): { index: number; item: HxItem; ticked: boolean }[] {
  return hx.flatMap((item, index) => (item.subType === "drug" ? [{ index, item, ticked: item.fields.stillTaking !== "false" }] : []));
}
