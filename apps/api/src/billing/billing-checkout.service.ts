import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  BillingInvoiceStatus,
  BillingPaymentStatus,
  Role,
  SubscriptionStatus,
  User,
} from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import { clinicPlanChanged } from "./clinic-plan";
import {
  amountMatches,
  checkoutTokenMatches,
  formatAmountBdt,
  gatewayReady,
  hashCheckoutToken,
  newCheckoutToken,
  newTranId,
  publicApiBase,
  returnUrl,
  sslcommerzConfig,
  SSLCOMMERZ_MAX_BDT,
  SSLCOMMERZ_MIN_BDT,
} from "./sslcommerz";

type GatewayFields = Record<string, unknown>;

function str(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : String(v);
}

@Injectable()
export class BillingCheckoutService {
  private readonly log = new Logger(BillingCheckoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  gatewayPublic() {
    const cfg = sslcommerzConfig();
    return {
      provider: "SSLCommerz",
      sandbox: cfg.sandbox,
      enabled: gatewayReady(cfg),
      currency: "BDT",
      methods: ["card", "mobile banking", "internet banking"],
    };
  }

  async issueCheckoutToken(subscriptionId: string): Promise<string> {
    const token = newCheckoutToken();
    const expires = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await this.prisma.subscription.update({
      where: { id: subscriptionId },
      data: {
        checkoutTokenHash: hashCheckoutToken(token),
        checkoutTokenExpiresAt: expires,
      },
    });
    return token;
  }

  async refreshLifecycle(clinicId: string) {
    const now = new Date();
    const rows = await this.prisma.subscription.findMany({
      where: {
        clinicId,
        status: SubscriptionStatus.ACTIVE,
        currentPeriodEnd: { lt: now },
      },
    });
    for (const row of rows) {
      await this.prisma.subscription.update({
        where: { id: row.id },
        data: {
          status: row.cancelAtPeriodEnd ? SubscriptionStatus.CANCELLED : SubscriptionStatus.PAST_DUE,
        },
      });
    }
    if (rows.length) await clinicPlanChanged(this.realtime, clinicId);
  }

  async clinicSnapshot(user: User) {
    if (!user.clinicId) throw new BadRequestException("No clinic on this account");
    await this.refreshLifecycle(user.clinicId);
    await this.reconcilePaidSubscriptions();
    const clinic = await this.prisma.clinic.findUnique({
      where: { id: user.clinicId },
      select: { id: true, name: true, phone: true, inviteCode: true, ownerUserId: true },
    });
    if (!clinic) throw new NotFoundException("Clinic not found");
    const subscription = await this.prisma.subscription.findFirst({
      where: { clinicId: user.clinicId },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    });
    const [payments, invoices, plans] = await Promise.all([
      this.prisma.billingPayment.findMany({
        where: { clinicId: user.clinicId },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: { plan: { select: { id: true, name: true } } },
      }),
      this.prisma.billingInvoice.findMany({
        where: { clinicId: user.clinicId },
        orderBy: { issuedAt: "desc" },
        take: 20,
      }),
      this.prisma.subscriptionPlan.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { priceBdt: "asc" }],
      }),
    ]);
    const showInvite = user.role === Role.DOCTOR || user.role === Role.ADMIN || clinic.ownerUserId === user.id;
    return {
      clinic: showInvite ? clinic : { id: clinic.id, name: clinic.name, phone: clinic.phone, ownerUserId: clinic.ownerUserId },
      canPay: user.role === Role.DOCTOR || user.role === Role.ADMIN || clinic.ownerUserId === user.id,
      gateway: this.gatewayPublic(),
      subscription: subscription
        ? {
            id: subscription.id,
            status: subscription.status,
            currentPeriodStart: subscription.currentPeriodStart,
            currentPeriodEnd: subscription.currentPeriodEnd,
            cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
            paymentNote: subscription.paymentNote,
            plan: subscription.plan,
          }
        : null,
      plans,
      payments,
      invoices,
    };
  }

  async startAuthenticatedCheckout(user: User, planId: string | undefined, returnTarget: string) {
    if (!user.clinicId) throw new BadRequestException("No clinic on this account");
    if (user.role !== Role.DOCTOR && user.role !== Role.ADMIN) {
      throw new ForbiddenException("Only the clinic owner or a clinic admin can pay");
    }
    await this.refreshLifecycle(user.clinicId);
    const sub = await this.prisma.subscription.findFirst({
      where: { clinicId: user.clinicId },
      orderBy: { createdAt: "desc" },
      include: { plan: true, clinic: true },
    });
    if (!sub) throw new NotFoundException("No subscription for this clinic");
    return this.createSession({
      subscriptionId: sub.id,
      planId: planId || sub.planId,
      returnTarget: returnTarget === "store" ? "store" : "doctor",
      customer: user,
    });
  }

  async startGuestCheckout(subscriptionId: string, checkoutToken: string, planId: string | undefined) {
    const sub = await this.prisma.subscription.findUnique({
      where: { id: subscriptionId },
      include: { clinic: { include: { owner: true } } },
    });
    if (!sub) throw new NotFoundException("Subscription not found");
    if (!sub.checkoutTokenExpiresAt || sub.checkoutTokenExpiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException("Checkout link expired — sign in on the doctor app to pay");
    }
    if (!checkoutTokenMatches(checkoutToken, sub.checkoutTokenHash)) {
      throw new UnauthorizedException("Checkout token is not valid");
    }
    const owner = sub.clinic.owner;
    return this.createSession({
      subscriptionId: sub.id,
      planId: planId || sub.planId,
      returnTarget: "store",
      customer: owner,
    });
  }

  private async createSession(opts: {
    subscriptionId: string;
    planId: string;
    returnTarget: "store" | "doctor";
    customer: { fullName?: string | null; email?: string | null; phone?: string | null } | null;
  }) {
    const cfg = sslcommerzConfig();
    if (!gatewayReady(cfg)) {
      throw new BadRequestException("SSLCommerz is not configured");
    }
    const sub = await this.prisma.subscription.findUnique({
      where: { id: opts.subscriptionId },
      include: { clinic: true, plan: true },
    });
    if (!sub) throw new NotFoundException("Subscription not found");
    const plan = await this.prisma.subscriptionPlan.findFirst({
      where: { id: opts.planId, isActive: true },
    });
    if (!plan) throw new BadRequestException("Invalid or inactive plan");
    if (plan.priceBdt < SSLCOMMERZ_MIN_BDT || plan.priceBdt > SSLCOMMERZ_MAX_BDT) {
      throw new BadRequestException(
        `SSLCommerz accepts charges from ৳${SSLCOMMERZ_MIN_BDT} to ৳${SSLCOMMERZ_MAX_BDT}`
      );
    }

    const tranId = newTranId();
    const payment = await this.prisma.billingPayment.create({
      data: {
        tranId,
        clinicId: sub.clinicId,
        subscriptionId: sub.id,
        planId: plan.id,
        amountBdt: plan.priceBdt,
        currency: "BDT",
        status: BillingPaymentStatus.INITIATED,
        returnTarget: opts.returnTarget,
      },
    });

    const api = publicApiBase();
    const body = new URLSearchParams({
      store_id: cfg.storeId,
      store_passwd: cfg.storePasswd,
      total_amount: formatAmountBdt(plan.priceBdt),
      currency: "BDT",
      tran_id: tranId,
      success_url: `${api}/billing/sslcommerz/success`,
      fail_url: `${api}/billing/sslcommerz/fail`,
      cancel_url: `${api}/billing/sslcommerz/cancel`,
      ipn_url: `${api}/billing/sslcommerz/ipn`,
      shipping_method: "NO",
      product_name: `Clinical OS ${plan.name}`,
      product_category: "subscription",
      product_profile: "non-physical-goods",
      cus_name: opts.customer?.fullName || sub.clinic.name,
      cus_email: opts.customer?.email || "billing@clinicalos.local",
      cus_add1: sub.clinic.address || "Dhaka",
      cus_city: "Dhaka",
      cus_country: "Bangladesh",
      cus_phone: opts.customer?.phone || sub.clinic.phone || "01700000000",
      value_a: payment.id,
      value_b: sub.id,
      value_c: plan.id,
      value_d: sub.clinicId,
    });

    let gateway: GatewayFields = {};
    try {
      const res = await fetch(cfg.initUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      gateway = (await res.json()) as GatewayFields;
    } catch (err) {
      await this.prisma.billingPayment.update({
        where: { id: payment.id },
        data: {
          status: BillingPaymentStatus.FAILED,
          failureReason: err instanceof Error ? err.message : "Gateway unreachable",
        },
      });
      throw new BadRequestException("Could not reach SSLCommerz sandbox");
    }

    const pageUrl = str(gateway.GatewayPageURL);
    if (str(gateway.status) !== "SUCCESS" || !pageUrl) {
      await this.prisma.billingPayment.update({
        where: { id: payment.id },
        data: {
          status: BillingPaymentStatus.FAILED,
          failureReason: str(gateway.failedreason) || "SSLCommerz did not return a checkout page",
          rawInit: gateway as object,
        },
      });
      throw new BadRequestException(str(gateway.failedreason) || "SSLCommerz session failed");
    }

    await this.prisma.billingPayment.update({
      where: { id: payment.id },
      data: {
        status: BillingPaymentStatus.PENDING,
        sessionKey: str(gateway.sessionkey) || null,
        gatewayPageUrl: pageUrl,
        rawInit: gateway as object,
      },
    });

    return {
      tranId,
      paymentId: payment.id,
      amountBdt: plan.priceBdt,
      currency: "BDT",
      plan: { id: plan.id, name: plan.name, intervalMonths: plan.intervalMonths },
      gatewayPageUrl: pageUrl,
      sandbox: cfg.sandbox,
    };
  }

  async handleGatewayReturn(kind: "success" | "fail" | "cancel" | "ipn", fields: GatewayFields) {
    const tranId = str(fields.tran_id);
    const payment = tranId
      ? await this.prisma.billingPayment.findUnique({ where: { tranId } })
      : null;
    if (!payment) {
      if (kind === "ipn") return { ok: false, message: "Unknown transaction" };
      return { redirect: returnUrl("store", "fail", tranId || "unknown") };
    }

    if (kind === "cancel" || kind === "fail") {
      if (payment.status !== BillingPaymentStatus.PAID) {
        await this.prisma.billingPayment.update({
          where: { id: payment.id },
          data: {
            status: kind === "cancel" ? BillingPaymentStatus.CANCELLED : BillingPaymentStatus.FAILED,
            failureReason: str(fields.error) || str(fields.status) || kind,
            valId: str(fields.val_id) || payment.valId,
          },
        });
      }
      return { redirect: returnUrl(payment.returnTarget, kind === "cancel" ? "cancel" : "fail", payment.tranId) };
    }

    const ipnStatus = str(fields.status).toUpperCase();
    if (kind === "ipn" && ipnStatus && ipnStatus !== "VALID" && ipnStatus !== "VALIDATED") {
      if (payment.status !== BillingPaymentStatus.PAID) {
        await this.prisma.billingPayment.update({
          where: { id: payment.id },
          data: {
            status:
              ipnStatus === "CANCELLED"
                ? BillingPaymentStatus.CANCELLED
                : ipnStatus === "EXPIRED"
                  ? BillingPaymentStatus.EXPIRED
                  : BillingPaymentStatus.FAILED,
            failureReason: ipnStatus,
            valId: str(fields.val_id) || payment.valId,
          },
        });
      }
      return { ok: true, status: ipnStatus };
    }

    const settled = await this.settleFromGateway(payment.id, fields);
    if (kind === "ipn") return { ok: settled.ok || settled.status === "REVIEW", status: settled.status };
    const result = settled.ok ? "success" : settled.status === "REVIEW" ? "review" : "fail";
    return {
      redirect: returnUrl(payment.returnTarget, result, payment.tranId),
    };
  }

  private async askGateway(url: string, fields: Record<string, string>): Promise<GatewayFields> {
    const cfg = sslcommerzConfig();
    const q = new URLSearchParams({ ...fields, store_id: cfg.storeId, store_passwd: cfg.storePasswd, format: "json" });
    const res = await fetch(`${url}?${q}`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`SSLCommerz answered ${res.status}`);
    return (await res.json()) as GatewayFields;
  }

  /**
   * Checks unfinished payments again: every turn in the first hour, then about
   * hourly for a day. One that was paid but still cannot be confirmed is held
   * for a Super Admin; an abandoned checkout is left as it is.
   */
  async retryPending(now = new Date()): Promise<{ checked: number; paid: number; review: number }> {
    const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
    const hourly = now.getMinutes() < 5;
    const rows = await this.prisma.billingPayment.findMany({
      where: {
        status: BillingPaymentStatus.PENDING,
        // Not while the customer's own return may be settling it.
        updatedAt: { lt: ago(2) },
        OR: [{ createdAt: { gte: ago(hourly ? 24 * 60 : 60) } }, { valId: { not: null } }],
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const done = { checked: 0, paid: 0, review: 0 };
    for (const row of rows) {
      const old = row.createdAt < ago(24 * 60);
      done.checked += 1;
      try {
        const valId = row.valId || (await this.findValId(row.tranId));
        if (valId) {
          const settled = await this.settleFromGateway(row.id, { val_id: valId });
          if (settled.ok) done.paid += 1;
          if (settled.status !== "PENDING") continue;
        }
      } catch (err) {
        this.log.warn(`Payment ${row.tranId} could not be checked: ${err instanceof Error ? err.message : err}`);
      }
      if (old && row.valId) {
        const held = await this.prisma.billingPayment.updateMany({
          where: { id: row.id, status: BillingPaymentStatus.PENDING },
          data: { status: BillingPaymentStatus.REVIEW, failureReason: "SSLCommerz could not confirm this payment for a day. Check it in their panel, then approve." },
        });
        if (held.count) {
          done.review += 1;
          this.log.error(`Payment ${row.tranId} needs a Super Admin: not confirmed for a day`);
        }
      }
    }
    return done;
  }

  /** The validation ID of a payment SSLCommerz knows as paid, when its message to us was lost. */
  private async findValId(tranId: string): Promise<string | null> {
    const found = await this.askGateway(sslcommerzConfig().queryUrl, { tran_id: tranId });
    const list = Array.isArray(found.element) ? (found.element as GatewayFields[]) : [];
    const paid = list.find((x) => ["VALID", "VALIDATED"].includes(str(x.status).toUpperCase()) && str(x.val_id));
    return paid ? str(paid.val_id) : null;
  }

  private async settleFromGateway(paymentId: string, fields: GatewayFields) {
    const payment = await this.prisma.billingPayment.findUnique({
      where: { id: paymentId },
      include: { plan: true, subscription: true },
    });
    if (!payment) return { ok: false, status: "missing" };
    if (payment.status === BillingPaymentStatus.PAID) return { ok: true, status: "PAID" };

    const valId = str(fields.val_id);
    if (!valId) {
      await this.markFailed(payment.id, "Missing validation id");
      return { ok: false, status: "FAILED" };
    }

    const cfg = sslcommerzConfig();
    let validated: GatewayFields = {};
    try {
      validated = await this.askGateway(cfg.validateUrl, { val_id: valId });
      // An answer without a status is a gateway problem, not a refused payment.
      if (!str(validated.status)) throw new Error("No status in the answer");
    } catch {
      await this.prisma.billingPayment.updateMany({
        where: { id: payment.id, status: { not: BillingPaymentStatus.PAID } },
        data: { status: BillingPaymentStatus.PENDING, failureReason: "Validation call failed", valId },
      });
      return { ok: false, status: "PENDING" };
    }

    const status = str(validated.status).toUpperCase();
    const tranOk = str(validated.tran_id) === payment.tranId;
    const amountOk = amountMatches(payment.amountBdt, validated.currency_amount || validated.amount);
    const reportedCurrency = str(validated.currency_type || validated.currency).toUpperCase();
    const currencyOk = !reportedCurrency || reportedCurrency === "BDT";

    if ((status !== "VALID" && status !== "VALIDATED") || !tranOk || !amountOk || !currencyOk) {
      await this.prisma.billingPayment.updateMany({
        where: { id: payment.id, status: { not: BillingPaymentStatus.PAID } },
        data: {
          status: BillingPaymentStatus.FAILED,
          failureReason: "Gateway validation did not match this order",
          valId,
          rawValidate: validated as object,
        },
      });
      return { ok: false, status: "FAILED" };
    }

    const risk = Number(validated.risk_level ?? fields.risk_level ?? 0);
    if (risk === 1) {
      await this.prisma.billingPayment.updateMany({
        where: { id: payment.id, status: { not: BillingPaymentStatus.PAID } },
        data: {
          status: BillingPaymentStatus.REVIEW,
          valId,
          bankTranId: str(validated.bank_tran_id) || null,
          cardType: str(validated.card_type) || null,
          riskLevel: 1,
          rawValidate: validated as object,
          failureReason: "Held for risk review",
        },
      });
      return { ok: false, status: "REVIEW" };
    }

    await this.activatePaidPayment(payment.id, {
      valId,
      bankTranId: str(validated.bank_tran_id) || null,
      cardType: str(validated.card_type) || null,
      riskLevel: Number.isFinite(risk) ? risk : 0,
      rawValidate: validated,
    });
    return { ok: true, status: "PAID" };
  }

  async activatePaidPayment(
    paymentId: string,
    meta: {
      valId?: string | null;
      bankTranId?: string | null;
      cardType?: string | null;
      riskLevel?: number | null;
      rawValidate?: GatewayFields;
      actorId?: string | null;
    }
  ) {
    const payment = await this.prisma.billingPayment.findUnique({
      where: { id: paymentId },
      include: { plan: true, subscription: true },
    });
    if (!payment) throw new NotFoundException("Payment not found");
    if (payment.status === BillingPaymentStatus.PAID) {
      if (payment.subscription.status !== SubscriptionStatus.ACTIVE) {
        await this.activateSubscriptionForPaidPayment(payment, meta);
      }
      return this.prisma.billingPayment.findUnique({ where: { id: payment.id } });
    }
    if (
      payment.status !== BillingPaymentStatus.PENDING &&
      payment.status !== BillingPaymentStatus.REVIEW &&
      payment.status !== BillingPaymentStatus.INITIATED
    ) {
      throw new BadRequestException("Only a pending or held payment can be activated");
    }

    const now = new Date();
    const months = payment.plan.intervalMonths || 1;
    const currentEnd = payment.subscription.currentPeriodEnd;
    const base =
      payment.subscription.status === SubscriptionStatus.ACTIVE &&
      currentEnd &&
      currentEnd.getTime() > now.getTime()
        ? currentEnd
        : now;
    const end = new Date(base);
    end.setMonth(end.getMonth() + months);

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.billingPayment.updateMany({
        where: {
          id: payment.id,
          status: {
            in: [
              BillingPaymentStatus.PENDING,
              BillingPaymentStatus.REVIEW,
              BillingPaymentStatus.INITIATED,
            ],
          },
        },
        data: {
          status: BillingPaymentStatus.PAID,
          valId: meta.valId || payment.valId,
          bankTranId: meta.bankTranId || payment.bankTranId,
          cardType: meta.cardType || payment.cardType,
          riskLevel: meta.riskLevel ?? payment.riskLevel,
          rawValidate: (meta.rawValidate as object) || payment.rawValidate || undefined,
          paidAt: now,
          failureReason: null,
        },
      });
      if (claimed.count === 0) return;
      await tx.subscription.updateMany({
        where: {
          clinicId: payment.clinicId,
          status: SubscriptionStatus.ACTIVE,
          id: { not: payment.subscriptionId },
        },
        data: { status: SubscriptionStatus.CANCELLED },
      });
      await tx.subscription.update({
        where: { id: payment.subscriptionId },
        data: {
          planId: payment.planId,
          status: SubscriptionStatus.ACTIVE,
          currentPeriodStart: base === now ? now : payment.subscription.currentPeriodStart || now,
          currentPeriodEnd: end,
          cancelAtPeriodEnd: false,
          paymentNote: meta.bankTranId
            ? `SSLCommerz ${meta.bankTranId}`
            : payment.subscription.paymentNote,
          activatedById: meta.actorId || payment.subscription.activatedById,
          activatedAt: now,
          checkoutTokenHash: null,
          checkoutTokenExpiresAt: null,
        },
      });
      const year = now.getFullYear();
      const number = `INV-${year}-${payment.tranId}`;
      await tx.billingInvoice.create({
        data: {
          number,
          clinicId: payment.clinicId,
          subscriptionId: payment.subscriptionId,
          paymentId: payment.id,
          planName: payment.plan.name,
          amountBdt: payment.amountBdt,
          currency: "BDT",
          status: BillingInvoiceStatus.PAID,
          periodStart: base === now ? now : payment.subscription.currentPeriodStart || now,
          periodEnd: end,
          paidAt: now,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: meta.actorId || null,
          action: "subscription.sslcommerz.paid",
          entityType: "BillingPayment",
          entityId: payment.id,
          meta: { tranId: payment.tranId, clinicId: payment.clinicId, planId: payment.planId },
        },
      });
    });
    await clinicPlanChanged(this.realtime, payment.clinicId);
    return this.prisma.billingPayment.findUnique({ where: { id: payment.id } });
  }

  /** SSLCommerz success activates the clinic. This repairs a paid row whose subscription stayed inactive. */
  async reconcilePaidSubscriptions() {
    const paid = await this.prisma.billingPayment.findMany({
      where: {
        status: BillingPaymentStatus.PAID,
        subscription: { status: { not: SubscriptionStatus.ACTIVE } },
      },
      take: 100,
      orderBy: { paidAt: "desc" },
    });
    for (const payment of paid) {
      await this.activatePaidPayment(payment.id, {
        valId: payment.valId,
        bankTranId: payment.bankTranId,
        cardType: payment.cardType,
        riskLevel: payment.riskLevel,
      });
    }
    return { repaired: paid.length };
  }

  private async activateSubscriptionForPaidPayment(
    payment: {
      id: string;
      clinicId: string;
      subscriptionId: string;
      planId: string;
      tranId: string;
      bankTranId: string | null;
      plan: { intervalMonths: number; name: string };
      subscription: {
        status: SubscriptionStatus;
        currentPeriodStart: Date | null;
        currentPeriodEnd: Date | null;
        paymentNote: string | null;
        activatedById: string | null;
      };
    },
    meta: { bankTranId?: string | null; actorId?: string | null }
  ) {
    const now = new Date();
    const months = payment.plan.intervalMonths || 1;
    const currentEnd = payment.subscription.currentPeriodEnd;
    const base =
      payment.subscription.status === SubscriptionStatus.ACTIVE &&
      currentEnd &&
      currentEnd.getTime() > now.getTime()
        ? currentEnd
        : now;
    const end = new Date(base);
    end.setMonth(end.getMonth() + months);
    await this.prisma.$transaction(async (tx) => {
      await tx.subscription.updateMany({
        where: {
          clinicId: payment.clinicId,
          status: SubscriptionStatus.ACTIVE,
          id: { not: payment.subscriptionId },
        },
        data: { status: SubscriptionStatus.CANCELLED },
      });
      await tx.subscription.update({
        where: { id: payment.subscriptionId },
        data: {
          planId: payment.planId,
          status: SubscriptionStatus.ACTIVE,
          currentPeriodStart: base === now ? now : payment.subscription.currentPeriodStart || now,
          currentPeriodEnd: end,
          cancelAtPeriodEnd: false,
          paymentNote: meta.bankTranId || payment.bankTranId
            ? `SSLCommerz ${meta.bankTranId || payment.bankTranId}`
            : payment.subscription.paymentNote,
          activatedById: meta.actorId || payment.subscription.activatedById,
          activatedAt: now,
          checkoutTokenHash: null,
          checkoutTokenExpiresAt: null,
        },
      });
    });
    await clinicPlanChanged(this.realtime, payment.clinicId);
  }

  async approveReviewedPayment(paymentId: string, actorId: string) {
    const payment = await this.prisma.billingPayment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException("Payment not found");
    if (payment.status === BillingPaymentStatus.PAID) return payment;
    if (payment.status !== BillingPaymentStatus.REVIEW) {
      throw new BadRequestException("Only a risk-held payment can be approved");
    }
    return this.activatePaidPayment(paymentId, {
      valId: payment.valId,
      bankTranId: payment.bankTranId,
      cardType: payment.cardType,
      riskLevel: payment.riskLevel,
      actorId,
    });
  }

  async cancelClinicPlan(user: User, when: "period_end" | "immediate") {
    if (!user.clinicId) throw new BadRequestException("No clinic on this account");
    if (user.role !== Role.DOCTOR && user.role !== Role.ADMIN) {
      throw new ForbiddenException("Only the clinic owner or a clinic admin can change the plan");
    }
    const sub = await this.prisma.subscription.findFirst({
      where: { clinicId: user.clinicId, status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE, SubscriptionStatus.PENDING] } },
      orderBy: { createdAt: "desc" },
    });
    if (!sub) throw new NotFoundException("No subscription to cancel");
    const updated = await this.prisma.subscription.update({
      where: { id: sub.id },
      data:
        when === "immediate" || sub.status !== SubscriptionStatus.ACTIVE
          ? { status: SubscriptionStatus.CANCELLED, cancelAtPeriodEnd: false }
          : { cancelAtPeriodEnd: true },
    });
    await clinicPlanChanged(this.realtime, sub.clinicId);
    await this.prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "subscription.clinic.cancel",
        entityType: "Subscription",
        entityId: sub.id,
        meta: { when },
      },
    });
    return updated;
  }

  private async markFailed(id: string, reason: string) {
    await this.prisma.billingPayment.update({
      where: { id },
      data: { status: BillingPaymentStatus.FAILED, failureReason: reason },
    });
  }
}
