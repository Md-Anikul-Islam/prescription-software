import {
  Body,
  Controller,
  Get,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsDateString, IsOptional, IsString } from "class-validator";
import { Prisma, Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { patientWhereFor } from "../patients/patient-access";
import { PrismaService } from "../prisma/prisma.service";

const minePatient = (doctorId: string) => Prisma.sql`p.deleted_at IS NULL AND (
  p.owner_doctor_id = ${doctorId}
  OR EXISTS (SELECT 1 FROM prescriptions r WHERE r.patient_id = p.id AND r.doctor_id = ${doctorId})
  OR EXISTS (
    SELECT 1 FROM queue_items q JOIN user_chambers uc ON uc.chamber_id = q.chamber_id
    WHERE q.patient_id = p.id AND uc.user_id = ${doctorId}
  )
)`;

class CreateLabDto {
  @IsString() name!: string;
  @IsString() value!: string;
  @IsOptional() @IsString() code?: string;
  @IsOptional() @IsString() unit?: string;
  @IsOptional() @IsString() flag?: string;
  @IsOptional() @IsDateString() observedAt?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() source?: string;
}

class LisIngestDto {
  @IsString() patientId!: string;
  @IsString() name!: string;
  @IsString() value!: string;
  @IsOptional() @IsString() code?: string;
  @IsOptional() @IsString() unit?: string;
  @IsOptional() @IsString() flag?: string;
  @IsOptional() @IsDateString() observedAt?: string;
  @IsOptional() @IsString() notes?: string;
  @IsOptional() @IsString() externalId?: string;
}

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
class LabsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("patients/:patientId/labs")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  async listForPatient(
    @Req() req: { user: User },
    @Param("patientId") patientId: string,
    @Query("take") take?: string
  ) {
    await this.assertPatient(req.user, patientId);
    const takeN = Math.min(100, Math.max(1, Number(take) || 30));
    return this.prisma.labObservation.findMany({
      where: { patientId },
      orderBy: { observedAt: "desc" },
      take: takeN,
    });
  }

  @Post("patients/:patientId/labs")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  async createForPatient(
    @Req() req: { user: User },
    @Param("patientId") patientId: string,
    @Body() dto: CreateLabDto
  ) {
    await this.assertPatient(req.user, patientId);
    return this.prisma.labObservation.create({
      data: {
        patientId,
        name: dto.name.trim(),
        value: dto.value.trim(),
        code: dto.code?.trim() || null,
        unit: dto.unit?.trim() || null,
        flag: dto.flag?.trim() || null,
        observedAt: dto.observedAt ? new Date(dto.observedAt) : new Date(),
        notes: dto.notes?.trim() || null,
        source: dto.source?.trim() || "manual",
        createdById: req.user.id,
      },
    });
  }

  /** Partner / LIS push (foundation). Same auth as doctor/admin for now. */
  @Post("labs/lis-ingest")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  async lisIngest(@Req() req: { user: User }, @Body() dto: LisIngestDto) {
    await this.assertPatient(req.user, dto.patientId);
    return this.prisma.labObservation.create({
      data: {
        patientId: dto.patientId,
        name: dto.name.trim(),
        value: dto.value.trim(),
        code: dto.code?.trim() || dto.externalId?.trim() || null,
        unit: dto.unit?.trim() || null,
        flag: dto.flag?.trim() || null,
        observedAt: dto.observedAt ? new Date(dto.observedAt) : new Date(),
        notes: dto.notes?.trim() || null,
        source: "lis",
        createdById: req.user.id,
      },
    });
  }

  private async assertPatient(user: User, patientId: string) {
    if (user.role === Role.DOCTOR) {
      const own = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT p.id FROM patients p WHERE p.id = ${patientId} AND ${minePatient(user.id)}`;
      if (!own.length) throw new NotFoundException("Patient not found");
      return;
    }
    const patient = await this.prisma.patient.findFirst({
      where: { AND: [{ id: patientId }, patientWhereFor(user)] },
      select: { id: true },
    });
    if (!patient) throw new NotFoundException("Patient not found");
  }
}

@Module({ controllers: [LabsController] })
export class LabsModule {}
