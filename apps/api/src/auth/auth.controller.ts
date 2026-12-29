import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import { Role, User } from "@prisma/client";
import type { Request, Response } from "express";
import { RateLimiter } from "../common/rate-limit";
import { AuthService } from "./auth.service";
import { LoginDto, RefreshDto, RequestOtpDto, VerifyBmdcDto } from "./dto/login.dto";
import { RegisterClinicDto, RegisterStaffDto } from "./dto/register.dto";
import { UpdateMeDto } from "./dto/update-me.dto";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { Roles } from "./roles.decorator";
import { RolesGuard } from "./roles.guard";
import { readCookie } from "./session-token";
import { SESSION_DAYS, SessionsService, type AppName } from "./sessions.service";

const MIN = 60_000;

/** One cookie for each app: on one computer they may share an address. */
const cookieName = (app: AppName) => `cos_rt_${app}`;

/** Set by browsers, on every POST. */
const fromHttps = (req: Request) => (req.headers.origin ? req.headers.origin.startsWith("https:") : (process.env.NODE_ENV || "").toLowerCase() === "production");

function setCookie(req: Request, res: Response, app: AppName, token: string) {
  // Strict: another site can never make a browser renew a login.
  res.cookie(cookieName(app), token, { httpOnly: true, secure: fromHttps(req), sameSite: "strict", path: "/", maxAge: SESSION_DAYS * 86_400_000 });
}

@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly limits: RateLimiter,
    private readonly sessions: SessionsService,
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
    @Query("q") q?: string,
    @Query("status") status?: string
  ) {
    return this.auth.listOtpLogs(
      {
        take: take ? Number(take) : 25,
        page: page ? Number(page) : 1,
        phone,
        q,
        status,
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
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.limitIp("login", req.ip, 100, 15 * MIN);
    // The page and the API are on unrelated domains, so the browser would drop the cookie:
    // one longer login instead of a sign-out every 15 minutes.
    if (dto.keep !== "token" && req.headers["sec-fetch-site"] === "cross-site") dto.app = undefined;
    const replaces = dto.app ? readCookie(req.headers.cookie, cookieName(dto.app)) : undefined;
    const { refreshToken, ...out } = await this.auth.login(dto, { userAgent: req.headers["user-agent"], replaces });
    if (!dto.app || !refreshToken) return out;
    if (dto.keep === "token") return { ...out, refreshToken };
    setCookie(req, res, dto.app, refreshToken);
    return out;
  }

  /** A new access token for a signed-in device. 401 only when it is really signed out. */
  @Post("refresh")
  @HttpCode(200)
  async refresh(@Body() dto: RefreshDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { refreshToken, ...out } = await this.sessions.refresh(dto.refreshToken ?? readCookie(req.headers.cookie, cookieName(dto.app)));
    // The token goes back only the way it came, so a page's scripts can never get it out of the cookie.
    if (dto.refreshToken) return { ...out, refreshToken };
    setCookie(req, res, dto.app, refreshToken);
    return out;
  }

  /** Signs this device out. Works with a login that has run out. */
  @Post("logout")
  @HttpCode(200)
  async logout(@Req() req: Request) {
    await this.sessions.closeByAccess(req.headers.authorization);
    return { ok: true };
  }

  @UseGuards(JwtAuthGuard)
  @Post("logout-all")
  @HttpCode(200)
  async logoutAll(@Req() req: { user: User }) {
    return { ok: true, devices: await this.sessions.closeAll(req.user.id) };
  }

  /** The devices this user is signed in on. */
  @UseGuards(JwtAuthGuard)
  @Get("sessions")
  listSessions(@Req() req: { user: User; sid?: string }) {
    return this.sessions.list(req.user.id, req.sid);
  }

  @UseGuards(JwtAuthGuard)
  @Delete("sessions/:id")
  async closeSession(@Req() req: { user: User }, @Param("id") id: string) {
    await this.sessions.close(req.user.id, id);
    return { ok: true };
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
