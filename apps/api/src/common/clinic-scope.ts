import { ForbiddenException } from "@nestjs/common";
import { Prisma, Role, type User } from "@prisma/client";
import type { PrismaService } from "../prisma/prisma.service";

/** Super Admin, or a platform ADMIN with no clinic, may cross clinics. */
export function isPlatformOperator(user: User): boolean {
  return user.role === Role.SUPER_ADMIN || (user.role === Role.ADMIN && !user.clinicId);
}

/** Chambers that belong to a clinic through assigned staff. */
export function clinicChamberWhere(clinicId: string): Prisma.ChamberWhereInput {
  return { users: { some: { user: { clinicId } } } };
}

/**
 * Chamber access: platform operators see all; clinic ADMIN is limited to their
 * clinic; doctors and assistants must be assigned.
 */
export async function assertChamberAccess(
  prisma: PrismaService,
  user: User,
  chamberId: string,
): Promise<void> {
  if (isPlatformOperator(user)) return;
  if (user.role === Role.ADMIN && user.clinicId) {
    const chamber = await prisma.chamber.findFirst({
      where: { id: chamberId, ...clinicChamberWhere(user.clinicId) },
      select: { id: true },
    });
    if (!chamber) throw new ForbiddenException("Chamber is outside your clinic");
    return;
  }
  const link = await prisma.userChamber.findUnique({
    where: { userId_chamberId: { userId: user.id, chamberId } },
  });
  if (!link) throw new ForbiddenException("You are not assigned to this chamber");
}
