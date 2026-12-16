import type { AdvItem, RxContentV2 } from "../../content";

export type { AdvItem };

export function newAdvice(label: string, labelBn?: string, termId?: string): AdvItem {
  return { label: label.trim(), ...(labelBn ? { labelBn } : {}), ...(termId ? { termId } : {}) };
}

export function countAdvice(c: RxContentV2): number {
  return c.adv.length;
}
