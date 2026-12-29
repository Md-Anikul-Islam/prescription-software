import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Prisma, PrescriptionStatus, Role, User } from "@prisma/client";
import { assertFeature } from "../org/feature-locks";
import { loadEffectiveOrgControls } from "../org/org.module";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from "class-validator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { assertChamberAccess as assertClinicChamberAccess } from "../common/clinic-scope";
import { patientWhereFor } from "../patients/patient-access";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import { todayVisitDateCandidates } from "../common/visit-date";
import { QueueModule } from "../queue/queue.module";
import { QueueService } from "../queue/queue.service";
import { feeFor, VISIT_TYPES } from "../queue/queue-rules";
import { APPOINTMENT_STATUSES, OPEN_STATUSES, SEEN_STATUSES, shownStatus } from "./status";
import { asDate, clinicDay, followUpDay, isoDay } from "./follow-up";

export type RxFollowUp = {
  doctorId: string;
  patientId: string;
  chamberId?: string | null;
  prescriptionId: string;
  /** When the prescription was signed: its clinic day keys the appointment. */
  signedAt: Date;
  /** Follow-up dates in order of trust: the v2 content's first, then the sent field. */
  dates: unknown[];
};

export type AppointmentResult = { status: "booked" | "cancelled" | "none"; date?: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** 24-hour clinic time, or "" for no time. */
const TIME = /^(([01]\d|2[0-3]):[0-5]\d)?$/;

class BookDto {
  @IsUUID() patientId!: string;
  @IsUUID() chamberId!: string;
  @Matches(DAY) date!: string;
  @IsOptional() @Matches(TIME) time?: string;
  @IsOptional() @IsIn([...VISIT_TYPES]) visitType?: string;
  /** Visit fee in whole taka; left out = the chamber's fee for the visit type. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) feeBdt?: number;
  /** Taka off the fee; 0 or left out = none. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) discountBdt?: number;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  /** For staff of a chamber with several doctors. A doctor always books for themselves. */
  @IsOptional() @IsUUID() doctorId?: string;
}

class ChangeDto {
  @IsOptional() @Matches(DAY) date?: string;
  @IsOptional() @Matches(TIME) time?: string;
  @IsOptional() @IsIn([...VISIT_TYPES]) visitType?: string;
  /** Visit fee in whole taka; left out = the chamber's fee for the visit type. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) feeBdt?: number;
  /** Taka off the fee; 0 or left out = none. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) discountBdt?: number;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @IsOptional() @IsIn([...APPOINTMENT_STATUSES]) status?: string;
  /** For "room_in" on a booking without a chamber: the chamber the doctor is in. */
  @IsOptional() @IsUUID() chamberId?: string;
}

const WITH_PEOPLE = {
  patient: { select: { id: true, patientNo: true, name: true, nameBn: true, phone: true, ageYears: true, sex: true } },
  doctor: { select: { id: true, fullName: true } },
} as const;
type Row = Prisma.AppointmentGetPayload<{ include: typeof WITH_PEOPLE }>;

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
    private readonly realtime: RealtimeService,
  ) {}

  /**
   * Brings the patient into the room: today's serial (given now when they
   * have none) becomes the queue's current patient. Whoever was in goes back
   * to the front of the waiting list.
   */
  private async bringIn(user: User, a: { patientId: string; chamberId: string | null; date: Date; visitType: string | null }, chamberId?: string) {
    if (a.date.toISOString().slice(0, 10) !== clinicDay(new Date())) {
      throw new BadRequestException("Only today's appointment can be brought into the room");
    }
    const where = a.chamberId ?? chamberId;
    if (!where) throw new BadRequestException("Choose the chamber first");
    const row =
      (await this.prisma.queueItem.findFirst({
        where: { chamberId: where, patientId: a.patientId, visitDate: { in: todayVisitDateCandidates() }, status: { in: ["waiting", "current"] } },
        select: { id: true, status: true },
      })) ?? (await this.queue.create(user, { chamberId: where, patientId: a.patientId, visitType: a.visitType ?? undefined }));
    if (row.status !== "current") await this.queue.update(user, row.id, { status: "current" });
  }

  /**
   * Keeps the visit's follow-up appointment in step with its prescription:
   * booked or moved when a follow-up date is set, cancelled when it is
   * removed. Saving the same visit again changes the one appointment. Earlier
   * follow-ups for this doctor and patient that are still booked are marked
   * done: the patient has come. An appointment booked directly is done only
   * once its day is here, so a visit before it does not remove it.
   */
  async fromPrescription(rx: RxFollowUp): Promise<AppointmentResult> {
    try {
      return await this.saveFollowUp(rx);
    } finally {
      this.realtime.appointmentChanged(rx.doctorId, rx.chamberId);
    }
  }

  private async saveFollowUp(rx: RxFollowUp): Promise<AppointmentResult> {
    const visitDay = clinicDay(rx.signedAt);
    const day = followUpDay(visitDay, ...rx.dates);
    const key = { doctorId: rx.doctorId, patientId: rx.patientId, fromDay: asDate(visitDay) };

    await this.prisma.appointment.updateMany({
      where: { doctorId: rx.doctorId, patientId: rx.patientId, status: { in: OPEN_STATUSES }, OR: [{ fromDay: { lt: asDate(visitDay) } }, { fromDay: null, date: { lte: asDate(visitDay) } }] },
      data: { status: "completed" },
    });
    // Today's visit reads "follow-up" while its prescription books the next one.
    await this.prisma.appointment.updateMany({
      where: { doctorId: rx.doctorId, patientId: rx.patientId, date: asDate(visitDay), status: { in: SEEN_STATUSES } },
      data: { status: day ? "followup" : "completed" },
    });

    if (!day) {
      const r = await this.prisma.appointment.updateMany({
        where: { ...key, status: { in: OPEN_STATUSES } },
        data: { status: "cancelled", prescriptionId: rx.prescriptionId },
      });
      return { status: r.count ? "cancelled" : "none" };
    }
    // The same day was already booked directly: one appointment is enough, the follow-up.
    await this.prisma.appointment.updateMany({
      where: { doctorId: rx.doctorId, patientId: rx.patientId, status: { in: OPEN_STATUSES }, fromDay: null, date: asDate(day) },
      data: { status: "cancelled" },
    });
    await this.prisma.appointment.upsert({
      where: { doctorId_patientId_fromDay: key },
      create: { ...key, chamberId: rx.chamberId || null, date: asDate(day), status: "confirmed", visitType: "followup", prescriptionId: rx.prescriptionId },
      update: { chamberId: rx.chamberId || null, date: asDate(day), status: "confirmed", prescriptionId: rx.prescriptionId },
    });
    return { status: "booked", date: day };
  }

  private async assertMember(user: User, chamberId: string) {
    await assertClinicChamberAccess(this.prisma, user, chamberId);
  }

  /** The same day can be booked again after a cancellation, but not twice. */
  private async assertFree(doctorId: string, patientId: string, day: string, exceptId?: string) {
    const taken = await this.prisma.appointment.findFirst({
      where: { doctorId, patientId, status: { in: OPEN_STATUSES }, date: asDate(day), NOT: exceptId ? { id: exceptId } : undefined },
      select: { id: true },
    });
    if (taken) throw new ConflictException("This patient already has an appointment on that day");
  }

  private bookableDay(raw: string): string {
    const day = followUpDay(clinicDay(new Date()), raw);
    if (!day) throw new BadRequestException("Choose today or a later date, within two years");
    return day;
  }

  /** Books a visit directly, without a prescription. */
  async book(user: User, dto: BookDto) {
    await this.assertMember(user, dto.chamberId);
    const day = this.bookableDay(dto.date);

    let doctorId = user.id;
    if (user.role !== Role.DOCTOR) {
      const doctors = await this.prisma.userChamber.findMany({
        where: { chamberId: dto.chamberId, user: { role: Role.DOCTOR, isActive: true } },
        select: { userId: true },
      });
      const pick = dto.doctorId ?? (doctors.length === 1 ? doctors[0].userId : undefined);
      if (!pick || !doctors.some((d) => d.userId === pick)) throw new BadRequestException("Choose a doctor of this chamber");
      doctorId = pick;
    }

    const patient = await this.prisma.patient.findFirst({
      where: { AND: [{ id: dto.patientId }, patientWhereFor(user)] },
      select: { id: true, name: true, phone: true, ageYears: true },
    });
    if (!patient) throw new NotFoundException("Patient not found");
    const missing = [!patient.name?.trim() && "name", !patient.phone?.trim() && "mobile number", patient.ageYears == null && "age"].filter(Boolean);
    if (missing.length) throw new BadRequestException(`Add the patient's ${missing.join(" and ")} before booking`);
    await this.assertFree(doctorId, dto.patientId, day);

    const seen =
      dto.visitType ??
      ((await this.prisma.prescription.findFirst({
        where: { patientId: dto.patientId, doctorId, status: { not: PrescriptionStatus.DRAFT }, signedAt: { not: null } },
        select: { id: true },
      }))
        ? "followup"
        : "new");
    const chamber = await this.prisma.chamber.findUnique({
      where: { id: dto.chamberId },
      select: { feeBdt: true, feeFollowupBdt: true, feeReportBdt: true },
    });
    const feeBdt = dto.feeBdt ?? (chamber ? feeFor(chamber, seen) : undefined) ?? null;
    if (dto.discountBdt && (feeBdt == null || dto.discountBdt > feeBdt)) throw new BadRequestException("The discount is more than the visit fee");
    let row;
    try {
      row = await this.prisma.appointment.create({
        data: {
          doctorId,
          patientId: dto.patientId,
          chamberId: dto.chamberId,
          date: asDate(day),
          time: dto.time || null,
          visitType: seen,
          feeBdt,
          discountBdt: dto.discountBdt || null,
          status: "confirmed",
          note: dto.note?.trim() || null,
        },
        include: WITH_PEOPLE,
      });
    } catch (err) {
      if (typeof err === "object" && err && "code" in err && (err as { code?: string }).code === "P2002") {
        throw new ConflictException("This patient already has an appointment on that day");
      }
      throw err;
    }
    this.realtime.appointmentChanged(doctorId, dto.chamberId);
    return (await this.withArrived([row]))[0];
  }

  /** Reschedules, edits, cancels, or books again after a cancellation. */
  async change(user: User, id: string, dto: ChangeDto) {
    const was = await this.prisma.appointment.findUnique({ where: { id } });
    if (!was) throw new NotFoundException("Appointment not found");
    if (user.role === Role.DOCTOR) {
      if (was.doctorId !== user.id) throw new ForbiddenException("Not your appointment");
    } else if (was.chamberId) await this.assertMember(user, was.chamberId);
    else if (user.role === Role.ASSISTANT) throw new ForbiddenException("This appointment has no chamber");
    else if (user.role === Role.ADMIN && user.clinicId) {
      const doctor = await this.prisma.user.findUnique({ where: { id: was.doctorId }, select: { clinicId: true } });
      if (doctor?.clinicId !== user.clinicId) throw new ForbiddenException("Appointment is outside your clinic");
    }
    if (dto.status === "room_in" && was.status !== "room_in") await this.bringIn(user, was, dto.chamberId);
    const status = dto.status ?? was.status;
    const moving = dto.date !== undefined && dto.date !== was.date.toISOString().slice(0, 10);
    // A visit that happened keeps its day; its status can still be corrected.
    if (moving && (SEEN_STATUSES as string[]).includes(was.status)) throw new ConflictException("This visit is already done");
    const day = moving ? this.bookableDay(dto.date!) : was.date.toISOString().slice(0, 10);
    if ((OPEN_STATUSES as string[]).includes(status)) await this.assertFree(was.doctorId, was.patientId, day, id);
    const fee = dto.feeBdt !== undefined ? dto.feeBdt : was.feeBdt;
    const off = dto.discountBdt !== undefined ? dto.discountBdt : was.discountBdt;
    if (off && (fee == null || off > fee)) throw new BadRequestException("The discount is more than the visit fee");
    let row;
    try {
      row = await this.prisma.appointment.update({
        where: { id },
        data: {
          status,
          date: asDate(day),
          time: dto.time === undefined ? undefined : dto.time || null,
          visitType: dto.visitType,
          feeBdt: dto.feeBdt,
          discountBdt: dto.discountBdt === undefined ? undefined : dto.discountBdt || null,
          note: dto.note === undefined ? undefined : dto.note.trim() || null,
        },
        include: WITH_PEOPLE,
      });
    } catch (err) {
      if (typeof err === "object" && err && "code" in err && (err as { code?: string }).code === "P2002") {
        throw new ConflictException("This patient already has an appointment on that day");
      }
      throw err;
    }
    this.realtime.appointmentChanged(was.doctorId, was.chamberId);
    return (await this.withArrived([row]))[0];
  }

  /** Adds whether the patient got a serial on the appointment's day. */
  private async withArrived(rows: Row[]) {
    const days = [...new Set(rows.map((r) => r.date.getTime()))].map((t) => new Date(t));
    const doctorIds = [...new Set(rows.map((r) => r.doctorId))];
    const here = rows.length
      ? await this.prisma.queueItem.findMany({
          where: {
            visitDate: { in: days },
            patientId: { in: rows.map((r) => r.patientId) },
            chamber: { users: { some: { userId: { in: doctorIds } } } },
          },
          select: { patientId: true, visitDate: true, chamberId: true },
        })
      : [];
    const cameAny = new Set(here.map((q) => `${q.patientId}:${q.visitDate.toISOString().slice(0, 10)}`));
    const cameChamber = new Set(
      here.map((q) => `${q.patientId}:${q.visitDate.toISOString().slice(0, 10)}:${q.chamberId}`),
    );
    const today = clinicDay(new Date());
    return rows.map((a) => {
      const date = a.date.toISOString().slice(0, 10);
      const arrived = a.chamberId
        ? cameChamber.has(`${a.patientId}:${date}:${a.chamberId}`)
        : cameAny.has(`${a.patientId}:${date}`);
      return {
        id: a.id,
        date,
        fromDay: a.fromDay?.toISOString().slice(0, 10) ?? null,
        status: shownStatus(a.status, date, today),
        time: a.time,
        visitType: a.visitType ?? "followup",
        feeBdt: a.feeBdt,
        discountBdt: a.discountBdt ?? 0,
        note: a.note ?? "",
        arrived,
        chamberId: a.chamberId,
        prescriptionId: a.prescriptionId,
        patient: a.patient,
        doctor: a.doctor,
      };
    });
  }

  /**
   * Booked visits on a day (default today) or from `from` to `to`, finished
   * ones too with `all`. A doctor sees their own; chamber staff see their chamber's.
   */
  async list(user: User, q: { chamberId?: string; date?: string; from?: string; to?: string; all?: string; status?: string }) {
    const from = isoDay(q.from ?? q.date ?? clinicDay(new Date()));
    const to = isoDay(q.to ?? q.date ?? from);
    if (!from || !to) throw new BadRequestException("Dates must be YYYY-MM-DD");
    if (Date.parse(to) < Date.parse(from) || Date.parse(to) - Date.parse(from) > 92 * 86_400_000) {
      throw new BadRequestException("Ask for at most 3 months at a time");
    }

    // Default: still expected. `all`: every status, cancelled ones too.
    const where: Prisma.AppointmentWhereInput = {
      date: { gte: asDate(from), lte: asDate(to) },
      patient: { deletedAt: null },
      ...(q.all ? {} : { status: { in: OPEN_STATUSES } }),
    };
    if (user.role === Role.DOCTOR) {
      where.doctorId = user.id;
      // A doctor's bookings without a chamber show in each of their chambers.
      if (q.chamberId) where.OR = [{ chamberId: q.chamberId }, { chamberId: null }];
    } else {
      if (user.role === Role.ASSISTANT) {
        if (!q.chamberId) throw new BadRequestException("chamberId is required");
        await this.assertMember(user, q.chamberId);
      }
      if (user.role === Role.ADMIN && user.clinicId) {
        if (q.chamberId) await this.assertMember(user, q.chamberId);
        else {
          where.OR = [
            { doctor: { clinicId: user.clinicId } },
            { chamber: { users: { some: { user: { clinicId: user.clinicId } } } } },
          ];
        }
      }
      if (q.chamberId) where.chamberId = q.chamberId;
    }

    const rows = await this.prisma.appointment.findMany({
      where,
      orderBy: [{ date: "asc" }, { time: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: 1000,
      include: WITH_PEOPLE,
    });
    const shown = await this.withArrived(rows);
    return q.status ? shown.filter((a) => a.status === q.status) : shown;
  }
}

@Controller("appointments")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.DOCTOR, Role.ASSISTANT, Role.ADMIN, Role.SUPER_ADMIN)
class AppointmentsController {
  constructor(
    private readonly appointments: AppointmentsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  list(
    @Req() req: { user: User },
    @Query("chamberId") chamberId?: string,
    @Query("date") date?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("all") all?: string,
    @Query("status") status?: string,
  ) {
    return this.appointments.list(req.user, { chamberId, date, from, to, all, status });
  }

  @Post()
  async book(@Req() req: { user: User }, @Body() dto: BookDto) {
    assertFeature(await loadEffectiveOrgControls(this.prisma, req.user), "appointments", "Appointments are locked by Super Admin or your clinic plan");
    return this.appointments.book(req.user, dto);
  }

  @Patch(":id")
  async change(@Req() req: { user: User }, @Param("id") id: string, @Body() dto: ChangeDto) {
    assertFeature(await loadEffectiveOrgControls(this.prisma, req.user), "appointments", "Appointments are locked by Super Admin or your clinic plan");
    return this.appointments.change(req.user, id, dto);
  }
}

@Module({
  imports: [QueueModule],
  controllers: [AppointmentsController],
  providers: [AppointmentsService],
  exports: [AppointmentsService],
})
export class AppointmentsModule {}
