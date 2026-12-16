/**
 * Chief complaint items. The item type lives in `content.ts` (RxContentV2,
 * owned by F-02); this file holds the section's item helpers.
 */
import type { CcItem, RxContentV2 } from "../../content";

export type { CcItem };

export function newChiefComplaint(label: string, termId?: string): CcItem {
  return { label: label.trim(), ...(termId ? { termId } : {}) };
}

export function countChiefComplaints(c: RxContentV2): number {
  return c.cc.length;
}
