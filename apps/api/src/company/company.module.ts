import {
  BadRequestException,
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  CompanyJourneyStatus,
  CompanyLeadSource,
  CompanyTicketStatus,
  PrescriptionStatus,
  Prisma,
  Role,
  SubscriptionStatus,
  User,
} from "@prisma/client";
import { Type } from "class-transformer";
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Min,
  MinLength,
} from "class-validator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { isPlatformOperator } from "../common/clinic-scope";
import { PrismaService } from "../prisma/prisma.service";

export const COMPANY_ROLES: Role[] = [
  Role.SALES,
  Role.AGENT,
  Role.CALL_CENTER,
  Role.SUPPORT,
  Role.ANALYTICS,
  Role.BILLING,
];

const JOURNEY: CompanyJourneyStatus[] = [
  "LEAD",
  "DEMO",
  "TRIAL",
  "CONFIRMED",
  "REGULAR",
  "IRREGULAR",
  "CHURNED",
  "WON_BACK",
];

const NEXT_ACTION: Record<CompanyJourneyStatus, string> = {
  LEAD: "Call and book a demo",
  DEMO: "Offer a trial",
  TRIAL: "Call on days 2, 7, and 12",
  CONFIRMED: "Setup and training",
  REGULAR: "Ask for referrals",
  IRREGULAR: "Call center checks in",
  CHURNED: "Record the reason, try to win back",
  WON_BACK: "Keep the clinic regular",
};

const COMPANY_STAFF_ROLES: Role[] = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  ...COMPANY_ROLES,
];

/** Clinic ADMIN keeps clinic tools. Company desk is for platform staff. */
@Injectable()
class CompanyDeskGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest<{ user?: User }>().user;
    if (!user) return false;
    if (user.role === Role.ADMIN && user.clinicId) {
      throw new ForbiddenException("Clinic admin cannot open company staff tools");
    }
    return true;
  }
}

function clinicDayStart(now = new Date()): Date {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return new Date(`${day}T00:00:00+06:00`);
}

function daysAgo(days: number, now = new Date()): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

export function newReferralCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "AG-";
  for (let i = 0; i < 6; i += 1) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return code;
}

class CreateDoctorDto {
  @IsString() @MinLength(2) doctorName!: string;
  @IsString() @MinLength(2) clinicName!: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() clinicId?: string;
  @IsOptional() @IsEnum(CompanyLeadSource) source?: CompanyLeadSource;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) commissionBdt?: number;
}

class UpdateDoctorDto {
  @IsOptional() @IsString() @MinLength(2) doctorName?: string;
  @IsOptional() @IsString() @MinLength(2) clinicName?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() clinicId?: string;
  @IsOptional() @IsEnum(CompanyJourneyStatus) status?: CompanyJourneyStatus;
  @IsOptional() @IsString() nextAction?: string;
  @IsOptional() @IsString() followUpAt?: string;
  @IsOptional() @IsString() churnReason?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() ownerId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) commissionBdt?: number;
  @IsOptional() @IsBoolean() commissionPaid?: boolean;
}

class CallDto {
  @IsString() @MinLength(2) result!: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() followUpAt?: string;
  @IsOptional() @IsEnum(CompanyJourneyStatus) status?: CompanyJourneyStatus;
}

class TicketDto {
  @IsString() @MinLength(3) subject!: string;
  @IsOptional() @IsString() detail?: string;
  @IsOptional() @IsString() doctorId?: string;
}

class TicketUpdateDto {
  @IsOptional() @IsEnum(CompanyTicketStatus) status?: CompanyTicketStatus;
  @IsOptional() @IsString() assignedToId?: string;
  @IsOptional() @IsString() note?: string;
}

class ListDto {
  @IsOptional() @IsString() q?: string;
  @IsOptional() @IsEnum(CompanyJourneyStatus) status?: CompanyJourneyStatus;
}

@Injectable()
export class CompanyService {
  constructor(private readonly prisma: PrismaService) {}

  canOversee(user: User): boolean {
    return isPlatformOperator(user) || (user.role === Role.SALES && user.companyManager);
  }

  doctorWhere(user: User): Prisma.CompanyDoctorWhereInput {
    if (this.canOversee(user) || user.role === Role.CALL_CENTER || user.role === Role.SUPPORT || user.role === Role.BILLING) {
      return {};
    }
    if (user.role === Role.SALES) return { OR: [{ ownerId: user.id }, { ownerId: null }] };
    if (user.role === Role.AGENT) return { ownerId: user.id };
    throw new ForbiddenException("Company records are outside this role");
  }

