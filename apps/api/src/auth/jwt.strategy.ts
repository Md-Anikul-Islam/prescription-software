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

export type JwtPayload = {
  sub: string;
  role: string;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService
  ) {
    const secret = config.get<string>("JWT_SECRET") || "";
    const nodeEnv = config.get<string>("NODE_ENV") || process.env.NODE_ENV || "development";
    if ((!secret || secret === "dev-secret") && nodeEnv === "production") {
      throw new Error("JWT_SECRET must be set to a strong value in production");
    }
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret || "dev-secret",
    });
  }

  async validate(payload: JwtPayload) {
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || !user.isActive) {
      throw new UnauthorizedException("User inactive or missing");
    }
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
