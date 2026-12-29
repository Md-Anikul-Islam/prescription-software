/**
 * Admin view of one doctor's suggestion ranking (M-05).
 *
 * A doctor's own terms and medicines (DoctorItem kind "term" / "med") rank
 * by use count with a half-life. An admin can, per doctor and per item:
 *   pin    always first in that section
 *   boost  +STEP on top of the decayed use count
 *   lower  -STEP (an item that ends at 0 or below drops out of the doctor's
 *          own list and falls back to the platform order)
 *   reset  back to the doctor's own use only
 * `adminAdjust` and `pinned` are admin-owned: doctor sync never writes them.
 * Every update bumps the row's `rev`, so the doctor's next items pull
 * (every 5 minutes, on sign-in, or when back online) picks the change up.
 */

import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Prisma, Role, type User } from "@prisma/client";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from "class-validator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { PrismaService } from "../prisma/prisma.service";
import { cleanData, cleanKey, MAX_ITEMS_PER_DOCTOR } from "./item-input";
import { scoreNow } from "./item-score";

/** Same as the doctor client (doctorData/itemRules.ts). */
export const HALF_LIFE_DAYS = 60;
export const ADJUST_STEP = 5;
export const ADJUST_MIN = -100;
export const ADJUST_MAX = 100;

/** Editor term lists an admin can rank: section key → label. `hx.*` are the History sub-types. */
export const SCORE_SECTIONS: { key: string; label: string; kind: "term" | "med" }[] = [
  { key: "cc", label: "Chief complaints", kind: "term" },
  { key: "hx.medical", label: "History · Medical", kind: "term" },
  { key: "hx.investigation", label: "History · Investigation", kind: "term" },
  { key: "hx.drug", label: "History · Drug", kind: "term" },
  { key: "hx.surgical", label: "History · Surgical", kind: "term" },
  { key: "hx.family", label: "History · Family", kind: "term" },
  { key: "hx.personal", label: "History · Personal", kind: "term" },
  { key: "hx.other", label: "History · Other", kind: "term" },
  { key: "oe", label: "On examination", kind: "term" },
  { key: "inv", label: "Investigations", kind: "term" },
  { key: "dx", label: "Diagnosis", kind: "term" },
  { key: "med", label: "Medicines", kind: "med" },
  { key: "plan", label: "Treatment plan", kind: "term" },
  { key: "plan.physio", label: "Physiotherapy", kind: "term" },
  { key: "diet", label: "Diet chart", kind: "term" },
  { key: "adv", label: "Advice", kind: "term" },
  { key: "fu", label: "Follow-up", kind: "term" },
];

/** Catalogue (ClinicalTerm.section) behind each editor list, for "add an item". */
const CATALOG_SECTION: Record<string, string> = { cc: "cc", oe: "oe", inv: "inv", dx: "dx", plan: "plan", "plan.physio": "physio", diet: "diet", adv: "adv", fu: "fu" };

export const termLabelKey = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/** Use count halved every HALF_LIFE_DAYS since last use (fallback for rows stored before scores were kept). */
export function decayedUse(useCount: number, lastUsedAt: Date | null, now = Date.now()): number {
  if (!useCount) return 0;
  const ageDays = lastUsedAt ? Math.max(0, (now - lastUsedAt.getTime()) / 86_400_000) : HALF_LIFE_DAYS * 4;
  return useCount * 0.5 ** (ageDays / HALF_LIFE_DAYS);
}

/** The doctor's own score today: the stored score faded to now (item-score.ts), else decayed use. */
export function ownDecay(it: { useCount: number; lastUsedAt: Date | null; score?: number; scoreAt?: Date | null }, now = Date.now()): number {
  return it.scoreAt ? scoreNow({ score: it.score ?? 0, scoreAt: it.scoreAt }, new Date(now)) : decayedUse(it.useCount, it.lastUsedAt, now);
}

