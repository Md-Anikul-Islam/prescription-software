import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma, User } from "@prisma/client";
import {
  loadEffectiveOrgControls,
  loadOrgControls,
  pharmaBindsForDoctor,
  type PharmaBind,
} from "../org/org.module";
import { placedScore, scoreNow } from "../doctor-items/item-score";
import { PrismaService } from "../prisma/prisma.service";
import { cacheKey, remember } from "../common/shared-cache";
import {
  BulkRankingDto,
  DoctorPrefsDto,
  SearchQueryDto,
  UpdateRankingDto,
} from "./dto/medicine.dto";
import { INSIDE_BRAND, INSIDE_GENERIC, medicineKeys, medicineQuery, medicineTier } from "./medicine-match";
import { isBoundProduct, orderMedicines } from "./medicine-order";

function normalizeDiscipline(raw?: string | null): string {
  const d = (raw || "general").trim().toLowerCase().slice(0, 64);
  return d || "general";
}

function norm(s: string | null | undefined): string {
  return String(s || "")
    .trim()
    .toLowerCase();
}

/** Prisma `rev` is a BigInt; JSON responses must not include it. */
function jsonMedicine<T extends { rev?: bigint }>(row: T): Omit<T, "rev"> {
  const { rev: _rev, ...rest } = row;
  return rest;
}

/** True when `q` is the field, a prefix, or the start of a word. Mid-string hits like "ace" in "Paracetamol" do not count. */
function fieldMatchesQuery(field: string, q: string): boolean {
  const f = norm(field);
  const needle = norm(q);
  if (!f || !needle) return false;
  if (f === needle || f.startsWith(needle) || needle.startsWith(f)) return true;
  if (f.split(/[\s+\-/]+/).some((w) => w.startsWith(needle))) return true;
  // Longer typed fragments ("cetamol") may still sit inside a generic.
  return needle.length >= 4 && f.includes(needle);
}

/** Query relates to bound brand and/or generic. */
function queryRelatesToBind(q: string, bind: PharmaBind): boolean {
  const needle = norm(q);
  if (!needle) return false;
  return fieldMatchesQuery(bind.brand, needle) || fieldMatchesQuery(bind.generic, needle);
}

const startsWord = (field: "brand" | "generic" | "strength" | "form", w: string): Prisma.MedicineWhereInput[] => [
  { [field]: { startsWith: w, mode: "insensitive" } },
  { [field]: { contains: ` ${w}`, mode: "insensitive" } },
];

/** "napa 665", "napa 500mg", "napa syr": every word starts a word of the name, strength or form, and one is in the name. */
function nameAndStrengthWhere(q: string): Prisma.MedicineWhereInput[] {
  // Strengths are stored as "500 mg": "500mg" is searched as its two words.
  const words = q.replace(/(\d)(?=(?:mg|mcg|gm|g|ml|iu|%)\b)/gi, "$1 ").split(/[\s/+,()]+/).filter(Boolean).slice(0, 8);
  const names = words.filter((w) => !/^\d/.test(w));
  if (words.length < 2 || !names.length) return [];
  return [
    {
      AND: [
        { OR: names.flatMap((w) => [...startsWord("brand", w), ...startsWord("generic", w)]) },
        ...words.map((w) => ({ OR: [...startsWord("brand", w), ...startsWord("generic", w), ...startsWord("strength", w), ...startsWord("form", w)] })),
      ],
    },
  ];
}

