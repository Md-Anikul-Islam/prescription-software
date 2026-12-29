import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, type User } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { PrismaService } from "../prisma/prisma.service";
import { cacheKey, remember } from "../common/shared-cache";
import { assertDoseRule, doseRuleProblem, overwriteDoseRule, patchDoseRule, readDoseRule, type DoseRule, type DoseRuleInput } from "./dose-rules";
import { cleanGroupItems } from "./group-items";
import { csvChanges, mergeTermMeta, parseTermsCsv, termCsvKey, termsToCsv, type TermCsvRow } from "./term-csv";
import {
  clampScore,
  isGroupSection,
  isPack,
  isSection,
  labelKey,
  mergeResults,
  normSpecialty,
  parseFile,
  parsePack,
  SECTION_LABELS,
  SECTIONS,
  targetFromPath,
  type GroupItem,
  type FileTarget,
  type ParsedGroup,
  type ParsedTerm,
  type ParseResult,
} from "./preset-parse";

/** Prisma `rev` is a BigInt; JSON responses must not include it. */
function jsonRev<T extends { rev?: bigint }>(row: T): Omit<T, "rev"> {
  const { rev: _rev, ...rest } = row;
  return rest;
}

export type ImportFile = {
  /** Relative path from a folder upload; specialty and section come from it. */
  path?: string;
  /** Single-file upload: chosen in the form. */
  specialty?: string;
  section?: string;
  /** Sheet list name for section "sheet", e.g. "gynecology.uterus". */
  subType?: string;
  data: unknown;
};

export type SectionCounts = { created: number; updated: number; unchanged: number };
export type ImportReport = {
  dryRun: boolean;
  files: number;
  terms: Record<string, SectionCounts>;
  groups: SectionCounts;
  specialties: string[];
  skipped: { source: string; reason: string }[];
};

export type { GroupItem };

export type VitalDef = {
  key: string;
  label: string;
  unit: string;
  placeholder: string;
  enabled: boolean;
};

export type RankingWeights = {
  doctorPersonal: number;
  platformScore: number;
  pharmaBoost: number;
  prefixMatch: number;
};

export type ClinicalSettings = {
  followUpDays: number[];
  vitals: VitalDef[];
  rankingWeights: RankingWeights;
  updatedAt: string;
};

const DOSE_RULES_KEY = "clinical.dose_rules.v1";
const CLINICAL_SETTINGS_KEY = "clinical.settings.v1";

/** The same grid and chips the doctor app shows before any settings arrive. */
const DEFAULT_VITALS: VitalDef[] = [
  { key: "height", label: "Height", unit: "cm", placeholder: "", enabled: true },
  { key: "weight", label: "Weight", unit: "kg", placeholder: "", enabled: true },
  { key: "bp", label: "BP", unit: "mmHg", placeholder: "120/80", enabled: true },
  { key: "pulse", label: "Pulse", unit: "/min", placeholder: "", enabled: true },
  { key: "temp", label: "Temp", unit: "°F", placeholder: "", enabled: true },
  { key: "spo2", label: "SpO₂", unit: "%", placeholder: "", enabled: true },
  { key: "rr", label: "Resp. rate", unit: "/min", placeholder: "", enabled: true },
  { key: "rbs", label: "RBS", unit: "mmol/L", placeholder: "", enabled: true },
];

const DEFAULT_RANKING_WEIGHTS: RankingWeights = {
  doctorPersonal: 50,
  platformScore: 30,
  pharmaBoost: 20,
  prefixMatch: 15,
};

const DEFAULT_FOLLOW_UP_DAYS = [7, 14, 30, 90];
const CSV_LIMIT = 50000;

const metaJson = (m: Record<string, unknown> | null) => (m ? (m as Prisma.InputJsonObject) : Prisma.JsonNull);

function termDetails(meta: unknown): Record<string, unknown> {
  if (meta == null) return {};
  if (typeof meta !== "object" || Array.isArray(meta)) throw new BadRequestException("Term details must be an object");
  const d = meta as Record<string, unknown>;
  const low = String(d.refLow ?? "").trim();
  const high = String(d.refHigh ?? "").trim();
  if ((low || high) && (!low || !high || !Number.isFinite(Number(low)) || !Number.isFinite(Number(high)) || Number(low) > Number(high))) {
    throw new BadRequestException("Reference range needs a low and a high number, low first");
  }
  return d;
}

function doseRuleKey(generic: string, form: string, strength: string): string {
  return `${labelKey(generic)}|${labelKey(form)}|${labelKey(strength)}`;
}

/** A gzipped JSON body, built once per catalogue version. */
type Packed = { version: string; gz: Buffer; json: string };

const CHUNK = 1000;
/** Most rows one delta answer carries; past this the client takes the full pack. */
export const DELTA_LIMIT = 5000;
const empty = (): SectionCounts => ({ created: 0, updated: 0, unchanged: 0 });

@Injectable()
export class PresetsService {
  private termsPack: Packed | null = null;
  private medsPack: Packed | null = null;

  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------------------
  // Import (merge)
  // ---------------------------------------------------------------------------

  private targetFor(f: ImportFile): FileTarget {
    if (f.path) return targetFromPath(f.path);
    if (!isSection(f.section)) throw new BadRequestException(`Unknown section "${f.section}"`);
    const specialty = normSpecialty(f.specialty);
    const rows = Array.isArray(f.data) ? f.data : [];
    // A file of { name, advices: [...] } rows is a group file.
    const looksLikeGroups = rows.length > 0 && rows.every((r) => r && typeof r === "object" && Array.isArray((r as { advices?: unknown }).advices));
    if (looksLikeGroups) return { kind: "groups", specialty, section: f.section };
    if (f.section === "sheet") {
      const sub = String(f.subType ?? "").trim();
      if (!sub) throw new BadRequestException("A sheet list needs a list name, e.g. gynecology.uterus");
      return { kind: "terms", specialty, section: "sheet", subType: sub };
    }
    return { kind: "terms", specialty, section: f.section };
  }

