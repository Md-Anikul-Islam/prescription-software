import {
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
import { PrismaService } from "../prisma/prisma.service";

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
  @IsOptional() @Type(() => Number) @IsInt() feeBdt?: number;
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
  @IsOptional() @Type(() => Number) @IsInt() feeBdt?: number;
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
      if (!wantPaged) return all;
      return {
        items: all.slice(skip, skip + take),
        total: all.length,
        page,
        take,
        pageCount: Math.max(1, Math.ceil(all.length / take)),
      };
    }

    const where: Prisma.ChamberWhereInput = q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { address: { contains: q, mode: "insensitive" } },
            { phone: { contains: q, mode: "insensitive" } },
          ],
        }
      : {};

    if (!wantPaged) {
      return this.prisma.chamber.findMany({ where, orderBy: { name: "asc" } });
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
      items,
      total,
      page,
      take,
      pageCount: Math.max(1, Math.ceil(total / take)),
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
      if (req.user.role === Role.DOCTOR) {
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