/** Typeahead WHERE: brand/generic by prefix or word, or name with strength; company by word; DAR only when the query looks like a code. */
function medicineSearchOr(q: string): Prisma.MedicineWhereInput[] {
  const insensitive = "insensitive" as const;
  // One letter: names starting with it. Anything wider is most of the catalogue.
  if (q.length === 1) return [{ brand: { startsWith: q, mode: insensitive } }, { generic: { startsWith: q, mode: insensitive } }];
  const or: Prisma.MedicineWhereInput[] = [
    { brand: { startsWith: q, mode: insensitive } },
    { brand: { contains: ` ${q}`, mode: insensitive } },
    { brand: { contains: `-${q}`, mode: insensitive } },
    { generic: { startsWith: q, mode: insensitive } },
    { generic: { contains: ` ${q}`, mode: insensitive } },
    { generic: { contains: `+ ${q}`, mode: insensitive } },
    { generic: { contains: `+${q}`, mode: insensitive } },
    { company: { startsWith: q, mode: insensitive } },
    { company: { contains: ` ${q}`, mode: insensitive } },
  ];
  or.push(...nameAndStrengthWhere(q));
  if (q.length >= INSIDE_BRAND) or.push({ brand: { contains: q, mode: insensitive } });
  if (q.length >= INSIDE_GENERIC) or.push({ generic: { contains: q, mode: insensitive } });
  if (/\d/.test(q) || q.length >= 6) {
    or.push({ dar: { contains: q, mode: insensitive } }, { externalId: { contains: q, mode: insensitive } });
  }
  return or;
}

/** Hit shares the bound generic (e.g. Cab 5 → Amlodipine while bound to Amlodipine). */
function genericMatchesBind(
  generic: string | null | undefined,
  bind: PharmaBind
): boolean {
  const g = norm(generic);
  const bg = norm(bind.generic);
  if (!g || !bg) return false;
  return g === bg || g.includes(bg) || bg.includes(g);
}

/** The doctor's name key for a medicine used without a catalogue id (web-doctor usageKey). */
const nameKey = (m: { brand: string; strength: string | null; form: string | null }) =>
  `${m.brand}|${m.strength ?? ""}|${m.form ?? ""}`.toLowerCase();

@Injectable()
export class MedicinesService {
  constructor(private readonly prisma: PrismaService) {}