  async assertDoctor(user: User, id: string) {
    const row = await this.prisma.companyDoctor.findFirst({
      where: { id, ...this.doctorWhere(user) },
    });
    if (!row) throw new NotFoundException("Company doctor not found");
    return row;
  }

  hideCommission(user: User): boolean {
    return user.role === Role.CALL_CENTER || user.role === Role.SUPPORT || user.role === Role.ANALYTICS;
  }

  async usageDays(clinicId: string | null, days: number): Promise<number> {
    if (!clinicId) return 0;
    const since = daysAgo(days);
    const rows = await this.prisma.prescription.findMany({
      where: {
        status: { in: [PrescriptionStatus.SIGNED, PrescriptionStatus.SUPERSEDED] },
        createdAt: { gte: since },
        doctor: { clinicId },
      },
      select: { createdAt: true },
    });
    const set = new Set(
      rows.map((r) =>
        new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Dhaka",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(r.createdAt)
      )
    );
    return set.size;
  }

  suggestedStatus(status: CompanyJourneyStatus, active14: number, idle30: boolean, unpaid15: boolean): CompanyJourneyStatus | null {
    if (status === "CONFIRMED" || status === "REGULAR" || status === "IRREGULAR" || status === "WON_BACK") {
      if (idle30 || unpaid15) return "CHURNED";
      if (active14 >= 8) return "REGULAR";
      if (active14 >= 1) return "IRREGULAR";
    }
    return null;
  }

  async shapeDoctor(user: User, row: {
    id: string;
    doctorName: string;
    clinicName: string;
    phone: string | null;
    email: string | null;
    clinicId: string | null;
    status: CompanyJourneyStatus;
    source: CompanyLeadSource;
    ownerId: string | null;
    referralCode: string | null;
    nextAction: string | null;
    followUpAt: Date | null;
    trialStartedAt: Date | null;
    confirmedAt: Date | null;
    churnReason: string | null;
    commissionBdt: number;
    commissionPaid: boolean;
    notes: string | null;
    createdAt: Date;
    updatedAt: Date;
    owner?: { id: string; fullName: string; role: Role } | null;
    clinic?: { id: string; name: string; phone: string | null } | null;
    _count?: { calls: number; tickets: number };
  }) {
    const active14 = await this.usageDays(row.clinicId, 14);
    const active30 = await this.usageDays(row.clinicId, 30);
    let unpaid15 = false;
    let subscriptionStatus: string | null = null;
    if (row.clinicId) {
      const sub = await this.prisma.subscription.findFirst({
        where: { clinicId: row.clinicId },
        orderBy: { createdAt: "desc" },
        select: { status: true, currentPeriodEnd: true },
      });
      subscriptionStatus = sub?.status || null;
      if (sub?.currentPeriodEnd && sub.status !== SubscriptionStatus.ACTIVE) {
        unpaid15 = sub.currentPeriodEnd.getTime() < daysAgo(15).getTime();
      }
    }
    const suggested = this.suggestedStatus(row.status, active14, active30 === 0 && Boolean(row.clinicId), unpaid15);
    const trialDay =
      row.status === "TRIAL" && row.trialStartedAt
        ? Math.floor((Date.now() - row.trialStartedAt.getTime()) / 86400000) + 1
        : null;
    const hideMoney = this.hideCommission(user);
    return {
      id: row.id,
      doctorName: row.doctorName,
      clinicName: row.clinicName,
      phone: row.phone,
      email: row.email,
      clinicId: row.clinicId,
      status: row.status,
      source: row.source,
      ownerId: row.ownerId,
      ownerName: row.owner?.fullName || null,
      referralCode: hideMoney ? null : row.referralCode,
      nextAction: row.nextAction || NEXT_ACTION[row.status],
      followUpAt: row.followUpAt,
      trialStartedAt: row.trialStartedAt,
      trialDay,
      confirmedAt: row.confirmedAt,
      churnReason: row.churnReason,
      notes: row.notes,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      callCount: row._count?.calls ?? 0,
      ticketCount: row._count?.tickets ?? 0,
      activeDays14: active14,
      suggestedStatus: suggested && suggested !== row.status ? suggested : null,
      subscriptionStatus,
      clinicPhone: row.clinic?.phone || null,
      ...(hideMoney ? {} : { commissionBdt: row.commissionBdt, commissionPaid: row.commissionPaid }),
    };
  }
}

