import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, randomInt } from "node:crypto";
import { MessageRetryService, otpText } from "../notify/message-retry.service";
import { NotifyService } from "../notify/notify.service";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { resolveJwtSecret } from "./jwt-secret";
import { MemoryOtpStore, RedisOtpStore, type OtpStore } from "./otp-store";

export type OtpMode = "demo" | "live";

/**
 * Login codes: kept in Redis (or memory without it), with a durable delivery log for admin support.
 * Sends SMS always; also email when the recipient has an email on file.
 */
@Injectable()
export class OtpService {
  private readonly log = new Logger(OtpService.name);
  private readonly store: OtpStore;
  private readonly ttlMs: number;

  constructor(
    private readonly config: ConfigService,
    private readonly notify: NotifyService,
    private readonly prisma: PrismaService,
    redis: RedisService,
    private readonly retry: MessageRetryService
  ) {
    this.ttlMs = Number(this.config.get("AUTH_OTP_TTL_SEC") || 300) * 1000;
    const limits = {
      ttlMs: this.ttlMs,
      maxAttempts: Number(this.config.get("AUTH_OTP_MAX_ATTEMPTS") || 5),
      maxSends: Number(this.config.get("AUTH_OTP_MAX_SENDS") || 5),
      windowMs: Number(this.config.get("AUTH_OTP_WINDOW_SEC") || 900) * 1000,
    };
    this.store = redis.client ? new RedisOtpStore(redis, limits) : new MemoryOtpStore(limits);
  }

  /** Codes are short, so a plain hash could be guessed: it is keyed with the server's secret. */
  private hash(phone: string, code: string) {
    const secret = resolveJwtSecret(this.config.get<string>("JWT_SECRET"), this.config.get<string>("NODE_ENV"));
    return createHmac("sha256", secret).update(`otp:${phone}:${code}`).digest("hex");
  }

