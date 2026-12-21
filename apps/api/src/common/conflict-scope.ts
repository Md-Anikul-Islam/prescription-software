import { Prisma, Role, type User } from "@prisma/client";
import type { PrismaService } from "../prisma/prisma.service";

/** Clinic ADMIN / doctor conflict cases are limited to audits from that tenant. */
export async function conflictScopeFor(
  prisma: PrismaService,
  user: User,
): Promise<Prisma.SyncConflictCaseWhereInput> {
  if (user.role === Role.SUPER_ADMIN || (user.role === Role.ADMIN && !user.clinicId)) return {};
  const actorIds =
    user.role === Role.DOCTOR
      ? [user.id]
      : (
          await prisma.user.findMany({
            where: { clinicId: user.clinicId ?? "__none__" },
            select: { id: true },
          })
        ).map((u) => u.id);
  const audits = actorIds.length
    ? await prisma.auditLog.findMany({
        where: { actorId: { in: actorIds } },
        select: { id: true },
      })
    : [];
  return { sourceAuditId: { in: audits.map((a) => a.id) } };
}
