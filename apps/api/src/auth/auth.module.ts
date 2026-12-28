import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import { NotifyModule } from "../notify/notify.module";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { BmdcService } from "./bmdc.service";
import { resolveJwtSecret } from "./jwt-secret";
import { JwtStrategy } from "./jwt.strategy";
import { OtpService } from "./otp.service";
import { SessionsService } from "./sessions.service";

@Module({
  imports: [
    PassportModule,
    NotifyModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        return {
          secret: resolveJwtSecret(config.get<string>("JWT_SECRET"), config.get<string>("NODE_ENV")),
          signOptions: {
            expiresIn: config.get<string>("JWT_EXPIRES_IN") || "7d",
          },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, SessionsService, OtpService, BmdcService, JwtStrategy],
  exports: [AuthService, SessionsService, OtpService, BmdcService, JwtModule],
})
export class AuthModule {}