  async search(
    query: SearchQueryDto,
    doctorId?: string | null,
    user?: User | null
  ) {
    const controls = user
      ? await loadEffectiveOrgControls(this.prisma, user)
      : await loadOrgControls(this.prisma);
    if (!controls.medicineSearchEnabled) {
      throw new ServiceUnavailableException(
        "Medicine search is temporarily locked by Super Admin or your clinic plan"
      );
    }

    const limit = Math.min(query.limit ?? 40, 100);
    const q = (query.q || "").trim();
    const blocked = controls.searchBlocklist.some(
      (term) => term && q.toLowerCase().includes(term.toLowerCase())
    );
    if (blocked) {
      return [];
    }

    const where: Record<string, unknown> = { isActive: true };
    if (query.system) where.system = query.system;
    if (q) {
      where.OR = medicineSearchOr(q);
    }

    const binds = doctorId ? pharmaBindsForDoctor(controls, doctorId) : [];

    const take = Math.min(Math.max(limit * 5, 40), 200);
    // Shared catalogue rows only. Access checks, doctor preferences and pharma
    // binds are applied for each caller below.
    const { rows, exactBrand } = await remember(
      cacheKey("medicines:search:v2", { q, system: query.system || null, limit }),
      () => 300,
      async () => {
        const byRank: Prisma.MedicineOrderByWithRelationInput[] = [{ boostScore: "desc" }, { searchRank: "asc" }, { brand: "asc" }];
        const system = query.system ? { system: query.system } : {};
        // Brands starting with the text, and name with strength, are read on their own: weaker matches must not fill the window first.
        const strength = q ? nameAndStrengthWhere(q) : [];
        const [starts, strong, window] = await Promise.all([
          q ? this.prisma.medicine.findMany({ where: { isActive: true, ...system, brand: { startsWith: q, mode: "insensitive" } }, orderBy: byRank, take }) : [],
          strength.length ? this.prisma.medicine.findMany({ where: { isActive: true, ...system, OR: strength }, orderBy: byRank, take }) : [],
          this.prisma.medicine.findMany({ where, orderBy: byRank, take }),
        ]);
        const found = [...new Map([...starts, ...strong, ...window].map((m) => [m.id, m])).values()];
        // Exact brand hits must not fall out of the take window when many prefixes share the letters.
        const exact = q
          ? await this.prisma.medicine.findMany({
              where: {
                isActive: true,
                ...(query.system ? { system: query.system } : {}),
                brand: { equals: q, mode: "insensitive" },
              },
              orderBy: [{ boostScore: "desc" }, { searchRank: "asc" }, { form: "asc" }],
              take: Math.min(limit, 40),
            })
          : [];
        return { rows: found, exactBrand: exact };
      },
      { db: this.prisma, domains: ["medicines"] },
    );

    // Active binds = typed query relates to that product (never activate from incidental row generics).
    const activeBinds = binds.filter(
      (bind) => Boolean(q) && queryRelatesToBind(q, bind)
    );

    // Rival-brand probe: doctor typed another brand that shares the bound generic (e.g. Cab → Amodis/Amlodipine).
    if (binds.length && q.length > 1 && activeBinds.length < binds.length) {
      for (const bind of binds) {
        if (activeBinds.includes(bind) || !norm(bind.generic)) continue;
        const sibling = await this.prisma.medicine.findFirst({
          where: {
            isActive: true,
            ...(query.system ? { system: query.system } : {}),
            generic: { contains: bind.generic, mode: "insensitive" },
            brand: q.length >= 4 ? { contains: q, mode: "insensitive" } : { startsWith: q, mode: "insensitive" },
          },
          select: { id: true },
        });
        if (sibling) activeBinds.push(bind);
      }
    }

    const pinActive = activeBinds.length > 0;
    const pinnedRows: (typeof rows) = [];
    if (pinActive) {
      for (const bind of activeBinds) {
        const more = await this.prisma.medicine.findMany({
          where: {
            isActive: true,
            ...(query.system ? { system: query.system } : {}),
            AND: [
              ...(bind.brand
                ? [
                    {
                      brand: {
                        contains: bind.brand,
                        mode: "insensitive" as const,
                      },
                    },
                  ]
                : []),
              ...(bind.generic
                ? [
                    {
                      generic: {
                        contains: bind.generic,
                        mode: "insensitive" as const,
                      },
                    },
                  ]
                : []),
            ],
          },
          orderBy: [
            { boostScore: "desc" },
            { searchRank: "asc" },
            { brand: "asc" },
          ],
          take: Math.min(limit, 40),
        });
        pinnedRows.push(...more);
      }
    }

    const isSponsored = (m: (typeof rows)[number]) => activeBinds.some((bind) => isBoundProduct(m, bind));

    // The doctor's own medicines (about 200, not the whole catalogue) with their
    // scores. Matching ones are read by id, so none is cut off by `take` above.
    const own = doctorId && q ? await this.ownScores(doctorId) : new Map<string, number>();
    const ownRows = own.size
      ? await this.prisma.medicine.findMany({ where: { AND: [where, { id: { in: [...own.keys()] } }] } })
      : [];

    const byId = new Map<string, (typeof rows)[number]>();
    for (const m of [...pinnedRows.filter(isSponsored), ...exactBrand, ...ownRows, ...rows]) byId.set(m.id, m);
    let filtered = [...byId.values()];

    if (controls.searchBlocklist.length) {
      filtered = filtered.filter((m) => {
        const hay = `${m.brand} ${m.generic} ${m.company || ""}`.toLowerCase();
        return !controls.searchBlocklist.some(
          (term) => term && hay.includes(term.toLowerCase())
        );
      });
    }

    const typed = medicineQuery(q);
    // Found by company or code, or brought in by a pharma bind: after every match on the name.
    const tiers = new Map(filtered.map((m) => [m.id, medicineTier(medicineKeys(m), typed)]));
    const matchTier = (id: string) => {
      const t = tiers.get(id) ?? -1;
      return t < 0 ? 9 : t;
    };

    if (q || doctorId || pinActive) {
      const discipline = normalizeDiscipline(query.discipline);
      const prefs = doctorId
        ? await this.prisma.doctorMedicinePref.findUnique({
            where: {
              doctorId_discipline: { doctorId, discipline },
            },
          })
        : null;
      const fav = new Set(prefs?.favorites || []);
      const recent = new Set(prefs?.recent || []);
      filtered = [...filtered].sort((a, b) => {
        if (q) {
          const tierDelta = matchTier(a.id) - matchTier(b.id);
          if (tierDelta !== 0) return tierDelta;
        }
        const prefScore = (id: string) =>
          (fav.has(id) ? 2 : 0) + (recent.has(id) ? 1 : 0);
        const prefDelta = prefScore(b.id) - prefScore(a.id);
        if (prefDelta !== 0) return prefDelta;
        if (b.boostScore !== a.boostScore) return b.boostScore - a.boostScore;
        if (a.searchRank !== b.searchRank) return a.searchRank - b.searchRank;
        return a.brand.localeCompare(b.brand);
      });
      filtered = orderMedicines(filtered, q, {
        sponsored: isSponsored,
        own: (m) => own.get(m.id) ?? own.get(nameKey(m)) ?? 0,
      });
    }

    return filtered
      .slice(0, limit)
      .map((m) => (isSponsored(m) ? { ...jsonMedicine(m), sponsored: true } : jsonMedicine(m)));
  }

