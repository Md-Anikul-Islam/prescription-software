import type { DxItem, RxContentV2 } from "../../content";

export type { DxItem };

export function newDiagnosis(label: string, code?: string, termId?: string): DxItem {
  return { label: label.trim(), status: "confirmed", ...(code ? { code } : {}), ...(termId ? { termId } : {}) };
}

export function countDiagnoses(c: RxContentV2): number {
  return c.dx.length;
}
