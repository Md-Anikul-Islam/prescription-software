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
    if (user.role === Role.SUPER_ADMIN || user.role === Role.ADMIN) return;
    const link = await this.prisma.userChamber.findUnique({
      where: { userId_chamberId: { userId: user.id, chamberId } },
    });
    if (!link) throw new ForbiddenException("You are not assigned to this chamber");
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
      where: { chamberId, visitDate: { in: visitDates } },
      include: { patient: { select: { id: true, name: true, phone: true, ageYears: true, sex: true } } },
      orderBy: [{ serial: "asc" }],
    });
    const receipts = await this.prisma.visitFeeReceipt.findMany({
      where: { doctorId, chamberId, visitDate: asDate(day) },
      include: RECEIPT_INCLUDE,
      orderBy: { paidAt: "asc" },
    });
    const paidByQueue = new Map(
      receipts.filter((r) => r.status === VisitFeeReceiptStatus.ISSUED && r.queueItemId).map((r) => [r.queueItemId as string, r]),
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
      receipts: receipts.map((r) => this.present(r)),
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
    const day = isoFromDate(queue.visitDate);
    const closed = await this.prisma.chamberDayClose.findUnique({
      where: { doctorId_chamberId_visitDate: { doctorId, chamberId: body.chamberId, visitDate: asDate(day) } },
    });
    if (closed) throw new ConflictException("This chamber day is already closed");

    const existing = await this.prisma.visitFeeReceipt.findFirst({
      where: { queueItemId: queue.id, doctorId, status: VisitFeeReceiptStatus.ISSUED },
    });
    if (existing) throw new ConflictException(`Visit fee already collected · ${existing.invoiceNo}`);

    const feeBdt = body.feeBdt ?? queue.feeBdt ?? queue.chamber.feeBdt ?? 0;
    let money: { feeBdt: number; tenderedBdt: number; changeBdt: number };
    try {
      money = assertCollection(feeBdt, body.tenderedBdt);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : "Invalid amounts");
    }

    const receipt = await this.prisma.$transaction(async (tx) => {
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
    const rows = await this.prisma.visitFeeReceipt.findMany({
      where: {
        doctorId: user.id,
        visitDate: { gte: asDate(from), lte: asDate(to) },
        ...(query.chamberId ? { chamberId: query.chamberId } : {}),
        ...(status ? { status } : {}),
      },
      include: RECEIPT_INCLUDE,
      orderBy: { paidAt: "desc" },
      take: 500,
    });
    return { from, to, items: rows.map((r) => this.present(r)), totals: this.sum(rows.filter((r) => r.status === "ISSUED")) };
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
    await this.prisma.visitFeeReceipt.update({
      where: { id },
      data: { status: VisitFeeReceiptStatus.VOID, voidReason: reason?.trim() || "Voided by doctor" },
    });
    const day = isoFromDate(row.visitDate);
    const close = await this.prisma.chamberDayClose.findUnique({
      where: {
        doctorId_chamberId_visitDate: { doctorId: row.doctorId, chamberId: row.chamberId, visitDate: asDate(day) },
      },
    });
    if (close) await this.refreshClose(row.doctorId, row.chamberId, day);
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

  private async issuedForDay(doctorId: string, chamberId: string, day: string) {
    return this.prisma.visitFeeReceipt.findMany({
      where: {
        doctorId,
        chamberId,
        visitDate: asDate(day),
        status: VisitFeeReceiptStatus.ISSUED,
      },
    });
  }

  private async refreshClose(doctorId: string, chamberId: string, day: string) {
    const issued = await this.issuedForDay(doctorId, chamberId, day);
    const totals = this.sum(issued);
    await this.prisma.chamberDayClose.update({
      where: { doctorId_chamberId_visitDate: { doctorId, chamberId, visitDate: asDate(day) } },
      data: totals,
    });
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
    const existing = await this.prisma.chamberDayClose.findUnique({
      where: { doctorId_chamberId_visitDate: { doctorId, chamberId: body.chamberId, visitDate: asDate(day) } },
    });
    if (existing) throw new ConflictException("This chamber day is already closed");
    const issued = await this.issuedForDay(doctorId, body.chamberId, day);
    const totals = this.sum(issued);
    const close = await this.prisma.chamberDayClose.create({
      data: {
        doctorId,
        chamberId: body.chamberId,
        visitDate: asDate(day),
        ...totals,
        closedById: user.id,
        note: body.note?.trim() || null,
      },
      include: {
        chamber: { select: { id: true, name: true } },
        closedBy: { select: { id: true, fullName: true, role: true } },
      },
    });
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
    const existing = await this.prisma.chamberDayClose.findUnique({
      where: {
        doctorId_chamberId_visitDate: { doctorId: user.id, chamberId: body.chamberId, visitDate: asDate(day) },
      },
    });
    if (!existing) throw new NotFoundException("That chamber day is not closed");
    await this.prisma.chamberDayClose.delete({ where: { id: existing.id } });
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
