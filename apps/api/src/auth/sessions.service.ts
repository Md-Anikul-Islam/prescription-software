import { Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import type { User } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import { topic } from "../realtime/signals";
import { resolveJwtSecret } from "./jwt-secret";
import { deviceName, hashToken, judge, newRefreshToken, nextToken, sessionIdOf } from "./session-token";

const DAY = 86_400_000;
export const SESSION_DAYS = 30;
/** Apps that know how to renew. Any other client gets one longer login, as before. */
export const APPS = ["doctor", "assistant", "admin"] as const;
export type AppName = (typeof APPS)[number];

export type SignIn = { accessToken: string; expiresInSec: number; refreshToken?: string };

/** Signed-in devices. PostgreSQL holds them, so a lost Redis signs nobody out. */
@Injectable()
export class SessionsService {
  private readonly log = new Logger(SessionsService.name);
  private readonly accessSec: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly realtime: RealtimeService,
  ) {
    this.accessSec = Math.max(60, Number(this.config.get("AUTH_ACCESS_TTL_SEC")) || 900);
  }

  private secret() {
    return resolveJwtSecret(this.config.get<string>("JWT_SECRET"), this.config.get<string>("NODE_ENV"));
  }

  private async access(user: { id: string; role: string }, sid: string, n: number): Promise<SignIn> {
    return { accessToken: await this.jwt.signAsync({ sub: user.id, role: user.role, sid, n }, { expiresIn: this.accessSec }), expiresInSec: this.accessSec };
  }

  async open(user: User, opts: { app?: AppName; userAgent?: string; replaces?: string }): Promise<SignIn> {
    // Signing in again on the same device ends its earlier session.
    if (opts.replaces) await this.closeByToken(opts.replaces);
    await this.prisma.session.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date(Date.now() - SESSION_DAYS * DAY) } } });

    const id = randomUUID();
    const refreshToken = opts.app ? newRefreshToken(id) : undefined;
    if (refreshToken) {
      await this.prisma.session.create({
        data: { id, userId: user.id, app: opts.app, deviceName: deviceName(opts.userAgent), tokenHash: hashToken(refreshToken), expiresAt: new Date(Date.now() + SESSION_DAYS * DAY) },
      });
      return { ...(await this.access(user, id, 0)), refreshToken };
    }
    // An app from before sessions: JWT_EXPIRES_IN (7 days), and it can still be signed out from here.
    const accessToken = await this.jwt.signAsync({ sub: user.id, role: user.role, sid: id, n: 0 });
    const { exp } = this.jwt.decode(accessToken) as { exp: number };
    await this.prisma.session.create({ data: { id, userId: user.id, deviceName: deviceName(opts.userAgent), expiresAt: new Date(exp * 1000) } });
    return { accessToken, expiresInSec: Math.floor(exp - Date.now() / 1000) };
  }

  /** A new access token, and the refresh token that replaces this one. */
  async refresh(token: string | undefined): Promise<Required<SignIn>> {
    const gone = new UnauthorizedException("Signed out — sign in again");
    const id = sessionIdOf(token);
    if (!id || !token) throw gone;
    const hash = hashToken(token);
    const next = nextToken(token, this.secret());

    // Two tries: another request may replace the token between reading and writing.
    for (let i = 0; i < 2; i++) {
      const s = await this.prisma.session.findUnique({ where: { id }, include: { user: { select: { id: true, role: true, isActive: true } } } });
      if (!s?.tokenHash || s.revokedAt || s.expiresAt <= new Date() || !s.user.isActive) throw gone;
      const verdict = judge(s, hash);
      if (verdict === "stolen") {
        this.log.warn(`Session ${id} ended: an old refresh token was used again`);
        await this.end([id]);
        throw gone;
      }
      if (verdict === "repeat") return { ...(await this.access(s.user, id, s.rotation)), refreshToken: next };
      const now = new Date();
      const done = await this.prisma.session.updateMany({
        where: { id, tokenHash: hash, revokedAt: null },
        data: { tokenHash: hashToken(next), previousHash: hash, rotation: s.rotation + 1, confirmed: false, rotatedAt: now, lastUsedAt: now, expiresAt: new Date(now.getTime() + SESSION_DAYS * DAY) },
      });
      if (done.count) return { ...(await this.access(s.user, id, s.rotation + 1)), refreshToken: next };
    }
    throw gone;
  }

  /** For every signed-in request. True while the session is open. */
  async alive(userId: string, sid: string, n: number | undefined): Promise<boolean> {
    const s = await this.prisma.session.findUnique({ where: { id: sid }, select: { userId: true, revokedAt: true, expiresAt: true, rotation: true, confirmed: true } });
    if (!s || s.userId !== userId || s.revokedAt || s.expiresAt <= new Date()) return false;
    // The device uses the newest token, so it did receive it: the one before is finished.
    if (!s.confirmed && s.rotation === n) {
      await this.prisma.session.updateMany({ where: { id: sid, rotation: n }, data: { confirmed: true } }).catch(() => undefined);
    }
    return true;
  }

  private async end(ids: string[]) {
    if (!ids.length) return;
    await this.prisma.session.updateMany({ where: { id: { in: ids }, revokedAt: null }, data: { revokedAt: new Date() } });
    this.realtime.publish(ids.map(topic.session), "signout");
  }

  async closeByToken(token: string): Promise<void> {
    const id = sessionIdOf(token);
    if (!id) return;
    const hash = hashToken(token);
    const s = await this.prisma.session.findFirst({ where: { id, OR: [{ tokenHash: hash }, { previousHash: hash }] }, select: { id: true } });
    if (s) await this.end([s.id]);
  }

  /** Signing out works with an access token that has run out, too. */
  async closeByAccess(header: string | undefined): Promise<void> {
    try {
      const { sid } = await this.jwt.verifyAsync<{ sid?: string }>((header || "").replace(/^Bearer /i, ""), { ignoreExpiration: true });
      if (sid) await this.end([sid]);
    } catch {
      /* not a token of ours */
    }
  }

  async closeAll(userId: string): Promise<number> {
    const open = await this.prisma.session.findMany({ where: { userId, revokedAt: null }, select: { id: true } });
    await this.end(open.map((s) => s.id));
    return open.length;
  }

  async list(userId: string, current?: string) {
    const rows = await this.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: "desc" },
      select: { id: true, app: true, deviceName: true, createdAt: true, lastUsedAt: true },
    });
    return rows.map((r) => ({ ...r, current: r.id === current }));
  }

  async close(userId: string, id: string): Promise<void> {
    const s = await this.prisma.session.findFirst({ where: { id, userId }, select: { id: true } });
    if (!s) throw new NotFoundException("This device is already signed out");
    await this.end([s.id]);
  }
}
