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
  diet_chart: "diet",
};

export const SECTIONS = ["cc", "hx", "oe", "inv", "dx", "plan", "physio", "diet", "adv", "fu", "rxnote", "sheet"] as const;
export type PresetSection = (typeof SECTIONS)[number];

/** Term sections plus medicine groups and whole-prescription templates. */
export const GROUP_SECTIONS = [...SECTIONS, "rx", "all"] as const;
export type GroupSection = (typeof GROUP_SECTIONS)[number];

export const SECTION_LABELS: Record<PresetSection, string> = {
  cc: "Chief complaint",
  hx: "History",
  oe: "On examination",
  inv: "Investigation",
  dx: "Diagnosis",
  plan: "Treatment plan",
  physio: "Physiotherapy",
  diet: "Diet chart",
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

/** One line in a preset group. Extra fields are kept so medicine groups and templates survive a save. */
export type GroupItem = {
  label: string;
  labelBn?: string;
  kind?: string;
  section?: string;
  medicineId?: string;
  brand?: string;
  generic?: string;
  form?: string;
  strength?: string;
  dose?: string;
  duration?: string;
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

export function isGroupSection(v: unknown): v is GroupSection {
  return typeof v === "string" && (GROUP_SECTIONS as readonly string[]).includes(v);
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

const RESERVED = new Set(["id", "_id", "name", "label", "score", "Score", "specialty", "type", "code", "labelBn", "advices", "items"]);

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

// ---------------------------------------------------------------------------
// Preset pack: the cleaned, one-file-per-specialty format
// ---------------------------------------------------------------------------

/**
 * The repo's preset dataset (`prisma/presets/*.json`), written by
 * `scripts/format-presets.ts` from the raw preset folders. The seed loads it
 * on a new database, and the admin import accepts the same file.
 *
 *   { "format": "clinicalos.presets/1", "specialty": "cardiology",
 *     "terms": { "cc": [{ "label": "Chest pain", "score": 3 }, …], … },
 *     "groups": [{ "section": "adv", "name": "…", "score": 10, "items": [{ "label": "…" }] }] }
 *
 * Bangla labels need no `labelBn`: it is derived on import, as for raw files.
 */
export const PACK_FORMAT = "clinicalos.presets/1";

export type PackTerm = { label: string; score: number; labelBn?: string; code?: string; subType?: string; meta?: Record<string, unknown> };
export type PackGroup = { section: PresetSection; name: string; score: number; items: { label: string; labelBn?: string }[] };
export type PresetPack = {
  format: typeof PACK_FORMAT;
  specialty: string;
  terms: Partial<Record<PresetSection, PackTerm[]>>;
  groups: PackGroup[];
};

export function isPack(data: unknown): data is PresetPack {
  return !!data && typeof data === "object" && (data as { format?: unknown }).format === PACK_FORMAT;
}

const byScoreThenLabel = (a: { score: number; label?: string; name?: string }, b: typeof a) =>
  b.score - a.score || String(a.label ?? a.name).localeCompare(String(b.label ?? b.name));

/** One pack per specialty from parsed (and merged) results, sorted for stable diffs. */
export function toPacks(r: ParseResult): PresetPack[] {
  const packs = new Map<string, PresetPack>();
  const pack = (specialty: string) =>
    packs.get(specialty) ?? packs.set(specialty, { format: PACK_FORMAT, specialty, terms: {}, groups: [] }).get(specialty)!;
  for (const t of r.terms) {
    const p = pack(t.specialty);
    const term: PackTerm = {
      label: t.label,
      score: t.score,
      ...(t.labelBn && t.labelBn !== t.label ? { labelBn: t.labelBn } : {}),
      ...(t.code ? { code: t.code } : {}),
      ...(t.subType ? { subType: t.subType } : {}),
      ...(t.meta ? { meta: t.meta } : {}),
    };
    (p.terms[t.section] ??= []).push(term);
  }
  for (const g of r.groups) {
    pack(g.specialty).groups.push({
      section: g.section,
      name: g.name,
      score: g.score,
      items: g.items.map((i) => (i.labelBn && i.labelBn !== i.label ? i : { label: i.label })),
    });
  }
  const out = [...packs.values()].sort((a, b) => a.specialty.localeCompare(b.specialty));
  for (const p of out) {
    const terms: PresetPack["terms"] = {};
    for (const s of SECTIONS) {
      const list = p.terms[s];
      if (list?.length) terms[s] = list.sort((a, b) => (a.subType ?? "").localeCompare(b.subType ?? "") || byScoreThenLabel(a, b));
    }
    p.terms = terms;
    p.groups.sort((a, b) => a.section.localeCompare(b.section) || byScoreThenLabel(a, b));
  }
  return out;
}

/** Terms and groups in a pack file. Unknown sections are reported, not guessed. */
export function parsePack(data: PresetPack, source?: string): ParseResult {
  const out: ParseResult = { terms: [], groups: [], skipped: [] };
  const specialty = normSpecialty(data.specialty);
  for (const [section, list] of Object.entries(data.terms ?? {})) {
    if (!isSection(section)) {
      out.skipped.push({ source: source ?? "", reason: `unknown section "${section}"` });
      continue;
    }
    const target: FileTarget = { kind: "terms", specialty, section };
    // Each item keeps its own sub-type (sheet lists), so parse them one sub-type at a time.
    const bySub = new Map<string, PackTerm[]>();
    for (const t of Array.isArray(list) ? list : []) (bySub.get(t.subType ?? "") ?? bySub.set(t.subType ?? "", []).get(t.subType ?? "")!).push(t);
    for (const [sub, items] of bySub) {
      const rows = items.map(({ label, score, labelBn, code, meta }) => ({ ...(meta ?? {}), name: label, score, ...(labelBn ? { labelBn } : {}), ...(code ? { code } : {}) }));
      out.terms.push(...parseFile(rows, sub ? { ...target, subType: sub } : target, source).terms);
    }
  }
  for (const g of Array.isArray(data.groups) ? data.groups : []) {
    if (!isSection(g.section)) {
      out.skipped.push({ source: source ?? "", reason: `unknown group section "${g.section}"` });
      continue;
    }
    const parsed = parseFile([{ name: g.name, score: g.score, items: g.items }], { kind: "groups", specialty, section: g.section }, source);
    out.groups.push(...parsed.groups.map((x) => ({ ...x, items: g.items.filter((i) => i?.label?.trim()).map((i) => ({ label: i.label.trim(), ...(i.labelBn ? { labelBn: i.labelBn } : BANGLA.test(i.label) ? { labelBn: i.label.trim() } : {}) })) })));
  }
  return out;
}

/** Joins results from many files; a label seen in two files of the same section + specialty keeps the higher score. */
/** Rows typed while testing DigitalRx ("Demo Phy 1", "টেস্ট 22222"): never presets. */
export const isTestRow = (label: string) => /^(pnscns|demo( .*)?|test investigation \d+|টেস্ট .*\d+|.* demo \d+)$/i.test(label.trim());

export function mergeResults(results: ParseResult[]): ParseResult {
  const terms = new Map<string, ParsedTerm>();
  const groups = new Map<string, ParsedGroup>();
  const skipped: ParseResult["skipped"] = [];
  for (const r of results) {
    for (const t of r.terms) {
      if (isTestRow(t.label)) continue;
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
