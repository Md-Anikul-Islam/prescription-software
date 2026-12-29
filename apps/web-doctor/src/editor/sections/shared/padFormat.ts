/**
 * Pad line shape and the small text helpers every section formatter uses.
 * Pure functions: the pad uses them now, and the print renderer can reuse them.
 */

import type { Dur } from "../../content";

export type Tone = "danger" | "warn" | "ok" | "muted";

export type LineTable = { heads: string[]; rows: string[][] };

export type PadLine = {
  /** Index of the item in its section list; clicking the line opens it. */
  index: number;
  text: string;
  /** Rx number shown before the text. */
  num?: number;
  /** Secondary line: the Bangla sig for Rx, the note elsewhere. */
  sub?: { text: string; kind: "sig" | "note" | "meta" | "med" }[];
  aside?: { text: string; tone: Tone };
  /** The line as a small table (glasses); `text` says the same in words. */
  table?: LineTable;
};

export type PadGroup = { label?: string; lines: PadLine[] };

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

export function toBnDigits(s: string): string {
  return s.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}

const DUR_LONG: Record<Dur["unit"], [string, string]> = {
  d: ["day", "days"],
  w: ["week", "weeks"],
  m: ["month", "months"],
  y: ["year", "years"],
};

/** "2 days", "1 week" */
export function durLong(d?: Dur): string {
  if (!d || !Number.isFinite(d.value)) return "";
  const [one, many] = DUR_LONG[d.unit];
  return `${d.value} ${d.value === 1 ? one : many}`;
}

/** "6 y", "3 m" (History, where space is tight). Accepts "6y" / "6 y" strings too. */
export function durShort(v?: Dur | string): string {
  if (!v) return "";
  if (typeof v === "string") {
    const m = v.trim().match(/^(\d+(?:\.\d+)?)\s*([dwmy])$/i);
    return m ? `${m[1]} ${m[2].toLowerCase()}` : v.trim();
  }
  return `${v.value} ${v.unit}`;
}

/** ISO yyyy-mm-dd → dd/mm/yyyy. Other strings pass through. */
export function dateDmy(iso?: string): string {
  if (!iso) return "";
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function parseIsoDate(iso: string): Date | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** "Friday, 15 January 2027" */
export function dateLong(iso?: string): string {
  const d = iso ? parseIsoDate(iso) : null;
  if (!d) return iso || "";
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function daysBetween(fromIso: string, toIso: string): number | null {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

export function todayIso(now = new Date()): string {
  return new Date(now.getTime() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** A note as the secondary pad line. */
export function note(text?: string): PadLine["sub"] {
  return text?.trim() ? [{ text: text.trim(), kind: "note" }] : undefined;
}