/** What the doctor's suggestions sort by: own score plus the admin nudge. */
export function effectiveScore(it: { useCount: number; lastUsedAt: Date | null; score?: number; scoreAt?: Date | null; adminAdjust: number }, now = Date.now()): number {
  return ownDecay(it, now) + it.adminAdjust;
}

export type ScoreAction = "pin" | "unpin" | "boost" | "lower" | "reset";

/** New admin fields after an action (pure). */
export function applyAction(cur: { adminAdjust: number; pinned: boolean }, action: ScoreAction, step = ADJUST_STEP): { adminAdjust: number; pinned: boolean } {
  const clamp = (n: number) => Math.min(ADJUST_MAX, Math.max(ADJUST_MIN, n));
  switch (action) {
    case "pin":
      return { ...cur, pinned: true };
    case "unpin":
      return { ...cur, pinned: false };
    case "boost":
      return { ...cur, adminAdjust: clamp(cur.adminAdjust + step) };
    case "lower":
      return { ...cur, adminAdjust: clamp(cur.adminAdjust - step) };
    case "reset":
      return { adminAdjust: 0, pinned: false };
  }
}

class ScoreItemDto {
  @IsOptional() @IsString() @MaxLength(500) label?: string;
  @IsOptional() @IsString() @MaxLength(500) labelBn?: string;
  @IsOptional() @IsString() @MaxLength(80) id?: string;
  @IsOptional() @IsString() @MaxLength(200) brand?: string;
  @IsOptional() @IsString() @MaxLength(300) generic?: string;
  @IsOptional() @IsString() @MaxLength(120) strength?: string;
  @IsOptional() @IsString() @MaxLength(40) form?: string;
}

class AdjustDto {
  @IsString() @MaxLength(40) section!: string;
  /** Existing item key; or leave it out and send `item` to add one the doctor has not used yet. */
  @IsOptional() @IsString() @MaxLength(300) key?: string;
  @IsOptional() @ValidateNested() @Type(() => ScoreItemDto) item?: ScoreItemDto;
  @IsIn(["pin", "unpin", "boost", "lower", "reset"]) action!: ScoreAction;
  @IsOptional() @IsInt() @Min(1) @Max(50) step?: number;
}

type Row = Prisma.DoctorItemGetPayload<object>;

@Injectable()
export class DoctorScoresService {
  constructor(private readonly prisma: PrismaService) {}

  private async doctorFor(actor: User, doctorId: string) {
    const doc = await this.prisma.user.findUnique({ where: { id: doctorId }, select: { id: true, fullName: true, role: true, specialty: true, clinicId: true } });
    if (!doc || doc.role !== Role.DOCTOR) throw new NotFoundException("Doctor not found");
    if (actor.role === Role.ADMIN && actor.clinicId && doc.clinicId !== actor.clinicId) throw new ForbiddenException("That doctor is not in your clinic");
    return doc;
  }

  private section(key: string) {
    const s = SCORE_SECTIONS.find((x) => x.key === key);
    if (!s) throw new BadRequestException(`Unknown section "${key}"`);
    return s;
  }

  private view(r: Row, now: number) {
    const d = (r.data ?? {}) as Record<string, unknown>;
    const label =
      r.kind === "med"
        ? [d.brand, d.strength, d.form].filter(Boolean).join(" ")
        : String(d.label ?? r.key.slice(r.key.indexOf("|") + 1));
    return {
      key: r.key,
      kind: r.kind,
      label,
      labelBn: r.kind === "term" ? (d.labelBn as string | undefined) ?? null : null,
      generic: r.kind === "med" ? (d.generic as string | undefined) ?? null : null,
      useCount: r.useCount,
      lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
      decayed: Math.round(ownDecay(r, now) * 100) / 100,
      adminAdjust: r.adminAdjust,
      pinned: r.pinned,
      score: Math.round(effectiveScore(r, now) * 100) / 100,
    };
  }

