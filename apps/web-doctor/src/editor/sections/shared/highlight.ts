/**
 * Marker pen on an item's name and on its note, each on its own. Colours are
 * stored on the item (`hl`), so they belong to that one prescription; the
 * colour one click gives is a preference per section (store/editorPrefs.ts).
 */

import type { Highlight, RxContentV2 } from "../../content";
import type { SectionKey } from "../types";

export type MarkPart = "name" | "note";

/** The same pens as DigitalRx: light enough for black print. */
export const MARK_COLORS: { value: string; label: string }[] = [
  { value: "#fff176", label: "Yellow" },
  { value: "#ffcc80", label: "Orange" },
  { value: "#f8bbd0", label: "Pink" },
  { value: "#e1bee7", label: "Purple" },
  { value: "#bbdefb", label: "Blue" },
  { value: "#b2ebf2", label: "Cyan" },
  { value: "#c8e6c9", label: "Green" },
  { value: "#e0e0e0", label: "Gray" },
];
export const FIRST_MARK = MARK_COLORS[0].value;

const HEX = /^#[0-9a-f]{6}$/i;
export const isMarkColor = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

/** The marks on item `index` of a section; undefined for lines that are not list items (vitals, forms). */
export function markAt(key: SectionKey, c: RxContentV2, index: number): Highlight | undefined {
  if (key === "fu" || key === "glass") return undefined;
  const list = key === "oe" ? c.oe.findings : c[key];
  return (list?.[index] as { hl?: Highlight } | undefined)?.hl;
}

/** The marks with one part changed; undefined when nothing is marked any more. */
export function withMark(hl: Highlight | undefined, part: MarkPart, color: string | undefined): Highlight | undefined {
  const next = { ...hl, [part]: color };
  if (!next[part]) delete next[part];
  return next.name || next.note ? next : undefined;
}

/** A coloured stretch of a printed line. */
export type Seg = { from: number; to: number; color: string };

/** Splits text at its coloured stretches. `offset` is where `text` starts in the line the stretches count from. */
export function paint(text: string, segs: Seg[] | undefined, offset = 0): { text: string; color?: string }[] {
  const out: { text: string; color?: string }[] = [];
  let at = 0;
  for (const s of [...(segs ?? [])].sort((a, b) => a.from - b.from)) {
    const from = Math.max(at, s.from - offset);
    const to = Math.min(text.length, s.to - offset);
    if (to <= from) continue;
    if (from > at) out.push({ text: text.slice(at, from) });
    out.push({ text: text.slice(from, to), color: s.color });
    at = to;
  }
  if (at < text.length || !out.length) out.push({ text: text.slice(at) });
  return out;
}

/** The coloured stretches of a line holding the item's name, and its note after it. */
export function segsOf(line: string, hl: Highlight | undefined, name: string, note?: string): Seg[] {
  const out: Seg[] = [];
  const at = name ? line.indexOf(name) : -1;
  if (hl?.name && at >= 0) out.push({ from: at, to: at + name.length, color: hl.name });
  const n = note?.trim() ?? "";
  // The note is written last, so its last place in the line is the right one.
  const noteAt = n ? line.lastIndexOf(n) : -1;
  if (hl?.note && noteAt >= (at < 0 ? 0 : at + name.length)) out.push({ from: noteAt, to: noteAt + n.length, color: hl.note });
  return out;
}
