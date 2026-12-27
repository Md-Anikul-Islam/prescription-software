import { Body, Controller, Get, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Role, User } from "@prisma/client";
import { RateLimiter } from "../common/rate-limit";
import { AuthService } from "./auth.service";
import { LoginDto, RequestOtpDto, VerifyBmdcDto } from "./dto/login.dto";
import { RegisterClinicDto, RegisterStaffDto } from "./dto/register.dto";
import { UpdateMeDto } from "./dto/update-me.dto";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { Roles } from "./roles.decorator";
import { RolesGuard } from "./roles.guard";

const MIN = 60_000;

@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly limits: RateLimiter,
  ) {}

  /** Per-IP limits stay loose: a whole clinic often shares one address. */
  private limitIp(action: string, ip: string | undefined, limit: number, windowMs: number) {
    return this.limits.enforce(`${action}:ip:${ip || "unknown"}`, limit, windowMs, "Too many attempts from this network");
  }

  /** Public: register a clinic + owner + PENDING subscription. */
  @Post("register-clinic")
  async registerClinic(@Body() dto: RegisterClinicDto, @Req() req: { ip?: string }) {
    await this.limitIp("register", req.ip, 20, 60 * MIN);
    return this.auth.registerClinic(dto);
  }

  /** Public: join an active clinic as doctor or assistant via invite code. */
  @Post("register-staff")
  async registerStaff(@Body() dto: RegisterStaffDto, @Req() req: { ip?: string }) {
    await this.limitIp("register", req.ip, 20, 60 * MIN);
    return this.auth.registerStaff(dto);
  }

  /** Public: OTP + BMDC mode (demo vs live). */
  @Get("status")
  status() {
    return this.auth.authStatus();
  }

  /** Request SMS OTP (+ email when available). Console dry-run until notify credentials are set. */
  @Post("otp/request")
  async requestOtp(@Body() dto: RequestOtpDto, @Req() req: { ip?: string }) {
    await this.limitIp("otp", req.ip, 30, 15 * MIN);
    return this.auth.requestOtp(dto.phone, dto.email);
  }

  /**
   * Support inbox: ADMIN / SUPER_ADMIN can read OTP delivery logs
   * (codes are redacted to last 2 digits).
   */
  @Get("otp/logs")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  listOtpLogs(
    @Req() req: { user: User },
    @Query("take") take?: string,
    @Query("page") page?: string,
    @Query("phone") phone?: string,
    @Query("q") q?: string
  ) {
    return this.auth.listOtpLogs(
      {
        take: take ? Number(take) : 25,
        page: page ? Number(page) : 1,
        phone,
        q,
      },
      req.user,
    );
  }

  /** Check BMDC format / on-file match without logging in. */
  @Post("bmdc/verify")
  verifyBmdc(@Body() dto: VerifyBmdcDto) {
    return this.auth.verifyBmdcPublic(dto.bmdc, dto.phone);
  }

  @Post("login")
  async login(@Body() dto: LoginDto, @Req() req: { ip?: string }) {
    await this.limitIp("login", req.ip, 100, 15 * MIN);
    return this.auth.login(dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get("me")
  me(@Req() req: { user: User }) {
    return this.auth.me(req.user.id);
  }

  /** Self-service: name / email / specialty / avatar. Phone + BMDC stay locked. */
  @UseGuards(JwtAuthGuard)
  @Patch("me")
  updateMe(@Req() req: { user: User }, @Body() dto: UpdateMeDto) {
    return this.auth.updateMe(req.user.id, dto);
  }
}