  parse(files: ImportFile[]): ParseResult {
    return mergeResults(
      files.map((f) =>
        // A cleaned pack file (prisma/presets/*.json) carries its own specialty and sections.
        isPack(f.data) ? parsePack(f.data, f.path ?? `pack:${f.data.specialty}`) : parseFile(f.data, this.targetFor(f), f.path ?? `${f.specialty || "all"}/${f.section}`),
      ),
    );
  }

  async importFiles(user: User, files: ImportFile[], opts: { overwriteScores?: boolean; dryRun?: boolean }): Promise<ImportReport> {
    if (!files.length) throw new BadRequestException("No files");
    const parsed = this.parse(files);
    const dryRun = !!opts.dryRun;
    const terms = await this.applyTerms(parsed.terms, !!opts.overwriteScores, dryRun);
    const groups = await this.applyGroups(parsed.groups, !!opts.overwriteScores, dryRun);
    const specialties = [...new Set([...parsed.terms, ...parsed.groups].map((t) => t.specialty))].sort();
    const report: ImportReport = { dryRun, files: files.length, terms, groups, specialties, skipped: parsed.skipped };
    if (!dryRun) {
      this.termsPack = null;
      await this.prisma.auditLog.create({
        data: {
          actorId: user.id,
          action: "presets.import",
          entityType: "ClinicalTerm",
          meta: { files: files.length, overwriteScores: !!opts.overwriteScores, terms, groups, specialties } as Prisma.InputJsonObject,
        },
      });
    }
    return report;
  }

