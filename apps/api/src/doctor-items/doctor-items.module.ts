/**
 * A doctor's own terms, usual doses, medicine use and editor prefs (C-03, C-04).
 *
 * Same pattern as doctor groups: writes come through the sync outbox, reads
 * are a delta pull (`GET /doctors/me/items?since=<rev>`).
 *
 *   doctorItem.put     { kind, key, data, updatedAt, useCount?, lastUsedAt? }   last edit wins;
 *                      useCount / lastUsedAt only raise the stored values (moving old local counts up)
 *   doctorItem.delete  { kind, key, updatedAt }                                 tombstone
 *   doctorItem.used    { kind, key, data, at }                                  use count and score + 1, once per op
 *                      (sent when a prescription is saved); creates the item when it is new.
 *                      A deleted item starts again from one use, and a use from before the deletion is ignored
 */

import { BadRequestException, Controller, Get, Injectable, Module, Query, Req, UseGuards } from "@nestjs/common";
import { Prisma, Role, type User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { cleanStamp } from "../doctor-groups/group-input";
import { PrismaService } from "../prisma/prisma.service";
import { DoctorScoresController, DoctorScoresService } from "./doctor-scores";
import { addUse, higherScore } from "./item-score";
import { cleanCount, cleanData, cleanKey, cleanKind, MAX_ITEMS_PER_DOCTOR } from "./item-input";

export type ItemOpResult = { conflict?: { reason: string } };

const maxDate = (a: Date | null | undefined, b: Date | null | undefined) => (!a ? b ?? null : !b ? a : a > b ? a : b);

@Injectable()
export class DoctorItemsService {
  constructor(private readonly prisma: PrismaService) {}

  private where(doctorId: string, kind: string, key: string) {
    return { doctorId_kind_key: { doctorId, kind, key } };
  }

  private async roomFor(doctorId: string) {
    const n = await this.prisma.doctorItem.count({ where: { doctorId } });
    if (n >= MAX_ITEMS_PER_DOCTOR) throw new Error(`At most ${MAX_ITEMS_PER_DOCTOR} saved items per doctor`);
  }

  async put(doctorId: string, p: Record<string, unknown>): Promise<ItemOpResult> {
    const kind = cleanKind(p.kind);
    const key = cleanKey(kind, p.key);
    const data = cleanData(kind, p.data) as Prisma.InputJsonObject;
    const at = cleanStamp(p.updatedAt);
    const count = cleanCount(p.useCount);
    const lastUsed = p.lastUsedAt ? cleanStamp(p.lastUsedAt) : null;
    const prev = await this.prisma.doctorItem.findUnique({ where: this.where(doctorId, kind, key) });
    if (!prev) {
      await this.roomFor(doctorId);
      await this.prisma.doctorItem.create({ data: { doctorId, kind, key, data, clientUpdatedAt: at, useCount: count ?? 0, lastUsedAt: lastUsed, ...(count ? { score: count, scoreAt: lastUsed ?? at } : {}) } });
      return {};
    }
    const raise = {
      useCount: Math.max(prev.useCount, count ?? 0),
      lastUsedAt: maxDate(prev.lastUsedAt, lastUsed),
      ...(count && count > prev.useCount ? higherScore({ score: prev.score, scoreAt: prev.scoreAt }, { score: count, scoreAt: lastUsed ?? at }) : {}),
    };
    if (prev.clientUpdatedAt > at) {
      // An older edit: keep the stored data, but still take a higher count.
      if (raise.useCount !== prev.useCount || raise.lastUsedAt !== prev.lastUsedAt) await this.prisma.doctorItem.update({ where: { id: prev.id }, data: raise });
      return { conflict: { reason: "A newer edit of this item is already saved" } };
    }
    await this.prisma.doctorItem.update({ where: { id: prev.id }, data: { data, clientUpdatedAt: at, deletedAt: null, ...raise } });
    return {};
  }

  async remove(doctorId: string, p: Record<string, unknown>): Promise<ItemOpResult> {
    const kind = cleanKind(p.kind);
    const key = cleanKey(kind, p.key);
    const at = cleanStamp(p.updatedAt);
    const prev = await this.prisma.doctorItem.findUnique({ where: this.where(doctorId, kind, key) });
    if (!prev) return { conflict: { reason: "Item was never saved on the server" } };
    if (prev.clientUpdatedAt > at) return { conflict: { reason: "The item was edited after it was deleted" } };
    await this.prisma.doctorItem.update({ where: { id: prev.id }, data: { deletedAt: new Date(), clientUpdatedAt: at } });
    return {};
  }

  /** One more use; `opId` makes a replayed op count once (the push audit row is written per op id). */
  async used(doctorId: string, opId: string, p: Record<string, unknown>): Promise<ItemOpResult> {
    const kind = cleanKind(p.kind);
    const key = cleanKey(kind, p.key);
    const at = cleanStamp(p.at ?? p.updatedAt);
    const seen = await this.prisma.auditLog.findFirst({ where: { entityType: "SyncOp", entityId: opId }, select: { id: true } });
    if (seen) return { conflict: { reason: "Use already counted" } };
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const prev = await this.prisma.doctorItem.findUnique({ where: this.where(doctorId, kind, key) });
      if (!prev) {
        await this.roomFor(doctorId);
        const data = cleanData(kind, p.data) as Prisma.InputJsonObject;
        await this.prisma.doctorItem.create({ data: { doctorId, kind, key, data, clientUpdatedAt: at, useCount: 1, lastUsedAt: at, score: 1, scoreAt: at } });
        return {};
      }
      if (prev.deletedAt) {
        // A use saved offline before the doctor removed the item does not bring it back.
        if (at <= prev.clientUpdatedAt) return {};
        // Used again after that: it is new, and does not return to its old place.
        const data = cleanData(kind, p.data) as Prisma.InputJsonObject;
        const back = await this.prisma.doctorItem.updateMany({
          where: { id: prev.id, deletedAt: prev.deletedAt },
          data: { data, useCount: 1, lastUsedAt: at, score: 1, scoreAt: at, deletedAt: null },
        });
        if (back.count) return {};
        continue;
      }
      const done = await this.prisma.doctorItem.updateMany({
        // Counted again from the start if another computer counted a use, or removed the item, in between.
        where: { id: prev.id, useCount: prev.useCount, deletedAt: null },
        data: { useCount: { increment: 1 }, lastUsedAt: maxDate(prev.lastUsedAt, at), ...addUse({ score: prev.score, scoreAt: prev.scoreAt }, at) },
      });
      if (done.count) return {};
    }
    throw new Error("This item is being updated on another computer; it will be sent again");
  }

  /** Items changed after `since`, deleted ones included, read from one snapshot. */
  async changes(doctorId: string, since: number, limit = 5000) {
    if (!Number.isFinite(since) || since < 0) throw new BadRequestException("since must be a revision number (0 or more)");
    const rows = await this.prisma.$transaction(
      (tx) => tx.doctorItem.findMany({ where: { doctorId, rev: { gt: BigInt(Math.floor(since)) } }, orderBy: { rev: "asc" }, take: limit }),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      rev: rows.length ? Number(rows[rows.length - 1].rev) : Math.floor(since),
      // Paged by rev: ask again from `rev` while hasMore.
      hasMore: rows.length === limit,
      items: rows.map((r) => ({
        kind: r.kind,
        key: r.key,
        data: r.data,
        useCount: r.useCount,
        lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
        score: r.score,
        scoreAt: r.scoreAt?.toISOString() ?? null,
        adminAdjust: r.adminAdjust,
        pinned: r.pinned,
        updatedAt: r.clientUpdatedAt.toISOString(),
        deleted: !!r.deletedAt,
      })),
    };
  }
}

@Controller("doctors/me/items")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.DOCTOR)
class DoctorItemsController {
  constructor(private readonly items: DoctorItemsService) {}

  @Get()
  changes(@Req() req: { user: User }, @Query("since") since?: string) {
    return this.items.changes(req.user.id, Number(since ?? 0));
  }
}

@Module({
  controllers: [DoctorItemsController, DoctorScoresController],
  providers: [DoctorItemsService, DoctorScoresService],
  exports: [DoctorItemsService, DoctorScoresService],
})
export class DoctorItemsModule {}
