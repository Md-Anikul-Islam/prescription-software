import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { IsIn, IsInt, IsObject, IsOptional, IsUUID } from "class-validator";
import { Prisma, Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { allocateQueueSerial, withSerialRetry } from "../common/queue-serial";
import { todayVisitDate, todayVisitDateCandidates } from "../common/visit-date";
import { loadEffectiveOrgControls } from "../org/org.module";
import { PrismaService } from "../prisma/prisma.service";

const QUEUE_STATUSES = ["waiting", "current", "done", "skipped"] as const;
type QueueStatus = (typeof QUEUE_STATUSES)[number];

function normalizeQueueStatus(raw: unknown): QueueStatus {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "called" || s === "in_consult" || s === "in-consult" || s === "consult") {
    return "current";
  }
  if (s === "completed" || s === "finished") return "done";
  if ((QUEUE_STATUSES as readonly string[]).includes(s)) return s as QueueStatus;
  throw new BadRequestException(
    `Invalid queue status "${String(raw)}". Use waiting|current|done|skipped`
  );
}

class CreateQueueDto {
  @IsUUID() chamberId!: string;
  @IsUUID() patientId!: string;
  @IsOptional() @IsInt() feeBdt?: number;
  @IsOptional() @IsObject() vitalsJson?: Prisma.InputJsonObject;
}

class UpdateQueueDto {
  @IsOptional()
  @IsIn([...QUEUE_STATUSES, "called", "in_consult", "completed", "finished"])
  status?: string;
  @IsOptional() @IsInt() feeBdt?: number;
  @IsOptional() @IsObject() vitalsJson?: Prisma.InputJsonObject;
}

const PATIENT_QUEUE_SELECT = {
  id: true,
  name: true,
  nameBn: true,
  phone: true,
  ageYears: true,
  sex: true,
  weightKg: true,
  heightCm: true,
  bloodGroup: true,
  address: true,
  chronicMeds: true,
  allergies: true,
  conditions: true,
} as const;

@Controller("queue")
@UseGuards(JwtAuthGuard, RolesGuard)
class QueueController {
  constructor(private readonly prisma: PrismaService) {}

  private async assertChamberAccess(user: User, chamberId: string) {
    if (user.role === Role.SUPER_ADMIN || user.role === Role.ADMIN) return;
    const link = await this.prisma.userChamber.findUnique({
      where: { userId_chamberId: { userId: user.id, chamberId } },
    });
    if (!link) {
      throw new ForbiddenException("You are not assigned to this chamber");
    }
  }

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  async list(@Req() req: { user: User }, @Query("chamberId") chamberId?: string) {
    if (!chamberId || !/^[0-9a-f-]{36}$/i.test(chamberId)) {
      throw new BadRequestException("chamberId query parameter is required");
    }
    await this.assertChamberAccess(req.user, chamberId);
    const visitDates = todayVisitDateCandidates();
    return this.prisma.queueItem.findMany({
      where: { chamberId, visitDate: { in: visitDates } },
      orderBy: { serial: "asc" },
      include: { patient: { select: PATIENT_QUEUE_SELECT } },
    });
  }

  @Post()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  async create(@Req() req: { user: User }, @Body() dto: CreateQueueDto) {
    const controls = await loadEffectiveOrgControls(this.prisma, req.user);
    if (!controls.queueEnabled) {
      throw new ServiceUnavailableException(
        "Queue intake is temporarily locked by Super Admin or your clinic plan"
      );
    }
    await this.assertChamberAccess(req.user, dto.chamberId);
    const patient = await this.prisma.patient.findUnique({
      where: { id: dto.patientId },
      select: { id: true },
    });
    if (!patient) throw new NotFoundException("Patient not found");
    const visitDate = todayVisitDate();
    return withSerialRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const serial = await allocateQueueSerial(tx, dto.chamberId, visitDate);
        return tx.queueItem.create({
          data: {
            chamberId: dto.chamberId,
            patientId: dto.patientId,
            serial,
            feeBdt: dto.feeBdt,
            vitalsJson: dto.vitalsJson,
            visitDate,
            status: "waiting",
          },
          include: { patient: { select: PATIENT_QUEUE_SELECT } },
        });
      })
    );
  }

  @Patch(":id")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  async update(
    @Req() req: { user: User },
    @Param("id") id: string,
    @Body() body: UpdateQueueDto
  ) {
    const controls = await loadEffectiveOrgControls(this.prisma, req.user);
    if (!controls.queueEnabled) {
      throw new ServiceUnavailableException(
        "Queue updates are temporarily locked by Super Admin or your clinic plan"
      );
    }
    const existing = await this.prisma.queueItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Queue item not found");
    await this.assertChamberAccess(req.user, existing.chamberId);

    const nextStatus =
      body.status !== undefined ? normalizeQueueStatus(body.status) : undefined;

    return this.prisma.$transaction(async (tx) => {
      if (nextStatus === "current") {
        // Only one "current" per chamber/day.
        await tx.queueItem.updateMany({
          where: {
            chamberId: existing.chamberId,
            visitDate: existing.visitDate,
            status: "current",
            NOT: { id },
          },
          data: { status: "waiting" },
        });
      }

      const updated = await tx.queueItem.update({
        where: { id },
        data: {
          status: nextStatus,
          feeBdt: body.feeBdt,
          vitalsJson: body.vitalsJson,
        },
        include: { patient: { select: PATIENT_QUEUE_SELECT } },
      });

      // Marking done promotes the next waiting serial to current (local demo parity).
      if (nextStatus === "done") {
        const stillCurrent = await tx.queueItem.findFirst({
          where: {
            chamberId: existing.chamberId,
            visitDate: existing.visitDate,
            status: "current",
          },
        });
        if (!stillCurrent) {
          const nextWaiting = await tx.queueItem.findFirst({
            where: {
              chamberId: existing.chamberId,
              visitDate: existing.visitDate,
              status: "waiting",
            },
            orderBy: { serial: "asc" },
          });
          if (nextWaiting) {
            await tx.queueItem.update({
              where: { id: nextWaiting.id },
              data: { status: "current" },
            });
          }
        }
      }

      return updated;
    });
  }
}

@Module({ controllers: [QueueController] })
export class QueueModule {}