  private async applyTerms(terms: ParsedTerm[], overwrite: boolean, dryRun: boolean): Promise<Record<string, SectionCounts>> {
    const counts: Record<string, SectionCounts> = {};
    const buckets = new Map<string, ParsedTerm[]>();
    for (const t of terms) {
      const k = `${t.section}|${t.specialty}`;
      (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(t);
    }
    for (const list of buckets.values()) {
      const { section, specialty } = list[0];
      const c = (counts[section] ??= empty());
      const existing = new Map<string, { id: string; score: number }>();
      for (let i = 0; i < list.length; i += CHUNK) {
        const keys = list.slice(i, i + CHUNK).map((t) => t.labelKey);
        const rows = await this.prisma.clinicalTerm.findMany({
          where: { section, specialty, labelKey: { in: keys } },
          select: { id: true, labelKey: true, score: true },
        });
        for (const r of rows) existing.set(r.labelKey, { id: r.id, score: r.score });
      }
      const fresh = list.filter((t) => !existing.has(t.labelKey));
      const changed = overwrite ? list.filter((t) => existing.has(t.labelKey) && existing.get(t.labelKey)!.score !== t.score) : [];
      c.created += fresh.length;
      c.updated += changed.length;
      c.unchanged += list.length - fresh.length - changed.length;
      if (dryRun) continue;
      for (let i = 0; i < fresh.length; i += CHUNK) {
        await this.prisma.clinicalTerm.createMany({
          data: fresh.slice(i, i + CHUNK).map((t) => ({
            section: t.section,
            specialty: t.specialty,
            label: t.label,
            labelKey: t.labelKey,
            labelBn: t.labelBn ?? null,
            code: t.code ?? null,
            subType: t.subType ?? null,
            meta: (t.meta as Prisma.InputJsonObject | undefined) ?? Prisma.JsonNull,
            score: t.score,
            externalId: t.externalId ?? null,
            source: t.source ?? null,
          })),
          skipDuplicates: true,
        });
      }
      for (let i = 0; i < changed.length; i += 200) {
        await this.prisma.$transaction(
          changed.slice(i, i + 200).map((t) => this.prisma.clinicalTerm.update({ where: { id: existing.get(t.labelKey)!.id }, data: { score: t.score } })),
        );
      }
    }
    return counts;
  }

  private async applyGroups(groups: ParsedGroup[], overwrite: boolean, dryRun: boolean): Promise<SectionCounts> {
    const c = empty();
    for (const g of groups) {
      const prev = await this.prisma.presetGroup.findUnique({
        where: { section_specialty_nameKey: { section: g.section, specialty: g.specialty, nameKey: g.nameKey } },
      });
      if (!prev) {
        c.created++;
        if (!dryRun) {
          await this.prisma.presetGroup.create({
            data: { section: g.section, specialty: g.specialty, name: g.name, nameKey: g.nameKey, items: g.items, score: g.score, externalId: g.externalId ?? null, source: g.source ?? null },
          });
        }
      } else if (overwrite) {
        c.updated++;
        if (!dryRun) await this.prisma.presetGroup.update({ where: { id: prev.id }, data: { items: g.items, score: g.score } });
      } else {
        c.unchanged++;
      }
    }
    return c;
  }

  // ---------------------------------------------------------------------------
  // Admin list / edit
  // ---------------------------------------------------------------------------

  summary() {
    return remember("presets:summary", () => 300, () => this.loadSummary(), { db: this.prisma, domains: ["presets"] });
  }

  private async loadSummary() {
    const rows = await this.prisma.clinicalTerm.groupBy({
      by: ["section", "specialty", "isActive"],
      _count: { _all: true },
    });
    const groups = await this.prisma.presetGroup.groupBy({ by: ["section", "specialty"], _count: { _all: true } });
    const sections = SECTIONS.map((s) => {
      const mine = rows.filter((r) => r.section === s);
      return {
        section: s,
        label: SECTION_LABELS[s],
        active: mine.filter((r) => r.isActive).reduce((n, r) => n + r._count._all, 0),
        inactive: mine.filter((r) => !r.isActive).reduce((n, r) => n + r._count._all, 0),
        specialties: new Set(mine.map((r) => r.specialty)).size,
      };
    });
    const specialties = [...new Set([...rows.map((r) => r.specialty), ...groups.map((g) => g.specialty)])].sort();
    return {
      sections,
      specialties,
      groups: groups.reduce((n, g) => n + g._count._all, 0),
      total: rows.reduce((n, r) => n + r._count._all, 0),
    };
  }

  async listTerms(q: { section?: string; specialty?: string; q?: string; active?: string; subType?: string; page?: number; take?: number; sort?: string }) {
    const take = Math.min(200, Math.max(1, Number(q.take) || 50));
    const page = Math.max(1, Number(q.page) || 1);
    const where: Prisma.ClinicalTermWhereInput = {};
    if (q.section) where.section = q.section;
    if (q.specialty != null && q.specialty !== "*") where.specialty = normSpecialty(q.specialty);
    if (q.subType) where.subType = q.subType;
    if (q.active === "active") where.isActive = true;
    if (q.active === "inactive") where.isActive = false;
    const text = (q.q ?? "").trim();
    if (text) {
      where.OR = [
        { label: { contains: text, mode: "insensitive" } },
        { labelBn: { contains: text, mode: "insensitive" } },
        { code: { contains: text, mode: "insensitive" } },
      ];
    }
    const orderBy: Prisma.ClinicalTermOrderByWithRelationInput[] =
      q.sort === "label" ? [{ labelKey: "asc" }] : q.sort === "updated" ? [{ updatedAt: "desc" }] : [{ score: "desc" }, { labelKey: "asc" }];
    const [items, total] = await Promise.all([
      this.prisma.clinicalTerm.findMany({ where, orderBy, take, skip: (page - 1) * take }),
      this.prisma.clinicalTerm.count({ where }),
    ]);
    return { items: items.map(jsonRev), total, page, take, pageCount: Math.max(1, Math.ceil(total / take)) };
  }

  async createTerm(
    user: User,
    b: { section: string; specialty?: string; label: string; labelBn?: string; code?: string; subType?: string; score?: number; meta?: unknown },
  ) {
    if (!isSection(b.section)) throw new BadRequestException(`Unknown section "${b.section}"`);
    const label = b.label.trim().replace(/\s+/g, " ");
    if (!label) throw new BadRequestException("Label is required");
    const meta = b.meta === undefined ? null : mergeTermMeta(null, termDetails(b.meta));
    try {
      const row = await this.prisma.clinicalTerm.create({
        data: {
          section: b.section,
          specialty: normSpecialty(b.specialty),
          label,
          labelKey: labelKey(label),
          labelBn: b.labelBn?.trim() || null,
          code: b.code?.trim() || null,
          subType: b.subType?.trim() || null,
          score: clampScore(b.score),
          source: "admin",
          ...(meta ? { meta: metaJson(meta) } : {}),
        },
      });
      this.termsPack = null;
      await this.audit(user, "presets.term.create", row.id, { label, section: b.section });
      return jsonRev(row);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new ConflictException("This term already exists for that section and specialty");
      throw e;
    }
  }

  async updateTerm(
    user: User,
    id: string,
    b: {
      label?: string;
      labelBn?: string | null;
      code?: string | null;
      subType?: string | null;
      specialty?: string;
      score?: number;
      isActive?: boolean;
      meta?: unknown;
    },
  ) {
    const prev = await this.prisma.clinicalTerm.findUnique({ where: { id } });
    if (!prev) throw new NotFoundException("Term not found");
    const data: Prisma.ClinicalTermUpdateInput = {};
    if (b.label != null) {
      const label = b.label.trim().replace(/\s+/g, " ");
      if (!label) throw new BadRequestException("Label is required");
      data.label = label;
      data.labelKey = labelKey(label);
    }
    if (b.labelBn !== undefined) data.labelBn = b.labelBn?.trim() || null;
    if (b.code !== undefined) data.code = b.code?.trim() || null;
    if (b.subType !== undefined) data.subType = b.subType?.trim() || null;
    if (b.specialty != null) data.specialty = normSpecialty(b.specialty);
    if (b.score != null) data.score = clampScore(b.score);
    if (b.isActive != null) data.isActive = b.isActive;
    if (b.meta !== undefined) data.meta = metaJson(mergeTermMeta(prev.meta, termDetails(b.meta)));
    try {
      const row = await this.prisma.clinicalTerm.update({ where: { id }, data });
      this.termsPack = null;
      await this.audit(user, "presets.term.update", id, { before: { label: prev.label, score: prev.score, isActive: prev.isActive }, after: b });
      return jsonRev(row);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new ConflictException("Another term with this label exists");
      throw e;
    }
  }

  /** Sets one score (or active flag) on many terms at once. */
  async bulkUpdate(user: User, b: { ids: string[]; score?: number; isActive?: boolean }) {
    const data: Prisma.ClinicalTermUpdateManyMutationInput = {};
    if (b.score != null) data.score = clampScore(b.score);
    if (b.isActive != null) data.isActive = b.isActive;
    if (!b.ids.length || !Object.keys(data).length) throw new BadRequestException("Nothing to change");
    const res = await this.prisma.clinicalTerm.updateMany({ where: { id: { in: b.ids } }, data });
    this.termsPack = null;
    await this.audit(user, "presets.term.bulk", null, { count: res.count, ...b, ids: undefined });
    return { count: res.count };
  }

  /** CSV of the terms matching the same filters as the Terms table (no page cap). */
  async exportTermsCsv(q: { section?: string; specialty?: string; q?: string; active?: string; subType?: string }) {
    const where: Prisma.ClinicalTermWhereInput = {};
    if (q.section) where.section = q.section;
    if (q.specialty != null && q.specialty !== "*") where.specialty = normSpecialty(q.specialty);
    if (q.subType) where.subType = q.subType;
    if (q.active === "active") where.isActive = true;
    if (q.active === "inactive") where.isActive = false;
    const text = (q.q ?? "").trim();
    if (text) {
      where.OR = [
        { label: { contains: text, mode: "insensitive" } },
        { labelBn: { contains: text, mode: "insensitive" } },
        { code: { contains: text, mode: "insensitive" } },
      ];
    }
    const total = await this.prisma.clinicalTerm.count({ where });
    if (total > CSV_LIMIT) throw new BadRequestException(`${total} terms match. Filter by section or specialty to export at most ${CSV_LIMIT}.`);
    const rows = await this.prisma.clinicalTerm.findMany({ where, orderBy: [{ section: "asc" }, { specialty: "asc" }, { labelKey: "asc" }] });
    return { csv: termsToCsv(rows), count: rows.length };
  }

  /** Adds new terms and updates the columns the file has. Nothing is deleted. */
  async importTermsCsv(user: User, csv: string, dryRun = false) {
    const parsed = parseTermsCsv(csv);
    const errors = [...parsed.errors];
    if (!parsed.rows.length && errors.length) throw new BadRequestException(errors[0]);
    if (parsed.rows.length > CSV_LIMIT) throw new BadRequestException(`Import at most ${CSV_LIMIT} rows at a time`);
    const buckets = new Map<string, TermCsvRow[]>();
    for (const row of parsed.rows) {
      try {
        termDetails(row.details);
      } catch (e) {
        errors.push(`Row ${row.row}: ${(e as Error).message}`);
        continue;
      }
      const k = `${row.section}|${row.specialty}`;
      (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(row);
    }
    const fresh: Prisma.ClinicalTermCreateManyInput[] = [];
    const changes: { id: string; data: Prisma.ClinicalTermUpdateInput }[] = [];
    let unchanged = 0;
    for (const list of buckets.values()) {
      const { section, specialty } = list[0];
      for (let i = 0; i < list.length; i += CHUNK) {
        const part = list.slice(i, i + CHUNK);
        const found = await this.prisma.clinicalTerm.findMany({ where: { section, specialty, labelKey: { in: part.map((r) => labelKey(r.label)) } } });
        const byKey = new Map(found.map((f) => [f.labelKey, f]));
        for (const row of part) {
          const prev = byKey.get(labelKey(row.label));
          if (!prev) {
            const meta = mergeTermMeta(null, row.details);
            fresh.push({
              section,
              specialty,
              label: row.label,
              labelKey: labelKey(row.label),
              labelBn: row.labelBn || null,
              code: row.code || null,
              subType: row.subType || null,
              score: row.score ?? 0,
              isActive: row.isActive ?? true,
              meta: metaJson(meta),
              source: "csv",
            });
            continue;
          }
          const { meta, ...rest } = csvChanges(prev, row);
          const data: Prisma.ClinicalTermUpdateInput = { ...rest, ...(meta !== undefined ? { meta: metaJson(meta) } : {}) };
          if (Object.keys(data).length) changes.push({ id: prev.id, data });
          else unchanged++;
        }
      }
    }
    if (!dryRun) {
      for (let i = 0; i < fresh.length; i += CHUNK) await this.prisma.clinicalTerm.createMany({ data: fresh.slice(i, i + CHUNK), skipDuplicates: true });
      for (let i = 0; i < changes.length; i += 200) {
        await this.prisma.$transaction(changes.slice(i, i + 200).map((c) => this.prisma.clinicalTerm.update({ where: { id: c.id }, data: c.data })));
      }
      this.termsPack = null;
      await this.audit(user, "presets.term.csv", null, { created: fresh.length, updated: changes.length, unchanged, errors: errors.length, keys: parsed.rows.slice(0, 3).map(termCsvKey) });
    }
    return { dryRun, created: fresh.length, updated: changes.length, unchanged, errors: errors.slice(0, 100), errorCount: errors.length, total: parsed.rows.length };
  }

  /** Group lines with each medicine taken from the catalogue, so the doctor's safety checks know its generic. */
  private async groupItems(raw: GroupItem[], section: string): Promise<GroupItem[]> {
    const items = cleanGroupItems(raw, section);
    const out: GroupItem[] = [];
    for (const it of items) {
      if (it.kind !== "med") {
        out.push(it);
        continue;
      }
      const select = { id: true, brand: true, generic: true, form: true, strength: true } as const;
      let med = it.medicineId ? await this.prisma.medicine.findUnique({ where: { id: it.medicineId }, select }) : null;
      if (!med) {
        const same = await this.prisma.medicine.findMany({
          where: {
            isActive: true,
            brand: { equals: it.brand, mode: "insensitive" },
            ...(it.strength ? { strength: { equals: it.strength, mode: "insensitive" } } : {}),
            ...(it.form ? { form: { equals: it.form, mode: "insensitive" } } : {}),
          },
          select,
          orderBy: [{ boostScore: "desc" }, { searchRank: "asc" }, { id: "asc" }],
          take: 20,
        });
        // The catalogue repeats some products; copies of one generic are the same medicine.
        const generic = (it.generic || same[0]?.generic || "").trim().toLowerCase();
        const copies = same.filter((m) => (m.generic || "").trim().toLowerCase() === generic);
        const one = new Set(copies.map((m) => `${(m.form || "").toLowerCase()}|${(m.strength || "").toLowerCase()}`)).size === 1;
        if (!one || (!it.generic && copies.length !== same.length)) throw new BadRequestException(`"${it.brand}": pick the medicine from the medicine search.`);
        med = copies[0];
      }
      const { medicineId: _i, generic: _g, form: _f, strength: _s, ...rest } = it;
      out.push({
        ...rest,
        label: med.brand,
        brand: med.brand,
        medicineId: med.id,
        ...(med.generic ? { generic: med.generic } : {}),
        ...(med.form ? { form: med.form } : {}),
        ...(med.strength ? { strength: med.strength } : {}),
      });
    }
    return out;
  }

  async listGroups(q: { section?: string; specialty?: string }) {
    const specialty = q.specialty !== undefined && q.specialty !== "*" ? normSpecialty(q.specialty) : undefined;
    return remember(
      cacheKey("presets:groups", { section: q.section || null, specialty: specialty ?? null }),
      () => 300,
      async () => {
        const rows = await this.prisma.presetGroup.findMany({
          where: {
            ...(q.section ? { section: q.section } : {}),
            ...(specialty !== undefined ? { specialty } : {}),
          },
          orderBy: [{ score: "desc" }, { nameKey: "asc" }],
          take: 500,
        });
        return rows.map(jsonRev);
      },
      { db: this.prisma, domains: ["presets"] },
    );
  }

  async createGroup(
    user: User,
    b: { section: string; specialty?: string; name: string; items: GroupItem[]; score?: number },
  ) {
    if (!isGroupSection(b.section)) throw new BadRequestException(`Unknown section "${b.section}"`);
    const name = b.name.trim();
    if (!name) throw new BadRequestException("Group name is required");
    const items = await this.groupItems(b.items ?? [], b.section);
    if (!items.length) throw new BadRequestException("Add at least one item to the group");
    const specialty = normSpecialty(b.specialty);
    const nameKey = labelKey(name);
    const score = clampScore(b.score ?? 50);
    const exists = await this.prisma.presetGroup.findUnique({
      where: { section_specialty_nameKey: { section: b.section, specialty, nameKey } },
    });
    if (exists) throw new ConflictException(`Group "${name}" already exists in this section/specialty`);
    const row = await this.prisma.presetGroup.create({
      data: {
        section: b.section,
        specialty,
        name,
        nameKey,
        items: items as unknown as Prisma.InputJsonValue,
        score,
        source: "admin",
      },
    });
    this.termsPack = null;
    await this.audit(user, "presets.group.create", row.id, { section: b.section, specialty, name, itemCount: items.length, score });
    return jsonRev(row);
  }

  async updateGroup(
    user: User,
    id: string,
    b: { section?: string; specialty?: string; score?: number; isActive?: boolean; name?: string; items?: GroupItem[] },
  ) {
    const data: Prisma.PresetGroupUpdateInput = {};
    if (b.section !== undefined) {
      if (!isGroupSection(b.section)) throw new BadRequestException(`Unknown section "${b.section}"`);
      data.section = b.section;
    }
    if (b.specialty !== undefined) data.specialty = normSpecialty(b.specialty);
    if (b.score != null) data.score = clampScore(b.score);
    if (b.isActive != null) data.isActive = b.isActive;
    if (b.name?.trim()) {
      data.name = b.name.trim();
      data.nameKey = labelKey(b.name);
    }
    if (b.items !== undefined || b.section !== undefined) {
      const prev = await this.prisma.presetGroup.findUnique({ where: { id }, select: { section: true, items: true } });
      if (!prev) throw new NotFoundException("Group not found");
      const section = b.section ?? prev.section;
      // Lines moved to another section must fit it.
      if (b.items !== undefined || section !== prev.section) {
        const raw = b.items ?? (Array.isArray(prev.items) ? (prev.items as unknown as GroupItem[]) : []);
        const items = await this.groupItems(raw, section);
        if (!items.length) throw new BadRequestException("Group must have at least one item");
        data.items = items as unknown as Prisma.InputJsonValue;
      }
    }
    const row = await this.prisma.presetGroup.update({ where: { id }, data }).catch(() => {
      throw new NotFoundException("Group not found");
    });
    this.termsPack = null;
    await this.audit(user, "presets.group.update", id, b);
    return jsonRev(row);
  }

  // ---------------------------------------------------------------------------
  // Dose rules (standard dose per generic)
  // ---------------------------------------------------------------------------

  private async loadDoseRules(): Promise<DoseRule[]> {
    const row = await this.prisma.orgSetting.findUnique({ where: { key: DOSE_RULES_KEY } });
    const raw = row?.value;
    if (!Array.isArray(raw)) return [];
    return (raw as unknown[])
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
      .map((x) => readDoseRule(x, randomUUID))
      .filter((x) => !!x.generic);
  }

  private async saveDoseRules(rules: DoseRule[]): Promise<void> {
    await this.prisma.orgSetting.upsert({
      where: { key: DOSE_RULES_KEY },
      update: { value: rules as unknown as Prisma.InputJsonValue },
      create: { key: DOSE_RULES_KEY, value: rules as unknown as Prisma.InputJsonValue },
    });
  }

  async listDoseRules(q: { q?: string; active?: string; page?: number; take?: number }) {
    const all = await this.loadDoseRules();
    const needle = String(q.q ?? "").trim().toLowerCase();
    const filtered = all
      .filter((r) => {
        if (q.active === "active" && !r.isActive) return false;
        if (q.active === "inactive" && r.isActive) return false;
        if (!needle) return true;
        return (
          r.generic.toLowerCase().includes(needle) ||
          r.form.toLowerCase().includes(needle) ||
          r.strength.toLowerCase().includes(needle) ||
          r.dose.toLowerCase().includes(needle) ||
          [r.note, r.childNote, r.renalNote, r.pregnancyNote].some((n) => n.toLowerCase().includes(needle))
        );
      })
      .sort((a, b) => a.genericKey.localeCompare(b.genericKey) || a.form.localeCompare(b.form) || a.strength.localeCompare(b.strength));
    const take = Math.min(200, Math.max(10, Number(q.take) || 50));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / take));
    const page = Math.min(totalPages, Math.max(1, Number(q.page) || 1));
    const items = filtered.slice((page - 1) * take, page * take);
    return { items, total, page, take, totalPages };
  }

