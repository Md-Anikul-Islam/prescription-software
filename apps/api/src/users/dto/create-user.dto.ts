import { Role } from "@prisma/client";
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MinLength,
} from "class-validator";

export class CreateUserDto {
  @IsString()
  fullName!: string;

  @IsEnum(Role)
  role!: Role;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;

  @IsOptional()
  @IsString()
  bmdcNumber?: string;

  /** Clinical discipline (medicine favorites key), e.g. general / cardiology / pediatrics */
  @IsOptional()
  @IsString()
  specialty?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** Sales manager sees every company lead. */
  @IsOptional()
  @IsBoolean()
  companyManager?: boolean;

  /** Agent referral code. Empty means the API assigns one. */
  @IsOptional()
  @IsString()
  referralCode?: string;

  /** Chambers this staff member may work in (doctors / assistants). */
  @IsOptional()
  @IsArray()
  @IsUUID("4", { each: true })
  chamberIds?: string[];
}

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  @MinLength(6)
  password?: string;

  @IsOptional()
  @IsString()
  bmdcNumber?: string;

  @IsOptional()
  @IsString()
  specialty?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  companyManager?: boolean;

  @IsOptional()
  @IsString()
  referralCode?: string;

  /** When set, replaces all chamber assignments for this user. */
  @IsOptional()
  @IsArray()
  @IsUUID("4", { each: true })
  chamberIds?: string[];
}
