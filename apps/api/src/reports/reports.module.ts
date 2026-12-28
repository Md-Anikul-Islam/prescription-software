/** A doctor's basic report: how many prescriptions, patients and appointments, by day, week or month. */

import { Controller, Get, Module, Query, Req, UseGuards } from "@nestjs/common";
import { Prisma, PrescriptionStatus, Role, type User } from "@prisma/client";
import { IsIn, IsOptional, IsUUID } from "class-validator";
import { clinicDay } from "../appointments/follow-up";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { assertChamberAccess } from "../common/clinic-scope";
import { PrismaService } from "../prisma/prisma.service";
import { addDays, periods, soFar, topDiagnoses, UNITS, type Period, type Unit } from "./periods";

class ReportQuery {
  @IsOptional() @IsIn(UNITS) unit?: Unit;
  @IsOptional() @IsUUID() chamberId?: string;
}

type Counts = { prescriptions: number; patients: number; newPatients: number; appointments: number };

/** Midnight in the clinic (UTC+6), as stored. */
const midnight = (day: string) => new Date(`${day}T00:00:00+06:00`);
/** The same for raw SQL: the columns hold UTC without a zone, whatever zone the database runs in. */
const utc = (day: string) => midnight(day).toISOString().slice(0, 19);

@Controller("reports")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.DOCTOR)
class ReportsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("basic")
  async basic(@Req() req: { user: User }, @Query() q: ReportQuery) {
    const unit = q.unit ?? "week";
    if (q.chamberId) await assertChamberAccess(this.prisma, req.user, q.chamberId);
    const today = clinicDay(new Date());
    const { now, before } = soFar(unit, today);
    const bars = periods(unit, today);
    const [counts, texts, medicines] = await Promise.all([
      this.counts(req.user.id, q.chamberId, [...bars, now, before]),
      this.prisma.prescription.findMany({
        where: { ...this.signed(req.user.id, q.chamberId, now), diagnosis: { not: null } },
        select: { diagnosis: true },
        take: 5000,
      }),
      this.prisma.medicationLine.groupBy({
        by: ["brand"],
        where: { prescription: this.signed(req.user.id, q.chamberId, now) },
        _count: { brand: true },
        orderBy: [{ _count: { brand: "desc" } }, { brand: "asc" }],
        take: 5,
      }),
    ]);
    return {
      unit,
      today,
      periods: bars.map((p, i) => ({ ...p, ...counts[i] })),
      now: { ...now, ...counts[bars.length] },
      before: { ...before, ...counts[bars.length + 1] },
      topDiagnoses: topDiagnoses(texts.map((t) => t.diagnosis)),
      topMedicines: medicines.map((m) => ({ name: m.brand, count: m._count.brand })),
    };
  }

  /** Signed in the period; an edited prescription's older version is not counted again. */
  private signed(doctorId: string, chamberId: string | undefined, p: Period): Prisma.PrescriptionWhereInput {
    return { doctorId, chamberId, status: PrescriptionStatus.SIGNED, signedAt: { gte: midnight(p.from), lt: midnight(addDays(p.to, 1)) } };
  }

  private counts(doctorId: string, chamberId: string | undefined, list: Period[]): Promise<Counts[]> {
    const chamber = (col: string) => (chamberId ? Prisma.sql`AND ${Prisma.raw(col)} = ${chamberId}` : Prisma.empty);
    const rows = Prisma.join(
      list.map((p, i) => Prisma.sql`(${i}::int, ${utc(p.from)}::timestamp, ${utc(addDays(p.to, 1))}::timestamp, ${p.from}::date, ${p.to}::date)`),
    );
    return this.prisma.$queryRaw<Counts[]>`
      SELECT rx.n AS "prescriptions", rx.p AS "patients", np.n AS "newPatients", ap.n AS "appointments"
      FROM (VALUES ${rows}) AS b(i, t0, t1, d0, d1)
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS n, count(DISTINCT r.patient_id)::int AS p FROM prescriptions r
        WHERE r.doctor_id = ${doctorId} AND r.status = ${PrescriptionStatus.SIGNED}::"PrescriptionStatus"
          AND r.signed_at >= b.t0 AND r.signed_at < b.t1 ${chamber("r.chamber_id")}
      ) rx
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS n FROM patients p
        WHERE p.owner_doctor_id = ${doctorId} AND p.created_at >= b.t0 AND p.created_at < b.t1 ${chamber("p.chamber_id")}
      ) np
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS n FROM appointments a
        WHERE a.doctor_id = ${doctorId} AND a.date BETWEEN b.d0 AND b.d1
          AND a.status <> 'cancelled' ${chamber("a.chamber_id")}
      ) ap
      ORDER BY b.i`;
  }
}

@Module({ controllers: [ReportsController] })
export class ReportsModule {}
