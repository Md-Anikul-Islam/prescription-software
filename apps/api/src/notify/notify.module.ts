import { Body, Controller, ForbiddenException, Get, Module, Post, Req, UseGuards } from "@nestjs/common";
import { IsOptional, IsString } from "class-validator";
import { Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { MessageRetryService } from "./message-retry.service";
import { NotifyService } from "./notify.service";

class TestNotifyDto {
  @IsString() to!: string;
  @IsOptional() @IsString() channel?: "sms" | "whatsapp";
  @IsOptional() @IsString() body?: string;
}

@Controller("notify")
class NotifyController {
  constructor(private readonly notify: NotifyService) {}

  /** Admin: which gateway is active / dry-run vs live. */
  @Get("status")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  status() {
    return this.notify.status();
  }

  /** Admin: send a test message (uses console dry-run until credentials are set). */
  @Post("test")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  test(@Req() req: { user: User }, @Body() dto: TestNotifyDto) {
    if (req.user.role === Role.ADMIN && req.user.clinicId) {
      throw new ForbiddenException("Clinic admin cannot send platform notify tests");
    }
    return this.notify.send({
      to: dto.to,
      channel: dto.channel === "whatsapp" ? "whatsapp" : "sms",
      body: dto.body || "Clinical OS notify test — gateway is wired.",
    });
  }
}

@Module({
  providers: [NotifyService, MessageRetryService],
  controllers: [NotifyController],
  exports: [NotifyService, MessageRetryService],
})
export class NotifyModule {}
