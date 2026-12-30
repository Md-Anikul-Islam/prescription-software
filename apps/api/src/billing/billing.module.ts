import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  OnModuleInit,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Type } from "class-transformer";
import {
  IsBoolean,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Min,
  ValidateIf,
} from "class-validator";
import { Role, SubscriptionStatus, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import { remember } from "../common/shared-cache";
import { clinicPlanChanged, planKeys, planSeconds } from "./clinic-plan";
import { ensurePlanCatalog } from "./plan-catalog";
import { PaymentRetryService } from "./payment-retry.service";
import { BillingCheckoutController } from "./billing-checkout.controller";
import { BillingCheckoutService } from "./billing-checkout.service";
import {
  ALL_FEATURES_ON,
  asPlanFeatures,
  PLAN_FEATURE_KEYS,
  type PlanFeatures,
} from "./plan-features";

class PlanDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() nameBn?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) priceBdt?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) intervalMonths?: number;
  @IsOptional() @IsObject() features?: PlanFeatures;
  /** Accepted from older admin builds and ignored. Plans no longer limit seats. */
  @IsOptional() @ValidateIf((_, v) => v !== null) @Type(() => Number) @IsInt() @Min(1) maxDoctors?: number | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @Type(() => Number) @IsInt() @Min(1) maxAssistants?: number | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() sortOrder?: number;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() description?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() descriptionBn?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() badge?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) trialDays?: number;
}

