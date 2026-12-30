import {
  All,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { IsIn, IsOptional, IsString, MinLength } from "class-validator";
import { Role, User } from "@prisma/client";
import type { Response } from "express";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { PrismaService } from "../prisma/prisma.service";
import { BillingCheckoutService } from "./billing-checkout.service";

class CheckoutDto {
  @IsOptional() @IsString() planId?: string;
  @IsOptional() @IsIn(["store", "doctor"]) returnTo?: "store" | "doctor";
}

class GuestCheckoutDto {
  @IsString() subscriptionId!: string;
  @IsString() @MinLength(16) checkoutToken!: string;
  @IsOptional() @IsString() planId?: string;
}

class CancelPlanDto {
  @IsOptional() @IsIn(["period_end", "immediate"]) when?: "period_end" | "immediate";
}

class ReviewDto {
  @IsOptional() @IsString() note?: string;
}

@Controller("billing")
export class BillingCheckoutController {
  constructor(
    private readonly checkout: BillingCheckoutService,
    private readonly prisma: PrismaService
  ) {}

  @Get("gateway")
  gateway() {
    return this.checkout.gatewayPublic();
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  me(@Req() req: { user: User }) {
    return this.checkout.clinicSnapshot(req.user);
  }

  @Post("checkout")
  @UseGuards(JwtAuthGuard)
  checkoutMine(@Req() req: { user: User }, @Body() dto: CheckoutDto) {
    return this.checkout.startAuthenticatedCheckout(req.user, dto.planId, dto.returnTo || "doctor");
  }

  @Post("checkout/guest")
  checkoutGuest(@Body() dto: GuestCheckoutDto) {
    return this.checkout.startGuestCheckout(dto.subscriptionId, dto.checkoutToken, dto.planId);
  }

  @Post("me/cancel")
  @UseGuards(JwtAuthGuard)
  cancelMine(@Req() req: { user: User }, @Body() dto: CancelPlanDto) {
    return this.checkout.cancelClinicPlan(req.user, dto.when || "period_end");
  }

  @Get("payments")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.BILLING)
  async listPayments(@Query("status") status?: string) {
    const st = status?.toUpperCase();
    const allowed = ["INITIATED", "PENDING", "PAID", "FAILED", "CANCELLED", "EXPIRED", "REVIEW"];
    return this.prisma.billingPayment.findMany({
      where: st && allowed.includes(st) ? { status: st as never } : {},
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        clinic: { select: { id: true, name: true, inviteCode: true } },
        plan: { select: { id: true, name: true, priceBdt: true } },
        invoice: { select: { number: true, status: true } },
      },
    });
  }

  @Post("payments/:id/approve-review")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.BILLING)
  async approveReview(@Req() req: { user: User }, @Param("id") id: string, @Body() _dto: ReviewDto) {
    return this.checkout.approveReviewedPayment(id, req.user.id);
  }

  @All("sslcommerz/success")
  async success(@Req() req: GatewayReq, @Res() res: Response) {
    const out = await this.checkout.handleGatewayReturn("success", gatewayFields(req));
    return res.redirect(303, out.redirect || "/");
  }

  @All("sslcommerz/fail")
  async fail(@Req() req: GatewayReq, @Res() res: Response) {
    const out = await this.checkout.handleGatewayReturn("fail", gatewayFields(req));
    return res.redirect(303, out.redirect || "/");
  }

  @All("sslcommerz/cancel")
  async cancel(@Req() req: GatewayReq, @Res() res: Response) {
    const out = await this.checkout.handleGatewayReturn("cancel", gatewayFields(req));
    return res.redirect(303, out.redirect || "/");
  }

  @All("sslcommerz/ipn")
  async ipn(@Req() req: GatewayReq, @Res() res: Response) {
    const out = await this.checkout.handleGatewayReturn("ipn", gatewayFields(req));
    res.status(200).type("text/plain").send(out.ok ? "OK" : "IGNORED");
  }
}

type GatewayReq = {
  body?: Record<string, unknown>;
  query?: Record<string, unknown>;
};

function gatewayFields(req: GatewayReq): Record<string, unknown> {
  return { ...(req.query || {}), ...(req.body || {}) };
}
