import { Body, Controller, Get, Put, Req, UseGuards } from "@nestjs/common";
import { Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { DoctorsService } from "./doctors.service";

@Controller("doctors")
@UseGuards(JwtAuthGuard, RolesGuard)
export class DoctorsController {
  constructor(private readonly doctors: DoctorsService) {}

  @Get("me/pad-layout")
  @Roles(Role.DOCTOR, Role.SUPER_ADMIN)
  getPadLayout(@Req() req: { user: User }) {
    return this.doctors.getPadLayout(req.user.id);
  }

  @Put("me/pad-layout")
  @Roles(Role.DOCTOR, Role.SUPER_ADMIN)
  putPadLayout(@Req() req: { user: User }, @Body() body: { padLayout?: unknown }) {
    return this.doctors.putPadLayout(req.user.id, body?.padLayout ?? body);
  }
}
