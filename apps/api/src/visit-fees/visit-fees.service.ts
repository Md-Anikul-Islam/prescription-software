import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AccountsManager,
  Prisma,
  Role,
  User,
  VisitFeeReceiptStatus,
} from "@prisma/client";
import { assertChamberAccess as assertClinicChamberAccess } from "../common/clinic-scope";
import { isUniqueViolation } from "../common/queue-serial";
import { PrismaService } from "../prisma/prisma.service";
import {
  asDate,
  assertCollection,
  INCOME_PERIODS,
  invoiceNo,
  isoDay,
  isoFromDate,
  periodBounds,
  todayIso,
  type IncomePeriod,
} from "./visit-fees-math";

const RECEIPT_INCLUDE = {
  patient: { select: { id: true, name: true, nameBn: true, phone: true, ageYears: true, sex: true } },
  chamber: { select: { id: true, name: true, address: true, phone: true, feeBdt: true } },
  doctor: { select: { id: true, fullName: true, bmdcNumber: true, specialty: true } },
  collectedBy: { select: { id: true, fullName: true, role: true } },
  queueItem: { select: { id: true, serial: true, status: true } },
} as const;

type ReceiptRow = Prisma.VisitFeeReceiptGetPayload<{ include: typeof RECEIPT_INCLUDE }>;

const MANAGERS = new Set<string>([AccountsManager.DOCTOR, AccountsManager.ASSISTANT]);

@Injectable()
export class VisitFeesService {
  constructor(private readonly prisma: PrismaService) {}

  private dayOrToday(raw?: string): string {
    if (!raw) return todayIso();
    const day = isoDay(raw);
    if (!day) throw new BadRequestException("Date must be YYYY-MM-DD");
    return day;
  }

  private async assertChamberAccess(user: User, chamberId: string) {
    await assertClinicChamberAccess(this.prisma, user, chamberId);
  }

