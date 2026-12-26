import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Prisma, Role, type User } from "@prisma/client";
import { IsBoolean, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength } from "class-validator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { assertChamberAccess } from "../common/clinic-scope";
import { PrismaService } from "../prisma/prisma.service";

/** Images are stored inline as data URLs; keep a profile under 3 MB. */
const MAX_CONFIG_BYTES = 3_000_000;

class CreatePrintProfileDto {
  @IsString() @IsNotEmpty() chamberId!: string;
  @IsString() @IsNotEmpty() @MaxLength(80) name!: string;
  @IsObject() config!: Record<string, unknown>;
  @IsOptional() @IsBoolean() isDefault?: boolean;
}

class UpdatePrintProfileDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(80) name?: string;
  @IsOptional() @IsObject() config?: Record<string, unknown>;
}

class SetChamberDefaultDto {
  @IsString() @IsNotEmpty() chamberId!: string;
  /** A doctor's profile in this chamber; its layout is copied. */
  @IsString() @IsNotEmpty() profileId!: string;
}

type Actor = Pick<User, "id" | "role">;

const SELECT = {
  id: true,
  chamberId: true,
  doctorId: true,
  name: true,
  isDefault: true,
  config: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class PrintProfilesService {
  constructor(private readonly prisma: PrismaService) {}

  private checkSize(config: unknown) {
    if (JSON.stringify(config).length > MAX_CONFIG_BYTES) {
      throw new BadRequestException("Print profile is too large (images over 3 MB in total)");
    }
  }

  private async assertChamberAccess(actor: Actor, chamberId: string) {
    if (actor.role === Role.SUPER_ADMIN) return;
    const link = await this.prisma.userChamber.findUnique({
      where: { userId_chamberId: { userId: actor.id, chamberId } },
    });
    if (!link) throw new ForbiddenException("You don't work in this chamber");
  }

  private async ownProfile(actor: Actor, id: string) {
    const p = await this.prisma.printProfile.findUnique({ where: { id }, select: SELECT });
    if (!p) throw new NotFoundException("Print profile not found");
    if (p.doctorId !== actor.id && actor.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Not your print profile");
    }
    return p;
  }

  /**
   * The doctor's profiles, defaults first. For one chamber, the profile the
   * admin set for everyone there (`doctorId` null) follows the doctor's own.
   */
  async list(actor: Actor, chamberId?: string) {
    if (chamberId) await this.assertChamberAccess(actor, chamberId);
    const own = await this.prisma.printProfile.findMany({
      where: { doctorId: actor.id, ...(chamberId ? { chamberId } : {}) },
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
      select: SELECT,
    });
    const shared = chamberId ? await this.chamberDefault(chamberId) : null;
    return shared ? [...own, shared] : own;
  }

  private chamberDefault(chamberId: string) {
    return this.prisma.printProfile.findFirst({
      where: { chamberId, doctorId: null },
      orderBy: { updatedAt: "desc" },
      select: SELECT,
    });
  }

  /** Admin: the chamber's shared profile, and the doctors' profiles it can be copied from. */
  async adminChamber(user: User, chamberId: string) {
    if (!chamberId) throw new BadRequestException("chamberId is required");
    await assertChamberAccess(this.prisma, user, chamberId);
    const [current, sources] = await Promise.all([
      this.prisma.printProfile.findFirst({
        where: { chamberId, doctorId: null },
        orderBy: { updatedAt: "desc" },
        select: { id: true, name: true, updatedAt: true },
      }),
      this.prisma.printProfile.findMany({
        where: { chamberId, doctorId: { not: null } },
        orderBy: [{ doctor: { fullName: "asc" } }, { isDefault: "desc" }, { updatedAt: "desc" }],
        select: { id: true, name: true, isDefault: true, doctor: { select: { fullName: true } } },
      }),
    ]);
    return { current, sources: sources.map(({ doctor, ...p }) => ({ ...p, doctorName: doctor?.fullName ?? "" })) };
  }

  /** Copies a doctor's profile as the chamber's shared one. Later edits by that doctor don't change the copy. */
  async setChamberDefault(user: User, dto: SetChamberDefaultDto) {
    await assertChamberAccess(this.prisma, user, dto.chamberId);
    const source = await this.prisma.printProfile.findFirst({
      where: { id: dto.profileId, chamberId: dto.chamberId, doctorId: { not: null } },
      select: { name: true, config: true },
    });
    if (!source) throw new NotFoundException("Print profile not found in this chamber");
    await this.prisma.$transaction([
      this.prisma.printProfile.deleteMany({ where: { chamberId: dto.chamberId, doctorId: null } }),
      this.prisma.printProfile.create({
        data: {
          chamberId: dto.chamberId,
          doctorId: null,
          name: source.name,
          isDefault: true,
          config: source.config as Prisma.InputJsonValue,
        },
      }),
      this.audit(user, "print_profile.chamber_default.set", dto.chamberId, { profileId: dto.profileId }),
    ]);
    return this.adminChamber(user, dto.chamberId);
  }

  async clearChamberDefault(user: User, chamberId: string) {
    if (!chamberId) throw new BadRequestException("chamberId is required");
    await assertChamberAccess(this.prisma, user, chamberId);
    await this.prisma.$transaction([
      this.prisma.printProfile.deleteMany({ where: { chamberId, doctorId: null } }),
      this.audit(user, "print_profile.chamber_default.clear", chamberId, {}),
    ]);
    return this.adminChamber(user, chamberId);
  }

  private audit(user: User, action: string, chamberId: string, meta: Prisma.InputJsonObject) {
    return this.prisma.auditLog.create({ data: { actorId: user.id, action, entityType: "Chamber", entityId: chamberId, meta } });
  }

  get(actor: Actor, id: string) {
    return this.ownProfile(actor, id);
  }

  async create(actor: Actor, dto: CreatePrintProfileDto) {
    await this.assertChamberAccess(actor, dto.chamberId);
    this.checkSize(dto.config);
    const existing = await this.prisma.printProfile.count({
      where: { doctorId: actor.id, chamberId: dto.chamberId },
    });
    // The first profile for a chamber becomes its default.
    const isDefault = dto.isDefault ?? existing === 0;
    return this.prisma.$transaction(async (tx) => {
      if (isDefault) {
        await tx.printProfile.updateMany({
          where: { doctorId: actor.id, chamberId: dto.chamberId },
          data: { isDefault: false },
        });
      }
      return tx.printProfile.create({
        data: {
          chamberId: dto.chamberId,
          doctorId: actor.id,
          name: dto.name.trim(),
          isDefault,
          config: dto.config as Prisma.InputJsonObject,
        },
        select: SELECT,
      });
    });
  }

  async update(actor: Actor, id: string, dto: UpdatePrintProfileDto) {
    await this.ownProfile(actor, id);
    if (dto.config) this.checkSize(dto.config);
    return this.prisma.printProfile.update({
      where: { id },
      data: {
        ...(dto.name ? { name: dto.name.trim() } : {}),
        ...(dto.config ? { config: dto.config as Prisma.InputJsonObject } : {}),
      },
      select: SELECT,
    });
  }

  /** Makes this the default for its chamber; the others for that chamber stop being default. */
  async setDefault(actor: Actor, id: string) {
    const p = await this.ownProfile(actor, id);
    return this.prisma.$transaction(async (tx) => {
      await tx.printProfile.updateMany({
        where: { doctorId: p.doctorId, chamberId: p.chamberId, NOT: { id } },
        data: { isDefault: false },
      });
      return tx.printProfile.update({ where: { id }, data: { isDefault: true }, select: SELECT });
    });
  }

  async remove(actor: Actor, id: string) {
    const p = await this.ownProfile(actor, id);
    await this.prisma.printProfile.delete({ where: { id } });
    // Keep one default per chamber when others remain.
    if (p.isDefault) {
      const next = await this.prisma.printProfile.findFirst({
        where: { doctorId: p.doctorId, chamberId: p.chamberId },
        orderBy: { updatedAt: "desc" },
      });
      if (next) await this.prisma.printProfile.update({ where: { id: next.id }, data: { isDefault: true } });
    }
    return { ok: true };
  }
}

@Controller("print-profiles")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.DOCTOR, Role.SUPER_ADMIN)
export class PrintProfilesController {
  constructor(private readonly profiles: PrintProfilesService) {}

