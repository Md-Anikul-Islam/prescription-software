/**
 * Term details and CSV import/export for clinical terms (M-01, M-02).
 * Columns: section, specialty, label, labelBn, code, subType, score, isActive,
 * synonyms, unit, refLow, refHigh, valueOptions, sided.
 */

import { clampScore, isSection, labelKey, MAX_SCORE, normSpecialty } from "./preset-parse";

export const TERM_CSV_COLUMNS = [
  "section",
  "specialty",
  "label",
  "labelBn",
  "code",
  "subType",
  "score",
  "isActive",
  "synonyms",
  "unit",
  "refLow",
  "refHigh",
  "valueOptions",
  "sided",
] as const;

/** The details an admin edits. Other keys in `meta` (from imported lists) are kept as they are. */
export const TERM_DETAIL_KEYS = ["synonyms", "valueOptions", "unit", "refLow", "refHigh", "sided"] as const;
type DetailKey = (typeof TERM_DETAIL_KEYS)[number];

const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? { ...(v as Record<string, unknown>) } : {});
const text = (v: unknown, max = 40) => String(v ?? "").trim().slice(0, max);
const list = (v: unknown) =>
  Array.isArray(v)
    ? [...new Set(v.map((s) => text(s, 200)).filter(Boolean))].slice(0, 40)
    : [];

/** `prev` with the admin's details replaced. Keys the admin does not edit stay. Null when nothing is left. */
export function mergeTermMeta(prev: unknown, details: Record<string, unknown>, keys: readonly DetailKey[] = TERM_DETAIL_KEYS): Record<string, unknown> | null {
  const out = asObject(prev);
  for (const k of keys) {
    delete out[k];
    const v = details[k];
    if (k === "synonyms" || k === "valueOptions") {
      const l = list(v);
      if (l.length) out[k] = l;
    } else if (k === "sided") {
      if (v === true || v === "true") out[k] = true;
    } else {
      const s = text(v);
      if (s) out[k] = s;
    }
  }
  return Object.keys(out).length ? out : null;
}

/** Same details whatever the key order. */
export function sameMeta(a: unknown, b: unknown): boolean {
  const norm = (v: unknown) => {
    const o = asObject(v);
    return JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
  };
  return norm(a) === norm(b);
}

/** One CSV row. A field is undefined when the file has no such column, so it is left alone. */
export type TermCsvRow = {
  row: number;
  section: string;
  specialty: string;
  label: string;
  labelBn?: string;
  code?: string;
  subType?: string;
  score?: number;
  isActive?: boolean;
  details: Partial<Record<DetailKey, unknown>>;
};