  /**
   * This doctor's medicines, by catalogue id (or name key), with today's score.
   * An admin pin / boost for this doctor is included (M-05): pin = +1000,
   * boost = 10 per point — the same nudge as the doctor client's ownScore.
   * The doctor's own order (My items) goes before all of it.
   * Pinned or boosted medicines the doctor has never used are included too.
   */
  private async ownScores(doctorId: string): Promise<Map<string, number>> {
    const items = await this.prisma.doctorItem.findMany({
      where: { doctorId, kind: "med", deletedAt: null, OR: [{ score: { gt: 0 } }, { pinned: true }, { adminAdjust: { not: 0 } }] },
      select: { key: true, data: true, score: true, scoreAt: true, pinned: true, adminAdjust: true },
      orderBy: { lastUsedAt: "desc" },
      take: 1000,
    });
    const now = new Date();
    return new Map(items.map((it) => [it.key, placedScore(it.data) || scoreNow(it, now) + (it.pinned ? 1000 : 0) + 10 * it.adminAdjust]));
  }

  async getPrefs(doctorId: string, disciplineRaw?: string) {
    const discipline = normalizeDiscipline(disciplineRaw);
    const row = await this.prisma.doctorMedicinePref.findUnique({
      where: { doctorId_discipline: { doctorId, discipline } },
    });
    return {
      discipline,
      favorites: row?.favorites || [],
      recent: row?.recent || [],
      lastUsed: (row?.lastUsed as Record<string, unknown>) || {},
    };
  }

  async putPrefs(doctorId: string, dto: DoctorPrefsDto) {
    const discipline = normalizeDiscipline(dto.discipline);
    const favorites = [...new Set((dto.favorites || []).map(String))].slice(0, 40);
    const recent = [...new Set((dto.recent || []).map(String))].slice(0, 24);
    const lastUsed = (
      dto.lastUsed && typeof dto.lastUsed === "object" ? dto.lastUsed : {}
    ) as Prisma.InputJsonValue;

    const row = await this.prisma.doctorMedicinePref.upsert({
      where: { doctorId_discipline: { doctorId, discipline } },
      create: {
        doctorId,
        discipline,
        favorites,
        recent,
        lastUsed,
      },
      update: {
        favorites,
        recent,
        lastUsed,
      },
    });

    return {
      discipline: row.discipline,
      favorites: row.favorites,
      recent: row.recent,
      lastUsed: (row.lastUsed as Record<string, unknown>) || {},
    };
  }

