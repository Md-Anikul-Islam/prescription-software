import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, type User } from "@prisma/client";
import { gzipSync } from "node:zlib";
import { PrismaService } from "../prisma/prisma.service";
import {
  clampScore,
  isSection,
  labelKey,
  mergeResults,
  normSpecialty,
  parseFile,
  SECTION_LABELS,
  SECTIONS,
  targetFromPath,
  type FileTarget,
  type ParsedGroup,
  type ParsedTerm,
  type ParseResult,
} from "./preset-parse";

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

/** A gzipped JSON body, built once per catalogue version. */
type Packed = { version: string; gz: Buffer; json: string };

const CHUNK = 1000;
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
    return mergeResults(files.map((f) => parseFile(f.data, this.targetFor(f), f.path ?? `${f.specialty || "all"}/${f.section}`)));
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

  async summary() {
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
    return { items, total, page, take, pageCount: Math.max(1, Math.ceil(total / take)) };
  }

  async createTerm(user: User, b: { section: string; specialty?: string; label: string; labelBn?: string; code?: string; subType?: string; score?: number }) {
    if (!isSection(b.section)) throw new BadRequestException(`Unknown section "${b.section}"`);
    const label = b.label.trim().replace(/\s+/g, " ");
    if (!label) throw new BadRequestException("Label is required");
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
        },
      });
      this.termsPack = null;
      await this.audit(user, "presets.term.create", row.id, { label, section: b.section });
      return row;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new ConflictException("This term already exists for that section and specialty");
      throw e;
    }
  }

  async updateTerm(user: User, id: string, b: { label?: string; labelBn?: string | null; code?: string | null; score?: number; isActive?: boolean }) {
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
    if (b.score != null) data.score = clampScore(b.score);
    if (b.isActive != null) data.isActive = b.isActive;
    try {
      const row = await this.prisma.clinicalTerm.update({ where: { id }, data });
      this.termsPack = null;
      await this.audit(user, "presets.term.update", id, { before: { label: prev.label, score: prev.score, isActive: prev.isActive }, after: b });
      return row;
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

  listGroups(q: { section?: string; specialty?: string }) {
    return this.prisma.presetGroup.findMany({
      where: { ...(q.section ? { section: q.section } : {}), ...(q.specialty ? { specialty: normSpecialty(q.specialty) } : {}) },
      orderBy: [{ score: "desc" }, { nameKey: "asc" }],
      take: 500,
    });
  }

  async updateGroup(user: User, id: string, b: { score?: number; isActive?: boolean; name?: string }) {
    const data: Prisma.PresetGroupUpdateInput = {};
    if (b.score != null) data.score = clampScore(b.score);
    if (b.isActive != null) data.isActive = b.isActive;
    if (b.name?.trim()) {
      data.name = b.name.trim();
      data.nameKey = labelKey(b.name);
    }
    const row = await this.prisma.presetGroup.update({ where: { id }, data }).catch(() => {
      throw new NotFoundException("Group not found");
    });
    this.termsPack = null;
    await this.audit(user, "presets.group.update", id, b);
    return row;
  }

  private audit(user: User, action: string, entityId: string | null, meta: unknown) {
    return this.prisma.auditLog.create({
      data: { actorId: user.id, action, entityType: "ClinicalTerm", entityId, meta: JSON.parse(JSON.stringify(meta ?? {})) as Prisma.InputJsonObject },
    });
  }

  // ---------------------------------------------------------------------------
  // Doctor catalogue (IndexedDB pack)
  // ---------------------------------------------------------------------------

  private async termsVersion(): Promise<string> {
    const [t, g] = await Promise.all([
      this.prisma.clinicalTerm.aggregate({ _max: { updatedAt: true }, _count: { _all: true } }),
      this.prisma.presetGroup.aggregate({ _max: { updatedAt: true }, _count: { _all: true } }),
    ]);
    return `t${t._max.updatedAt?.getTime() ?? 0}.${t._count._all}-g${g._max.updatedAt?.getTime() ?? 0}.${g._count._all}`;
  }

  private async medicinesVersion(): Promise<string> {
    const m = await this.prisma.medicine.aggregate({ _max: { updatedAt: true }, _count: { _all: true } });
    return `m${m._max.updatedAt?.getTime() ?? 0}.${m._count._all}`;
  }

  async manifest() {
    const [terms, medicines] = await Promise.all([this.termsVersion(), this.medicinesVersion()]);
    return { terms, medicines };
  }

  /** Active terms and groups as compact rows (columns listed once). */
  async termsPackFor(): Promise<Packed> {
    const version = await this.termsVersion();
    if (this.termsPack?.version === version) return this.termsPack;
    const [terms, groups] = await Promise.all([
      this.prisma.clinicalTerm.findMany({
        where: { isActive: true },
        select: { id: true, section: true, specialty: true, label: true, labelBn: true, code: true, subType: true, score: true, meta: true },
      }),
      this.prisma.presetGroup.findMany({
        where: { isActive: true },
        select: { id: true, section: true, specialty: true, name: true, items: true, score: true },
      }),
    ]);
    const body = {
      version,
      columns: ["id", "section", "specialty", "label", "labelBn", "code", "subType", "score", "meta"],
      terms: terms.map((t) => [t.id, t.section, t.specialty, t.label, t.labelBn, t.code, t.subType, t.score, t.meta]),
      groups: groups.map((g) => ({ id: g.id, section: g.section, specialty: g.specialty, name: g.name, items: g.items, score: g.score })),
    };
    const json = JSON.stringify(body);
    this.termsPack = { version, json, gz: gzipSync(json) };
    return this.termsPack;
  }

  /** Active medicines as compact rows, with the platform ranking (boost, rank). */
  async medicinesPackFor(): Promise<Packed> {
    const version = await this.medicinesVersion();
    if (this.medsPack?.version === version) return this.medsPack;
    const rows = await this.prisma.medicine.findMany({
      where: { isActive: true },
      select: { id: true, brand: true, generic: true, strength: true, form: true, company: true, boostScore: true, searchRank: true, priceBdt: true },
    });
    const body = {
      version,
      columns: ["id", "brand", "generic", "strength", "form", "company", "boostScore", "searchRank", "priceBdt"],
      medicines: rows.map((m) => [m.id, m.brand, m.generic, m.strength ?? "", m.form ?? "", m.company ?? "", m.boostScore, m.searchRank, m.priceBdt]),
    };
    const json = JSON.stringify(body);
    this.medsPack = { version, json, gz: gzipSync(json) };
    return this.medsPack;
  }
}