  private async lockDay(tx: Prisma.TransactionClient, doctorId: string, chamberId: string, day: string) {
    const key = `vf:${doctorId}:${chamberId}:${day}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }

  private async chamberDoctors(chamberId: string) {
    const links = await this.prisma.userChamber.findMany({
      where: { chamberId, user: { role: Role.DOCTOR, isActive: true } },
      include: { user: { select: { id: true, fullName: true, specialty: true } } },
    });
    return links.map((l) => l.user);
  }

  async managerFor(doctorId: string): Promise<AccountsManager> {
    const row = await this.prisma.doctorAccountsSetting.findUnique({ where: { doctorId } });
    return row?.manager ?? AccountsManager.DOCTOR;
  }

  private async resolveDoctorId(user: User, chamberId: string, doctorId?: string): Promise<string> {
    if (user.role === Role.DOCTOR) return user.id;
    const doctors = await this.chamberDoctors(chamberId);
    if (!doctors.length) throw new BadRequestException("No doctor is assigned to this chamber");
    if (doctorId) {
      if (!doctors.some((d) => d.id === doctorId)) {
        throw new BadRequestException("That doctor is not assigned to this chamber");
      }
      return doctorId;
    }
    if (doctors.length === 1) return doctors[0].id;
    throw new BadRequestException("Pick which doctor this visit fee is for");
  }

  private canCollect(user: User, manager: AccountsManager, doctorId: string): boolean {
    if (manager === AccountsManager.DOCTOR) return user.role === Role.DOCTOR && user.id === doctorId;
    return user.role === Role.ASSISTANT;
  }

  private present(row: ReceiptRow) {
    return {
      id: row.id,
      invoiceNo: row.invoiceNo,
      doctorId: row.doctorId,
      chamberId: row.chamberId,
      patientId: row.patientId,
      queueItemId: row.queueItemId,
      visitDate: isoFromDate(row.visitDate),
      feeBdt: row.feeBdt,
      tenderedBdt: row.tenderedBdt,
      changeBdt: row.changeBdt,
      method: row.method,
      note: row.note,
      status: row.status,
      voidReason: row.voidReason,
      paidAt: row.paidAt.toISOString(),
      patient: row.patient,
      chamber: row.chamber,
      doctor: row.doctor,
      collectedBy: row.collectedBy,
      serial: row.queueItem?.serial ?? null,
    };
  }

  async getSettings(user: User, chamberId?: string) {
    if (user.role === Role.DOCTOR) {
      const manager = await this.managerFor(user.id);
      return { doctorId: user.id, manager };
    }
    if (!chamberId) throw new BadRequestException("chamberId is required");
    await this.assertChamberAccess(user, chamberId);
    const doctors = await this.chamberDoctors(chamberId);
    const settings = await Promise.all(
      doctors.map(async (d) => ({
        doctorId: d.id,
        doctorName: d.fullName,
        manager: await this.managerFor(d.id),
      })),
    );
    return { chamberId, doctors: settings };
  }

  async saveSettings(user: User, manager: string) {
    if (user.role !== Role.DOCTOR) throw new ForbiddenException("Only the doctor can choose who manages accounts");
    if (!MANAGERS.has(manager)) throw new BadRequestException("manager must be DOCTOR or ASSISTANT");
    const row = await this.prisma.doctorAccountsSetting.upsert({
      where: { doctorId: user.id },
      create: { doctorId: user.id, manager: manager as AccountsManager },
      update: { manager: manager as AccountsManager },
    });
    await this.prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "visit_fee.manager",
        entityType: "DoctorAccountsSetting",
        entityId: user.id,
        meta: { manager: row.manager },
      },
    });
    return { doctorId: user.id, manager: row.manager };
  }

  async desk(user: User, chamberId: string, doctorIdRaw?: string, dayRaw?: string) {
    if (!chamberId) throw new BadRequestException("chamberId is required");
    await this.assertChamberAccess(user, chamberId);
    const day = this.dayOrToday(dayRaw);
    const doctorId = await this.resolveDoctorId(user, chamberId, doctorIdRaw);
    if (user.role === Role.ASSISTANT) {
      const assigned = await this.prisma.userChamber.findUnique({
        where: { userId_chamberId: { userId: doctorId, chamberId } },
      });
      if (!assigned) throw new ForbiddenException("That doctor is not assigned to this chamber");
    }
    const manager = await this.managerFor(doctorId);
    const chamber = await this.prisma.chamber.findUnique({
      where: { id: chamberId },
      select: { id: true, name: true, feeBdt: true },
    });
    if (!chamber) throw new NotFoundException("Chamber not found");

    const visitDates = [asDate(day), new Date(`${day}T12:00:00.000Z`)];
    const queue = await this.prisma.queueItem.findMany({
      where: { chamberId, visitDate: { in: visitDates }, patient: { deletedAt: null } },
      include: { patient: { select: { id: true, name: true, phone: true, ageYears: true, sex: true } } },
      orderBy: [{ serial: "asc" }],
    });
    const receipts = await this.prisma.visitFeeReceipt.findMany({
      where: { doctorId, chamberId, visitDate: asDate(day) },
      include: RECEIPT_INCLUDE,
      orderBy: { paidAt: "asc" },
    });
    const issuedForVisits = queue.length
      ? await this.prisma.visitFeeReceipt.findMany({
          where: {
            queueItemId: { in: queue.map((q) => q.id) },
            status: VisitFeeReceiptStatus.ISSUED,
          },
          include: RECEIPT_INCLUDE,
        })
      : [];
    const paidByQueue = new Map(
      issuedForVisits.filter((r) => r.queueItemId).map((r) => [r.queueItemId as string, r]),
    );
    const close = await this.prisma.chamberDayClose.findUnique({
      where: { doctorId_chamberId_visitDate: { doctorId, chamberId, visitDate: asDate(day) } },
    });
    const issued = receipts.filter((r) => r.status === VisitFeeReceiptStatus.ISSUED);
    const doctors = user.role === Role.DOCTOR ? undefined : await this.chamberDoctors(chamberId);

    return {
      day,
      chamber,
      doctorId,
      manager,
      canCollect: this.canCollect(user, manager, doctorId) && !close,
      dayClosed: Boolean(close),
      dayClose: close
        ? {
            id: close.id,
            receiptCount: close.receiptCount,
            feeTotalBdt: close.feeTotalBdt,
            tenderedTotalBdt: close.tenderedTotalBdt,
            changeTotalBdt: close.changeTotalBdt,
            closedAt: close.closedAt.toISOString(),
            note: close.note,
          }
        : null,
      totals: this.sum(issued),
      doctors,
      queue: queue.map((q) => {
        const paid = paidByQueue.get(q.id);
        const feeBdt = q.feeBdt ?? chamber.feeBdt ?? 0;
        return {
          queueItemId: q.id,
          serial: q.serial,
          status: q.status,
          feeBdt,
          patient: q.patient,
          paid: Boolean(paid),
          receiptId: paid?.id ?? null,
          invoiceNo: paid?.invoiceNo ?? null,
        };
      }),
      receipts: [
        ...receipts,
        ...issuedForVisits.filter((r) => !receipts.some((own) => own.id === r.id)),
      ].map((r) => this.present(r)),
    };
  }

  private sum(rows: { feeBdt: number; tenderedBdt: number; changeBdt: number }[]) {
    return rows.reduce(
      (acc, r) => ({
        receiptCount: acc.receiptCount + 1,
        feeTotalBdt: acc.feeTotalBdt + r.feeBdt,
        tenderedTotalBdt: acc.tenderedTotalBdt + r.tenderedBdt,
        changeTotalBdt: acc.changeTotalBdt + r.changeBdt,
      }),
      { receiptCount: 0, feeTotalBdt: 0, tenderedTotalBdt: 0, changeTotalBdt: 0 },
    );
  }

  async collect(
    user: User,
    body: {
      chamberId: string;
      queueItemId: string;
      doctorId?: string;
      feeBdt?: number;
      tenderedBdt: number;
      note?: string;
    },
  ) {
    await this.assertChamberAccess(user, body.chamberId);
    const queue = await this.prisma.queueItem.findUnique({
      where: { id: body.queueItemId },
      include: { chamber: true, patient: true },
    });
    if (!queue || queue.chamberId !== body.chamberId) throw new NotFoundException("Queue visit not found");
    const doctorId = await this.resolveDoctorId(user, body.chamberId, body.doctorId);
    const manager = await this.managerFor(doctorId);
    if (!this.canCollect(user, manager, doctorId)) {
      throw new ForbiddenException(
        manager === AccountsManager.DOCTOR
          ? "The doctor collects visit fees for this chamber"
          : "The assistant collects visit fees for this chamber",
      );
    }
    if (queue.status === "skipped") {
      throw new BadRequestException("A skipped visit cannot take a visit fee");
    }
    const day = isoFromDate(queue.visitDate);
    const feeBdt = body.feeBdt ?? queue.feeBdt ?? queue.chamber.feeBdt ?? 0;
    let money: { feeBdt: number; tenderedBdt: number; changeBdt: number };
    try {
      money = assertCollection(feeBdt, body.tenderedBdt);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : "Invalid amounts");
    }

    let receipt: ReceiptRow;
    try {
      receipt = await this.prisma.$transaction(async (tx) => {
        await this.lockDay(tx, doctorId, body.chamberId, day);
        const closed = await tx.chamberDayClose.findUnique({
          where: { doctorId_chamberId_visitDate: { doctorId, chamberId: body.chamberId, visitDate: asDate(day) } },
        });
        if (closed) throw new ConflictException("This chamber day is already closed");
        const existing = await tx.visitFeeReceipt.findFirst({
          where: { queueItemId: queue.id, status: VisitFeeReceiptStatus.ISSUED },
        });
        if (existing) throw new ConflictException(`Visit fee already collected · ${existing.invoiceNo}`);
        const seq = await tx.visitFeeInvoiceSeq.upsert({
          where: { doctorId },
          create: { doctorId, lastNo: 1 },
          update: { lastNo: { increment: 1 } },
        });
        return tx.visitFeeReceipt.create({
          data: {
            invoiceNo: invoiceNo(seq.lastNo, day, doctorId),
            doctorId,
            chamberId: body.chamberId,
            patientId: queue.patientId,
            queueItemId: queue.id,
            visitDate: asDate(day),
            feeBdt: money.feeBdt,
            tenderedBdt: money.tenderedBdt,
            changeBdt: money.changeBdt,
            method: "cash",
            note: body.note?.trim() || null,
            collectedById: user.id,
          },
          include: RECEIPT_INCLUDE,
        });
      });
    } catch (err) {
      if (err instanceof ConflictException) throw err;
      if (isUniqueViolation(err)) {
        throw new ConflictException("Visit fee already collected for this visit");
      }
      throw err;
    }

    await this.prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "visit_fee.collect",
        entityType: "VisitFeeReceipt",
        entityId: receipt.id,
        meta: { invoiceNo: receipt.invoiceNo, feeBdt: receipt.feeBdt, tenderedBdt: receipt.tenderedBdt },
      },
    });

    return this.present(receipt);
  }

  async listReceipts(user: User, query: { chamberId?: string; from?: string; to?: string; status?: string }) {
    if (user.role !== Role.DOCTOR) throw new ForbiddenException("Doctor accounts records only");
    const from = query.from ? this.dayOrToday(query.from) : todayIso();
    const to = query.to ? this.dayOrToday(query.to) : from;
    if (query.chamberId) await this.assertChamberAccess(user, query.chamberId);
    const status =
      query.status === "VOID"
        ? VisitFeeReceiptStatus.VOID
        : query.status === "ALL"
          ? undefined
          : VisitFeeReceiptStatus.ISSUED;
    const where = {
      doctorId: user.id,
      visitDate: { gte: asDate(from), lte: asDate(to) },
      ...(query.chamberId ? { chamberId: query.chamberId } : {}),
      ...(status ? { status } : {}),
    };
    const [rows, issued] = await Promise.all([
      this.prisma.visitFeeReceipt.findMany({
        where,
        include: RECEIPT_INCLUDE,
        orderBy: { paidAt: "desc" },
        take: 2000,
      }),
      this.prisma.visitFeeReceipt.findMany({
        where: { ...where, status: VisitFeeReceiptStatus.ISSUED },
        select: { feeBdt: true, tenderedBdt: true, changeBdt: true, status: true },
      }),
    ]);
    return {
      from,
      to,
      items: rows.map((r) => this.present(r)),
      totals: this.sum(issued),
      truncated: rows.length >= 2000,
    };
  }

  async getReceipt(user: User, id: string) {
    const row = await this.prisma.visitFeeReceipt.findUnique({ where: { id }, include: RECEIPT_INCLUDE });
    if (!row) throw new NotFoundException("Invoice not found");
    if (user.role === Role.DOCTOR && row.doctorId !== user.id) throw new ForbiddenException("Not your invoice");
    if (user.role === Role.ASSISTANT) await this.assertChamberAccess(user, row.chamberId);
    if (user.role !== Role.DOCTOR && user.role !== Role.ASSISTANT) {
      throw new ForbiddenException("Cannot open this invoice");
    }
    return this.present(row);
  }

  async voidReceipt(user: User, id: string, reason?: string) {
    if (user.role !== Role.DOCTOR) throw new ForbiddenException("Only the doctor can void a visit-fee invoice");
    const row = await this.prisma.visitFeeReceipt.findUnique({ where: { id } });
    if (!row || row.doctorId !== user.id) throw new NotFoundException("Invoice not found");
    if (row.status === VisitFeeReceiptStatus.VOID) return this.getReceipt(user, id);
    const day = isoFromDate(row.visitDate);
    await this.prisma.$transaction(async (tx) => {
      await this.lockDay(tx, row.doctorId, row.chamberId, day);
      await tx.visitFeeReceipt.update({
        where: { id },
        data: { status: VisitFeeReceiptStatus.VOID, voidReason: reason?.trim() || "Voided by doctor" },
      });
      const close = await tx.chamberDayClose.findUnique({
        where: {
          doctorId_chamberId_visitDate: { doctorId: row.doctorId, chamberId: row.chamberId, visitDate: asDate(day) },
        },
      });
      if (close) {
        const issued = await tx.visitFeeReceipt.findMany({
          where: {
            doctorId: row.doctorId,
            chamberId: row.chamberId,
            visitDate: asDate(day),
            status: VisitFeeReceiptStatus.ISSUED,
          },
        });
        await tx.chamberDayClose.update({
          where: { id: close.id },
          data: this.sum(issued),
        });
      }
    });
    await this.prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "visit_fee.void",
        entityType: "VisitFeeReceipt",
        entityId: id,
        meta: { invoiceNo: row.invoiceNo, reason: reason || null },
      },
    });
    return this.getReceipt(user, id);
  }

  async closeDay(user: User, body: { chamberId: string; doctorId?: string; day?: string; note?: string }) {
    await this.assertChamberAccess(user, body.chamberId);
    const doctorId = await this.resolveDoctorId(user, body.chamberId, body.doctorId);
    const manager = await this.managerFor(doctorId);
    const doctorSelf = user.role === Role.DOCTOR && user.id === doctorId;
    if (!doctorSelf && !this.canCollect(user, manager, doctorId)) {
      throw new ForbiddenException("Only the accounts manager or the doctor can close the chamber day");
    }
    const day = this.dayOrToday(body.day);
    let close;
    try {
      close = await this.prisma.$transaction(async (tx) => {
        await this.lockDay(tx, doctorId, body.chamberId, day);
        const existing = await tx.chamberDayClose.findUnique({
          where: { doctorId_chamberId_visitDate: { doctorId, chamberId: body.chamberId, visitDate: asDate(day) } },
        });
        if (existing) throw new ConflictException("This chamber day is already closed");
        const issued = await tx.visitFeeReceipt.findMany({
          where: {
            doctorId,
            chamberId: body.chamberId,
            visitDate: asDate(day),
            status: VisitFeeReceiptStatus.ISSUED,
          },
        });
        return tx.chamberDayClose.create({
          data: {
            doctorId,
            chamberId: body.chamberId,
            visitDate: asDate(day),
            ...this.sum(issued),
            closedById: user.id,
            note: body.note?.trim() || null,
          },
          include: {
            chamber: { select: { id: true, name: true } },
            closedBy: { select: { id: true, fullName: true, role: true } },
          },
        });
      });
    } catch (err) {
      if (err instanceof ConflictException) throw err;
      if (isUniqueViolation(err)) throw new ConflictException("This chamber day is already closed");
      throw err;
    }
    await this.prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "visit_fee.day_close",
        entityType: "ChamberDayClose",
        entityId: close.id,
        meta: { day, feeTotalBdt: close.feeTotalBdt },
      },
    });
    return {
      id: close.id,
      doctorId,
      chamberId: close.chamberId,
      chamberName: close.chamber.name,
      visitDate: day,
      receiptCount: close.receiptCount,
      feeTotalBdt: close.feeTotalBdt,
      tenderedTotalBdt: close.tenderedTotalBdt,
      changeTotalBdt: close.changeTotalBdt,
      closedAt: close.closedAt.toISOString(),
      closedBy: close.closedBy,
      note: close.note,
    };
  }

  async reopenDay(user: User, body: { chamberId: string; day?: string }) {
    if (user.role !== Role.DOCTOR) throw new ForbiddenException("Only the doctor can reopen a closed chamber day");
    await this.assertChamberAccess(user, body.chamberId);
    const day = this.dayOrToday(body.day);
    await this.prisma.$transaction(async (tx) => {
      await this.lockDay(tx, user.id, body.chamberId, day);
      const existing = await tx.chamberDayClose.findUnique({
        where: {
          doctorId_chamberId_visitDate: { doctorId: user.id, chamberId: body.chamberId, visitDate: asDate(day) },
        },
      });
      if (!existing) throw new NotFoundException("That chamber day is not closed");
      await tx.chamberDayClose.delete({ where: { id: existing.id } });
    });
    return { reopened: true, day, chamberId: body.chamberId };
  }

  async listDayCloses(user: User, query: { from?: string; to?: string; chamberId?: string }) {
    if (user.role !== Role.DOCTOR) throw new ForbiddenException("Doctor accounts only");
    const from = query.from ? this.dayOrToday(query.from) : `${todayIso().slice(0, 4)}-01-01`;
    const to = query.to ? this.dayOrToday(query.to) : todayIso();
    if (query.chamberId) await this.assertChamberAccess(user, query.chamberId);
    const rows = await this.prisma.chamberDayClose.findMany({
      where: {
        doctorId: user.id,
        visitDate: { gte: asDate(from), lte: asDate(to) },
        ...(query.chamberId ? { chamberId: query.chamberId } : {}),
      },
      include: {
        chamber: { select: { id: true, name: true } },
        closedBy: { select: { id: true, fullName: true, role: true } },
      },
      orderBy: { visitDate: "desc" },
    });
    return {
      from,
      to,
      items: rows.map((c) => ({
        id: c.id,
        chamberId: c.chamberId,
        chamberName: c.chamber.name,
        visitDate: isoFromDate(c.visitDate),
        receiptCount: c.receiptCount,
        feeTotalBdt: c.feeTotalBdt,
        tenderedTotalBdt: c.tenderedTotalBdt,
        changeTotalBdt: c.changeTotalBdt,
        closedAt: c.closedAt.toISOString(),
        closedBy: c.closedBy,
        note: c.note,
      })),
    };
  }

  async income(user: User, query: { period?: string; on?: string; chamberId?: string }) {
    if (user.role !== Role.DOCTOR) throw new ForbiddenException("Doctor income is on the doctor panel");
    const period = (INCOME_PERIODS as readonly string[]).includes(String(query.period || "day"))
      ? (query.period as IncomePeriod) || "day"
      : null;
    if (!period) throw new BadRequestException("period must be day, week, month, or year");
    const on = this.dayOrToday(query.on);
    const { from, to } = periodBounds(period, on);
    if (query.chamberId) await this.assertChamberAccess(user, query.chamberId);
    const rows = await this.prisma.visitFeeReceipt.findMany({
      where: {
        doctorId: user.id,
        status: VisitFeeReceiptStatus.ISSUED,
        visitDate: { gte: asDate(from), lte: asDate(to) },
        ...(query.chamberId ? { chamberId: query.chamberId } : {}),
      },
      include: { chamber: { select: { id: true, name: true } } },
    });
    const byChamberMap = new Map<string, { chamberId: string; chamberName: string; receiptCount: number; feeTotalBdt: number }>();
    const byDayMap = new Map<string, { day: string; receiptCount: number; feeTotalBdt: number }>();
    for (const r of rows) {
      const day = isoFromDate(r.visitDate);
      const chamber = byChamberMap.get(r.chamberId) || {
        chamberId: r.chamberId,
        chamberName: r.chamber.name,
        receiptCount: 0,
        feeTotalBdt: 0,
      };
      chamber.receiptCount += 1;
      chamber.feeTotalBdt += r.feeBdt;
      byChamberMap.set(r.chamberId, chamber);
      const dayRow = byDayMap.get(day) || { day, receiptCount: 0, feeTotalBdt: 0 };
      dayRow.receiptCount += 1;
      dayRow.feeTotalBdt += r.feeBdt;
      byDayMap.set(day, dayRow);
    }
    const closes = await this.prisma.chamberDayClose.findMany({
      where: {
        doctorId: user.id,
        visitDate: { gte: asDate(from), lte: asDate(to) },
        ...(query.chamberId ? { chamberId: query.chamberId } : {}),
      },
    });
    return {
      period,
      on,
      from,
      to,
      ...this.sum(rows),
      closedDays: closes.length,
      byChamber: [...byChamberMap.values()].sort((a, b) => b.feeTotalBdt - a.feeTotalBdt),
      byDay: [...byDayMap.values()].sort((a, b) => a.day.localeCompare(b.day)),
    };
  }
}
