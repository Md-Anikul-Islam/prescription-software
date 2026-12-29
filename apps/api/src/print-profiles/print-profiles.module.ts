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
import { assertChamberAccess, isPlatformOperator } from "../common/clinic-scope";
import { PrismaService } from "../prisma/prisma.service";
import { assertFeature } from "../org/feature-locks";
import { loadEffectiveOrgControls } from "../org/org.module";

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
    const doctors = await this.prisma.user.findMany({
      where: { ...this.doctorsInReach(user), chambers: { some: { chamberId } } },
      orderBy: { fullName: "asc" },
      select: {
        id: true,
        fullName: true,
        specialty: true,
        bmdcNumber: true,
        isActive: true,
        printProfiles: { where: { chamberId }, select: { name: true, isDefault: true } },
      },
    });
    return {
      current,
      sources: sources.map(({ doctor, ...p }) => ({ ...p, doctorName: doctor?.fullName ?? "" })),
      doctors: doctors.map(({ printProfiles, ...d }) => ({
        ...d,
        profileCount: printProfiles.length,
        defaultProfile: printProfiles.find((p) => p.isDefault)?.name ?? null,
      })),
    };
  }

  /* ---------- An admin setting up one doctor's own profiles ---------- */

  /** A clinic admin manages only that clinic's doctors, even in a chamber shared with others. */
  private doctorsInReach(user: User): Prisma.UserWhereInput {
    return { role: Role.DOCTOR, ...(isPlatformOperator(user) ? {} : { clinicId: user.clinicId }) };
  }

  /** The doctor an admin acts for. Acting as a doctor keeps every ownership check of the doctor's own routes. */
  async actingFor(user: User, doctorId: string): Promise<Actor> {
    const doctor = doctorId
      ? await this.prisma.user.findFirst({ where: { id: doctorId, ...this.doctorsInReach(user) }, select: { id: true } })
      : null;
    if (!doctor) throw new NotFoundException("Doctor not found");
    return { id: doctor.id, role: Role.DOCTOR };
  }

  /** What the doctor's app knows about them and their chambers, for the preview. */
  async doctorContext(actor: Actor) {
    const doctor = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.id },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        bmdcNumber: true,
        specialty: true,
        avatarUrl: true,
        role: true,
        chambers: { where: { chamber: { isActive: true } }, select: { chamber: true } },
      },
    });
    return doctor;
  }

  assertAdminChamber(user: User, chamberId: string) {
    return assertChamberAccess(this.prisma, user, chamberId);
  }

  /** One doctor's profile, checked against the admin's own reach too. */
  async adminProfile(user: User, doctorId: string, id: string) {
    const actor = await this.actingFor(user, doctorId);
    const profile = await this.ownProfile(actor, id);
    await this.assertChamberAccess(actor, profile.chamberId);
    await assertChamberAccess(this.prisma, user, profile.chamberId);
    return { actor, profile };
  }

  async record(user: User, action: string, p: { id: string; chamberId: string; doctorId: string | null; name: string }) {
    await this.audit(user, `print_profile.admin.${action}`, p.chamberId, {
      profileId: p.id,
      doctorId: p.doctorId,
      name: p.name,
    });
  }

  /** Copies a doctor's profile as the chamber's shared one. Later edits by that doctor don't change the copy. */
  async setChamberDefault(user: User, dto: SetChamberDefaultDto) {
    await assertChamberAccess(this.prisma, user, dto.chamberId);
    const source = await this.prisma.printProfile.findFirst({
      where: { id: dto.profileId, chamberId: dto.chamberId, doctorId: { not: null } },
      select: { name: true, config: true },
    });
    if (!source) throw new NotFoundException("Print profile not found in this chamber");
    // One doctor's signature must never print for the others.
    const config = { ...(source.config as Prisma.JsonObject) };
    delete config.signature;
    await this.prisma.$transaction([
      this.prisma.printProfile.deleteMany({ where: { chamberId: dto.chamberId, doctorId: null } }),
      this.prisma.printProfile.create({
        data: {
          chamberId: dto.chamberId,
          doctorId: null,
          name: source.name,
          isDefault: true,
          config: config as Prisma.InputJsonObject,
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
  constructor(
    private readonly profiles: PrintProfilesService,
    private readonly prisma: PrismaService,
  ) {}

  private async assertOpen(user: User) {
    if (user.role !== Role.DOCTOR) return;
    assertFeature(await loadEffectiveOrgControls(this.prisma, user), "printProfiles", "Print profiles are locked by Super Admin or your clinic plan");
  }

  @Get()
  list(@Req() req: { user: User }, @Query("chamberId") chamberId?: string) {
    return this.profiles.list(req.user, chamberId || undefined);
  }

  @Get(":id")
  get(@Req() req: { user: User }, @Param("id") id: string) {
    return this.profiles.get(req.user, id);
  }

  @Post()
  async create(@Req() req: { user: User }, @Body() dto: CreatePrintProfileDto) {
    await this.assertOpen(req.user);
    return this.profiles.create(req.user, dto);
  }

  @Patch(":id")
  async update(@Req() req: { user: User }, @Param("id") id: string, @Body() dto: UpdatePrintProfileDto) {
    await this.assertOpen(req.user);
    return this.profiles.update(req.user, id, dto);
  }

  @Post(":id/default")
  async setDefault(@Req() req: { user: User }, @Param("id") id: string) {
    await this.assertOpen(req.user);
    return this.profiles.setDefault(req.user, id);
  }

  @Delete(":id")
  async remove(@Req() req: { user: User }, @Param("id") id: string) {
    await this.assertOpen(req.user);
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

/** A doctor's own print profiles, managed by an admin on their behalf. Same shapes as /print-profiles. */
@Controller("admin/print-profiles/doctors/:doctorId")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
export class AdminDoctorPrintProfilesController {
  constructor(private readonly profiles: PrintProfilesService) {}

  @Get("context")
  async context(@Req() req: { user: User }, @Param("doctorId") doctorId: string) {
    return this.profiles.doctorContext(await this.profiles.actingFor(req.user, doctorId));
  }

  @Get()
  async list(@Req() req: { user: User }, @Param("doctorId") doctorId: string, @Query("chamberId") chamberId?: string) {
    if (!chamberId) throw new BadRequestException("chamberId is required");
    const actor = await this.profiles.actingFor(req.user, doctorId);
    await this.profiles.assertAdminChamber(req.user, chamberId);
    return this.profiles.list(actor, chamberId);
  }

  @Post()
  async create(@Req() req: { user: User }, @Param("doctorId") doctorId: string, @Body() dto: CreatePrintProfileDto) {
    const actor = await this.profiles.actingFor(req.user, doctorId);
    await this.profiles.assertAdminChamber(req.user, dto.chamberId);
    const p = await this.profiles.create(actor, dto);
    await this.profiles.record(req.user, "create", p);
    return p;
  }

  @Get(":id")
  async get(@Req() req: { user: User }, @Param("doctorId") doctorId: string, @Param("id") id: string) {
    return (await this.profiles.adminProfile(req.user, doctorId, id)).profile;
  }

  @Patch(":id")
  async update(
    @Req() req: { user: User },
    @Param("doctorId") doctorId: string,
    @Param("id") id: string,
    @Body() dto: UpdatePrintProfileDto,
  ) {
    const { actor } = await this.profiles.adminProfile(req.user, doctorId, id);
    const p = await this.profiles.update(actor, id, dto);
    await this.profiles.record(req.user, "update", p);
    return p;
  }

  @Post(":id/default")
  async setDefault(@Req() req: { user: User }, @Param("doctorId") doctorId: string, @Param("id") id: string) {
    const { actor } = await this.profiles.adminProfile(req.user, doctorId, id);
    const p = await this.profiles.setDefault(actor, id);
    await this.profiles.record(req.user, "default", p);
    return p;
  }

  @Delete(":id")
  async remove(@Req() req: { user: User }, @Param("doctorId") doctorId: string, @Param("id") id: string) {
    const { actor, profile } = await this.profiles.adminProfile(req.user, doctorId, id);
    const done = await this.profiles.remove(actor, id);
    await this.profiles.record(req.user, "delete", profile);
    return done;
  }
}

@Module({
  controllers: [PrintProfilesController, AdminPrintProfilesController, AdminDoctorPrintProfilesController],
  providers: [PrintProfilesService],
})
export class PrintProfilesModule {}
