import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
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
import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateIf,
} from "class-validator";
import { Prisma, Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { assertChamberAccess as assertClinicChamberAccess, clinicChamberWhere } from "../common/clinic-scope";
import { clinicDay } from "../appointments/follow-up";
import { PrismaService } from "../prisma/prisma.service";
import { assertFeature } from "../org/feature-locks";
import { loadEffectiveOrgControls } from "../org/org.module";
import { RealtimeService } from "../realtime/realtime.service";

type AssignedAssistant = { id: string; fullName: string };

function todayKey(now = new Date()): string {
  return clinicDay(now);
}

class ListChambersDto {
  @IsOptional() @IsString() q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) take?: number;
  /** When true (or take/page set), return { items, total, page, take }. */
  @IsOptional() @IsString() paged?: string;
}

function emptyToNull({ value }: { value: unknown }) {
  if (value === "" || value === undefined) return undefined;
  if (value === null) return null;
  return value;
}

class CreateChamberDto {
  @IsString() name!: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() hours?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) feeBdt?: number;
  /** Follow-up and report fees; null = same as feeBdt. */
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_, v) => v != null) @Type(() => Number) @IsInt() @Min(0) feeFollowupBdt?: number | null;
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_, v) => v != null) @Type(() => Number) @IsInt() @Min(0) feeReportBdt?: number | null;
  @IsOptional() @IsString() logoUrl?: string;
  @IsOptional() @IsString() padAccent?: string;
  @IsOptional() @IsIn(["a4", "a5"]) paperDefault?: string;
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v != null)
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number | null;
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v != null)
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number | null;
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v != null)
  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(50000)
  geoRadiusM?: number | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class UpdateChamberDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() hours?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) feeBdt?: number;
  /** Follow-up and report fees; null = same as feeBdt. */
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_, v) => v != null) @Type(() => Number) @IsInt() @Min(0) feeFollowupBdt?: number | null;
  @IsOptional() @Transform(emptyToNull) @ValidateIf((_, v) => v != null) @Type(() => Number) @IsInt() @Min(0) feeReportBdt?: number | null;
  @IsOptional() @IsString() logoUrl?: string;
  @IsOptional() @IsString() padAccent?: string;
  @IsOptional() @IsIn(["a4", "a5"]) paperDefault?: string;
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v != null)
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number | null;
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v != null)
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number | null;
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v != null)
  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(50000)
  geoRadiusM?: number | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

function asGeoPatch(dto: {
  latitude?: number | null;
  longitude?: number | null;
  geoRadiusM?: number | null;
}) {
  const data: {
    latitude?: number | null;
    longitude?: number | null;
    geoRadiusM?: number | null;
  } = {};
  if (dto.latitude !== undefined) {
    data.latitude =
      dto.latitude == null || Number.isNaN(Number(dto.latitude))
        ? null
        : Number(dto.latitude);
  }
  if (dto.longitude !== undefined) {
    data.longitude =
      dto.longitude == null || Number.isNaN(Number(dto.longitude))
        ? null
        : Number(dto.longitude);
  }
  if (dto.geoRadiusM !== undefined) {
    data.geoRadiusM =
      dto.geoRadiusM == null || Number.isNaN(Number(dto.geoRadiusM))
        ? null
        : Math.round(Number(dto.geoRadiusM));
  }
  return data;
}