  /** Sections with how many items the doctor has and how many the admin touched. */
  async overview(actor: User, doctorId: string) {
    const doctor = await this.doctorFor(actor, doctorId);
    const rows = await this.prisma.doctorItem.findMany({
      where: { doctorId, deletedAt: null, kind: { in: ["term", "med"] } },
      select: { kind: true, key: true, adminAdjust: true, pinned: true },
    });
    const sections = SCORE_SECTIONS.map((s) => {
      const mine = rows.filter((r) => (s.kind === "med" ? r.kind === "med" : r.kind === "term" && r.key.startsWith(`${s.key}|`)));
      return { ...s, items: mine.length, pinned: mine.filter((r) => r.pinned).length, adjusted: mine.filter((r) => r.adminAdjust !== 0).length };
    });
    return { doctor: { id: doctor.id, fullName: doctor.fullName, specialty: doctor.specialty }, sections, step: ADJUST_STEP };
  }

  /** The doctor's items in one section, in the order the doctor sees them. */
  async list(actor: User, doctorId: string, sectionKey: string, q = "", take = 50) {
    await this.doctorFor(actor, doctorId);
    const s = this.section(sectionKey);
    const rows = await this.prisma.doctorItem.findMany({
      where: { doctorId, deletedAt: null, kind: s.kind, ...(s.kind === "term" ? { key: { startsWith: `${s.key}|` } } : {}) },
    });
    const now = Date.now();
    const needle = q.trim().toLowerCase();
    const items = rows
      .map((r) => this.view(r, now))
      .filter((v) => !needle || `${v.label} ${v.labelBn ?? ""} ${v.generic ?? ""}`.toLowerCase().includes(needle))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.score - a.score || (b.lastUsedAt ?? "").localeCompare(a.lastUsedAt ?? ""));
    const limit = Math.min(200, Math.max(1, take || 50));
    return {
      section: s,
      total: items.length,
      items: items.slice(0, limit).map((v, i) => ({ ...v, position: i + 1, hidden: !v.pinned && v.adminAdjust < 0 && v.score <= 0 })),
    };
  }

  /** Pin / boost / lower / reset one item; creates it (unused, admin-made) when the doctor has not used it yet. */
  async adjust(actor: User, doctorId: string, dto: AdjustDto) {
    await this.doctorFor(actor, doctorId);
    const s = this.section(dto.section);
    let key = dto.key?.trim() ?? "";
    let data: Record<string, unknown> | null = null;
    if (!key) {
      if (!dto.item) throw new BadRequestException("Send the item key, or the item to add");
      if (s.kind === "med") {
        if (!dto.item.id) throw new BadRequestException("Pick a medicine from the catalogue");
        const m = await this.prisma.medicine.findUnique({ where: { id: dto.item.id } });
        if (!m) throw new NotFoundException("Medicine not found");
        key = m.id;
        data = cleanData("med", { id: m.id, brand: m.brand, generic: m.generic, strength: m.strength, form: m.form });
      } else {
        const label = String(dto.item.label ?? "").trim();
        if (!label) throw new BadRequestException("A term needs a label");
        key = `${s.key}|${termLabelKey(label)}`;
        data = cleanData("term", { label, labelBn: dto.item.labelBn });
      }
    }
    if (s.kind === "term" && !key.startsWith(`${s.key}|`)) throw new BadRequestException("That item is not in this section");
    try {
      cleanKey(s.kind, key);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }

    const where = { doctorId_kind_key: { doctorId, kind: s.kind, key } };
    const prev = await this.prisma.doctorItem.findUnique({ where });
    const next = applyAction({ adminAdjust: prev?.adminAdjust ?? 0, pinned: prev?.pinned ?? false }, dto.action, dto.step);
    let row: Row;
    if (!prev) {
      if (!data) throw new NotFoundException("This doctor has no such item; send the item to add it");
      if (dto.action === "reset" || dto.action === "unpin" || dto.action === "lower") throw new BadRequestException("Pin or boost an item to add it to this doctor's list");
      const n = await this.prisma.doctorItem.count({ where: { doctorId } });
      if (n >= MAX_ITEMS_PER_DOCTOR) throw new BadRequestException(`At most ${MAX_ITEMS_PER_DOCTOR} saved items per doctor`);
      // Epoch edit time: any edit the doctor makes to this item wins over the admin's copy of its text.
      row = await this.prisma.doctorItem.create({
        data: { doctorId, kind: s.kind, key, data: data as Prisma.InputJsonObject, useCount: 0, clientUpdatedAt: new Date(0), ...next },
      });
    } else {
      // Pinning or boosting brings back an item the doctor removed; reset / lower leave it as it is.
      const revive = dto.action === "pin" || dto.action === "boost";
      row = await this.prisma.doctorItem.update({ where: { id: prev.id }, data: { ...next, ...(revive ? { deletedAt: null } : {}) } });
    }
    await this.prisma.auditLog.create({
      data: {
        actorId: actor.id,
        action: `doctorScores.${dto.action}`,
        entityType: "DoctorItem",
        entityId: row.id,
        meta: { doctorId, section: s.key, key, adminAdjust: next.adminAdjust, pinned: next.pinned } as Prisma.InputJsonObject,
      },
    });
    return this.view(row, Date.now());
  }

  /** Clears every admin pin and boost for this doctor (optionally one section). */
  async resetAll(actor: User, doctorId: string, sectionKey?: string) {
    await this.doctorFor(actor, doctorId);
    const s = sectionKey ? this.section(sectionKey) : null;
    const res = await this.prisma.doctorItem.updateMany({
      where: {
        doctorId,
        OR: [{ pinned: true }, { adminAdjust: { not: 0 } }],
        ...(s ? { kind: s.kind, ...(s.kind === "term" ? { key: { startsWith: `${s.key}|` } } : {}) } : {}),
      },
      data: { pinned: false, adminAdjust: 0 },
    });
    await this.prisma.auditLog.create({
      data: { actorId: actor.id, action: "doctorScores.resetAll", entityType: "DoctorItem", meta: { doctorId, section: s?.key ?? "all", count: res.count } },
    });
    return { count: res.count };
  }

  /** Catalogue section to search when adding a term to this editor list (History lists have none). */
  static catalogSection(sectionKey: string): string | null {
    return CATALOG_SECTION[sectionKey] ?? (sectionKey.startsWith("hx.") ? "hx" : null);
  }
}

@Controller("admin/doctor-scores")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.ADMIN)
export class DoctorScoresController {
  constructor(private readonly scores: DoctorScoresService) {}

  @Get("sections")
  sections() {
    return SCORE_SECTIONS.map((s) => ({ ...s, catalogSection: DoctorScoresService.catalogSection(s.key) }));
  }

  @Get(":doctorId")
  overview(@Req() req: { user: User }, @Param("doctorId") doctorId: string) {
    return this.scores.overview(req.user, doctorId);
  }

  @Get(":doctorId/items")
  list(@Req() req: { user: User }, @Param("doctorId") doctorId: string, @Query("section") section: string, @Query("q") q?: string, @Query("take") take?: string) {
    return this.scores.list(req.user, doctorId, section, q ?? "", Number(take) || 50);
  }

  @Post(":doctorId/adjust")
  adjust(@Req() req: { user: User }, @Param("doctorId") doctorId: string, @Body() dto: AdjustDto) {
    return this.scores.adjust(req.user, doctorId, dto);
  }

  @Post(":doctorId/reset")
  reset(@Req() req: { user: User }, @Param("doctorId") doctorId: string, @Query("section") section?: string) {
    return this.scores.resetAll(req.user, doctorId, section || undefined);
  }
}
