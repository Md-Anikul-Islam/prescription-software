import { BadRequestException, Controller, ForbiddenException, Get, Injectable, Module, Query, Req, UseGuards } from "@nestjs/common";
import { Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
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

@Injectable()
export class AppointmentsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Keeps the visit's follow-up appointment in step with its prescription:
   * booked or moved when a follow-up date is set, cancelled when it is
   * removed. Saving the same visit again changes the one appointment. Earlier
   * follow-ups for this doctor and patient that are still booked are marked
   * done: the patient has come.
   */
  async fromPrescription(rx: RxFollowUp): Promise<AppointmentResult> {
    const visitDay = clinicDay(rx.signedAt);
    const day = followUpDay(visitDay, ...rx.dates);
    const key = { doctorId: rx.doctorId, patientId: rx.patientId, fromDay: asDate(visitDay) };

    await this.prisma.appointment.updateMany({
      where: { doctorId: rx.doctorId, patientId: rx.patientId, status: "booked", fromDay: { lt: asDate(visitDay) } },
      data: { status: "done" },
    });

    if (!day) {
      const r = await this.prisma.appointment.updateMany({
        where: { ...key, status: "booked" },
        data: { status: "cancelled", prescriptionId: rx.prescriptionId },
      });
      return { status: r.count ? "cancelled" : "none" };
    }
    await this.prisma.appointment.upsert({
      where: { doctorId_patientId_fromDay: key },
      create: { ...key, chamberId: rx.chamberId || null, date: asDate(day), status: "booked", prescriptionId: rx.prescriptionId },
      update: { chamberId: rx.chamberId || null, date: asDate(day), status: "booked", prescriptionId: rx.prescriptionId },
    });
    return { status: "booked", date: day };
  }

  /**
   * Booked follow-ups on a day (default today) or from `from` to `to`. A doctor
   * sees their own; chamber staff see their chamber's.
   */
  async list(user: User, q: { chamberId?: string; date?: string; from?: string; to?: string }) {
    const from = isoDay(q.from ?? q.date ?? clinicDay(new Date()));
    const to = isoDay(q.to ?? q.date ?? from);
    if (!from || !to) throw new BadRequestException("Dates must be YYYY-MM-DD");
    if (Date.parse(to) < Date.parse(from) || Date.parse(to) - Date.parse(from) > 62 * 86_400_000) {
      throw new BadRequestException("Ask for at most 62 days at a time");
    }

    const where: Record<string, unknown> = { status: "booked", date: { gte: asDate(from), lte: asDate(to) } };
    if (q.chamberId) where.chamberId = q.chamberId;
    if (user.role === Role.DOCTOR) where.doctorId = user.id;
    else if (user.role === Role.ASSISTANT) {
      if (!q.chamberId) throw new BadRequestException("chamberId is required");
      const member = await this.prisma.userChamber.findUnique({
        where: { userId_chamberId: { userId: user.id, chamberId: q.chamberId } },
      });
      if (!member) throw new ForbiddenException("Not a member of this chamber");
    }

    const rows = await this.prisma.appointment.findMany({
      where,
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      take: 1000,
      include: {
        patient: { select: { id: true, name: true, nameBn: true, phone: true, ageYears: true, sex: true } },
        doctor: { select: { id: true, fullName: true } },
      },
    });
    return rows.map((a) => ({
      id: a.id,
      date: a.date.toISOString().slice(0, 10),
      fromDay: a.fromDay.toISOString().slice(0, 10),
      status: a.status,
      chamberId: a.chamberId,
      prescriptionId: a.prescriptionId,
      patient: a.patient,
      doctor: a.doctor,
    }));
  }
}

@Controller("appointments")
class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.DOCTOR, Role.ASSISTANT, Role.ADMIN, Role.SUPER_ADMIN)
  @Get()
  list(
    @Req() req: { user: User },
    @Query("chamberId") chamberId?: string,
    @Query("date") date?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.appointments.list(req.user, { chamberId, date, from, to });
  }
}

@Module({
  controllers: [AppointmentsController],
  providers: [AppointmentsService],
  exports: [AppointmentsService],
})
export class AppointmentsModule {}
