/** The My items page as data (pure): what the editor remembers, grouped the way the doctor sees it. */

import { labelKey, type DoctorItem } from "../doctorData/itemRules.ts";
import { HX_SUBTYPES } from "../editor/sections/history/meta.ts";
import { RX_DURATIONS, RX_TIMING } from "../editor/sections/medicine/meta.ts";
import { DURATION_UNIT_OPTIONS } from "../editor/sections/shared/fields.ts";

export type ItemRow = {
  id: string;
  label: string;
  /** Small grey text: generic name, history type, the usual dose. */
  sub?: string;
  /** Absent for a term that is only here to hold its notes, and for doses (not counted). */
  uses?: number;
  /** Last used, or for a dose when it was saved. */
  at?: string | null;
  /** What removing the row removes: the item and its notes. */
  items: DoctorItem[];
  notes: { id: string; label: string; item: DoctorItem }[];
};

export type ItemSection = { key: string; label: string; rows: ItemRow[] };

/** Key prefixes ("hx.medical", "plan.physio") join their section. */
const TERM_SECTIONS = [
  { key: "cc", label: "Complaints" },
  { key: "hx", label: "History" },
  { key: "oe", label: "Examination" },
  { key: "inv", label: "Investigations" },
  { key: "dx", label: "Diagnosis" },
  { key: "adv", label: "Advice" },
  { key: "plan", label: "Plan" },
  { key: "diet", label: "Diet chart" },
  { key: "fu", label: "Follow-up" },
  { key: "rxnote", label: "Rx remarks" },
];

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const rowId = (it: DoctorItem) => `${it.kind}|${it.key}`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function subTypeLabel(prefix: string): string | undefined {
  if (prefix === "plan.physio") return "Physiotherapy";
  return prefix.startsWith("hx.") ? HX_SUBTYPES.find((t) => t.key === prefix.slice(3))?.label : undefined;
}

function durationText(d: string): string {
  const preset = RX_DURATIONS.find((o) => o.value === d)?.label;
  if (preset) return preset;
  const m = /^(\d+)([dwmy])$/.exec(d);
  const unit = m && DURATION_UNIT_OPTIONS.find((o) => o.value === m[2])?.label;
  return unit ? `${m![1]} ${m![1] === "1" ? unit.slice(0, -1) : unit}` : d;
}

/** "1+0+1 · After food · 7 days" */
function doseText(d: Record<string, unknown>): string {
  const timing = text(d.timing).split(",").map((t) => RX_TIMING.find((o) => o.value === t.trim())?.label ?? t.trim()).filter(Boolean).join(", ");
  return [text(d.dose), timing, durationText(text(d.duration))].filter(Boolean).join(" · ");
}

function doseRow(it: DoctorItem): ItemRow {
  const recent = Array.isArray(it.data.recent) ? (it.data.recent as Record<string, unknown>[]) : [];
  const dose = text(it.data.dose) ? doseText(it.data) : `No default. Recent: ${recent.map((r) => text(r?.dose)).filter(Boolean).join(", ")}`;
  return {
    id: rowId(it),
    label: capital(it.key.slice(2)),
    // "g:" doses are offered for every brand of the generic.
    sub: it.key.startsWith("g:") ? `${dose} (any brand)` : dose,
    at: it.updatedAt,
    items: [it],
    notes: [],
  };
}

function medRow(it: DoctorItem): ItemRow {
  const d = it.data;
  return {
    id: rowId(it),
    label: [text(d.brand), text(d.strength)].filter(Boolean).join(" "),
    sub: [text(d.generic), text(d.form)].filter(Boolean).join(" · ") || undefined,
    uses: it.useCount,
    at: it.lastUsedAt,
    items: [it],
    notes: [],
  };
}

/** Every section, empty ones too. Each list must come best first (listItems); that order is kept. */
export function itemSections(lists: { terms: DoctorItem[]; notes: DoctorItem[]; meds: DoctorItem[]; doses: DoctorItem[] }): ItemSection[] {
  const rows = new Map<string, ItemRow[]>(TERM_SECTIONS.map((s) => [s.key, []]));
  // Rows by "<prefix>|<item>", as in a note's key, so each note finds its term.
  const byItem = new Map<string, ItemRow>();
  const add = (prefix: string, itemKey: string, row: ItemRow) => {
    const section = prefix.split(".")[0];
    if (!rows.has(section)) rows.set(section, []);
    rows.get(section)!.push(row);
    byItem.set(`${prefix}|${itemKey}`, row);
    return row;
  };

  for (const it of lists.terms) {
    const prefix = it.key.slice(0, it.key.indexOf("|"));
    const label = text(it.data.label);
    add(prefix, labelKey(label).slice(0, 120), { id: rowId(it), label, sub: subTypeLabel(prefix), uses: it.useCount, at: it.lastUsedAt, items: [it], notes: [] });
  }
  for (const it of lists.notes) {
    const prefix = it.key.slice(0, it.key.indexOf("|"));
    const itemKey = it.key.slice(prefix.length + 1, it.key.lastIndexOf("|"));
    // The term itself may not be remembered: its notes still need a place.
    const row = byItem.get(`${prefix}|${itemKey}`) ?? add(prefix, itemKey, { id: `notes|${prefix}|${itemKey}`, label: text(it.data.item) || itemKey, sub: subTypeLabel(prefix), items: [], notes: [] });
    row.items.push(it);
    row.notes.push({ id: rowId(it), label: text(it.data.label), item: it });
  }

  const known = new Set(TERM_SECTIONS.map((s) => s.key));
  return [
    ...TERM_SECTIONS.map((s) => ({ ...s, rows: rows.get(s.key)! })),
    { key: "med", label: "Medicines", rows: lists.meds.map(medRow) },
    { key: "dose", label: "Usual doses", rows: [...lists.doses].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(doseRow) },
    // Remembered by a newer version of the app.
    ...[...rows].filter(([key]) => !known.has(key)).map(([key, list]) => ({ key, label: capital(key), rows: list })),
  ];
}

/** Rows with every word typed. A row found by one of its notes shows only the notes that match. */
export function searchRows(rows: ItemRow[], query: string): ItemRow[] {
  const words = labelKey(query).split(" ").filter(Boolean);
  if (!words.length) return rows;
  const has = (s: string) => {
    const k = labelKey(s);
    return words.every((w) => k.includes(w));
  };
  return rows.flatMap((r) => {
    if (has(`${r.label} ${r.sub ?? ""}`)) return [r];
    const notes = r.notes.filter((n) => has(`${r.label} ${n.label}`));
    return notes.length ? [{ ...r, notes }] : [];
  });
}

/** What the Undo bar says: “Pain” and 2 notes removed. */
export function removedText(row: ItemRow): string {
  const n = row.items.filter((it) => it.kind === "note").length;
  const notes = `${n} note${n === 1 ? "" : "s"}`;
  if (n === row.items.length) return `${notes} for “${row.label}” removed.`;
  return `“${row.label}”${n ? ` and ${notes}` : ""} removed.`;
}