@Controller("company")
@UseGuards(JwtAuthGuard, RolesGuard, CompanyDeskGuard)
export class CompanyController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly company: CompanyService,
  ) {}

  @Get("summary")
  @Roles(...COMPANY_STAFF_ROLES)
  async summary(@Req() req: { user: User }) {
    if (req.user.role === Role.ANALYTICS) return this.analytics();
    const where = this.safeWhere(req.user);
    const grouped = await this.prisma.companyDoctor.groupBy({
      by: ["status"],
      where,
      _count: { _all: true },
    });
    const counts = Object.fromEntries(JOURNEY.map((s) => [s, 0]));
    for (const row of grouped) counts[row.status] = row._count._all;
    const openTickets = await this.prisma.companyTicket.count({
      where: {
        status: { not: CompanyTicketStatus.RESOLVED },
        ...(req.user.role === Role.SUPPORT ? {} : {}),
      },
    });
    const today = clinicDayStart();
    const tomorrow = new Date(today.getTime() + 86400000);
    const dueCalls = await this.prisma.companyDoctor.count({
      where: {
        ...where,
        OR: [{ followUpAt: { lte: tomorrow } }, { status: "TRIAL" }, { status: "IRREGULAR" }, { status: "LEAD" }],
      },
    });
    return {
      role: req.user.role,
      companyManager: req.user.companyManager,
      referralCode: req.user.referralCode,
      counts,
      openTickets,
      dueCalls,
      journey: JOURNEY,
    };
  }

  @Get("analytics")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.ANALYTICS)
  async analytics() {
    const [clinics, doctors, prescriptions14, grouped, tickets, paid] = await Promise.all([
      this.prisma.clinic.count(),
      this.prisma.companyDoctor.count(),
      this.prisma.prescription.count({
        where: {
          status: PrescriptionStatus.SIGNED,
          createdAt: { gte: daysAgo(14) },
        },
      }),
      this.prisma.companyDoctor.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.companyTicket.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.billingPayment.count({ where: { status: "PAID" } }),
    ]);
    const journey = Object.fromEntries(JOURNEY.map((s) => [s, 0]));
    for (const row of grouped) journey[row.status] = row._count._all;
    const ticketCounts = { OPEN: 0, IN_PROGRESS: 0, RESOLVED: 0 };
    for (const row of tickets) ticketCounts[row.status] = row._count._all;
    const linked = await this.prisma.companyDoctor.findMany({
      where: { clinicId: { not: null }, status: { in: ["CONFIRMED", "REGULAR", "IRREGULAR", "WON_BACK"] } },
      select: { clinicId: true, status: true },
    });
    let regular = 0;
    let irregular = 0;
    let idle = 0;
    for (const row of linked) {
      const days = await this.company.usageDays(row.clinicId, 14);
      if (days >= 8) regular += 1;
      else if (days >= 1) irregular += 1;
      else idle += 1;
    }
    return {
      totalsOnly: true,
      clinics,
      companyDoctors: doctors,
      signedPrescriptions14: prescriptions14,
      paidPayments: paid,
      journey,
      tickets: ticketCounts,
      usage14: { regular, irregular, idle },
    };
  }

  @Get("doctors")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.SALES, Role.AGENT, Role.CALL_CENTER, Role.SUPPORT, Role.BILLING)
  async listDoctors(@Req() req: { user: User }, @Query() query: ListDto) {
    const q = String(query.q || "").trim();
    const rows = await this.prisma.companyDoctor.findMany({
      where: {
        AND: [
          this.company.doctorWhere(req.user),
          query.status ? { status: query.status } : {},
          q
            ? {
                OR: [
                  { doctorName: { contains: q, mode: "insensitive" } },
                  { clinicName: { contains: q, mode: "insensitive" } },
                  { phone: { contains: q, mode: "insensitive" } },
                ],
              }
            : {},
        ],
      },
      orderBy: [{ followUpAt: "asc" }, { updatedAt: "desc" }],
      take: 200,
      include: {
        owner: { select: { id: true, fullName: true, role: true } },
        clinic: { select: { id: true, name: true, phone: true } },
        _count: { select: { calls: true, tickets: true } },
      },
    });
    return Promise.all(rows.map((row) => this.company.shapeDoctor(req.user, row)));
  }

  @Get("calls/today")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.SALES, Role.CALL_CENTER)
  async todayCalls(@Req() req: { user: User }) {
    const today = clinicDayStart();
    const tomorrow = new Date(today.getTime() + 86400000);
    const rows = await this.prisma.companyDoctor.findMany({
      where: {
        AND: [
          this.company.doctorWhere(req.user),
          {
            OR: [
              { followUpAt: { lte: tomorrow } },
              { status: "LEAD" },
              { status: "IRREGULAR" },
              { status: "TRIAL" },
              { status: "CHURNED" },
            ],
          },
        ],
      },
      orderBy: [{ followUpAt: "asc" }, { updatedAt: "desc" }],
      take: 200,
      include: {
        owner: { select: { id: true, fullName: true, role: true } },
        clinic: { select: { id: true, name: true, phone: true } },
        calls: { orderBy: { calledAt: "desc" }, take: 3, include: { staff: { select: { fullName: true } } } },
        _count: { select: { calls: true, tickets: true } },
      },
    });
    const shaped = [];
    for (const row of rows) {
      const doctor = await this.company.shapeDoctor(req.user, row);
      const trialDue = doctor.trialDay != null && [2, 7, 12].includes(doctor.trialDay);
      if (row.status === "TRIAL" && !trialDue && !(row.followUpAt && row.followUpAt <= tomorrow)) continue;
      shaped.push({
        ...doctor,
        recentCalls: row.calls.map((c) => ({
          id: c.id,
          result: c.result,
          note: c.note,
          calledAt: c.calledAt,
          staffName: c.staff.fullName,
        })),
      });
    }
    return shaped;
  }

  @Post("doctors")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.SALES, Role.AGENT)
  async createDoctor(@Req() req: { user: User }, @Body() dto: CreateDoctorDto) {
    const ownerId =
      req.user.role === Role.SALES || req.user.role === Role.AGENT
        ? req.user.id
        : dto.ownerId || null;
    if (dto.clinicId) {
      const clinic = await this.prisma.clinic.findUnique({ where: { id: dto.clinicId }, select: { id: true } });
      if (!clinic) throw new BadRequestException("Clinic not found");
    }
    const source =
      dto.source ||
      (req.user.role === Role.AGENT ? CompanyLeadSource.AGENT : CompanyLeadSource.SALES);
    const row = await this.prisma.companyDoctor.create({
      data: {
        doctorName: dto.doctorName.trim(),
        clinicName: dto.clinicName.trim(),
        phone: dto.phone?.trim() || null,
        email: dto.email?.trim() || null,
        clinicId: dto.clinicId || null,
        source,
        ownerId,
        referralCode: req.user.role === Role.AGENT ? req.user.referralCode : null,
        nextAction: NEXT_ACTION.LEAD,
        commissionBdt: req.user.role === Role.AGENT ? 0 : dto.commissionBdt || 0,
        notes: dto.notes?.trim() || null,
      },
      include: {
        owner: { select: { id: true, fullName: true, role: true } },
        clinic: { select: { id: true, name: true, phone: true } },
        _count: { select: { calls: true, tickets: true } },
      },
    });
    await this.prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "company.doctor.create",
        entityType: "CompanyDoctor",
        entityId: row.id,
        meta: { status: row.status, source: row.source },
      },
    });
    return this.company.shapeDoctor(req.user, row);
  }

  @Get("doctors/:id")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.SALES, Role.AGENT, Role.CALL_CENTER, Role.SUPPORT, Role.BILLING)
  async getDoctor(@Req() req: { user: User }, @Param("id") id: string) {
    await this.company.assertDoctor(req.user, id);
    const row = await this.prisma.companyDoctor.findUnique({
      where: { id },
      include: {
        owner: { select: { id: true, fullName: true, role: true } },
        clinic: { select: { id: true, name: true, phone: true } },
        _count: { select: { calls: true, tickets: true } },
        calls: {
          orderBy: { calledAt: "desc" },
          take: 30,
          include: { staff: { select: { fullName: true } } },
        },
      },
    });
    if (!row) throw new NotFoundException("Company doctor not found");
    const doctor = await this.company.shapeDoctor(req.user, row);
    let account = null;
    if (row.clinicId && (isPlatformOperator(req.user) || req.user.role === Role.SUPPORT || req.user.role === Role.BILLING)) {
      const owner = row.clinicId
        ? await this.prisma.user.findFirst({
            where: { clinicId: row.clinicId, role: { in: [Role.DOCTOR, Role.ADMIN] } },
            orderBy: { createdAt: "asc" },
            select: { id: true, fullName: true, phone: true, email: true, role: true },
          })
        : null;
      const sessions = owner
        ? await this.prisma.session.findMany({
            where: { userId: owner.id, revokedAt: null },
            orderBy: { lastUsedAt: "desc" },
            take: 5,
            select: { app: true, deviceName: true, lastUsedAt: true, createdAt: true },
          })
        : [];
      account = { owner, devices: sessions };
    }
    return {
      ...doctor,
      calls: row.calls.map((c) => ({
        id: c.id,
        result: c.result,
        note: c.note,
        followUpAt: c.followUpAt,
        calledAt: c.calledAt,
        staffName: c.staff.fullName,
      })),
      account,
    };
  }

  @Patch("doctors/:id")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.SALES, Role.AGENT, Role.CALL_CENTER, Role.BILLING)
  async updateDoctor(@Req() req: { user: User }, @Param("id") id: string, @Body() dto: UpdateDoctorDto) {
    const existing = await this.company.assertDoctor(req.user, id);
    if (req.user.role === Role.CALL_CENTER) {
      const allowed = dto.followUpAt !== undefined || dto.status !== undefined || dto.nextAction !== undefined;
      if (!allowed) throw new ForbiddenException("Call center can update follow-up and status");
    }
    if (req.user.role === Role.AGENT && (dto.ownerId || dto.commissionPaid !== undefined)) {
      throw new ForbiddenException("Agent cannot reassign or mark commission paid");
    }
    if (dto.status === "CHURNED" && !(dto.churnReason || existing.churnReason)) {
      throw new BadRequestException("Record the churn reason");
    }
    if (dto.clinicId) {
      const clinic = await this.prisma.clinic.findUnique({ where: { id: dto.clinicId }, select: { id: true } });
      if (!clinic) throw new BadRequestException("Clinic not found");
    }
    const nextStatus = dto.status || existing.status;
    const row = await this.prisma.companyDoctor.update({
      where: { id },
      data: {
        ...(dto.doctorName !== undefined ? { doctorName: dto.doctorName.trim() } : {}),
        ...(dto.clinicName !== undefined ? { clinicName: dto.clinicName.trim() } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone.trim() || null } : {}),
        ...(dto.email !== undefined ? { email: dto.email.trim() || null } : {}),
        ...(dto.clinicId !== undefined ? { clinicId: dto.clinicId || null } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.nextAction !== undefined
          ? { nextAction: dto.nextAction.trim() || NEXT_ACTION[nextStatus] }
          : dto.status
            ? { nextAction: NEXT_ACTION[dto.status] }
            : {}),
        ...(dto.followUpAt !== undefined ? { followUpAt: dto.followUpAt ? new Date(dto.followUpAt) : null } : {}),
        ...(dto.churnReason !== undefined ? { churnReason: dto.churnReason.trim() || null } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes.trim() || null } : {}),
        ...(dto.ownerId !== undefined && this.company.canOversee(req.user) ? { ownerId: dto.ownerId || null } : {}),
        ...(dto.commissionBdt !== undefined && this.company.canOversee(req.user) ? { commissionBdt: dto.commissionBdt } : {}),
        ...(dto.commissionPaid !== undefined && (this.company.canOversee(req.user) || req.user.role === Role.BILLING)
          ? { commissionPaid: dto.commissionPaid }
          : {}),
        ...(dto.status === "TRIAL" && !existing.trialStartedAt ? { trialStartedAt: new Date() } : {}),
        ...(dto.status === "CONFIRMED" && !existing.confirmedAt ? { confirmedAt: new Date() } : {}),
      },
      include: {
        owner: { select: { id: true, fullName: true, role: true } },
        clinic: { select: { id: true, name: true, phone: true } },
        _count: { select: { calls: true, tickets: true } },
      },
    });
    await this.prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "company.doctor.update",
        entityType: "CompanyDoctor",
        entityId: id,
        meta: { status: row.status },
      },
    });
    return this.company.shapeDoctor(req.user, row);
  }

  @Post("doctors/:id/claim")
  @Roles(Role.SALES)
  async claim(@Req() req: { user: User }, @Param("id") id: string) {
    const row = await this.prisma.companyDoctor.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Company doctor not found");
    if (row.ownerId && row.ownerId !== req.user.id && !req.user.companyManager) {
      throw new ForbiddenException("This lead already belongs to someone else");
    }
    const updated = await this.prisma.companyDoctor.update({
      where: { id },
      data: { ownerId: req.user.id },
      include: {
        owner: { select: { id: true, fullName: true, role: true } },
        clinic: { select: { id: true, name: true, phone: true } },
        _count: { select: { calls: true, tickets: true } },
      },
    });
    return this.company.shapeDoctor(req.user, updated);
  }

  @Post("doctors/:id/calls")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.SALES, Role.AGENT, Role.CALL_CENTER)
  async addCall(@Req() req: { user: User }, @Param("id") id: string, @Body() dto: CallDto) {
    await this.company.assertDoctor(req.user, id);
    const followUpAt = dto.followUpAt ? new Date(dto.followUpAt) : null;
    const call = await this.prisma.companyCall.create({
      data: {
        doctorId: id,
        staffId: req.user.id,
        result: dto.result.trim(),
        note: dto.note?.trim() || null,
        followUpAt,
      },
    });
    await this.prisma.companyDoctor.update({
      where: { id },
      data: {
        ...(followUpAt ? { followUpAt } : {}),
        ...(dto.status ? { status: dto.status, nextAction: NEXT_ACTION[dto.status] } : {}),
        ...(dto.status === "TRIAL" ? { trialStartedAt: new Date() } : {}),
      },
    });
    return call;
  }

  @Get("tickets")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.SUPPORT)
  async listTickets(@Query("status") status?: string) {
    const st = String(status || "").toUpperCase();
    return this.prisma.companyTicket.findMany({
      where: st && ["OPEN", "IN_PROGRESS", "RESOLVED"].includes(st) ? { status: st as CompanyTicketStatus } : {},
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        doctor: { select: { id: true, doctorName: true, clinicName: true, phone: true, status: true } },
        openedBy: { select: { fullName: true } },
        assignedTo: { select: { id: true, fullName: true } },
        notes: { orderBy: { createdAt: "asc" }, include: { author: { select: { fullName: true } } } },
      },
    });
  }

  @Post("tickets")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.SUPPORT)
  async createTicket(@Req() req: { user: User }, @Body() dto: TicketDto) {
    if (dto.doctorId) await this.company.assertDoctor(req.user, dto.doctorId);
    return this.prisma.companyTicket.create({
      data: {
        subject: dto.subject.trim(),
        detail: dto.detail?.trim() || null,
        doctorId: dto.doctorId || null,
        openedById: req.user.id,
        assignedToId: req.user.role === Role.SUPPORT ? req.user.id : null,
      },
    });
  }

  @Patch("tickets/:id")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.SUPPORT)
  async updateTicket(@Req() req: { user: User }, @Param("id") id: string, @Body() dto: TicketUpdateDto) {
    const existing = await this.prisma.companyTicket.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Ticket not found");
    const ticket = await this.prisma.companyTicket.update({
      where: { id },
      data: {
        ...(dto.status ? { status: dto.status } : {}),
        ...(dto.assignedToId !== undefined ? { assignedToId: dto.assignedToId || null } : {}),
      },
    });
    if (dto.note?.trim()) {
      await this.prisma.companyTicketNote.create({
        data: { ticketId: id, authorId: req.user.id, body: dto.note.trim() },
      });
    }
    return ticket;
  }

  @Get("staff")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  async staff(@Req() req: { user: User }) {
    if (!isPlatformOperator(req.user)) throw new ForbiddenException("Platform admin only");
    return this.prisma.user.findMany({
      where: { role: { in: COMPANY_ROLES } },
      orderBy: { fullName: "asc" },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        companyManager: true,
        referralCode: true,
      },
    });
  }

  private safeWhere(user: User): Prisma.CompanyDoctorWhereInput {
    try {
      return this.company.doctorWhere(user);
    } catch {
      return { id: "__none__" };
    }
  }
}

@Module({
  controllers: [CompanyController],
  providers: [CompanyService, CompanyDeskGuard],
  exports: [CompanyService],
})
export class CompanyModule {}