  async listForAdmin(q?: string, take = 25, skip = 0, active?: boolean) {
    const safeTake = Math.min(100, Math.max(1, Number(take) || 25));
    const safeSkip = Math.max(0, Number(skip) || 0);
    const where: Record<string, unknown> = {};
    if (typeof active === "boolean") where.isActive = active;
    if (q) {
      where.OR = medicineSearchOr(q);
    }

    const total = await this.prisma.medicine.count({ where });
    let items;
    if (q) {
      // Rank prefix/exact brand ahead of generic word hits such as "Acetate" for "ace".
      // Pull exact/prefix brands separately so they are not lost outside a 2000-row window.
      const needle = norm(q);
      const insensitive = "insensitive" as const;
      const [exact, prefix, windowRows] = await Promise.all([
        this.prisma.medicine.findMany({
          where: { ...where, brand: { equals: q, mode: insensitive } },
          orderBy: [{ boostScore: "desc" }, { searchRank: "asc" }, { brand: "asc" }],
          take: 50,
        }),
        this.prisma.medicine.findMany({
          where: { ...where, brand: { startsWith: q, mode: insensitive } },
          orderBy: [{ boostScore: "desc" }, { searchRank: "asc" }, { brand: "asc" }],
          take: 200,
        }),
        this.prisma.medicine.findMany({
          where,
          orderBy: [{ boostScore: "desc" }, { searchRank: "asc" }, { brand: "asc" }],
          take: Math.min(2000, Math.max(total, safeSkip + safeTake)),
        }),
      ]);
      const seen = new Set<string>();
      const rows = [...exact, ...prefix, ...windowRows].filter((row) => {
        if (seen.has(row.id)) return false;
        seen.add(row.id);
        return true;
      });
      const tier = (brand: string | null, generic: string | null) => {
        const b = norm(brand);
        const g = norm(generic);
        if (b === needle) return 0;
        if (b.startsWith(needle)) return 1;
        if (b.split(/[\s+\-/]+/).some((w) => w.startsWith(needle))) return 2;
        if (g.startsWith(needle)) return 3;
        return 4;
      };
      rows.sort((a, b) => tier(a.brand, a.generic) - tier(b.brand, b.generic) || a.brand.localeCompare(b.brand));
      items = rows.slice(safeSkip, safeSkip + safeTake);
    } else {
      items = await this.prisma.medicine.findMany({
        where,
        orderBy: [{ boostScore: "desc" }, { searchRank: "asc" }, { brand: "asc" }],
        take: safeTake,
        skip: safeSkip,
      });
    }

    const page = Math.floor(safeSkip / safeTake) + 1;
    return {
      total,
      items: items.map(jsonMedicine),
      page,
      take: safeTake,
      pageCount: Math.max(1, Math.ceil(total / safeTake)),
    };
  }

  async updateRanking(actor: User, id: string, dto: UpdateRankingDto) {
    const existing = await this.prisma.medicine.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Medicine not found");

    const updated = await this.prisma.medicine.update({
      where: { id },
      data: {
        boostScore: dto.boostScore,
        searchRank: dto.searchRank,
        isActive: dto.isActive,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: actor.id,
        action:
          typeof dto.isActive === "boolean"
            ? dto.isActive
              ? "medicine.unlock"
              : "medicine.lock"
            : "medicine.ranking",
        entityType: "Medicine",
        entityId: id,
        meta: dto as object,
      },
    });

    return jsonMedicine(updated);
  }

  async bulkRanking(actor: User, dto: BulkRankingDto) {
    const results = [];
    for (const item of dto.items) {
      const updated = await this.prisma.medicine.update({
        where: { id: item.id },
        data: {
          boostScore: item.boostScore,
          searchRank: item.searchRank,
        },
      });
      results.push(jsonMedicine(updated));
    }

    await this.prisma.auditLog.create({
      data: {
        actorId: actor.id,
        action: "medicine.ranking.bulk",
        entityType: "Medicine",
        entityId: null,
        meta: { count: dto.items.length },
      },
    });

    return results;
  }