  async activeDoseRules(): Promise<DoseRule[]> {
    // Writes use loadDoseRules() directly from PostgreSQL.
    return remember(
      "settings:active-dose-rules",
      () => 300,
      async () => (await this.loadDoseRules()).filter((r) => r.isActive),
      { db: this.prisma, domains: ["settings"] },
    );
  }

  async createDoseRule(user: User, b: DoseRuleInput) {
    const rule = readDoseRule({ ...b, isActive: true }, randomUUID);
    assertDoseRule(rule);
    const { generic, form, strength, dose } = rule;
    const rules = await this.loadDoseRules();
    const key = doseRuleKey(generic, form, strength);
    if (rules.some((r) => doseRuleKey(r.generic, r.form, r.strength) === key)) {
      throw new ConflictException(`Dose rule for "${generic}${form ? ` (${form})` : ""}${strength ? ` ${strength}` : ""}" already exists`);
    }
    rules.push(rule);
    await this.saveDoseRules(rules);
    await this.audit(user, "presets.dose_rule.create", rule.id, { ...b, generic, form, strength, dose });
    return rule;
  }

  async updateDoseRule(user: User, id: string, b: DoseRuleInput) {
    const rules = await this.loadDoseRules();
    const idx = rules.findIndex((r) => r.id === id);
    if (idx < 0) throw new NotFoundException("Dose rule not found");
    const next = patchDoseRule(rules[idx], b, new Date().toISOString());
    assertDoseRule(next);
    rules[idx] = next;
    await this.saveDoseRules(rules);
    await this.audit(user, "presets.dose_rule.update", id, b);
    return next;
  }

