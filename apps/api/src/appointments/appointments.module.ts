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
import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from "class-validator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { assertChamberAccess as assertClinicChamberAccess } from "../common/clinic-scope";
import { patientWhereFor } from "../patients/patient-access";
import { PrismaService } from "../prisma/prisma.service";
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
  @IsOptional() @IsIn(["new", "followup"]) visitType?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  /** For staff of a chamber with several doctors. A doctor always books for themselves. */
  @IsOptional() @IsUUID() doctorId?: string;
}

class ChangeDto {
  @IsOptional() @Matches(DAY) date?: string;
  @IsOptional() @Matches(TIME) time?: string;
  @IsOptional() @IsIn(["new", "followup"]) visitType?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @IsOptional() @IsIn(["booked", "cancelled"]) status?: string;
}

const WITH_PEOPLE = {
  patient: { select: { id: true, name: true, nameBn: true, phone: true, ageYears: true, sex: true } },
  doctor: { select: { id: true, fullName: true } },
} as const;
type Row = Prisma.AppointmentGetPayload<{ include: typeof WITH_PEOPLE }>;

@Injectable()
export class AppointmentsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Keeps the visit's follow-up appointment in step with its prescription:
   * booked or moved when a follow-up date is set, cancelled when it is
   * removed. Saving the same visit again changes the one appointment. Earlier
   * follow-ups for this doctor and patient that are still booked are marked
   * done: the patient has come. An appointment booked directly is done only
   * once its day is here, so a visit before it does not remove it.
   */
  async fromPrescription(rx: RxFollowUp): Promise<AppointmentResult> {
    const visitDay = clinicDay(rx.signedAt);
    const day = followUpDay(visitDay, ...rx.dates);
    const key = { doctorId: rx.doctorId, patientId: rx.patientId, fromDay: asDate(visitDay) };

    await this.prisma.appointment.updateMany({
      where: { doctorId: rx.doctorId, patientId: rx.patientId, status: "booked", OR: [{ fromDay: { lt: asDate(visitDay) } }, { fromDay: null, date: { lte: asDate(visitDay) } }] },
      data: { status: "done" },
    });

    if (!day) {
      const r = await this.prisma.appointment.updateMany({
        where: { ...key, status: "booked" },
        data: { status: "cancelled", prescriptionId: rx.prescriptionId },
      });
      return { status: r.count ? "cancelled" : "none" };
    }
    // The same day was already booked directly: one appointment is enough, the follow-up.
    await this.prisma.appointment.updateMany({
      where: { doctorId: rx.doctorId, patientId: rx.patientId, status: "booked", fromDay: null, date: asDate(day) },
      data: { status: "cancelled" },
    });
    await this.prisma.appointment.upsert({
      where: { doctorId_patientId_fromDay: key },
      create: { ...key, chamberId: rx.chamberId || null, date: asDate(day), status: "booked", prescriptionId: rx.prescriptionId },
      update: { chamberId: rx.chamberId || null, date: asDate(day), status: "booked", prescriptionId: rx.prescriptionId },
    });
    return { status: "booked", date: day };
  }

  private async assertMember(user: User, chamberId: string) {
    await assertClinicChamberAccess(this.prisma, user, chamberId);
  }

  /** The same day can be booked again after a cancellation, but not twice. */
  private async assertFree(doctorId: string, patientId: string, day: string, exceptId?: string) {
    const taken = await this.prisma.appointment.findFirst({
      where: { doctorId, patientId, status: "booked", date: asDate(day), NOT: exceptId ? { id: exceptId } : undefined },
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
      select: { id: true },
    });
    if (!patient) throw new NotFoundException("Patient not found");
    await this.assertFree(doctorId, dto.patientId, day);

    const seen =
      dto.visitType ??
      ((await this.prisma.prescription.findFirst({
        where: { patientId: dto.patientId, doctorId, status: { not: PrescriptionStatus.DRAFT }, signedAt: { not: null } },
        select: { id: true },
      }))
        ? "followup"
        : "new");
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
    if (was.status === "done") throw new ConflictException("This visit is already done");

    const status = dto.status ?? was.status;
    const day = dto.date ? this.bookableDay(dto.date) : was.date.toISOString().slice(0, 10);
    if (status === "booked") await this.assertFree(was.doctorId, was.patientId, day, id);
    let row;
    try {
      row = await this.prisma.appointment.update({
        where: { id },
        data: {
          status,
          date: asDate(day),
          time: dto.time === undefined ? undefined : dto.time || null,
          visitType: dto.visitType,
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
    return rows.map((a) => {
      const date = a.date.toISOString().slice(0, 10);
      return {
        id: a.id,
        date,
        fromDay: a.fromDay?.toISOString().slice(0, 10) ?? null,
        status: a.status,
        time: a.time,
        visitType: a.visitType ?? "followup",
        note: a.note ?? "",
        arrived: a.chamberId
          ? cameChamber.has(`${a.patientId}:${date}:${a.chamberId}`)
          : cameAny.has(`${a.patientId}:${date}`),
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
  async list(user: User, q: { chamberId?: string; date?: string; from?: string; to?: string; all?: string }) {
    const from = isoDay(q.from ?? q.date ?? clinicDay(new Date()));
    const to = isoDay(q.to ?? q.date ?? from);
    if (!from || !to) throw new BadRequestException("Dates must be YYYY-MM-DD");
    if (Date.parse(to) < Date.parse(from) || Date.parse(to) - Date.parse(from) > 62 * 86_400_000) {
      throw new BadRequestException("Ask for at most 62 days at a time");
    }

    const where: Prisma.AppointmentWhereInput = {
      status: q.all ? { in: ["booked", "done"] } : "booked",
      date: { gte: asDate(from), lte: asDate(to) },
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
    return this.withArrived(rows);
  }
}

@Controller("appointments")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.DOCTOR, Role.ASSISTANT, Role.ADMIN, Role.SUPER_ADMIN)
class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  list(
    @Req() req: { user: User },
    @Query("chamberId") chamberId?: string,
    @Query("date") date?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("all") all?: string,
  ) {
    return this.appointments.list(req.user, { chamberId, date, from, to, all });
  }

  @Post()
  book(@Req() req: { user: User }, @Body() dto: BookDto) {
    return this.appointments.book(req.user, dto);
  }

  @Patch(":id")
  change(@Req() req: { user: User }, @Param("id") id: string, @Body() dto: ChangeDto) {
    return this.appointments.change(req.user, id, dto);
  }
}

@Module({
  controllers: [AppointmentsController],
  providers: [AppointmentsService],
  exports: [AppointmentsService],
})
export class AppointmentsModule {}