  stats() {
    return remember(
      "medicines:stats",
      () => 300,
      () =>
        this.prisma.medicine.groupBy({
          by: ["system"],
          _count: { _all: true },
        }),
      { db: this.prisma, domains: ["medicines"] },
    );
  }

  /** A manufacturer's active brands with their generics, to choose sponsored products from. */
  async companyProducts(company: string): Promise<{ brand: string; generic: string }[]> {
    const name = company.trim();
    if (!name) return [];
    const rows = await this.prisma.medicine.groupBy({
      by: ["brand", "generic"],
      where: { isActive: true, company: { equals: name, mode: "insensitive" }, brand: { not: "" } },
      orderBy: [{ brand: "asc" }, { generic: "asc" }],
      take: 3000,
    });
    return rows.map(({ brand, generic }) => ({ brand, generic }));
  }

  /**
   * Distinct catalog values for Admin comboboxes (brand / generic / company).
   * Optional cross-filters keep the three fields consistent with real DGDA rows.
   */
  facets(
    field: "brand" | "generic" | "company",
    opts: {
      q?: string;
      brand?: string;
      generic?: string;
      company?: string;
      take?: number;
    } = {}
  ): Promise<string[]> {
    return remember(
      cacheKey("medicines:facets", {
        field,
        q: (opts.q || "").trim(),
        brand: (opts.brand || "").trim(),
        generic: (opts.generic || "").trim(),
        company: (opts.company || "").trim(),
        take: Math.min(Math.max(opts.take ?? 30, 1), 60),
      }),
      () => 300,
      () => this.loadFacets(field, opts),
      { db: this.prisma, domains: ["medicines"] },
    );
  }

  private async loadFacets(
    field: "brand" | "generic" | "company",
    opts: {
      q?: string;
      brand?: string;
      generic?: string;
      company?: string;
      take?: number;
    } = {}
  ): Promise<string[]> {
    const take = Math.min(Math.max(opts.take ?? 30, 1), 60);
    const q = (opts.q || "").trim();
    const brand = (opts.brand || "").trim();
    const generic = (opts.generic || "").trim();
    const company = (opts.company || "").trim();
    const selfFilter = q
      ? { contains: q, mode: "insensitive" as const }
      : { not: "" };

    const where: Prisma.MedicineWhereInput = { isActive: true };
    if (field !== "brand" && brand) {
      where.brand = { equals: brand, mode: "insensitive" };
    }
    if (field !== "generic" && generic) {
      where.generic = { equals: generic, mode: "insensitive" };
    }
    if (field !== "company" && company) {
      where.company = { equals: company, mode: "insensitive" };
    }

    const scored: Array<{ value: string; count: number }> = [];
    if (field === "brand") {
      const rows = await this.prisma.medicine.groupBy({
        by: ["brand"],
        where: { ...where, brand: selfFilter },
        _count: { _all: true },
        orderBy: { brand: "asc" },
        take: Math.min(take * 3, 180),
      });
      for (const r of rows) {
        const value = String(r.brand || "").trim();
        if (value) scored.push({ value, count: r._count._all });
      }
    } else if (field === "generic") {
      const rows = await this.prisma.medicine.groupBy({
        by: ["generic"],
        where: { ...where, generic: selfFilter },
        _count: { _all: true },
        orderBy: { generic: "asc" },
        take: Math.min(take * 3, 180),
      });
      for (const r of rows) {
        const value = String(r.generic || "").trim();
        if (value) scored.push({ value, count: r._count._all });
      }
    } else {
      const rows = await this.prisma.medicine.groupBy({
        by: ["company"],
        where: { ...where, company: selfFilter },
        _count: { _all: true },
        orderBy: { company: "asc" },
        take: Math.min(take * 3, 180),
      });
      for (const r of rows) {
        const value = String(r.company || "").trim();
        if (value) scored.push({ value, count: r._count._all });
      }
    }

    return scored
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
      .slice(0, take)
      .map((r) => r.value);
  }
}
