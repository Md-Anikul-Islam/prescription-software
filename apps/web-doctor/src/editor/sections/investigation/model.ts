import type { InvItem, RxContentV2 } from "../../content";
import type { InvMode } from "../types";

export type { InvItem };

export function newInvestigation(label: string, mode: InvMode = "advised", termId?: string): InvItem {
  return { label: label.trim(), mode, ...(termId ? { termId } : {}) };
}

export function countInvestigations(c: RxContentV2): number {
  return c.inv.length;
}

/** H / L / N from a numeric result and its reference range. */
export function investigationFlag(value?: string, ref?: [number, number]): InvItem["flag"] {
  const n = Number(value);
  if (!ref || !Number.isFinite(n)) return undefined;
  return n > ref[1] ? "H" : n < ref[0] ? "L" : "N";
}
