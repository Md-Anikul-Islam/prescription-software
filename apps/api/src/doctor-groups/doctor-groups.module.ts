/**
 * A doctor's own groups and templates (FEATURE_PLAN §3.4, task C-03 groups part).
 *
 * Writes arrive through the sync outbox (`POST /sync/push`, op types below), so
 * a doctor can make and use groups offline; the editor applies them locally
 * first. Reads are a delta pull: `GET /doctors/me/groups?since=<rev>` returns
 * every group (deleted ones as tombstones) changed after that revision.
 *
 *   doctorGroup.upsert  { id, section, name, content, updatedAt }   last edit wins
 *   doctorGroup.delete  { id, updatedAt }                            tombstone
 *   doctorGroup.used    { id, at }                                   use count + 1, once per op
 */

import { BadRequestException, Controller, Get, Injectable, Module, Query, Req, UseGuards } from "@nestjs/common";
import { Prisma, Role, type User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { PrismaService } from "../prisma/prisma.service";
import { cleanGroupUpsert, cleanId, cleanStamp, MAX_GROUPS_PER_DOCTOR } from "./group-input";

export type GroupOpResult = { conflict?: { reason: string; resolution: "stale_ignored" | "idempotent_ack" } };

@Injectable()
export class DoctorGroupsService {
  constructor(private readonly prisma: PrismaService) {}

  async upsert(doctorId: string, payload: Record<string, unknown>): Promise<GroupOpResult> {
    const g = cleanGroupUpsert(payload);
    const prev = await this.prisma.doctorGroup.findUnique({ where: { id: g.id } });
    if (prev && prev.doctorId !== doctorId) throw new Error("This group belongs to another doctor");
    if (prev && prev.clientUpdatedAt > g.clientUpdatedAt) {
      return { conflict: { reason: "A newer edit of this group is already saved", resolution: "stale_ignored" } };
    }
    if (!prev) {
      const n = await this.prisma.doctorGroup.count({ where: { doctorId, deletedAt: null } });
      if (n >= MAX_GROUPS_PER_DOCTOR) throw new Error(`At most ${MAX_GROUPS_PER_DOCTOR} groups and templates per doctor`);
    }
    const data = {
      section: g.section,
      name: g.name,
      content: g.content as Prisma.InputJsonObject,
      clientUpdatedAt: g.clientUpdatedAt,
      deletedAt: null,
    };
    await this.prisma.doctorGroup.upsert({ where: { id: g.id }, create: { id: g.id, doctorId, ...data }, update: data });
    return {};
  }

  async remove(doctorId: string, payload: Record<string, unknown>): Promise<GroupOpResult> {
    const id = cleanId(payload.id);
    const at = cleanStamp(payload.updatedAt);
    const prev = await this.prisma.doctorGroup.findUnique({ where: { id } });
    if (!prev) return { conflict: { reason: "Group was never saved on the server", resolution: "idempotent_ack" } };
    if (prev.doctorId !== doctorId) throw new Error("This group belongs to another doctor");
    if (prev.clientUpdatedAt > at) return { conflict: { reason: "The group was edited after it was deleted", resolution: "stale_ignored" } };
    await this.prisma.doctorGroup.update({ where: { id }, data: { deletedAt: new Date(), clientUpdatedAt: at } });
    return {};
  }

  /** Counts one use. `opId` makes a replayed op count once (the push audit row is written per op id). */
  async used(doctorId: string, opId: string, payload: Record<string, unknown>): Promise<GroupOpResult> {
    const id = cleanId(payload.id);
    const at = cleanStamp(payload.at ?? payload.updatedAt);
    const seen = await this.prisma.auditLog.findFirst({ where: { entityType: "SyncOp", entityId: opId }, select: { id: true } });
    if (seen) return { conflict: { reason: "Use already counted", resolution: "idempotent_ack" } };
    const res = await this.prisma.doctorGroup.updateMany({
      where: { id, doctorId },
      data: { useCount: { increment: 1 } },
    });
    if (res.count) {
      await this.prisma.doctorGroup.updateMany({ where: { id, doctorId, OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: at } }] }, data: { lastUsedAt: at } });
    }
    return {};
  }

  /** Every group changed after `since`, deleted ones included, read from one snapshot. */
  async changes(doctorId: string, since: number) {
    if (!Number.isFinite(since) || since < 0) throw new BadRequestException("since must be a revision number (0 or more)");
    const after = BigInt(Math.floor(since));
    const rows = await this.prisma.$transaction(
      (tx) => tx.doctorGroup.findMany({ where: { doctorId, rev: { gt: after } }, orderBy: { rev: "asc" } }),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      rev: rows.length ? Number(rows[rows.length - 1].rev) : Math.floor(since),
      groups: rows.map((g) => ({
        id: g.id,
        section: g.section,
        name: g.name,
        content: g.content,
        useCount: g.useCount,
        lastUsedAt: g.lastUsedAt?.toISOString() ?? null,
        updatedAt: g.clientUpdatedAt.toISOString(),
        deleted: !!g.deletedAt,
      })),
    };
  }
}

@Controller("doctors/me/groups")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.DOCTOR)
class DoctorGroupsController {
  constructor(private readonly groups: DoctorGroupsService) {}

  @Get()
  changes(@Req() req: { user: User }, @Query("since") since?: string) {
    return this.groups.changes(req.user.id, Number(since ?? 0));
  }
}

@Module({
  controllers: [DoctorGroupsController],
  providers: [DoctorGroupsService],
  exports: [DoctorGroupsService],
})
export class DoctorGroupsModule {}
