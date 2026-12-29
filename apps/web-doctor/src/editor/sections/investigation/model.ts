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
  if (!value?.trim()) return undefined;
  const n = Number(value);
  if (!ref || !Number.isFinite(n)) return undefined;
  return n > ref[1] ? "H" : n < ref[0] ? "L" : "N";
}

const unitKey = (u?: string) => (u ?? "").replace(/\s+/g, "").toLowerCase();

/**
 * A report's result or unit changed. The preset's unit fills an empty one, and
 * the flag follows its reference range while the result is in that unit.
 */
export function reportPatch(item: InvItem, change: { value?: string; unit?: string }, preset?: { unit: string; ref: [number, number] | null }): Partial<InvItem> {
  const patch: Partial<InvItem> = {};
  if ("value" in change) patch.value = change.value || undefined;
  if ("unit" in change) patch.unit = change.unit || undefined;
  if (!preset) return patch;
  const value = "value" in patch ? patch.value : item.value;
  let unit = "unit" in patch ? patch.unit : item.unit;
  if ("value" in patch && value && !unit && preset.unit) unit = patch.unit = preset.unit;
  if (!preset.ref) return patch;
  const flag = unitKey(unit) === unitKey(preset.unit) ? investigationFlag(value, preset.ref) : undefined;
  if (flag) patch.flag = flag;
  else if (item.flag && item.flag === investigationFlag(item.value, preset.ref) && unitKey(item.unit) === unitKey(preset.unit)) patch.flag = undefined;
  return patch;
}
