import { Controller, Get, Query, Req, UseGuards, Module } from "@nestjs/common";
import { Prisma, Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { PrismaService } from "../prisma/prisma.service";

@Controller("audit")
@UseGuards(JwtAuthGuard, RolesGuard)
class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  async list(
    @Req() req: { user: User },
    @Query("take") take?: string,
    @Query("page") page?: string,
    @Query("q") q?: string
  ) {
    const takeN = Math.min(Math.max(Number(take) || 25, 1), 100);
    const pageN = Math.max(1, Number(page) || 1);
    const skip = (pageN - 1) * takeN;
    const query = String(q || "").trim();
    const clinicWhere: Prisma.AuditLogWhereInput =
      req.user.role === Role.ADMIN && req.user.clinicId
        ? { actor: { clinicId: req.user.clinicId } }
        : {};
    const searchWhere: Prisma.AuditLogWhereInput = query
      ? {
          OR: [
            { action: { contains: query, mode: "insensitive" } },
            { entityType: { contains: query, mode: "insensitive" } },
            { entityId: { contains: query, mode: "insensitive" } },
            { actor: { fullName: { contains: query, mode: "insensitive" } } },
          ],
        }
      : {};
    const where: Prisma.AuditLogWhereInput =
      Object.keys(clinicWhere).length || Object.keys(searchWhere).length
        ? { AND: [clinicWhere, searchWhere] }
        : {};
    const [total, items] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: takeN,
        skip,
        include: {
          actor: { select: { id: true, fullName: true, role: true } },
        },
      }),
    ]);
    return {
      items,
      total,
      page: pageN,
      take: takeN,
      pageCount: Math.max(1, Math.ceil(total / takeN)),
    };
  }
}

@Module({ controllers: [AuditController] })
export class AuditModule {}
