/**
 * Reads preset JSON files as the platform keeps them:
 *
 *   preset/<specialty>/<section folder>/<timestamp>.json   → terms   (s3_prod)
 *   preset/<specialty>/advice_groups.json                  → groups  (s3_prod)
 *   preset/<specialty>/<list>.json, …/<a>/<b>.json         → sheet option lists (local)
 *   preset/medicines/…                                     → skipped (medicines have their own import)
 *
 * A file can also come without a path, with the specialty and section chosen
 * in the admin form. Pure functions: no database here.
 */

/** Preset folder name → editor section key. */
export const SECTION_FOLDERS: Record<string, string> = {
  chief_complaints: "cc",
  history: "hx",
  on_examination: "oe",
  investigation: "inv",
  diagnosis: "dx",
  treatment_plan: "plan",
  physiotherapy: "physio",
  advices: "adv",
  followup_remarks: "fu",
  medicine_remarks: "rxnote",
};

export const SECTIONS = ["cc", "hx", "oe", "inv", "dx", "plan", "physio", "adv", "fu", "rxnote", "sheet"] as const;
export type PresetSection = (typeof SECTIONS)[number];

export const SECTION_LABELS: Record<PresetSection, string> = {
  cc: "Chief complaint",
  hx: "History",
  oe: "On examination",
  inv: "Investigation",
  dx: "Diagnosis",
  plan: "Treatment plan",
  physio: "Physiotherapy",
  adv: "Advice",
  fu: "Follow-up remarks",
  rxnote: "Medicine remarks",
  sheet: "Specialty sheet lists",
};

export const MAX_SCORE = 100;

export type ParsedTerm = {
  section: PresetSection;
  specialty: string;
  label: string;
  labelKey: string;
  labelBn?: string;
  code?: string;
  subType?: string;
  meta?: Record<string, unknown>;
  score: number;
  externalId?: string;
  source?: string;
};

export type ParsedGroup = {
  section: PresetSection;
  specialty: string;
  name: string;
  nameKey: string;
  items: { label: string; labelBn?: string }[];
  score: number;
  externalId?: string;
  source?: string;
};

export type FileTarget =
  | { kind: "terms"; specialty: string; section: PresetSection; subType?: string }
  | { kind: "groups"; specialty: string; section: PresetSection }
  | { kind: "skip"; reason: string };

export type ParseResult = {
  terms: ParsedTerm[];
  groups: ParsedGroup[];
  skipped: { source: string; reason: string }[];
};

const BANGLA = /[ঀ-৿]/;

