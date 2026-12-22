import { countForms } from "../specialties/forms";
import type { HxItem, RxContentV2 } from "../../content";
import type { HxSubType } from "../types";

export type { HxItem };

export function newHistoryItem(subType: HxSubType, label: string, termId?: string): HxItem {
  return { subType, label: label.trim(), fields: {}, ...(termId ? { termId } : {}) };
}

export function countHistory(c: RxContentV2): number {
  return c.hx.length + countForms("hx", c);
}

/** Items per sub-type, for the chip counts. */
export function historyCounts(c: RxContentV2): Partial<Record<HxSubType, number>> {
  const out: Partial<Record<HxSubType, number>> = {};
  for (const it of c.hx) out[it.subType] = (out[it.subType] ?? 0) + 1;
  return out;
}
