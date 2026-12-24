import type { SpecialtySheet } from "../../../content.ts";
import { dateDmy } from "../../shared/padFormat.ts";
import type { FormField } from "./types.ts";

export const PRESENT = ["Present", "Absent"] as const;
export const SIDES = ["Right", "Left"] as const;

export const val = (s: SpecialtySheet, id: string): string => s[id]?.trim() ?? "";
/** A typed number, or NaN when empty or not a number. */
export const num = (s: SpecialtySheet, id: string): number => (val(s, id) ? Number(val(s, id)) : NaN);
export const join = (bits: (string | false)[], sep = ", ") => bits.filter(Boolean).join(sep);
/** Examination lines name their block, since O/E prints without sub-headings. */
export const named = (title: string, body: string) => (body ? `${title}: ${body}` : "");

export const multiOf = (v: string | undefined): string[] => (v ?? "").split("|").filter(Boolean);
/** Adds or removes one choice, keeping the order of the options. */
export function toggleMulti(v: string | undefined, option: string, options: readonly string[]): string {
  const cur = multiOf(v);
  return options.filter((o) => (o === option ? !cur.includes(o) : cur.includes(o))).join("|");
}

/** A field counts only while it is shown, so a value left behind a changed choice never prints. */
export function isShown(f: FormField, sheet: SpecialtySheet): boolean {
  return !f.when || sheet[f.when.field] === f.when.is;
}

/** "size 2 cm", or "" when the field is empty. */
export function fieldText(f: FormField, sheet: SpecialtySheet, withLabel = !f.bare): string {
  const raw = val(sheet, f.id);
  if (!raw || !isShown(f, sheet) || f.kind === "diagram") return "";
  const value = f.kind === "multi" ? multiOf(raw).join(", ") : f.kind === "date" ? dateDmy(raw) : raw;
  const lower = f.lower && (f.kind === "multi" || f.options?.includes(raw));
  return join([withLabel && f.label, lower ? value.toLowerCase() : value, f.unit ?? ""], " ");
}

/** "Overlying skin" → "overlying skin" inside a line; "IOP" and "S1" stay. */
const inLine = (label: string) => label.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());

/** Filled fields in one line, only the first keeping its capital. */
export function fieldsText(fields: readonly FormField[], sheet: SpecialtySheet): string {
  const filled = fields.filter((f) => fieldText(f, sheet));
  return join(filled.map((f, i) => fieldText(i ? { ...f, label: inLine(f.label) } : f, sheet)));
}

/** Line text for an examination block: "Title: a, b". */
export const lineOf = (title: string, fields: readonly FormField[]) => (s: SpecialtySheet) => named(title, fieldsText(fields, s));

/** Each row as a right and a left field ("va" → "vaR", "vaL"). */
export const sided = (rows: readonly FormField[]): FormField[] =>
  rows.flatMap((r) => (["R", "L"] as const).map((side): FormField => ({ ...r, id: r.id + side, side })));

/** "VA R 6/9, L 6/6; IOP R 16 mmHg": finding by finding, for comparing sides. */
export const byRow = (title: string, rows: readonly FormField[]) => (s: SpecialtySheet) =>
  named(
    title,
    join(
      rows.map((r) => {
        const cells = join((["R", "L"] as const).map((side) => {
          const t = fieldText({ ...r, id: r.id + side }, s, false);
          return t && `${side} ${t}`;
        }));
        return cells && `${r.label} ${cells}`;
      }),
      "; ",
    ),
  );

/** "right pectoral, 2 nodes; left…": side by side, for findings that belong together. */
export const bySide = (title: string, rows: readonly FormField[]) => (s: SpecialtySheet) =>
  named(
    title,
    join(
      (["R", "L"] as const).map((side) => {
        const t = fieldsText(rows.map((r) => ({ ...r, id: r.id + side })), s);
        return t && `${side === "R" ? "right" : "left"} ${t}`;
      }),
      "; ",
    ),
  );

/** "from 01/12/2026 to 05/01/2027", or the one date there is. */
export const dateRange = (s: SpecialtySheet, from: string, to: string) =>
  join([val(s, from) && `from ${dateDmy(val(s, from))}`, val(s, to) && `${val(s, from) ? "to" : "until"} ${dateDmy(val(s, to))}`], " ");

/** Fields for repeats 1…max: "side" → "lump1side", "lump2side"… */
export const repeated = (prefix: string, max: number, fields: readonly FormField[]): FormField[] =>
  Array.from({ length: max }, (_, i) => fields.map((f): FormField => ({ ...f, id: `${prefix}${i + 1}${f.id}`, nth: i + 1, part: f.id }))).flat();

/** Repeats with something in them. */
export const filledRepeats = (fields: readonly FormField[], s: SpecialtySheet): number[] =>
  [...new Set(fields.filter((f) => f.nth && val(s, f.id)).map((f) => f.nth!))].sort((a, b) => a - b);

/** One repeat reads alone; several are numbered "(1) …; (2) …". */
export function repeatsText(fields: readonly FormField[], s: SpecialtySheet): string {
  const texts = filledRepeats(fields, s).map((n) => fieldsText(fields.filter((f) => f.nth === n), s)).filter(Boolean);
  return texts.length > 1 ? texts.map((t, i) => `(${i + 1}) ${t}`).join("; ") : texts[0] ?? "";
}

/** Values after repeat `n` is taken out: the later ones move up. Every repeated field is listed. */
export function withoutRepeat(fields: readonly FormField[], s: SpecialtySheet, n: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    if (!f.nth || f.nth < n) continue;
    const next = fields.find((x) => x.nth === f.nth! + 1 && x.part === f.part);
    out[f.id] = next ? val(s, next.id) : "";
  }
  return out;
}