  async deleteDoseRule(user: User, id: string) {
    const rules = await this.loadDoseRules();
    const next = rules.filter((r) => r.id !== id);
    if (next.length === rules.length) throw new NotFoundException("Dose rule not found");
    await this.saveDoseRules(next);
    await this.audit(user, "presets.dose_rule.delete", id, {});
    return { deleted: true };
  }

  async importDoseRules(user: User, rows: DoseRuleInput[], overwrite = false) {
    if (!Array.isArray(rows) || !rows.length) throw new BadRequestException("Provide at least one dose rule");
    const rules = await this.loadDoseRules();
    const at = new Map(rules.map((r, i) => [doseRuleKey(r.generic, r.form, r.strength), i]));
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    /** Rows not saved, and why, so a dose is never dropped silently. */
    const skipped: { row: number; generic: string; reason: string }[] = [];
    const now = new Date().toISOString();
    rows.forEach((row, i) => {
      const fresh = readDoseRule({ ...row, isActive: true, updatedAt: now }, randomUUID);
      const key = doseRuleKey(fresh.generic, fresh.form, fresh.strength);
      const idx = at.get(key);
      if (idx !== undefined && !overwrite) {
        unchanged++;
        return;
      }
      const next = idx === undefined ? fresh : overwriteDoseRule(rules[idx], row, now);
      const problem = doseRuleProblem(next);
      if (problem) {
        skipped.push({ row: i + 1, generic: fresh.generic, reason: problem });
      } else if (idx === undefined) {
        at.set(key, rules.push(next) - 1);
        created++;
      } else {
        rules[idx] = next;
        updated++;
      }
    });
    await this.saveDoseRules(rules);
    await this.audit(user, "presets.dose_rule.import", null, { created, updated, unchanged, skipped: skipped.length, overwrite });
    return { created, updated, unchanged, skipped, total: rules.length };
  }