class CreatePlanDto {
  @IsString() name!: string;
  @IsOptional() @IsString() nameBn?: string;
  @Type(() => Number) @IsInt() @Min(0) priceBdt!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) intervalMonths?: number;
  @IsOptional() @IsObject() features?: PlanFeatures;
  /** Accepted from older admin builds and ignored. Plans no longer limit seats. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) maxDoctors?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) maxAssistants?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() sortOrder?: number;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() descriptionBn?: string;
  @IsOptional() @IsString() badge?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) trialDays?: number;
}

class ActivateDto {
  @IsOptional() @IsString() paymentNote?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) months?: number;
}

function publicPlan(row: {
  id: string;
  name: string;
  nameBn: string | null;
  priceBdt: number;
  currency: string;
  intervalMonths: number;
  features: unknown;
  sortOrder: number;
  description?: string | null;
  descriptionBn?: string | null;
  badge?: string | null;
  trialDays?: number;
}) {
  return {
    id: row.id,
    name: row.name,
    nameBn: row.nameBn,
    priceBdt: row.priceBdt,
    currency: row.currency,
    intervalMonths: row.intervalMonths,
    features: asPlanFeatures(row.features),
    sortOrder: row.sortOrder,
    description: row.description ?? null,
    descriptionBn: row.descriptionBn ?? null,
    badge: row.badge ?? null,
    trialDays: row.trialDays ?? 0,
    featureKeys: [...PLAN_FEATURE_KEYS],
  };
}

@Controller("billing")
class BillingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checkout: BillingCheckoutService,
    private readonly realtime: RealtimeService
  ) {}

  /** Public catalog of active plans. */
  @Get("plans")
  async listPublicPlans() {
    return remember(
      "billing:public-plans",
      () => 300,
      async () => {
        const rows = await this.prisma.subscriptionPlan.findMany({
          where: { isActive: true },
          orderBy: [{ sortOrder: "asc" }, { priceBdt: "asc" }],
        });
        return rows.map(publicPlan);
      },
      { db: this.prisma, domains: ["billing"] },
    );
  }

  @Get("plans/all")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async listAllPlans() {
    const rows = await this.prisma.subscriptionPlan.findMany({
      orderBy: [{ sortOrder: "asc" }, { priceBdt: "asc" }],
    });
    return rows.map((r) => ({ ...publicPlan(r), isActive: r.isActive, updatedAt: r.updatedAt }));
  }

  @Post("plans")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async createPlan(@Body() dto: CreatePlanDto) {
    const features = asPlanFeatures(dto.features, ALL_FEATURES_ON);
    const row = await this.prisma.subscriptionPlan.create({
      data: {
        name: dto.name.trim(),
        nameBn: dto.nameBn?.trim() || null,
        priceBdt: dto.priceBdt,
        intervalMonths: dto.intervalMonths || 1,
        features,
        maxDoctors: null,
        maxAssistants: null,
        isActive: dto.isActive !== false,
        sortOrder: dto.sortOrder ?? 100,
        description: dto.description?.trim() || null,
        descriptionBn: dto.descriptionBn?.trim() || null,
        badge: dto.badge?.trim() || null,
        trialDays: dto.trialDays ?? 0,
      },
    });
    return { ...publicPlan(row), isActive: row.isActive };
  }

  @Patch("plans/:id")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async updatePlan(@Param("id") id: string, @Body() dto: PlanDto) {
    const existing = await this.prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Plan not found");
    const row = await this.prisma.subscriptionPlan.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.nameBn !== undefined ? { nameBn: dto.nameBn?.trim() || null } : {}),
        ...(dto.priceBdt !== undefined ? { priceBdt: dto.priceBdt } : {}),
        ...(dto.intervalMonths !== undefined ? { intervalMonths: dto.intervalMonths } : {}),
        ...(dto.features !== undefined
          ? { features: asPlanFeatures(dto.features, asPlanFeatures(existing.features)) }
          : {}),
        maxDoctors: null,
        maxAssistants: null,
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
        ...(dto.descriptionBn !== undefined ? { descriptionBn: dto.descriptionBn?.trim() || null } : {}),
        ...(dto.badge !== undefined ? { badge: dto.badge?.trim() || null } : {}),
        ...(dto.trialDays !== undefined ? { trialDays: dto.trialDays } : {}),
      },
    });
    const using = await this.prisma.subscription.findMany({ where: { planId: id }, select: { clinicId: true }, distinct: ["clinicId"] });
    if (using.length) await clinicPlanChanged(this.realtime, ...using.map((u) => u.clinicId));
    return { ...publicPlan(row), isActive: row.isActive };
  }

  @Get("subscriptions")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.BILLING)
  async listSubscriptions(@Query("status") status?: string) {
    await this.checkout.reconcilePaidSubscriptions();
    const st = status?.toUpperCase();
    const where =
      st && ["PENDING", "ACTIVE", "PAST_DUE", "CANCELLED"].includes(st)
        ? { status: st as SubscriptionStatus }
        : {};
    const rows = await this.prisma.subscription.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        clinic: { select: { id: true, name: true, phone: true, inviteCode: true } },
        plan: { select: { id: true, name: true, priceBdt: true, intervalMonths: true } },
        activatedBy: { select: { id: true, fullName: true } },
        payments: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            tranId: true,
            status: true,
            amountBdt: true,
            gateway: true,
            paidAt: true,
            cardType: true,
          },
        },
      },
    });
    return rows;
  }

  @Post("subscriptions/:id/activate")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.BILLING)
  async activate(
    @Req() req: { user: User },
    @Param("id") id: string,
    @Body() dto: ActivateDto
  ) {
    const sub = await this.prisma.subscription.findUnique({
      where: { id },
      include: { plan: true, clinic: true },
    });
    if (!sub) throw new NotFoundException("Subscription not found");
    const months = dto.months || sub.plan.intervalMonths || 1;
    const start = new Date();
    const end = new Date(start);
    end.setMonth(end.getMonth() + months);
    const updated = await this.prisma.$transaction(async (tx) => {
      // One ACTIVE sub per clinic — demote siblings so entitlements stay unambiguous.
      await tx.subscription.updateMany({
        where: {
          clinicId: sub.clinicId,
          status: SubscriptionStatus.ACTIVE,
          id: { not: id },
        },
        data: { status: SubscriptionStatus.CANCELLED },
      });
      return tx.subscription.update({
        where: { id },
        data: {
          status: SubscriptionStatus.ACTIVE,
          currentPeriodStart: start,
          currentPeriodEnd: end,
          paymentNote: dto.paymentNote?.trim() || sub.paymentNote,
          activatedById: req.user.id,
          activatedAt: start,
        },
        include: {
          clinic: true,
          plan: true,
        },
      });
    });
    await clinicPlanChanged(this.realtime, sub.clinicId);
    await this.prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "subscription.activate",
        entityType: "Subscription",
        entityId: id,
        meta: { clinicId: sub.clinicId, planId: sub.planId, months },
      },
    });
    return updated;
  }

  @Post("subscriptions/:id/cancel")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async cancel(@Req() req: { user: User }, @Param("id") id: string) {
    const sub = await this.prisma.subscription.findUnique({ where: { id } });
    if (!sub) throw new NotFoundException("Subscription not found");
    const updated = await this.prisma.subscription.update({
      where: { id },
      data: { status: SubscriptionStatus.CANCELLED },
      include: { clinic: true, plan: true },
    });
    await clinicPlanChanged(this.realtime, sub.clinicId);
    await this.prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "subscription.cancel",
        entityType: "Subscription",
        entityId: id,
      },
    });
    return updated;
  }
}

async function expireEndedSubscriptions(prisma: PrismaService, clinicId: string) {
  const now = new Date();
  const ended = await prisma.subscription.findMany({
    where: {
      clinicId,
      status: SubscriptionStatus.ACTIVE,
      currentPeriodEnd: { lt: now },
    },
    select: { id: true, cancelAtPeriodEnd: true },
  });
  for (const row of ended) {
    await prisma.subscription.update({
      where: { id: row.id },
      data: {
        status: row.cancelAtPeriodEnd ? SubscriptionStatus.CANCELLED : SubscriptionStatus.PAST_DUE,
      },
    });
  }
}

