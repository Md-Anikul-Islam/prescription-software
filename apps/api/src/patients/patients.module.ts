import {
  Body,
  ConflictException,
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
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { ArrayMaxSize, IsArray, IsInt, IsNumber, IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from "class-validator";
import { Prisma, Role, User } from "@prisma/client";
import { asDate, clinicDay } from "../appointments/follow-up";
import { OPEN_STATUSES, shownStatus } from "../appointments/status";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { assertChamberAccess } from "../common/clinic-scope";
import { todayVisitDateCandidates } from "../common/visit-date";
import { loadEffectiveOrgControls } from "../org/org.module";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import { patientWhereFor } from "./patient-access";
import { patientNoFrom } from "./patient-number";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The most prescriptions, visits, labs or follow-ups one chart answer carries. */
const CHART_MAX = 300;

/** Not shown to assistants. */
const CLINICAL_FIELDS = { weightKg: true, heightCm: true, bloodGroup: true, chronicMeds: true, allergies: true, conditions: true } as const;

const SIGNED = ["SIGNED", "SUPERSEDED"] as const;

/**
 * A doctor's own patients: registered by them, prescribed for by them, or
 * given a serial in one of their chambers. `p` is the patients table.
 */
const minePatient = (doctorId: string) => Prisma.sql`p.deleted_at IS NULL AND (
  p.owner_doctor_id = ${doctorId}
  OR EXISTS (SELECT 1 FROM prescriptions r WHERE r.patient_id = p.id AND r.doctor_id = ${doctorId})
  OR EXISTS (
    SELECT 1 FROM queue_items q JOIN user_chambers uc ON uc.chamber_id = q.chamber_id
    WHERE q.patient_id = p.id AND uc.user_id = ${doctorId}
  )
)`;

class CreatePatientDto {
  @IsString() name!: string;
  @IsOptional() @IsString() nameBn?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsInt() ageYears?: number;
  @IsOptional() @IsString() sex?: string;
  @IsOptional() @IsNumber() weightKg?: number;
  @IsOptional() @IsNumber() heightCm?: number;
  @IsOptional() @IsString() bloodGroup?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsArray() chronicMeds?: string[];
  @IsOptional() @IsArray() allergies?: string[];
  @IsOptional() @IsArray() conditions?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(120, { each: true }) referredBy?: string[];
  /** Chamber used for intake: the patient's home chamber, and resolves ownerDoctorId for assistant creates. */
  @IsOptional() @IsString() chamberId?: string;
}

class UpdatePatientDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() nameBn?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsInt() ageYears?: number;
  @IsOptional() @IsString() sex?: string;
  @IsOptional() @IsNumber() weightKg?: number;
  @IsOptional() @IsNumber() heightCm?: number;
  @IsOptional() @IsString() bloodGroup?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsArray() chronicMeds?: string[];
  @IsOptional() @IsArray() allergies?: string[];
  @IsOptional() @IsArray() conditions?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(120, { each: true }) referredBy?: string[];
  /** Move the patient to another chamber; null clears it. */
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() chamberId?: string | null;
}

@Controller("patients")
@UseGuards(JwtAuthGuard, RolesGuard)
class PatientsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  @Get()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  async search(
    @Req() req: { user: User },
    @Query("q") q?: string,
    @Query("take") take?: string,
    @Query("page") page?: string
  ) {
    const no = patientNoFrom(q);
    const text: Prisma.PatientWhereInput = q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" as const } },
            { phone: { contains: q, mode: "insensitive" as const } },
            ...(no ? [{ patientNo: no }] : []),
          ],
        }
      : {};
    const visible = patientWhereFor(req.user);
    const where: Prisma.PatientWhereInput = Object.keys(visible).length ? { AND: [text, visible] } : text;
    const clinical = req.user.role !== Role.ASSISTANT;
    const takeN = Math.min(100, Math.max(1, Number(take) || 25));
    const pageN = Math.max(1, Number(page) || 1);
    const skip = (pageN - 1) * takeN;
    const select = clinical
      ? {
          id: true,
          patientNo: true,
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
          referredBy: true,
          chamberId: true,
          updatedAt: true,
        }
      : {
          id: true,
          patientNo: true,
          name: true,
          nameBn: true,
          phone: true,
          ageYears: true,
          sex: true,
          address: true,
          referredBy: true,
          chamberId: true,
          updatedAt: true,
        };

    const [total, items] = await this.prisma.$transaction([
      this.prisma.patient.count({ where }),
      this.prisma.patient.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        take: takeN,
        skip,
        select,
      }),
    ]);

    return {
      items,
      total,
      page: pageN,
      take: takeN,
      pageCount: Math.max(1, Math.ceil(total / takeN)),
    };
  }

  /** The patient whose barcode was scanned ("P000123"), as the list shows them. */
  @Get("by-code/:code")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  async byCode(@Req() req: { user: User }, @Param("code") code: string) {
    const no = patientNoFrom(code);
    const patient = no
      ? await this.prisma.patient.findFirst({
          where: { AND: [{ patientNo: no }, patientWhereFor(req.user)] },
          omit: req.user.role === Role.ASSISTANT ? CLINICAL_FIELDS : {},
        })
      : null;
    // The same answer whether the patient is another clinic's or does not exist.
    if (!patient) throw new NotFoundException("No patient of yours has this barcode");
    return patient;
  }

  /** Referrers already written on patients this caller can see, most used first, for suggestions. */
  @Get("referrers")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  async referrers(@Req() req: { user: User }) {
    const rows = await this.prisma.patient.findMany({
      where: { AND: [patientWhereFor(req.user), { referredBy: { isEmpty: false } }] },
      orderBy: { updatedAt: "desc" },
      take: 2000,
      select: { referredBy: true },
    });
    const count = new Map<string, { name: string; n: number }>();
    for (const r of rows) {
      for (const name of r.referredBy) {
        const k = name.toLowerCase();
        const was = count.get(k);
        count.set(k, { name: was?.name ?? name, n: (was?.n ?? 0) + 1 });
      }
    }
    return [...count.values()].sort((a, b) => b.n - a.n).slice(0, 200).map((c) => c.name);
  }

  /**
   * The doctor's own patients, last seen first, each with their last
   * prescription, how many they have, and the next booked follow-up.
   */
  @Get("mine")
  @Roles(Role.DOCTOR)
  async mine(
    @Req() req: { user: User },
    @Query("q") q?: string,
    @Query("take") take?: string,
    @Query("page") page?: string
  ) {
    const doctorId = req.user.id;
    const takeN = Math.min(100, Math.max(1, Math.trunc(Number(take)) || 25));
    const pageN = Math.max(1, Math.trunc(Number(page)) || 1);
    const term = (q || "").trim();
    // % and _ are typed as themselves, not as wildcards.
    const no = patientNoFrom(term);
    const like = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
    const where = term
      ? Prisma.sql`${minePatient(doctorId)} AND (p.name ILIKE ${like} OR p.name_bn ILIKE ${like} OR p.phone ILIKE ${like} OR p.patient_no = ${no}::int)`
      : minePatient(doctorId);

    const [counted, seen] = await this.prisma.$transaction([
      this.prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM patients p WHERE ${where}`,
      this.prisma.$queryRaw<Array<{ id: string; last_seen: Date | null }>>`
        SELECT p.id, s.last_seen
        FROM patients p
        CROSS JOIN LATERAL (
          SELECT GREATEST(
            (SELECT max(r.signed_at) FROM prescriptions r
              WHERE r.patient_id = p.id AND r.doctor_id = ${doctorId} AND r.status IN ('SIGNED', 'SUPERSEDED')),
            (SELECT max(q.created_at) FROM queue_items q JOIN user_chambers uc ON uc.chamber_id = q.chamber_id
              WHERE q.patient_id = p.id AND uc.user_id = ${doctorId})
          ) AS last_seen
        ) s
        WHERE ${where}
        ORDER BY (p.patient_no = ${no}::int) IS TRUE DESC, COALESCE(s.last_seen, p.created_at) DESC, p.id
        LIMIT ${takeN} OFFSET ${(pageN - 1) * takeN}`,
    ]);

    const rows = await this.prisma.patient.findMany({
      where: { id: { in: seen.map((r) => r.id) } },
      include: {
        prescriptions: {
          where: { doctorId, status: { in: [...SIGNED] } },
          orderBy: { signedAt: "desc" },
          take: 1,
          select: { diagnosis: true },
        },
        appointments: {
          where: { doctorId, status: { in: OPEN_STATUSES }, date: { gte: asDate(clinicDay(new Date())) } },
          orderBy: { date: "asc" },
          take: 1,
          select: { date: true },
        },
        _count: { select: { prescriptions: { where: { doctorId, status: { in: [...SIGNED] } } } } },
      },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const total = counted[0]?.n ?? 0;
    return {
      items: seen.flatMap((s) => {
        const row = byId.get(s.id);
        if (!row) return [];
        const { prescriptions, appointments, _count, ...patient } = row;
        return [
          {
            ...patient,
            lastSeenAt: s.last_seen,
            lastDiagnosis: prescriptions[0]?.diagnosis ?? null,
            prescriptionCount: _count.prescriptions,
            nextFollowUp: appointments[0]?.date.toISOString().slice(0, 10) ?? null,
          },
        ];
      }),
      total,
      page: pageN,
      take: takeN,
      pageCount: Math.max(1, Math.ceil(total / takeN)),
    };
  }

  /**
   * Everything on one of the doctor's own patients: the record as stored, all
   * prescriptions (other doctors' too, with their names), and the serials,
   * lab results and follow-ups this doctor may see.
   */
  @Get(":id/chart")
  @Roles(Role.DOCTOR)
  async chart(@Req() req: { user: User }, @Param("id") id: string) {
    const doctorId = req.user.id;
    if (!UUID.test(id)) throw new NotFoundException("Patient not found");
    const own = await this.prisma.patient.findFirst({
      where: { AND: [{ id }, patientWhereFor(req.user)] },
      select: { id: true },
    });
    // The same answer whether the patient is another doctor's or does not exist.
    if (!own) throw new NotFoundException("Patient not found");

    const [patient, prescriptions, visits, labs, followUps] = await Promise.all([
      this.prisma.patient.findUniqueOrThrow({ where: { id } }),
      this.prisma.prescription.findMany({
        where: { patientId: id, status: { in: [...SIGNED] } },
        orderBy: { signedAt: "desc" },
        take: CHART_MAX,
        include: {
          lines: { orderBy: { sortOrder: "asc" } },
          doctor: { select: { id: true, fullName: true } },
          chamber: { select: { id: true, name: true } },
        },
      }),
      this.prisma.queueItem.findMany({
        where: { patientId: id, chamber: { users: { some: { userId: doctorId } } } },
        orderBy: { createdAt: "desc" },
        take: CHART_MAX,
        include: { chamber: { select: { id: true, name: true } } },
      }),
      this.prisma.labObservation.findMany({ where: { patientId: id }, orderBy: { observedAt: "desc" }, take: CHART_MAX }),
      this.prisma.appointment.findMany({
        where: { patientId: id, doctorId },
        orderBy: { date: "desc" },
        take: CHART_MAX,
        include: { chamber: { select: { id: true, name: true } } },
      }),
    ]);

    return {
      patient,
      prescriptions: prescriptions.map((rx) => {
        if (rx.doctorId === doctorId) return rx;
        const { shareToken: _share, verifyCode: _verify, ...rest } = rx;
        return rest;
      }),
      visits: visits.map((v) => ({ ...v, visitDate: v.visitDate.toISOString().slice(0, 10) })),
      labs,
      followUps: followUps.map((a) => ({
        id: a.id,
        date: a.date.toISOString().slice(0, 10),
        fromDay: a.fromDay?.toISOString().slice(0, 10) ?? null,
        status: shownStatus(a.status, a.date.toISOString().slice(0, 10), clinicDay(new Date())),
        chamber: a.chamber,
        prescriptionId: a.prescriptionId,
        createdAt: a.createdAt,
      })),
    };
  }

  @Get(":id")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  async get(@Req() req: { user: User }, @Param("id") id: string) {
    // Demo localStorage ids like "P-10088" are not Postgres UUIDs — reject cleanly.
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new NotFoundException("Patient not found");
    }
    const visible = patientWhereFor(req.user);
    const patient = await this.prisma.patient.findFirst({
      where: Object.keys(visible).length ? { AND: [{ id }, visible] } : { id },
    });
    if (!patient) throw new NotFoundException("Patient not found");

    // Chip strip: stored chronicMeds first, then unique brands from recent signed Rx.
    // A doctor only sees brands they themselves prescribed.
    const recentRx = await this.prisma.prescription.findMany({
      where: {
        patientId: id,
        status: { in: ["SIGNED", "SUPERSEDED"] },
        ...(req.user.role === Role.DOCTOR ? { doctorId: req.user.id } : {}),
      },
      orderBy: { signedAt: "desc" },
      take: 5,
      include: { lines: { orderBy: { sortOrder: "asc" }, select: { brand: true, dose: true, frequency: true } } },
    });
    const chronicMeds: string[] = [...(patient.chronicMeds || [])];
    const seen = new Set(chronicMeds.map((m) => m.split("·")[0].trim().toLowerCase()));
    for (const rx of recentRx) {
      for (const line of rx.lines) {
        const label = [line.brand, line.dose, line.frequency].filter(Boolean).join(" · ");
        const key = line.brand.toLowerCase();
        if (!label || seen.has(key)) continue;
        seen.add(key);
        chronicMeds.push(label);
        if (chronicMeds.length >= 12) break;
      }
      if (chronicMeds.length >= 12) break;
    }

    return { ...patient, chronicMeds };
  }

  @Post()
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  async create(@Req() req: { user: User }, @Body() dto: CreatePatientDto) {
    const controls = await loadEffectiveOrgControls(this.prisma, req.user);
    if (!controls.patientRegisterEnabled) {
      throw new ServiceUnavailableException(
        "Patient registration is temporarily locked by Super Admin or your clinic plan"
      );
    }
    const { chamberId, ...fields } = dto;
    if (chamberId) await assertChamberAccess(this.prisma, req.user, chamberId);
    let ownerDoctorId: string | undefined =
      req.user.role === Role.DOCTOR ? req.user.id : undefined;
    if (!ownerDoctorId && chamberId) {
      const link = await this.prisma.userChamber.findFirst({
        where: { chamberId, user: { role: Role.DOCTOR, isActive: true } },
        select: { userId: true },
        orderBy: { userId: "asc" },
      });
      ownerDoctorId = link?.userId;
    }
    if (!ownerDoctorId && req.user.role === Role.ADMIN && req.user.clinicId) {
      const doctor = await this.prisma.user.findFirst({
        where: { clinicId: req.user.clinicId, role: Role.DOCTOR, isActive: true },
        select: { id: true },
        orderBy: { id: "asc" },
      });
      ownerDoctorId = doctor?.id;
    }
    if (!ownerDoctorId && req.user.role === Role.ASSISTANT) {
      const mine = await this.prisma.userChamber.findMany({
        where: { userId: req.user.id },
        select: { chamberId: true },
      });
      const chamberIds = mine.map((m) => m.chamberId);
      if (chamberIds.length) {
        const link = await this.prisma.userChamber.findFirst({
          where: {
            chamberId: { in: chamberIds },
            user: { role: Role.DOCTOR, isActive: true },
          },
          select: { userId: true },
        });
        ownerDoctorId = link?.userId;
      }
    }
    const patient = await this.prisma.patient.create({
      data: {
        ...fields,
        referredBy: tidyList(fields.referredBy),
        chamberId: chamberId || null,
        ownerDoctorId,
      },
    });
    void this.realtime.patientChanged(patient.id, true);
    return patient;
  }

  @Patch(":id")
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  async update(
    @Req() req: { user: User },
    @Param("id") id: string,
    @Body() dto: UpdatePatientDto
  ) {
    const controls = await loadEffectiveOrgControls(this.prisma, req.user);
    if (!controls.patientRegisterEnabled) {
      throw new ServiceUnavailableException(
        "Patient updates are temporarily locked by Super Admin or your clinic plan"
      );
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new NotFoundException("Patient not found");
    }
    const visible = patientWhereFor(req.user);
    const existing = await this.prisma.patient.findFirst({
      where: Object.keys(visible).length ? { AND: [{ id }, visible] } : { id },
    });
    if (!existing) throw new NotFoundException("Patient not found");
    if (dto.chamberId) await assertChamberAccess(this.prisma, req.user, dto.chamberId);

    const clinicalOk =
      req.user.role === Role.DOCTOR ||
      req.user.role === Role.ADMIN ||
      req.user.role === Role.SUPER_ADMIN;
    if (
      !clinicalOk &&
      (dto.allergies !== undefined ||
        dto.conditions !== undefined ||
        dto.chronicMeds !== undefined)
    ) {
      throw new ForbiddenException("Assistants cannot edit clinical chart fields");
    }

    const patient = await this.prisma.patient.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.nameBn !== undefined ? { nameBn: dto.nameBn } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.ageYears !== undefined ? { ageYears: dto.ageYears } : {}),
        ...(dto.sex !== undefined ? { sex: dto.sex } : {}),
        ...(dto.weightKg !== undefined ? { weightKg: dto.weightKg } : {}),
        ...(dto.heightCm !== undefined ? { heightCm: dto.heightCm } : {}),
        ...(dto.bloodGroup !== undefined ? { bloodGroup: dto.bloodGroup } : {}),
        ...(dto.address !== undefined ? { address: dto.address } : {}),
        ...(clinicalOk && dto.chronicMeds !== undefined ? { chronicMeds: dto.chronicMeds } : {}),
        ...(clinicalOk && dto.allergies !== undefined ? { allergies: dto.allergies } : {}),
        ...(clinicalOk && dto.conditions !== undefined ? { conditions: dto.conditions } : {}),
        ...(dto.referredBy !== undefined ? { referredBy: tidyList(dto.referredBy) } : {}),
        ...(dto.chamberId !== undefined ? { chamberId: dto.chamberId } : {}),
      },
    });
    void this.realtime.patientChanged(patient.id);
    return patient;
  }

  /**
   * Hides the patient everywhere, for every doctor who shares them. Their
   * prescriptions, payments, files and certificates stay as they are; open
   * bookings are cancelled, since nobody can be expected for them.
   */
  @Delete(":id")
  @Roles(Role.DOCTOR)
  async remove(@Req() req: { user: User }, @Param("id") id: string) {
    const controls = await loadEffectiveOrgControls(this.prisma, req.user);
    if (!controls.patientRegisterEnabled) {
      throw new ServiceUnavailableException("Patient updates are temporarily locked by Super Admin or your clinic plan");
    }
    if (!UUID.test(id)) throw new NotFoundException("Patient not found");
    await this.prisma.$transaction(async (tx) => {
      const patient = await tx.patient.findFirst({ where: { AND: [{ id }, patientWhereFor(req.user)] }, select: { name: true } });
      if (!patient) throw new NotFoundException("Patient not found");
      const queued = await tx.queueItem.findFirst({
        where: { patientId: id, visitDate: { in: todayVisitDateCandidates() }, status: { in: ["waiting", "current"] } },
        select: { serial: true },
      });
      if (queued) throw new ConflictException(`${patient.name} is in today's queue (serial ${queued.serial}). Finish or skip that visit first.`);
      await tx.appointment.updateMany({
        where: { patientId: id, status: { in: OPEN_STATUSES }, date: { gte: asDate(clinicDay(new Date())) } },
        data: { status: "cancelled" },
      });
      await tx.patient.update({ where: { id }, data: { deletedAt: new Date() } });
    });
    void this.realtime.patientChanged(id);
    return { ok: true };
  }
}

/** Trimmed names, without blanks or repeats (case ignored). */
function tidyList(list: string[] | undefined): string[] {
  const seen = new Set<string>();
  return (list ?? [])
    .map((x) => x.trim().replace(/\s+/g, " "))
    .filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
}

@Module({ controllers: [PatientsController] })
export class PatientsModule {}