/** Spreadsheets run cells that start with = + - @; a leading ' keeps them text. */
const FORMULA = /^[=+\-@\t\r]/;
function csvEscape(v: string): string {
  const s = FORMULA.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const unescapeCell = (v: string) => (v.startsWith("'") && FORMULA.test(v.slice(1)) ? v.slice(1) : v);

/** RFC 4180 records, with line breaks inside quotes. */
function readCsv(csv: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  const endRow = () => {
    row.push(cur);
    if (row.some((c) => c.trim())) out.push(row);
    row = [];
    cur = "";
  };
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (quoted) {
      if (ch === '"' && csv[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && csv[i + 1] === "\n") i++;
      endRow();
    } else cur += ch;
  }
  if (cur || row.length) endRow();
  return out;
}

export function termsToCsv(
  rows: {
    section: string;
    specialty: string;
    label: string;
    labelBn: string | null;
    code: string | null;
    subType: string | null;
    score: number;
    isActive: boolean;
    meta: unknown;
  }[],
): string {
  const lines = [TERM_CSV_COLUMNS.join(",")];
  for (const t of rows) {
    const meta = asObject(t.meta);
    const cells = [
      t.section,
      t.specialty,
      t.label,
      t.labelBn ?? "",
      t.code ?? "",
      t.subType ?? "",
      String(t.score),
      t.isActive ? "true" : "false",
      list(meta.synonyms).join("|"),
      String(meta.unit ?? ""),
      String(meta.refLow ?? ""),
      String(meta.refHigh ?? ""),
      list(meta.valueOptions).join("|"),
      meta.sided ? "true" : "",
    ];
    lines.push(cells.map((c) => csvEscape(String(c))).join(","));
  }
  return lines.join("\n") + "\n";
}

export function parseTermsCsv(csv: string): { rows: TermCsvRow[]; errors: string[] } {
  const records = readCsv(csv.replace(/^\uFEFF/, ""));
  const errors: string[] = [];
  if (!records.length) return { rows: [], errors: ["CSV is empty"] };
  const header = records[0].map((h) => h.trim().toLowerCase());
  const idx = (name: string) => header.indexOf(name.toLowerCase());
  // Without the specialty column every row would land in the list for all specialties.
  if (idx("section") < 0 || idx("specialty") < 0 || idx("label") < 0) return { rows: [], errors: ["CSV needs section, specialty and label columns"] };
  const has = (name: string) => idx(name) >= 0;
  if (has("refLow") !== has("refHigh")) return { rows: [], errors: ["CSV needs both refLow and refHigh columns, or neither"] };
  const rows: TermCsvRow[] = [];
  const seen = new Set<string>();
  for (let n = 1; n < records.length; n++) {
    const cells = records[n];
    const at = n + 1;
    const get = (name: string) => {
      const i = idx(name);
      return i < 0 ? "" : unescapeCell(String(cells[i] ?? "").trim());
    };
    const section = get("section");
    const label = get("label").replace(/\s+/g, " ");
    if (!isSection(section)) {
      errors.push(`Row ${at}: unknown section "${section}"`);
      continue;
    }
    if (!label) {
      errors.push(`Row ${at}: label is required`);
      continue;
    }
    if (label.length > 500) {
      errors.push(`Row ${at}: label is longer than 500 characters`);
      continue;
    }
    const specialty = normSpecialty(get("specialty"));
    const key = termCsvKey({ section, specialty, label });
    if (seen.has(key)) {
      errors.push(`Row ${at}: "${label}" is in the file twice`);
      continue;
    }
    const row: TermCsvRow = { row: at, section, specialty, label, details: {} };
    if (has("labelBn")) row.labelBn = get("labelBn").slice(0, 500);
    if (has("code")) row.code = get("code").slice(0, 40);
    if (has("subType")) row.subType = get("subType").slice(0, 120);
    const score = get("score");
    if (score) {
      const s = Number(score);
      if (!Number.isFinite(s) || s < 0 || s > MAX_SCORE) {
        errors.push(`Row ${at}: score must be 0 to ${MAX_SCORE}`);
        continue;
      }
      row.score = clampScore(s);
    }
    const active = get("isActive").toLowerCase();
    if (active) {
      if (/^(1|true|yes|shown)$/.test(active)) row.isActive = true;
      else if (/^(0|false|no|hidden)$/.test(active)) row.isActive = false;
      else {
        errors.push(`Row ${at}: isActive must be true or false`);
        continue;
      }
    }
    for (const k of TERM_DETAIL_KEYS) {
      if (!has(k)) continue;
      const v = get(k);
      row.details[k] = k === "synonyms" || k === "valueOptions" ? v.split("|") : k === "sided" ? /^(1|true|yes)$/i.test(v) : v;
    }
    seen.add(key);
    rows.push(row);
  }
  return { rows, errors };
}

export function termCsvKey(row: { section: string; specialty: string; label: string }): string {
  return `${row.section}|${normSpecialty(row.specialty)}|${labelKey(row.label)}`;
}

type StoredTerm = { labelBn: string | null; code: string | null; subType: string | null; score: number; isActive: boolean; meta: unknown };

/** The fields a CSV row changes on a stored term; empty when nothing changes. */
export function csvChanges(prev: StoredTerm, row: TermCsvRow) {
  const out: { labelBn?: string | null; code?: string | null; subType?: string | null; score?: number; isActive?: boolean; meta?: Record<string, unknown> | null } = {};
  for (const k of ["labelBn", "code", "subType"] as const) {
    if (row[k] !== undefined && (prev[k] || "") !== row[k]) out[k] = row[k] || null;
  }
  if (row.score !== undefined && row.score !== prev.score) out.score = row.score;
  if (row.isActive !== undefined && row.isActive !== prev.isActive) out.isActive = row.isActive;
  const keys = Object.keys(row.details) as DetailKey[];
  if (keys.length) {
    const meta = mergeTermMeta(prev.meta, row.details, keys);
    if (!sameMeta(prev.meta, meta)) out.meta = meta;
  }
  return out;
}