export async function getActiveClinicSubscription(
  prisma: PrismaService,
  clinicId: string | null | undefined
) {
  if (!clinicId) return null;
  return remember(planKeys.active(clinicId), planSeconds, () => loadActivePlan(prisma, clinicId), {
    db: prisma,
    domains: ["billing"],
    valid: (sub) => sub.currentPeriodEnd == null || sub.currentPeriodEnd.getTime() > Date.now(),
  });
}

async function loadActivePlan(prisma: PrismaService, clinicId: string) {
  await expireEndedSubscriptions(prisma, clinicId);
  const now = new Date();
  return prisma.subscription.findFirst({
    where: {
      clinicId,
      status: SubscriptionStatus.ACTIVE,
      OR: [
        { currentPeriodEnd: null },
        { currentPeriodEnd: { gte: now } },
      ],
    },
    include: { plan: true },
    orderBy: { activatedAt: "desc" },
  });
}

export async function getClinicSubscriptionForLogin(
  prisma: PrismaService,
  clinicId: string | null | undefined
) {
  if (!clinicId) return null;
  return remember(
    planKeys.login(clinicId),
    (sub) =>
      sub.status === SubscriptionStatus.PENDING || sub.status === SubscriptionStatus.PAST_DUE
        ? 300
        : planSeconds(sub),
    () => loadLoginPlan(prisma, clinicId),
    {
      db: prisma,
      domains: ["billing"],
      valid: (sub) =>
        sub.status === SubscriptionStatus.PENDING ||
        sub.status === SubscriptionStatus.PAST_DUE ||
        sub.currentPeriodEnd == null ||
        sub.currentPeriodEnd.getTime() > Date.now(),
    },
  );
}

async function loadLoginPlan(prisma: PrismaService, clinicId: string) {
  await expireEndedSubscriptions(prisma, clinicId);
  const now = new Date();
  // Store signup creates PENDING first — still allow doctor login to open their profile.
  // PAST_DUE stays signed in so the clinic can renew from the billing page.
  return prisma.subscription.findFirst({
    where: {
      clinicId,
      status: {
        in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.PENDING, SubscriptionStatus.PAST_DUE],
      },
      OR: [
        { currentPeriodEnd: null },
        { currentPeriodEnd: { gte: now } },
        { status: SubscriptionStatus.PENDING },
        { status: SubscriptionStatus.PAST_DUE },
      ],
    },
    include: { plan: true },
    orderBy: [{ status: "asc" }, { activatedAt: "desc" }],
  });
}

export async function assertClinicSubscriptionActive(
  prisma: PrismaService,
  user: { role: Role; clinicId?: string | null }
) {
  if (user.role === Role.SUPER_ADMIN) return;
  // Platform ADMIN (no clinicId) is org-wide ops — not a clinic subscriber.
  if (user.role === Role.ADMIN && !user.clinicId) return;
  if (
    user.role !== Role.DOCTOR &&
    user.role !== Role.ASSISTANT &&
    user.role !== Role.ADMIN
  ) {
    return;
  }
  if (!user.clinicId) {
    throw new BadRequestException(
      "No clinic on this account — register a clinic or join with an invite code"
    );
  }
  const sub = await getActiveClinicSubscription(prisma, user.clinicId);
  if (!sub) {
    throw new BadRequestException(
      "Clinic subscription is inactive — pay with SSLCommerz to activate the clinic"
    );
  }
}

/** Login gate: ACTIVE or PENDING (just registered via Store) may sign in. */
export async function assertClinicSubscriptionAllowsLogin(
  prisma: PrismaService,
  user: { role: Role; clinicId?: string | null }
) {
  if (user.role === Role.SUPER_ADMIN) return;
  if (user.role === Role.ADMIN && !user.clinicId) return;
  if (
    user.role !== Role.DOCTOR &&
    user.role !== Role.ASSISTANT &&
    user.role !== Role.ADMIN
  ) {
    return;
  }
  if (!user.clinicId) {
    throw new BadRequestException(
      "No clinic on this account — register a clinic or join with an invite code from the Store"
    );
  }
  const sub = await getClinicSubscriptionForLogin(prisma, user.clinicId);
  if (!sub) {
    throw new BadRequestException(
      "Clinic subscription is inactive — pay with SSLCommerz to activate the clinic"
    );
  }
}

@Injectable()
class PlanCatalogBootstrap implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    return ensurePlanCatalog(this.prisma);
  }
}

@Module({
  controllers: [BillingController, BillingCheckoutController],
  providers: [BillingCheckoutService, PaymentRetryService, PlanCatalogBootstrap],
  exports: [BillingCheckoutService],
})
export class BillingModule {}