  private async stored<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      this.log.error(`Login codes are unavailable: ${err instanceof Error ? err.message : err}`);
      throw new ServiceUnavailableException("Login codes are not available right now. Try again in a minute, or use your password.");
    }
  }

  mode(): OtpMode {
    const nodeEnv = this.config.get<string>("NODE_ENV") || process.env.NODE_ENV || "development";
    const m = (this.config.get<string>("AUTH_OTP_MODE") || "demo").toLowerCase();
    // Never allow global demo OTP bypass in production deploys.
    if (nodeEnv === "production") return "live";
    return m === "live" ? "live" : "demo";
  }

  demoCode(): string {
    return this.config.get<string>("AUTH_OTP_DEMO_CODE") || "123456";
  }

  normalizePhone(phone: string): string {
    const digits = String(phone || "").replace(/\D/g, "");
    if (!digits) return "";
    if (digits.startsWith("880") && digits.length >= 13) return `+${digits}`;
    if (digits.startsWith("0") && digits.length === 11) return `+880${digits.slice(1)}`;
    if (digits.length === 10 && digits.startsWith("1")) return `+880${digits}`;
    if (phone.trim().startsWith("+")) return `+${digits}`;
    return `+${digits}`;
  }

  async requestOtp(
    rawPhone: string,
    opts: { purpose?: string; emailHint?: string } = {}
  ): Promise<{
    ok: boolean;
    phone: string;
    emailSent?: boolean;
    expiresInSec: number;
    mode: OtpMode;
    channels: string[];
    dryRun: boolean;
    logId: string;
    demoHint?: string;
  }> {
    const phone = this.normalizePhone(rawPhone);
    if (!phone || phone.length < 11) {
      throw new BadRequestException("Valid mobile number required");
    }

    const now = Date.now();
    const may = await this.stored(() => this.store.begin(phone));
    if (may === "wait") throw new BadRequestException("Wait 30 seconds before requesting another OTP");
    if (may === "limit") throw new BadRequestException("Too many OTP requests — try again later");

    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ phone }, { phone: rawPhone.trim() }],
        isActive: true,
      },
    });
    // Login codes go only to the account email. A caller-supplied hint must not
    // redirect the OTP to another inbox.
    const email = (user?.email || "").trim() || null;

    const code = String(randomInt(100000, 999999));
    const expiresAt = new Date(now + this.ttlMs);
    const purpose = opts.purpose || "login";
    const ttlSec = Math.round(this.ttlMs / 1000);
    const body = otpText(purpose, code, ttlSec);

    const sms = await this.notify.send({ to: phone, channel: "sms", body });
    let emailResult: {
      ok: boolean;
      dryRun: boolean;
      provider?: string;
      error?: string;
      skipped: boolean;
    } = { ok: false, dryRun: true, skipped: true };

    if (email) {
      const em = await this.notify.send({
        to: email,
        channel: "email",
        body,
        meta: { subject: `Clinical OS verification code: ${code}` },
      });
      emailResult = {
        ok: em.ok,
        dryRun: em.dryRun,
        provider: em.provider,
        error: em.error,
        skipped: false,
      };
    }

    const logRow = await this.prisma.otpDeliveryLog.create({
      data: {
        purpose,
        phone,
        email,
        code,
        userId: user?.id,
        recipientName: user?.fullName,
        role: user?.role,
        expiresAt,
        smsOk: sms.ok,
        smsDryRun: sms.dryRun,
        smsProvider: sms.provider,
        smsError: sms.error,
        emailOk: emailResult.ok,
        emailDryRun: emailResult.dryRun,
        emailProvider: emailResult.provider,
        emailError: emailResult.error,
        emailSkipped: emailResult.skipped,
      },
    });

    await this.stored(() => this.store.put(phone, this.hash(phone, code), logRow.id));

    this.retry.otp(logRow.id, sms);
    if (!emailResult.skipped) this.retry.otp(logRow.id, { ...emailResult, provider: emailResult.provider ?? "email", channel: "email", to: email! });

    const channels = ["sms", ...(email ? ["email"] : [])];
    this.log.log(
      `OTP ${logRow.id} → phone=${phone} email=${email || "(none)"} channels=${channels.join("+")} mode=${this.mode()}`
    );

    return {
      ok: true,
      phone,
      emailSent: Boolean(email),
      expiresInSec: ttlSec,
      mode: this.mode(),
      channels,
      dryRun: sms.dryRun && (emailResult.skipped || emailResult.dryRun),
      logId: logRow.id,
      demoHint: this.mode() === "demo" ? `Demo also accepts ${this.demoCode()}` : undefined,
    };
  }

  /** True once for the right code. */
  async verify(rawPhone: string, otp: string): Promise<boolean> {
    const phone = this.normalizePhone(rawPhone);
    const code = String(otp || "").trim();
    if (!phone || !code) return false;

    // Demo: accept the configured demo code only after a prior requestOtp for this phone.
    const demo = this.mode() === "demo" && code === this.demoCode();
    const logId = await this.stored(() => this.store.take(phone, this.hash(phone, code), demo));
    if (logId == null) return false;
    void this.prisma.otpDeliveryLog.update({ where: { id: logId }, data: { consumedAt: new Date() } }).catch(() => undefined);
    return true;
  }

  async listLogs(
    opts: { take?: number; page?: number; phone?: string; q?: string; status?: string } = {},
    actor?: { role: string; clinicId: string | null },
  ) {
    const take = Math.min(Math.max(opts.take || 25, 1), 100);
    const page = Math.max(1, Number(opts.page) || 1);
    const skip = (page - 1) * take;
    const phone = opts.phone ? this.normalizePhone(opts.phone) : undefined;
    const q = (opts.q || "").trim();
    const clinicPhones =
      actor?.role === "ADMIN" && actor.clinicId
        ? (
            await this.prisma.user.findMany({
              where: { clinicId: actor.clinicId, phone: { not: null } },
              select: { phone: true },
            })
          )
            .map((u) => u.phone)
            .filter((p): p is string => Boolean(p))
        : null;
    const reveal = actor?.role === "SUPER_ADMIN" || (actor?.role === "ADMIN" && !actor.clinicId);
    const phoneFilter = phone
      ? clinicPhones && !clinicPhones.includes(phone)
        ? { phone: "__none__" }
        : { phone }
      : clinicPhones
        ? { phone: { in: clinicPhones.length ? clinicPhones : ["__none__"] } }
        : {};
    const status = String(opts.status || "all").toLowerCase();
    const nowDate = new Date();
    const statusWhere =
      status === "active"
        ? { consumedAt: null, expiresAt: { gt: nowDate } }
        : status === "used"
          ? { consumedAt: { not: null } }
          : status === "expired"
            ? { consumedAt: null, expiresAt: { lte: nowDate } }
            : {};
    const where = {
      AND: [
        phoneFilter,
        statusWhere,
        q
          ? {
              OR: [
                { phone: { contains: q } },
                { email: { contains: q, mode: "insensitive" as const } },
                { recipientName: { contains: q, mode: "insensitive" as const } },
                ...(reveal ? [{ code: { contains: q } }] : []),
              ],
            }
          : {},
      ],
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.otpDeliveryLog.count({ where }),
      this.prisma.otpDeliveryLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take,
        skip,
      }),
    ]);

    const now = Date.now();
    const items = rows.map((r) => {
      const raw = String(r.code || "");
      const code = reveal ? raw : raw ? `••••${raw.slice(-2)}` : "";
      const expired = r.expiresAt.getTime() < now;
      const active = !r.consumedAt && !expired;
      return {
        ...r,
        code,
        codeHint: code,
        expired,
        active,
      };
    });
    return {
      items,
      total,
      page,
      take,
      pageCount: Math.max(1, Math.ceil(total / take)),
    };
  }

  status() {
    return {
      mode: this.mode(),
      ttlSec: Math.round(this.ttlMs / 1000),
      demoCodeAccepted: this.mode() === "demo",
      demoCode: this.mode() === "demo" ? this.demoCode() : undefined,
      dualChannel: true,
    };
  }
}
