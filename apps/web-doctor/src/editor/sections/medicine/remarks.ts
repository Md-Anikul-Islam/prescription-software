import { RX_TIMING } from "./meta.ts";

/** Remarks on an Rx line: several in its one note, joined with commas. */

/** Spelling variants doctors use for the same remark (খাওয়ার / খাবার, extra spaces). */
export const remarkKey = (s: string) => s.trim().replace(/খাওয়ার|খাওয়ার/g, "খাবার").replace(/\s+/g, " ").toLowerCase();

/** The When option a remark really is ("খাওয়ার পরে" → after_food), so it is not kept as a duplicate remark. */
export function timingOf(remark: string): string | null {
  const k = remarkKey(remark);
  const hit = RX_TIMING.find((t) => remarkKey(t.labelBn ?? "") === k || t.label.toLowerCase() === k);
  if (hit) return hit.value;
  if (/^খাবারের?\s*(পরে|পর)$/.test(k)) return "after_food";
  if (/^খাবারের?\s*আগে$/.test(k)) return "before_food";
  if (/^খাবারের?\s*(সাথে|সঙ্গে)$/.test(k)) return "with_food";
  return null;
}

/** Remarks live in the line's note, joined with ", " (that is how they print). */
export const splitRemarks = (note?: string) => (note ?? "").split(/\s*,\s*/).map((s) => s.trim()).filter(Boolean);
export const joinRemarks = (list: string[]) => (list.length ? list.join(", ") : undefined);