  // ---------------------------------------------------------------------------
  // Clinical settings (follow-up days, vitals list, ranking weights)
  // ---------------------------------------------------------------------------

  async getClinicalSettings(fresh = false): Promise<ClinicalSettings> {
    const load = () => this.prisma.orgSetting.findUnique({ where: { key: CLINICAL_SETTINGS_KEY } });
    const row = fresh
      ? await load()
      : await remember("settings:clinical", () => 300, load, { db: this.prisma, domains: ["settings"] });
    const raw = (row?.value && typeof row.value === "object" ? row.value : {}) as Partial<ClinicalSettings>;
    const followUpDays =
      Array.isArray(raw.followUpDays) && raw.followUpDays.length
        ? [...new Set(raw.followUpDays.map((n) => Math.floor(Number(n))).filter((n) => Number.isFinite(n) && n >= 1 && n <= 365))].sort((a, b) => a - b)
        : [...DEFAULT_FOLLOW_UP_DAYS];
    const vitals =
      Array.isArray(raw.vitals) && raw.vitals.length
        ? raw.vitals
            .filter((v): v is VitalDef => !!v && typeof v === "object" && !!String(v.key ?? "").trim() && !!String(v.label ?? "").trim())
            .map((v) => ({
              key: String(v.key).trim().toLowerCase().replace(/[^a-z0-9_]/g, "_"),
              label: String(v.label).trim(),
              unit: String(v.unit ?? "").trim(),
              placeholder: String(v.placeholder ?? "").trim(),
              enabled: v.enabled !== false,
            }))
        : DEFAULT_VITALS.map((v) => ({ ...v }));
    const rw = (raw.rankingWeights && typeof raw.rankingWeights === "object" ? raw.rankingWeights : {}) as Partial<RankingWeights>;
    const rankingWeights: RankingWeights = {
      doctorPersonal: clampScore(rw.doctorPersonal ?? DEFAULT_RANKING_WEIGHTS.doctorPersonal),
      platformScore: clampScore(rw.platformScore ?? DEFAULT_RANKING_WEIGHTS.platformScore),
      pharmaBoost: clampScore(rw.pharmaBoost ?? DEFAULT_RANKING_WEIGHTS.pharmaBoost),
      prefixMatch: clampScore(rw.prefixMatch ?? DEFAULT_RANKING_WEIGHTS.prefixMatch),
    };
    return {
      followUpDays,
      vitals,
      rankingWeights,
      updatedAt: String(raw.updatedAt || ""),
    };
  }

