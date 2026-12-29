import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from "class-validator";
import { Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { VisitFeesService } from "./visit-fees.service";
import { PrismaService } from "../prisma/prisma.service";
import { assertFeature } from "../org/feature-locks";
import { loadEffectiveOrgControls } from "../org/org.module";

class SettingsDto {
  @IsIn(["DOCTOR", "ASSISTANT"]) manager!: string;
}

class CollectDto {
  @IsUUID() chamberId!: string;
  @IsUUID() queueItemId!: string;
  @IsOptional() @IsUUID() doctorId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) feeBdt?: number;
  @Type(() => Number) @IsInt() @Min(0) tenderedBdt!: number;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

class DayCloseDto {
  @IsUUID() chamberId!: string;
  @IsOptional() @IsUUID() doctorId?: string;
  @IsOptional() @IsString() day?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

class ReopenDto {
  @IsUUID() chamberId!: string;
  @IsOptional() @IsString() day?: string;
}

class VoidDto {
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

type Authed = { user: User };

@Controller("visit-fees")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.DOCTOR, Role.ASSISTANT)
class VisitFeesController {
  constructor(
    private readonly fees: VisitFeesService,
    private readonly prisma: PrismaService,
  ) {}

  private async assertFees(user: User) {
    assertFeature(await loadEffectiveOrgControls(this.prisma, user), "visitFees", "Visit fees are locked by Super Admin or your clinic plan");
  }

  private async assertDayClose(user: User) {
    await this.assertFees(user);
    assertFeature(await loadEffectiveOrgControls(this.prisma, user), "dayClose", "Day close is locked by Super Admin or your clinic plan");
  }

  @Get("settings")
  settings(@Req() req: Authed, @Query("chamberId") chamberId?: string) {
    return this.fees.getSettings(req.user, chamberId);
  }

  @Put("settings")
  @Roles(Role.DOCTOR)
  async saveSettings(@Req() req: Authed, @Body() body: SettingsDto) {
    await this.assertFees(req.user);
    return this.fees.saveSettings(req.user, body.manager);
  }

  @Get("desk")
  desk(
    @Req() req: Authed,
    @Query("chamberId") chamberId?: string,
    @Query("doctorId") doctorId?: string,
    @Query("day") day?: string,
  ) {
    return this.fees.desk(req.user, String(chamberId || ""), doctorId, day);
  }

  @Post("collect")
  async collect(@Req() req: Authed, @Body() body: CollectDto) {
    await this.assertFees(req.user);
    return this.fees.collect(req.user, body);
  }

  @Get("receipts")
  @Roles(Role.DOCTOR)
  receipts(
    @Req() req: Authed,
    @Query("chamberId") chamberId?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("status") status?: string,
  ) {
    return this.fees.listReceipts(req.user, { chamberId, from, to, status });
  }

  @Get("receipts/:id")
  receipt(@Req() req: Authed, @Param("id") id: string) {
    return this.fees.getReceipt(req.user, id);
  }

  @Post("receipts/:id/void")
  @Roles(Role.DOCTOR)
  async voidReceipt(@Req() req: Authed, @Param("id") id: string, @Body() body: VoidDto) {
    await this.assertFees(req.user);
    return this.fees.voidReceipt(req.user, id, body.reason);
  }

  @Post("day-close")
  async closeDay(@Req() req: Authed, @Body() body: DayCloseDto) {
    await this.assertDayClose(req.user);
    return this.fees.closeDay(req.user, body);
  }

  @Post("day-close/reopen")
  @Roles(Role.DOCTOR)
  async reopen(@Req() req: Authed, @Body() body: ReopenDto) {
    await this.assertDayClose(req.user);
    return this.fees.reopenDay(req.user, body);
  }

  @Get("day-closes")
  @Roles(Role.DOCTOR)
  dayCloses(
    @Req() req: Authed,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("chamberId") chamberId?: string,
  ) {
    return this.fees.listDayCloses(req.user, { from, to, chamberId });
  }

  @Get("income")
  @Roles(Role.DOCTOR)
  income(
    @Req() req: Authed,
    @Query("period") period?: string,
    @Query("on") on?: string,
    @Query("chamberId") chamberId?: string,
  ) {
    return this.fees.income(req.user, { period, on, chamberId });
  }
}

@Module({
  controllers: [VisitFeesController],
  providers: [VisitFeesService],
})
export class VisitFeesModule {}