export function labelKey(s: string): string {
  return s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Specialty as stored: lower case, single spaces ("Pediatrics  Surgery" → "pediatrics surgery"). */
export function normSpecialty(s: string | undefined | null): string {
  return String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function clampScore(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(MAX_SCORE, Math.max(0, n)) : 0;
}

export function isSection(v: unknown): v is PresetSection {
  return typeof v === "string" && (SECTIONS as readonly string[]).includes(v);
}

/** Where a file belongs, from its path (anything after a `preset/` folder). */
export function targetFromPath(path: string): FileTarget {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  const at = parts.lastIndexOf("preset");
  const rel = at >= 0 ? parts.slice(at + 1) : parts;
  if (!rel.length || !/\.json$/i.test(rel[rel.length - 1])) return { kind: "skip", reason: "not a .json file" };
  if (rel.length < 2) return { kind: "skip", reason: "no specialty folder in the path" };
  const specialty = normSpecialty(rel[0]);
  if (specialty === "medicines" || specialty === "medicine_list") return { kind: "skip", reason: "medicines are imported separately" };
  const file = rel[rel.length - 1].replace(/\.json$/i, "");
  if (rel.length >= 3 && SECTION_FOLDERS[rel[1]]) {
    return { kind: "terms", specialty, section: SECTION_FOLDERS[rel[1]] as PresetSection };
  }
  if (rel.length === 2 && file === "advice_groups") return { kind: "groups", specialty, section: "adv" };
  // Sheet lists are only read inside a preset/ folder, so other JSON next to it
  // (s3_prod/medicine, genericsuggestion…) is not taken for a sheet.
  if (at < 0) return { kind: "skip", reason: "not inside a preset/ folder" };
  // Anything else under a specialty is an option list for its sheet.
  const list = [...rel.slice(1, -1), file].join(".");
  return { kind: "terms", specialty, section: "sheet", subType: `${specialty}.${list}` };
}

const RESERVED = new Set(["id", "_id", "name", "label", "score", "Score", "specialty", "type", "code", "labelBn", "advices"]);

function itemName(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (raw && typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    return String(o.name ?? o.label ?? "");
  }
  return "";
}

/** Terms and groups in one file's JSON. Repeated labels keep the highest score. */
export function parseFile(data: unknown, target: FileTarget, source?: string): ParseResult {
  const out: ParseResult = { terms: [], groups: [], skipped: [] };
  if (target.kind === "skip") {
    out.skipped.push({ source: source ?? "", reason: target.reason });
    return out;
  }
  const rows = Array.isArray(data) ? data : data && typeof data === "object" ? [data] : [];
  if (!rows.length) {
    out.skipped.push({ source: source ?? "", reason: "no items in the file" });
    return out;
  }
  if (target.kind === "groups") {
    for (const raw of rows) {
      const o = (raw ?? {}) as Record<string, unknown>;
      const name = itemName(o).trim();
      const list = Array.isArray(o.advices) ? o.advices : Array.isArray(o.items) ? o.items : [];
      const items = list
        .map((x) => itemName(x).trim())
        .filter(Boolean)
        .map((label) => (BANGLA.test(label) ? { label, labelBn: label } : { label }));
      if (!name || !items.length) continue;
      out.groups.push({
        section: target.section,
        specialty: target.specialty,
        name,
        nameKey: labelKey(name),
        items,
        score: clampScore(o.score ?? o.Score),
        externalId: o.id != null ? String(o.id) : undefined,
        source,
      });
    }
    return out;
  }
  const byKey = new Map<string, ParsedTerm>();
  for (const raw of rows) {
    const label = itemName(raw).trim().replace(/\s+/g, " ");
    if (!label) continue;
    const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const meta: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) if (!RESERVED.has(k) && v !== "" && v != null) meta[k] = v;
    const term: ParsedTerm = {
      section: target.section,
      specialty: target.specialty,
      label,
      labelKey: labelKey(label),
      ...(BANGLA.test(label) ? { labelBn: label } : typeof o.labelBn === "string" && o.labelBn ? { labelBn: o.labelBn } : {}),
      ...(o.code ? { code: String(o.code) } : {}),
      ...(target.subType ? { subType: target.subType } : {}),
      ...(Object.keys(meta).length ? { meta } : {}),
      score: clampScore(o.score ?? o.Score),
      ...(o.id != null || o._id != null ? { externalId: String(o.id ?? o._id) } : {}),
      source,
    };
    const prev = byKey.get(term.labelKey);
    if (!prev || term.score > prev.score) byKey.set(term.labelKey, term);
  }
  out.terms = [...byKey.values()];
  return out;
}

/** Joins results from many files; a label seen in two files of the same section + specialty keeps the higher score. */
export function mergeResults(results: ParseResult[]): ParseResult {
  const terms = new Map<string, ParsedTerm>();
  const groups = new Map<string, ParsedGroup>();
  const skipped: ParseResult["skipped"] = [];
  for (const r of results) {
    for (const t of r.terms) {
      const k = `${t.section}|${t.specialty}|${t.labelKey}`;
      const prev = terms.get(k);
      if (!prev || t.score > prev.score) terms.set(k, t);
    }
    for (const g of r.groups) {
      const k = `${g.section}|${g.specialty}|${g.nameKey}`;
      const prev = groups.get(k);
      if (!prev || g.score > prev.score) groups.set(k, g);
    }
    skipped.push(...r.skipped);
  }
  return { terms: [...terms.values()], groups: [...groups.values()], skipped };
}
