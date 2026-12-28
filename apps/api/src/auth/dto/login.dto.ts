import { APPS, type AppName } from "../sessions.service";
import { IsEmail, IsIn, IsOptional, IsString, MinLength } from "class-validator";

export class LoginDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  @MinLength(4)
  password?: string;

  /** OTP from POST /auth/otp/request (demo mode also accepts AUTH_OTP_DEMO_CODE) */
  @IsOptional()
  @IsString()
  otp?: string;

  /** Doctor BMDC registration — verified on doctor OTP login */
  @IsOptional()
  @IsString()
  bmdc?: string;

  /** The app signing in, when it can renew its login. Without it: one longer login, as before. */
  @IsOptional()
  @IsIn([...APPS])
  app?: AppName;

  /** "token" = the app keeps the refresh token itself (desktop). Otherwise it is a cookie scripts cannot read. */
  @IsOptional()
  @IsIn(["cookie", "token"])
  keep?: "cookie" | "token";
}

export class RefreshDto {
  @IsIn([...APPS])
  app!: AppName;

  /** Desktop only; browsers send the cookie. */
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

export class RequestOtpDto {
  @IsString()
  phone!: string;

  /** Optional email override when not on the user record */
  @IsOptional()
  @IsString()
  email?: string;
}

export class ListOtpLogsDto {
  @IsOptional()
  @IsString()
  take?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  q?: string;
}

export class VerifyBmdcDto {
  @IsString()
  bmdc!: string;

  @IsOptional()
  @IsString()
  phone?: string;
}
