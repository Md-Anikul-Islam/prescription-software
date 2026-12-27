import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PassportStrategy } from "@nestjs/passport";
import { ExtractJwt, Strategy } from "passport-jwt";
import { assertClinicSubscriptionAllowsLogin } from "../billing/billing.module";
import { PrismaService } from "../prisma/prisma.service";
import { resolveJwtSecret } from "./jwt-secret";
import { SessionsService } from "./sessions.service";

export type JwtPayload = {
  sub: string;
  role: string;
  /** The session, and which of its tokens this is. Missing in logins from before sessions. */
  sid?: string;
  n?: number;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      passReqToCallback: true,
      secretOrKey: resolveJwtSecret(config.get<string>("JWT_SECRET"), config.get<string>("NODE_ENV")),
    });
  }

  async validate(req: { sid?: string }, payload: JwtPayload) {
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.isActive) {
      throw new UnauthorizedException("User inactive or missing");
    }
    // Without a session it is a login from before them: it runs out by itself within 7 days.
    if (payload.sid && !(await this.sessions.alive(user.id, payload.sid, payload.n))) {
      throw new UnauthorizedException("Signed out — sign in again");
    }
    req.sid = payload.sid;
    try {
      // PENDING / PAST_DUE may sign in and pay. Clinical routes are gated by SubscriptionActiveInterceptor.
      await assertClinicSubscriptionAllowsLogin(this.prisma, user);
    } catch (err) {
      const msg =
        err instanceof BadRequestException
          ? err.message
          : "Clinic subscription inactive";
      throw new UnauthorizedException(msg);
    }
    return user;
  }
}