  async updateClinicalSettings(
    user: User,
    b: { followUpDays?: number[]; vitals?: VitalDef[]; rankingWeights?: Partial<RankingWeights> },
  ): Promise<ClinicalSettings> {
    const cur = await this.getClinicalSettings(true);
    const followUpDays =
      b.followUpDays !== undefined
        ? [...new Set(b.followUpDays.map((n) => Math.floor(Number(n))).filter((n) => Number.isFinite(n) && n >= 1 && n <= 365))].sort((a, b) => a - b)
        : cur.followUpDays;
    if (!followUpDays.length) throw new BadRequestException("Provide at least one follow-up day (1–365)");

    const vitals =
      b.vitals !== undefined
        ? b.vitals
            .map((v) => ({
              key: String(v?.key ?? "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "_"),
              label: String(v?.label ?? "").trim(),
              unit: String(v?.unit ?? "").trim(),
              placeholder: String(v?.placeholder ?? "").trim(),
              enabled: v?.enabled !== false,
            }))
            .filter((v) => !!v.key && !!v.label)
        : cur.vitals;
    if (!vitals.length) throw new BadRequestException("Provide at least one vital");
    if (b.vitals !== undefined && !vitals.some((v) => v.enabled && DEFAULT_VITALS.some((d) => d.key === v.key))) {
      throw new BadRequestException("Turn on at least one vital");
    }

    const rankingWeights: RankingWeights = {
      doctorPersonal: clampScore(b.rankingWeights?.doctorPersonal ?? cur.rankingWeights.doctorPersonal),
      platformScore: clampScore(b.rankingWeights?.platformScore ?? cur.rankingWeights.platformScore),
      pharmaBoost: clampScore(b.rankingWeights?.pharmaBoost ?? cur.rankingWeights.pharmaBoost),
      prefixMatch: clampScore(b.rankingWeights?.prefixMatch ?? cur.rankingWeights.prefixMatch),
    };

    const next: ClinicalSettings = {
      followUpDays,
      vitals,
      rankingWeights,
      updatedAt: new Date().toISOString(),
    };
    await this.prisma.orgSetting.upsert({
      where: { key: CLINICAL_SETTINGS_KEY },
      update: { value: next as unknown as Prisma.InputJsonValue },
      create: { key: CLINICAL_SETTINGS_KEY, value: next as unknown as Prisma.InputJsonValue },
    });
    await this.audit(user, "presets.settings.update", null, {
      followUpDaysCount: followUpDays.length,
      vitalsCount: vitals.length,
      rankingWeights,
    });
    return next;
  }

  private audit(user: User, action: string, entityId: string | null, meta: unknown) {
    return this.prisma.auditLog.create({
      data: { actorId: user.id, action, entityType: "ClinicalTerm", entityId, meta: JSON.parse(JSON.stringify(meta ?? {})) as Prisma.InputJsonObject },
    });
  }

  // ---------------------------------------------------------------------------
  // Doctor catalogue (IndexedDB pack + delta)
  // ---------------------------------------------------------------------------
  //
  // Each catalogue row has a `rev` (see the catalog_rev_seq migration), handed
  // out in commit order. A pack is every active row plus the highest revision
  // it covers; `changes` then sends only rows above a client's revision, hidden
  // rows included as removals. Pack and delta each read one snapshot
  // (REPEATABLE READ), so the revision they report matches the rows they send.

  /** Highest revision of the terms pack (terms + groups) and of the medicine pack. */
  private async revs(tx: Prisma.TransactionClient = this.prisma): Promise<{ terms: number; medicines: number }> {
    const [r] = await tx.$queryRaw<{ terms: bigint | null; medicines: bigint | null }[]>`
      SELECT GREATEST((SELECT max(rev) FROM clinical_terms), (SELECT max(rev) FROM preset_groups)) AS terms,
             (SELECT max(rev) FROM medicines) AS medicines`;
    return { terms: Number(r?.terms ?? 0), medicines: Number(r?.medicines ?? 0) };
  }

  private snapshot<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 60_000 });
  }

  async manifest() {
    const r = await this.revs();
    // `terms` / `medicines` stay version strings for clients from before delta sync.
    return { terms: `r${r.terms}`, medicines: `r${r.medicines}`, termsRev: r.terms, medicinesRev: r.medicines, deltaLimit: DELTA_LIMIT };
  }

  private static TERM_COLUMNS = ["id", "section", "specialty", "label", "labelBn", "code", "subType", "score", "meta"];
  private static MED_COLUMNS = ["id", "brand", "generic", "strength", "form", "company", "boostScore", "searchRank", "priceBdt"];
  private static termSelect = { id: true, section: true, specialty: true, label: true, labelBn: true, code: true, subType: true, score: true, meta: true, isActive: true, rev: true } as const;
  private static groupSelect = { id: true, section: true, specialty: true, name: true, items: true, score: true, isActive: true, rev: true } as const;
  private static medSelect = { id: true, brand: true, generic: true, strength: true, form: true, company: true, boostScore: true, searchRank: true, priceBdt: true, isActive: true, rev: true } as const;

  private termRow(t: { id: string; section: string; specialty: string; label: string; labelBn: string | null; code: string | null; subType: string | null; score: number; meta: Prisma.JsonValue }) {
    return [t.id, t.section, t.specialty, t.label, t.labelBn, t.code, t.subType, t.score, t.meta];
  }

  private groupRow(g: { id: string; section: string; specialty: string; name: string; items: Prisma.JsonValue; score: number }) {
    return { id: g.id, section: g.section, specialty: g.specialty, name: g.name, items: g.items, score: g.score };
  }

  private medRow(m: { id: string; brand: string; generic: string; strength: string | null; form: string | null; company: string | null; boostScore: number; searchRank: number; priceBdt: number | null }) {
    return [m.id, m.brand, m.generic, m.strength ?? "", m.form ?? "", m.company ?? "", m.boostScore, m.searchRank, m.priceBdt];
  }

  /** Active terms and groups as compact rows (columns listed once). */
  async termsPackFor(): Promise<Packed> {
    const { terms: rev } = await this.revs();
    if (this.termsPack?.version === `r${rev}`) return this.termsPack;
    const body = await this.snapshot(async (tx) => {
      const r = await this.revs(tx);
      const [terms, groups] = await Promise.all([
        tx.clinicalTerm.findMany({ where: { isActive: true }, select: PresetsService.termSelect }),
        tx.presetGroup.findMany({ where: { isActive: true }, select: PresetsService.groupSelect }),
      ]);
      return {
        version: `r${r.terms}`,
        rev: r.terms,
        columns: PresetsService.TERM_COLUMNS,
        terms: terms.map((t) => this.termRow(t)),
        groups: groups.map((g) => this.groupRow(g)),
      };
    });
    const json = JSON.stringify(body);
    this.termsPack = { version: body.version, json, gz: gzipSync(json) };
    return this.termsPack;
  }

  /** Active medicines as compact rows, with the platform ranking (boost, rank). */
  async medicinesPackFor(): Promise<Packed> {
    const { medicines: rev } = await this.revs();
    if (this.medsPack?.version === `r${rev}`) return this.medsPack;
    const body = await this.snapshot(async (tx) => {
      const r = await this.revs(tx);
      const rows = await tx.medicine.findMany({ where: { isActive: true }, select: PresetsService.medSelect });
      return { version: `r${r.medicines}`, rev: r.medicines, columns: PresetsService.MED_COLUMNS, medicines: rows.map((m) => this.medRow(m)) };
    });
    const json = JSON.stringify(body);
    this.medsPack = { version: body.version, json, gz: gzipSync(json) };
    return this.medsPack;
  }

  /**
   * Rows changed after `since`. Hidden rows come back as removals. When more
   * than DELTA_LIMIT rows changed (a big import), the answer is `reset`: the
   * client downloads the full pack instead, which is smaller by then.
   */
  async changes(kind: "terms" | "medicines", since: number) {
    if (!Number.isFinite(since) || since < 0) throw new BadRequestException("since must be a revision number (0 or more)");
    const after = BigInt(Math.floor(since));
    return this.snapshot(async (tx) => {
      const r = await this.revs(tx);
      if (kind === "medicines") {
        const n = await tx.medicine.count({ where: { rev: { gt: after } } });
        if (n > DELTA_LIMIT) return { kind, reset: true as const, rev: r.medicines, changed: n };
        const rows = await tx.medicine.findMany({ where: { rev: { gt: after } }, select: PresetsService.medSelect, orderBy: { rev: "asc" } });
        return {
          kind,
          reset: false as const,
          rev: r.medicines,
          columns: PresetsService.MED_COLUMNS,
          medicines: rows.filter((m) => m.isActive).map((m) => this.medRow(m)),
          removed: rows.filter((m) => !m.isActive).map((m) => m.id),
        };
      }
      const [nt, ng] = await Promise.all([
        tx.clinicalTerm.count({ where: { rev: { gt: after } } }),
        tx.presetGroup.count({ where: { rev: { gt: after } } }),
      ]);
      if (nt + ng > DELTA_LIMIT) return { kind, reset: true as const, rev: r.terms, changed: nt + ng };
      const [terms, groups] = await Promise.all([
        tx.clinicalTerm.findMany({ where: { rev: { gt: after } }, select: PresetsService.termSelect, orderBy: { rev: "asc" } }),
        tx.presetGroup.findMany({ where: { rev: { gt: after } }, select: PresetsService.groupSelect, orderBy: { rev: "asc" } }),
      ]);
      return {
        kind,
        reset: false as const,
        rev: r.terms,
        columns: PresetsService.TERM_COLUMNS,
        terms: terms.filter((t) => t.isActive).map((t) => this.termRow(t)),
        groups: groups.filter((g) => g.isActive).map((g) => this.groupRow(g)),
        removed: { terms: terms.filter((t) => !t.isActive).map((t) => t.id), groups: groups.filter((g) => !g.isActive).map((g) => g.id) },
      };
    });
  }
}
