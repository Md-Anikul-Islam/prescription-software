import { Controller, Get, Module, Req, UseGuards } from "@nestjs/common";
import { Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { clinicDay } from "../appointments/follow-up";
import { conflictScopeFor } from "../common/conflict-scope";
import { PrismaService } from "../prisma/prisma.service";

@Controller("ops")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.ADMIN)
class OpsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("summary")
  async summary(@Req() req: { user: User }) {
    const startOfDay = new Date(`${clinicDay(new Date())}T00:00:00+06:00`);
    const clinicId = req.user.role === Role.ADMIN ? req.user.clinicId : null;
    const clinicUsers = clinicId ? { clinicId } : {};
    const clinicChambers = clinicId ? { users: { some: { user: { clinicId } } } } : {};
    const conflictScope = await conflictScopeFor(this.prisma, req.user);

    let dbOk = true;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      dbOk = false;
    }

    const [
      users,
      chambers,
      medicines,
      openConflicts,
      signedToday,
      staffWithoutChamber,
    ] = await Promise.all([
      this.prisma.user.count({ where: { isActive: true, ...clinicUsers } }),
      this.prisma.chamber.count({ where: clinicChambers }),
      this.prisma.medicine.count(),
      this.prisma.syncConflictCase.count({ where: { status: "open", ...conflictScope } }),
      this.prisma.prescription.count({
        where: {
          signedAt: { gte: startOfDay },
          status: "SIGNED",
          ...(clinicId ? { doctor: { clinicId } } : {}),
        },
      }),
      this.prisma.user.count({
        where: {
          isActive: true,
          role: { in: [Role.DOCTOR, Role.ASSISTANT] },
          chambers: { none: {} },
          ...clinicUsers,
        },
      }),
    ]);

    const production = (process.env.NODE_ENV || "").toLowerCase() === "production";
    return {
      status: dbOk ? "ok" : "degraded",
      db: dbOk,
      ts: new Date().toISOString(),
      production,
      counts: {
        activeUsers: users,
        chambers,
        medicines,
        openConflicts,
        signedRxToday: signedToday,
        staffWithoutChamber,
      },
      auth: {
        otpMode: production ? "live" : process.env.AUTH_OTP_MODE || "console",
        bmdcVerifyMode: process.env.BMDC_VERIFY_MODE || "format",
      },
      notify: {
        mode: production ? "live" : process.env.NOTIFY_MODE || "dry-run",
        smsProvider: process.env.NOTIFY_SMS_PROVIDER || "none",
        whatsappProvider: process.env.NOTIFY_WHATSAPP_PROVIDER || "none",
      },
    };
  }
}

@Module({ controllers: [OpsController] })
export class OpsModule {}
