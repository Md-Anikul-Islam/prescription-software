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

/** Per-chamber calendar-day: is the assigned assistant at the desk? */
const ASSISTANT_PRESENCE_KEY = "clinic.assistantPresence.v1";

type PresenceStore = Record<string, { date: string; present: boolean }>;

type AssignedAssistant = { id: string; fullName: string };

function todayKey(now = new Date()): string {
  return clinicDay(now);
}

function asPresenceStore(raw: unknown): PresenceStore {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: PresenceStore = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== "object" || Array.isArray(v)) continue;
    const row = v as { date?: unknown; present?: unknown };
    if (typeof row.date !== "string" || typeof row.present !== "boolean") continue;
    out[k] = { date: row.date, present: row.present };
  }
  return out;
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
  constructor(private readonly prisma: PrismaService) {}

  private async assertChamberAccess(user: User, chamberId: string) {
    await assertClinicChamberAccess(this.prisma, user, chamberId);
  }

  private async loadPresenceStore(): Promise<PresenceStore> {
    const row = await this.prisma.orgSetting.findUnique({
      where: { key: ASSISTANT_PRESENCE_KEY },
    });
    return asPresenceStore(row?.value);
  }

  private async savePresenceStore(store: PresenceStore): Promise<void> {
    await this.prisma.orgSetting.upsert({
      where: { key: ASSISTANT_PRESENCE_KEY },
      create: { key: ASSISTANT_PRESENCE_KEY, value: store },
      update: { value: store },
    });
  }

  private presentTodayFromStore(store: PresenceStore, chamberId: string): boolean {
    const row = store[chamberId];
    if (!row || row.date !== todayKey()) return true; // default present when unset today
    return row.present;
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
      }
    >
  > {
    const ids = chambers.map((c) => c.id);
    const [hasSet, store] = await Promise.all([
      this.chambersWithAssistants(ids),
      this.loadPresenceStore(),
    ]);
    const date = todayKey();
    return chambers.map((c) => {
      const hasAssistant = hasSet.has(c.id);
      return {
        ...c,
        hasAssistant,
        assistantPresentToday: hasAssistant ? this.presentTodayFromStore(store, c.id) : false,
        assistantPresenceDate: date,
      };
    });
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
    const store = await this.loadPresenceStore();
    store[id] = { date, present: body.present };
    await this.savePresenceStore(store);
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
