import { Controller, Get, Global, Header, Module, ParseUUIDPipe, Query, Req, Res, UseGuards } from "@nestjs/common";
import { publicRevisions } from "../common/shared-cache";
import { Role, type User } from "@prisma/client";
import type { Response } from "express";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { assertChamberAccess } from "../common/clinic-scope";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "./realtime.service";
import { topic } from "./signals";

@Controller("events")
@UseGuards(JwtAuthGuard, RolesGuard)
class RealtimeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  /** What changed, as it happens, for one chamber and the signed-in user. */
  @Get()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  async events(
    @Req() req: { user: User; sid?: string },
    @Res() res: Response,
    @Query("chamberId", new ParseUUIDPipe({ optional: true, version: undefined })) chamberId?: string,
  ) {
    const { user } = req;
    if (chamberId) await assertChamberAccess(this.prisma, user, chamberId);
    const topics = [
      topic.all,
      topic.user(user.id),
      ...(req.sid ? [topic.session(req.sid)] : []),
      ...(user.clinicId ? [topic.clinic(user.clinicId)] : []),
      ...(chamberId ? [topic.chamber(chamberId)] : []),
    ];
    this.realtime.stream(res, topics, { userId: user.id });
  }
}

/** Public, content-free revision check for every panel, including panels without a login. */
@Controller("content-version")
class ContentVersionController {
  private cached: { at: number; value: Promise<Record<string, string>> } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  get() {
    // Many open panels can ask at once; one small query per second is enough.
    if (!this.cached || Date.now() - this.cached.at >= 1000) {
      const value = publicRevisions(this.prisma);
      this.cached = { at: Date.now(), value };
      value.catch(() => {
        if (this.cached?.value === value) this.cached = null;
      });
    }
    return this.cached.value;
  }
}

@Global()
@Module({ controllers: [RealtimeController, ContentVersionController], providers: [RealtimeService], exports: [RealtimeService] })
export class RealtimeModule {}
