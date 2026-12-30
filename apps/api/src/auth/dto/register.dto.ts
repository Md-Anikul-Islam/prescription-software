import { IsEmail, IsIn, IsOptional, IsString, MinLength } from "class-validator";

export class RegisterClinicDto {
  @IsString() clinicName!: string;
  @IsOptional() @IsString() clinicPhone?: string;
  @IsOptional() @IsString() clinicAddress?: string;

  @IsString() ownerFullName!: string;
  @IsOptional() @IsEmail() ownerEmail?: string;
  @IsString() ownerPhone!: string;
  @IsString() @MinLength(6) password!: string;
  /** Clinic owner role — doctor (default) or clinic admin */
  @IsOptional() @IsIn(["DOCTOR", "ADMIN"]) ownerRole?: "DOCTOR" | "ADMIN";
  @IsOptional() @IsString() bmdc?: string;
  @IsOptional() @IsString() specialty?: string;

  /** Chosen plan. A doctor owner who leaves this empty is placed on the Free tour plan. */
  @IsOptional() @IsString() @MinLength(1) planId?: string;
  @IsOptional() @IsString() paymentNote?: string;
  /** Optional agent / reseller code. Does not change clinic login. */
  @IsOptional() @IsString() referralCode?: string;
}

export class RegisterStaffDto {
  @IsString() inviteCode!: string;
  @IsIn(["DOCTOR", "ASSISTANT"]) role!: "DOCTOR" | "ASSISTANT";
  @IsString() fullName!: string;
  @IsOptional() @IsEmail() email?: string;
  @IsString() phone!: string;
  @IsString() @MinLength(6) password!: string;
  @IsOptional() @IsString() bmdc?: string;
  @IsOptional() @IsString() specialty?: string;
}
