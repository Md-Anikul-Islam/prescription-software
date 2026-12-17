import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";

/** Self-service profile fields. Phone / BMDC / role stay locked. */
export class UpdateMeDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  specialty?: string;

  /** Data URL or https URL; empty string clears. Cap keeps payloads under ~1 MB. */
  @IsOptional()
  @IsString()
  @MaxLength(1_200_000)
  avatarUrl?: string | null;
}
