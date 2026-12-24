/** Durations as the doctor types them (pure): "3" offers days, weeks, months, years; "3w" and "৩ সপ্তাহ" give weeks. */

import type { Dur } from "../../content";
import { DURATION_UNIT_OPTIONS } from "./fields.ts";
import { durLong } from "./padFormat.ts";

export type PickOption = { value: string; label: string };

const STORED = /^(\d+(?:\.\d+)?)\s*([dwmy])$/i;

/** "6y" → { value: 6, unit: "y" }; other text → undefined. */
export function parseDur(v: string | undefined): Dur | undefined {
  const m = STORED.exec(v?.trim() ?? "");
  return m ? { value: Number(m[1]), unit: m[2].toLowerCase() as Dur["unit"] } : undefined;
}

/** "6y" → "6 years"; text of one's own ("childhood") stays as it is. */
export const durText = (v: string | undefined): string => durLong(parseDur(v)) || (v ?? "");

const option = (value: number, unit: string): PickOption => ({ value: `${value}${unit}`, label: durLong({ value, unit: unit as Dur["unit"] }) });

/** What to offer for the typed text; the presets when nothing is typed. */
export function durationOptions(typed: string, presets: readonly string[]): PickOption[] {
  const t = typed.trim().toLowerCase().replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
  if (!t) return presets.map((p) => ({ value: p, label: durText(p) }));
  const m = /^(\d{1,3})\s*([\p{L}\p{M}]*)$/u.exec(t);
  if (!m || !Number(m[1])) return [];
  const word = m[2].replace(/^yr/, "year").replace(/^mth/, "month").replace(/^wk/, "week");
  return DURATION_UNIT_OPTIONS.filter((u) => u.label.startsWith(word) || u.labelBn?.startsWith(word)).map((u) => option(Number(m[1]), u.value));
}