  @Get()
  list(@Req() req: { user: User }, @Query("chamberId") chamberId?: string) {
    return this.profiles.list(req.user, chamberId || undefined);
  }

  @Get(":id")
  get(@Req() req: { user: User }, @Param("id") id: string) {
    return this.profiles.get(req.user, id);
  }

  @Post()
  create(@Req() req: { user: User }, @Body() dto: CreatePrintProfileDto) {
    return this.profiles.create(req.user, dto);
  }

  @Patch(":id")
  update(@Req() req: { user: User }, @Param("id") id: string, @Body() dto: UpdatePrintProfileDto) {
    return this.profiles.update(req.user, id, dto);
  }

  @Post(":id/default")
  setDefault(@Req() req: { user: User }, @Param("id") id: string) {
    return this.profiles.setDefault(req.user, id);
  }

  @Delete(":id")
  remove(@Req() req: { user: User }, @Param("id") id: string) {
    return this.profiles.remove(req.user, id);
  }
}

/** The chamber's shared profile: used by its doctors who have none of their own. */
@Controller("admin/print-profiles")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
export class AdminPrintProfilesController {
  constructor(private readonly profiles: PrintProfilesService) {}

  @Get()
  chamber(@Req() req: { user: User }, @Query("chamberId") chamberId?: string) {
    return this.profiles.adminChamber(req.user, chamberId ?? "");
  }

  @Put("default")
  set(@Req() req: { user: User }, @Body() dto: SetChamberDefaultDto) {
    return this.profiles.setChamberDefault(req.user, dto);
  }

  @Delete("default")
  clear(@Req() req: { user: User }, @Query("chamberId") chamberId?: string) {
    return this.profiles.clearChamberDefault(req.user, chamberId ?? "");
  }
}

@Module({
  controllers: [PrintProfilesController, AdminPrintProfilesController],
  providers: [PrintProfilesService],
})
export class PrintProfilesModule {}
