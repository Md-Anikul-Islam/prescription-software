import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { CompanyJourneyStatus, CompanyLeadSource, Prisma, Role, SubscriptionStatus } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import {
  assertClinicSubscriptionAllowsLogin,
  getActiveClinicSubscription,
} from "../billing/billing.module";
import { ensurePlanCatalog } from "../billing/plan-catalog";
import { DEFAULT_CHAMBER_NAME, FREE_PLAN_ID, inviteCode } from "../billing/plan-features";
import { hashCheckoutToken, newCheckoutToken } from "../billing/sslcommerz";
import { RateLimiter } from "../common/rate-limit";
import { PrismaService } from "../prisma/prisma.service";
import { BmdcService } from "./bmdc.service";
import { LoginDto } from "./dto/login.dto";
import { RegisterClinicDto, RegisterStaffDto } from "./dto/register.dto";
import { UpdateMeDto } from "./dto/update-me.dto";
import { OtpService } from "./otp.service";
import { SessionsService } from "./sessions.service";

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly otp: OtpService,
    private readonly bmdc: BmdcService,
    private readonly limits: RateLimiter
  ) {}

  requestOtp(phone: string, emailHint?: string) {
    return this.otp.requestOtp(phone, { purpose: "login", emailHint });
  }

  listOtpLogs(
    opts: { take?: number; page?: number; phone?: string; q?: string; status?: string },
    actor?: { role: string; clinicId: string | null },
  ) {
    return this.otp.listLogs(opts, actor);
  }

  authStatus() {
    return {
      otp: this.otp.status(),
      bmdc: this.bmdc.status(),
    };
  }

  async verifyBmdcPublic(bmdc: string, phone?: string) {
    let expected: string | null | undefined;
    if (phone) {
      const normalized = this.otp.normalizePhone(phone);
      const user = await this.prisma.user.findFirst({
        where: {
          OR: [{ phone }, { phone: normalized }],
          role: Role.DOCTOR,
        },
      });
      expected = user?.bmdcNumber;
    }
    return this.bmdc.verify(bmdc, expected);
  }

  async login(dto: LoginDto, device: { userAgent?: string; replaces?: string } = {}) {
    const phoneNormalized = dto.phone ? this.otp.normalizePhone(dto.phone) : undefined;

    // OTP is bound to the account phone. Looking up by email OR phone let a
    // caller pair a victim email with an attacker phone + OTP.
    const user = dto.otp
      ? dto.phone
        ? await this.prisma.user.findFirst({
            where: {
              isActive: true,
              OR: [{ phone: dto.phone }, ...(phoneNormalized ? [{ phone: phoneNormalized }] : [])],
            },
          })
        : null
      : await this.prisma.user.findFirst({
          where: {
            OR: [
              dto.email ? { email: dto.email } : undefined,
              dto.phone ? { phone: dto.phone } : undefined,
              phoneNormalized ? { phone: phoneNormalized } : undefined,
            ].filter(Boolean) as { email?: string; phone?: string }[],
            isActive: true,
          },
        });

    if (!user) throw new UnauthorizedException("Invalid credentials");
    if (dto.otp && dto.email && user.email && dto.email.trim().toLowerCase() !== user.email.toLowerCase()) {
      throw new UnauthorizedException("Invalid credentials");
    }

    if (dto.otp) {
      const phoneForOtp = user.phone || phoneNormalized || dto.phone || "";
      if (!(await this.otp.verify(phoneForOtp, dto.otp))) {
        throw new UnauthorizedException("Invalid or expired OTP");
      }

      // Doctors must present a BMDC that matches file + verification mode
      if (user.role === Role.DOCTOR) {
        if (!dto.bmdc?.trim()) {
          throw new UnauthorizedException("BMDC verification failed");
        }
        const bmdcInput = dto.bmdc;
        const check = await this.bmdc.verify(bmdcInput, user.bmdcNumber);
        if (!check.ok) {
          throw new UnauthorizedException(check.reason || "BMDC verification failed");
        }
        if (!user.bmdcVerifiedAt) {
          await this.prisma.user.update({
            where: { id: user.id },
            data: {
              bmdcNumber: check.normalized || user.bmdcNumber,
              bmdcVerifiedAt: new Date(),
            },
          });
          user.bmdcVerifiedAt = new Date();
          if (check.normalized) user.bmdcNumber = check.normalized;
        }
      }
    } else if (dto.password) {
      // Keyed by account, so writing the phone another way does not give more tries.
      const tries = `login:user:${user.id}`;
      await this.limits.enforce(tries, 10, 15 * 60_000, "Too many wrong passwords");
      if (!user.passwordHash || !(await bcrypt.compare(dto.password, user.passwordHash))) {
        throw new UnauthorizedException("Invalid credentials");
      }
      await this.limits.clear(tries);
      // Trusted-PC password unlock still binds BMDC when the client sends it.
      if (user.role === Role.DOCTOR) {
        const bmdcInput = dto.bmdc || user.bmdcNumber || "";
        if (bmdcInput) {
          const check = await this.bmdc.verify(bmdcInput, user.bmdcNumber);
          if (!check.ok) {
            throw new UnauthorizedException(check.reason || "BMDC verification failed");
          }
        }
      }
    } else {
      throw new UnauthorizedException("Password or OTP required");
    }

    try {
      // Store signup creates the doctor immediately (PENDING plan) — allow login so they can open Profile.
      await assertClinicSubscriptionAllowsLogin(this.prisma, user);
    } catch (err) {
      const msg = err instanceof BadRequestException ? err.message : "Subscription inactive";
      throw new UnauthorizedException(msg);
    }

    return {
      ...(await this.sessions.open(user, { app: dto.app, ...device })),
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
        fullName: user.fullName,
        role: user.role,
        clinicId: user.clinicId,
        bmdcNumber: user.bmdcNumber,
        bmdcVerifiedAt: user.bmdcVerifiedAt,
      },
      auth: this.authStatus(),
    };
  }

  async registerClinic(dto: RegisterClinicDto) {
    const ownerRole = dto.ownerRole === "ADMIN" ? Role.ADMIN : Role.DOCTOR;
    await ensurePlanCatalog(this.prisma);
    const requestedPlanId = (dto.planId || "").trim();
    const planId = requestedPlanId || (ownerRole === Role.DOCTOR ? FREE_PLAN_ID : "");
    const plan = await this.prisma.subscriptionPlan.findFirst({
      where: { id: planId, isActive: true },
    });
    if (!plan) {
      throw new BadRequestException(
        !requestedPlanId && ownerRole === Role.DOCTOR
          ? "Free plan is not available"
          : "Invalid or inactive plan"
      );
    }

    const phone = this.otp.normalizePhone(dto.ownerPhone);
    if (!phone) throw new BadRequestException("Valid owner mobile required");

    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [
          { phone },
          dto.ownerEmail ? { email: dto.ownerEmail.trim() } : undefined,
        ].filter(Boolean) as { phone?: string; email?: string }[],
      },
    });
    if (existing) throw new BadRequestException("Phone or email already registered");

    if (ownerRole === Role.DOCTOR) {
      const bmdc = (dto.bmdc || "").trim();
      if (!bmdc) throw new BadRequestException("BMDC number required for doctor owners");
      const check = await this.bmdc.verify(bmdc);
      if (!check.ok) throw new BadRequestException(check.reason || "Invalid BMDC");
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const checkoutToken = newCheckoutToken();
    const checkoutTokenHash = hashCheckoutToken(checkoutToken);
    const checkoutTokenExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const freePlan = plan.priceBdt === 0;
    const trialDays = freePlan ? 0 : Math.max(0, plan.trialDays || 0);
    const trialStart = freePlan || trialDays > 0 ? new Date() : null;
    const trialEnd = !freePlan && trialStart ? new Date(trialStart.getTime() + trialDays * 24 * 60 * 60 * 1000) : null;
    let code = "";
    for (let i = 0; i < 8; i += 1) {
      code = inviteCode();
      const clash = await this.prisma.clinic.findUnique({ where: { inviteCode: code } });
      if (!clash) break;
      code = "";
    }
    if (!code) {
      throw new BadRequestException("Could not allocate a unique clinic invite code — try again");
    }

    const referral = (dto.referralCode || "").trim().toUpperCase();
    const agent = referral
      ? await this.prisma.user.findFirst({
          where: { referralCode: referral, role: Role.AGENT, isActive: true },
          select: { id: true, referralCode: true },
        })
      : null;
    if (referral && !agent) throw new BadRequestException("Referral code not found");

    let result;
    try {
      result = await this.prisma.$transaction(async (tx) => {
      const owner = await tx.user.create({
        data: {
          fullName: dto.ownerFullName.trim(),
          phone,
          email: dto.ownerEmail?.trim() || null,
          passwordHash,
          role: ownerRole,
          bmdcNumber: ownerRole === Role.DOCTOR ? dto.bmdc?.trim() : null,
          bmdcVerifiedAt: ownerRole === Role.DOCTOR ? new Date() : null,
          specialty: dto.specialty?.trim() || "general",
          isActive: true,
        },
      });
      const clinic = await tx.clinic.create({
        data: {
          name: dto.clinicName.trim(),
          phone: dto.clinicPhone?.trim() || phone,
          address: dto.clinicAddress?.trim() || null,
          inviteCode: code,
          ownerUserId: owner.id,
        },
      });
      await tx.user.update({
        where: { id: owner.id },
        data: { clinicId: clinic.id },
      });
      if (ownerRole === Role.DOCTOR) {
        const chamber = await tx.chamber.create({
          data: { name: DEFAULT_CHAMBER_NAME },
        });
        await tx.userChamber.create({
          data: { userId: owner.id, chamberId: chamber.id },
        });
      }
      const subscription = await tx.subscription.create({
        data: {
          clinicId: clinic.id,
          planId: plan.id,
          status: freePlan || trialDays > 0 ? SubscriptionStatus.ACTIVE : SubscriptionStatus.PENDING,
          currentPeriodStart: trialStart,
          currentPeriodEnd: trialEnd,
          activatedAt: trialStart,
          paymentNote:
            dto.paymentNote?.trim() ||
            (freePlan
              ? "Free plan"
              : trialDays > 0
                ? `${trialDays}-day trial — pay before it ends to keep the clinic active`
                : null),
          checkoutTokenHash,
          checkoutTokenExpiresAt,
        },
        include: { plan: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: owner.id,
          action: "user.create",
          entityType: "User",
          entityId: owner.id,
          meta: { via: "store.register-clinic", role: owner.role },
        },
      });
      await tx.companyDoctor.create({
        data: {
          doctorName: owner.fullName,
          clinicName: clinic.name,
          phone: owner.phone,
          email: owner.email,
          clinicId: clinic.id,
          status: trialDays > 0 || freePlan ? CompanyJourneyStatus.TRIAL : CompanyJourneyStatus.LEAD,
          source: agent ? CompanyLeadSource.AGENT : CompanyLeadSource.STORE,
          ownerId: agent?.id || null,
          referralCode: agent?.referralCode || null,
          nextAction: trialDays > 0 || freePlan ? "Call on days 2, 7, and 12" : "Call and book a demo",
          trialStartedAt: trialDays > 0 || freePlan ? new Date() : null,
        },
      });
      return { owner, clinic, subscription };
    });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictException("Phone or email already registered");
      }
      throw err;
    }

    return {
      ok: true,
      status: result.subscription.status,
      message: freePlan
        ? "Clinic registered on the Free plan. This plan is a tour: you can look around, and clinical work needs a paid plan. Sign in on the doctor app with your phone + BMDC."
        : trialDays > 0
          ? `Clinic registered on a ${trialDays}-day trial. Pay with SSLCommerz before the trial ends to keep the plan active.`
          : "Clinic registered — your doctor profile is ready. Pay with SSLCommerz to activate the plan, or sign in on the doctor app with your phone + BMDC.",
      clinic: {
        id: result.clinic.id,
        name: result.clinic.name,
        inviteCode: result.clinic.inviteCode,
      },
      subscription: {
        id: result.subscription.id,
        status: result.subscription.status,
        checkoutToken,
        plan: {
          id: plan.id,
          name: plan.name,
          priceBdt: plan.priceBdt,
          intervalMonths: plan.intervalMonths,
        },
      },
      owner: {
        id: result.owner.id,
        fullName: result.owner.fullName,
        role: result.owner.role,
        phone: result.owner.phone,
        clinicId: result.clinic.id,
      },
    };
  }

  async registerStaff(dto: RegisterStaffDto) {
    const code = dto.inviteCode.trim().toUpperCase();
    const clinic = await this.prisma.clinic.findUnique({ where: { inviteCode: code } });
    if (!clinic) throw new BadRequestException("Invalid clinic invite code");

    const active = await getActiveClinicSubscription(this.prisma, clinic.id);
    if (!active) {
      throw new BadRequestException(
        "Clinic subscription is not active yet — complete SSLCommerz payment to activate the clinic"
      );
    }

    const phone = this.otp.normalizePhone(dto.phone);
    if (!phone) throw new BadRequestException("Valid mobile required");
    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [
          { phone },
          dto.email ? { email: dto.email.trim() } : undefined,
        ].filter(Boolean) as { phone?: string; email?: string }[],
      },
    });
    if (existing) throw new BadRequestException("Phone or email already registered");

    const role = dto.role === "ASSISTANT" ? Role.ASSISTANT : Role.DOCTOR;
    if (role === Role.DOCTOR) {
      const bmdc = (dto.bmdc || "").trim();
      if (!bmdc) throw new BadRequestException("BMDC number required for doctors");
      const check = await this.bmdc.verify(bmdc);
      if (!check.ok) throw new BadRequestException(check.reason || "Invalid BMDC");
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    let user;
    try {
      user = await this.prisma.user.create({
        data: {
          fullName: dto.fullName.trim(),
          phone,
          email: dto.email?.trim() || null,
          passwordHash,
          role,
          clinicId: clinic.id,
          bmdcNumber: role === Role.DOCTOR ? dto.bmdc?.trim() : null,
          bmdcVerifiedAt: role === Role.DOCTOR ? new Date() : null,
          specialty: dto.specialty?.trim() || "general",
          isActive: true,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictException("Phone or email already registered");
      }
      throw err;
    }
    let chamber = await this.prisma.chamber.findFirst({
      where: {
        isActive: true,
        users: { some: { user: { clinicId: clinic.id } } },
      },
      select: { id: true },
    });
    if (!chamber) {
      chamber = await this.prisma.chamber.create({
        data: { name: DEFAULT_CHAMBER_NAME },
        select: { id: true },
      });
    }
    await this.prisma.userChamber.create({
      data: { userId: user.id, chamberId: chamber.id },
    });
    await this.prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "user.create",
        entityType: "User",
        entityId: user.id,
        meta: { via: "store.register-staff", role: user.role, clinicId: clinic.id, chamberId: chamber.id },
      },
    });

    return {
      ok: true,
      message:
        role === Role.DOCTOR
          ? "Joined clinic — your doctor profile is ready. Sign in on the doctor app with phone + BMDC."
          : "Joined clinic — sign in on the assistant app with email + password.",
      clinic: { id: clinic.id, name: clinic.name, inviteCode: clinic.inviteCode },
      user: { id: user.id, fullName: user.fullName, role: user.role, phone: user.phone },
    };
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        chambers: { include: { chamber: true } },
        clinic: { select: { id: true, name: true, inviteCode: true } },
      },
    });
    if (!user) throw new UnauthorizedException();
    const { passwordHash: _, clinic, ...safe } = user;
    const showInvite = user.role === Role.DOCTOR || user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN;
    return {
      ...safe,
      clinic: clinic
        ? { id: clinic.id, name: clinic.name, ...(showInvite ? { inviteCode: clinic.inviteCode } : {}) }
        : clinic,
    };
  }

  /**
   * Doctor/self profile update. Phone, BMDC, role, clinic stay locked —
   * those go through admin / re-verification flows.
   */
  async updateMe(userId: string, dto: UpdateMeDto) {
    const existing = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!existing) throw new UnauthorizedException();

    const data: Prisma.UserUpdateInput = {};
    if (dto.fullName !== undefined) {
      const name = dto.fullName.trim();
      if (name.length < 2) throw new BadRequestException("Name is too short");
      data.fullName = name;
    }
    if (dto.specialty !== undefined) {
      data.specialty = dto.specialty.trim() || "general";
    }
    if (dto.avatarUrl !== undefined) {
      const raw = dto.avatarUrl == null ? "" : String(dto.avatarUrl).trim();
      if (!raw) {
        data.avatarUrl = null;
      } else if (raw.startsWith("data:image/") || /^https?:\/\//i.test(raw)) {
        data.avatarUrl = raw;
      } else {
        throw new BadRequestException("Avatar must be an image data URL or https link");
      }
    }
    if (dto.email !== undefined) {
      const email = dto.email.trim();
      if (!email) {
        data.email = null;
      } else {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new BadRequestException("Enter a valid email address");
        }
        const clash = await this.prisma.user.findFirst({
          where: {
            email: { equals: email, mode: "insensitive" },
            id: { not: userId },
          },
          select: { fullName: true, role: true },
        });
        if (clash) {
          throw new ConflictException(
            `Email “${email}” is already used by ${clash.fullName} (${clash.role})`
          );
        }
        data.email = email;
      }
    }

    if (!Object.keys(data).length) {
      return this.me(userId);
    }

    try {
      await this.prisma.user.update({ where: { id: userId }, data });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictException("That email is already registered to another user");
      }
      throw err;
    }

    await this.prisma.auditLog.create({
      data: {
        actorId: userId,
        action: "user.profile.update",
        entityType: "User",
        entityId: userId,
        meta: { fields: Object.keys(dto) },
      },
    });

    return this.me(userId);
  }
}