@Controller("chambers")
@UseGuards(JwtAuthGuard, RolesGuard)
class ChambersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  private async assertChamberAccess(user: User, chamberId: string) {
    await assertClinicChamberAccess(this.prisma, user, chamberId);
  }

  /** Chambers whose assistant is marked absent today. Present is the default. */
  private async absentToday(chamberIds: string[]): Promise<Set<string>> {
    const rows = await this.prisma.assistantPresence.findMany({
      where: { chamberId: { in: chamberIds }, date: todayKey(), present: false },
      select: { chamberId: true },
    });
    return new Set(rows.map((r) => r.chamberId));
  }

  private async assistantsByChamber(
    chamberIds: string[]
  ): Promise<Map<string, AssignedAssistant[]>> {
    const map = new Map<string, AssignedAssistant[]>();
    if (!chamberIds.length) return map;
    const links = await this.prisma.userChamber.findMany({
      where: {
        chamberId: { in: chamberIds },
        user: { role: Role.ASSISTANT, isActive: true },
      },
      select: {
        chamberId: true,
        user: { select: { id: true, fullName: true } },
      },
      orderBy: { user: { fullName: "asc" } },
    });
    for (const link of links) {
      const list = map.get(link.chamberId) || [];
      const name = String(link.user.fullName || "").trim();
      if (name) list.push({ id: link.user.id, fullName: name });
      map.set(link.chamberId, list);
    }
    return map;
  }

  private async chambersWithAssistants(chamberIds: string[]): Promise<Set<string>> {
    const byChamber = await this.assistantsByChamber(chamberIds);
    return new Set(byChamber.keys());
  }

  private async enrichChambers<T extends { id: string }>(
    chambers: T[]
  ): Promise<
    Array<
      T & {
        hasAssistant: boolean;
        assistantPresentToday: boolean;
        assistantPresenceDate: string;
        doctors: { id: string; fullName: string }[];
        clinics: { id: string; name: string }[];
      }
    >
  > {
    const ids = chambers.map((c) => c.id);
    const [hasSet, absent, staff] = await Promise.all([
      this.chambersWithAssistants(ids),
      this.absentToday(ids),
      this.staffByChamber(ids),
    ]);
    const date = todayKey();
    return chambers.map((c) => {
      const hasAssistant = hasSet.has(c.id);
      const assigned = staff.get(c.id) || { doctors: [], clinics: [] };
      return {
        ...c,
        hasAssistant,
        assistantPresentToday: hasAssistant && !absent.has(c.id),
        assistantPresenceDate: date,
        doctors: assigned.doctors,
        clinics: assigned.clinics,
      };
    });
  }

  /** Doctors and clinics linked to each chamber, so the admin list can tell identical names apart. */
  private async staffByChamber(chamberIds: string[]) {
    const map = new Map<
      string,
      { doctors: { id: string; fullName: string }[]; clinics: { id: string; name: string }[] }
    >();
    if (!chamberIds.length) return map;
    const links = await this.prisma.userChamber.findMany({
      where: { chamberId: { in: chamberIds } },
      select: {
        chamberId: true,
        user: {
          select: {
            id: true,
            fullName: true,
            role: true,
            clinic: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { user: { fullName: "asc" } },
    });
    for (const link of links) {
      const row = map.get(link.chamberId) || { doctors: [], clinics: [] };
      const name = String(link.user.fullName || "").trim();
      if (link.user.role === Role.DOCTOR && name && !row.doctors.some((d) => d.id === link.user.id)) {
        row.doctors.push({ id: link.user.id, fullName: name });
      }
      const clinic = link.user.clinic;
      if (clinic && !row.clinics.some((c) => c.id === clinic.id)) {
        row.clinics.push({ id: clinic.id, name: clinic.name });
      }
      map.set(link.chamberId, row);
    }
    return map;
  }

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  async list(@Req() req: { user: User }, @Query() query: ListChambersDto) {
    const q = String(query.q || "").trim();
    const wantPaged =
      query.paged === "1" ||
      query.paged === "true" ||
      query.page != null ||
      query.take != null;
    const page = Math.max(1, Number(query.page) || 1);
    const take = Math.min(100, Math.max(1, Number(query.take) || 25));
    const skip = (page - 1) * take;

    const admin = req.user.role === Role.SUPER_ADMIN || req.user.role === Role.ADMIN;
    if (!admin) {
      const links = await this.prisma.userChamber.findMany({
        where: {
          userId: req.user.id,
          ...(q
            ? { chamber: { name: { contains: q, mode: "insensitive" } } }
            : {}),
        },
        include: { chamber: true },
        orderBy: { chamber: { name: "asc" } },
      });
      const all = links.map((l) => l.chamber).filter((c) => c.isActive !== false);
      const enriched = await this.enrichChambers(all);
      if (!wantPaged) return enriched;
      return {
        items: enriched.slice(skip, skip + take),
        total: enriched.length,
        page,
        take,
        pageCount: Math.max(1, Math.ceil(enriched.length / take)),
      };
    }

    const clinicScope: Prisma.ChamberWhereInput =
      req.user.role === Role.ADMIN && req.user.clinicId ? clinicChamberWhere(req.user.clinicId) : {};
    const search: Prisma.ChamberWhereInput = q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { address: { contains: q, mode: "insensitive" } },
            { phone: { contains: q, mode: "insensitive" } },
            { users: { some: { user: { fullName: { contains: q, mode: "insensitive" } } } } },
            { users: { some: { user: { clinic: { name: { contains: q, mode: "insensitive" } } } } } },
          ],
        }
      : {};
    const where: Prisma.ChamberWhereInput =
      Object.keys(clinicScope).length || Object.keys(search).length ? { AND: [clinicScope, search] } : {};

    if (!wantPaged) {
      const all = await this.prisma.chamber.findMany({ where, orderBy: { name: "asc" } });
      return this.enrichChambers(all);
    }

    const [total, items] = await this.prisma.$transaction([
      this.prisma.chamber.count({ where }),
      this.prisma.chamber.findMany({
        where,
        orderBy: { name: "asc" },
        skip,
        take,
      }),
    ]);
    return {
      items: await this.enrichChambers(items),
      total,
      page,
      take,
      pageCount: Math.max(1, Math.ceil(total / take)),
    };
  }

  /** Clinic name for the signed-in doctor. The doctor can rename it. */
  @Get("clinic-name")
  @Roles(Role.DOCTOR, Role.ADMIN)
  async clinicName(@Req() req: { user: User }) {
    if (!req.user.clinicId) throw new BadRequestException("No clinic on this account");
    const clinic = await this.prisma.clinic.findUnique({
      where: { id: req.user.clinicId },
      select: { id: true, name: true },
    });
    if (!clinic) throw new NotFoundException("Clinic not found");
    return clinic;
  }

  @Patch("clinic-name")
  @Roles(Role.DOCTOR, Role.ADMIN)
  async renameClinic(@Req() req: { user: User }, @Body() body: { name?: string }) {
    if (!req.user.clinicId) throw new BadRequestException("No clinic on this account");
    const name = String(body?.name || "").trim();
    if (!name) throw new BadRequestException("Clinic name is required");
    if (name.length > 120) throw new BadRequestException("Clinic name is too long");
    const clinic = await this.prisma.clinic.update({
      where: { id: req.user.clinicId },
      data: { name },
      select: { id: true, name: true },
    });
    await this.prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "clinic.rename",
        entityType: "Clinic",
        entityId: clinic.id,
        meta: { name: clinic.name },
      },
    });
    return clinic;
  }

  /**
   * Desk status for intake gating (doctor solo vs assistant present).
   * Query form avoids Nest path conflicts with :id routes.
   */
  @Get("desk-status")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  async deskStatus(
    @Req() req: { user: User },
    @Query("chamberId") chamberId?: string
  ) {
    const id = String(chamberId || "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      throw new BadRequestException("chamberId query parameter is required");
    }
    await this.assertChamberAccess(req.user, id);
    const chamber = await this.prisma.chamber.findUnique({ where: { id } });
    if (!chamber || chamber.isActive === false) {
      throw new NotFoundException("Chamber not found");
    }
    const [enriched] = await this.enrichChambers([chamber]);
    const assistants = (await this.assistantsByChamber([id])).get(id) || [];
    return {
      chamberId: id,
      hasAssistant: enriched.hasAssistant,
      assistantPresentToday: enriched.assistantPresentToday,
      date: enriched.assistantPresenceDate,
      assistants,
      /** Doctor should do register/find/serial when no assistant or assistant is absent. */
      doctorDoesOwnIntake: !enriched.hasAssistant || !enriched.assistantPresentToday,
    };
  }

  /** Doctor marks present/absent for today — shared across web + desktop. */
  @Put("assistant-presence")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  async setAssistantPresence(
    @Req() req: { user: User },
    @Body() body: { chamberId?: string; present?: boolean }
  ) {
    assertFeature(
      await loadEffectiveOrgControls(this.prisma, req.user),
      "assistantPresence",
      "Assistant presence is locked by Super Admin or your clinic plan",
    );
    const id = String(body?.chamberId || "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      throw new BadRequestException("chamberId is required");
    }
    if (typeof body?.present !== "boolean") {
      throw new BadRequestException("present boolean is required");
    }
    await this.assertChamberAccess(req.user, id);
    const chamber = await this.prisma.chamber.findUnique({ where: { id } });
    if (!chamber || chamber.isActive === false) {
      throw new NotFoundException("Chamber not found");
    }
    const date = todayKey();
    const { present } = body;
    await this.prisma.assistantPresence.upsert({ where: { chamberId: id }, create: { chamberId: id, date, present }, update: { date, present } });
    this.realtime.queueChanged(id);
    await this.prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "chamber.assistant_presence",
        entityType: "Chamber",
        entityId: id,
        meta: { present: body.present, date, byRole: req.user.role },
      },
    });
    const assistants = (await this.assistantsByChamber([id])).get(id) || [];
    const hasAssistant = assistants.length > 0;
    return {
      chamberId: id,
      hasAssistant,
      assistantPresentToday: hasAssistant ? body.present : false,
      date,
      assistants,
      doctorDoesOwnIntake: !hasAssistant || !body.present,
    };
  }

  @Post()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  async create(@Req() req: { user: User }, @Body() dto: CreateChamberDto) {
    if (req.user.role === Role.DOCTOR) {
      assertFeature(await loadEffectiveOrgControls(this.prisma, req.user), "chambers", "Chamber management is locked by Super Admin or your clinic plan");
    }
    const { latitude, longitude, geoRadiusM, ...rest } = dto;
    if (req.user.role === Role.DOCTOR && !req.user.clinicId) {
      throw new ForbiddenException("Doctor must belong to a clinic to add chambers");
    }

    const chamber = await this.prisma.$transaction(async (tx) => {
      const created = await tx.chamber.create({
        data: {
          ...rest,
          ...asGeoPatch({ latitude, longitude, geoRadiusM }),
        },
      });
      // Doctor-created chambers are immediately assigned to that doctor.
      if (req.user.role === Role.DOCTOR || (req.user.role === Role.ADMIN && req.user.clinicId)) {
        await tx.userChamber.create({
          data: { userId: req.user.id, chamberId: created.id },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: "chamber.create",
          entityType: "Chamber",
          entityId: created.id,
          meta: { name: created.name, byRole: req.user.role },
        },
      });
      return created;
    });
    return chamber;
  }

  @Patch(":id")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  async update(
    @Req() req: { user: User },
    @Param("id") id: string,
    @Body() dto: UpdateChamberDto
  ) {
    if (req.user.role === Role.DOCTOR) {
      assertFeature(await loadEffectiveOrgControls(this.prisma, req.user), "chambers", "Chamber management is locked by Super Admin or your clinic plan");
      const link = await this.prisma.userChamber.findFirst({
        where: { userId: req.user.id, chamberId: id },
      });
      if (!link) {
        throw new ForbiddenException("You can only edit chambers assigned to you");
      }
    } else {
      await this.assertChamberAccess(req.user, id);
    }
    const existing = await this.prisma.chamber.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Chamber not found");

    const { latitude, longitude, geoRadiusM, ...rest } = dto;
    return this.prisma.chamber.update({
      where: { id },
      data: {
        ...rest,
        ...asGeoPatch({ latitude, longitude, geoRadiusM }),
      },
    });
  }

  /**
   * Soft-delete: deactivate chamber and unlink the actor (doctor) or all staff (admin).
   * Keeps historical prescriptions/queue rows intact.
   */
  @Delete(":id")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  async remove(@Req() req: { user: User }, @Param("id") id: string) {
    const existing = await this.prisma.chamber.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Chamber not found");

    if (req.user.role === Role.DOCTOR) {
      assertFeature(await loadEffectiveOrgControls(this.prisma, req.user), "chambers", "Chamber management is locked by Super Admin or your clinic plan");
      const link = await this.prisma.userChamber.findFirst({
        where: { userId: req.user.id, chamberId: id },
      });
      if (!link) {
        throw new ForbiddenException("You can only delete chambers assigned to you");
      }
    } else {
      await this.assertChamberAccess(req.user, id);
    }

    const linkedStaff = await this.prisma.userChamber.findMany({
      where: {
        chamberId: id,
        user: { role: { in: [Role.DOCTOR, Role.ASSISTANT] } },
      },
      select: { userId: true, user: { select: { fullName: true } } },
    });
    for (const row of linkedStaff) {
      const other = await this.prisma.userChamber.count({
        where: { userId: row.userId, chamberId: { not: id } },
      });
      if (!other) {
        throw new BadRequestException(
          `${row.user.fullName} must keep at least one chamber — assign another chamber before deleting this one`
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.chamber.update({
        where: { id },
        data: { isActive: false },
      });
      if (req.user.role === Role.DOCTOR) {
        await tx.userChamber.deleteMany({ where: { userId: req.user.id, chamberId: id } });
      } else {
        await tx.userChamber.deleteMany({ where: { chamberId: id } });
      }
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: "chamber.delete",
          entityType: "Chamber",
          entityId: id,
          meta: { name: existing.name, soft: true, byRole: req.user.role },
        },
      });
    });

    return { ok: true, id, softDeleted: true };
  }
}

@Module({ controllers: [ChambersController] })
export class ChambersModule {}
