import {
  Body,
  Controller,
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
import { IsArray, IsIn, IsObject, IsOptional, IsString, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { randomBytes } from "node:crypto";
import { Prisma, PrescriptionStatus, Role, User } from "@prisma/client";
import { AuthModule } from "../auth/auth.module";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { allocateQueueSerial, isUniqueViolation, withSerialRetry } from "../common/queue-serial";
import { assertChamberAccess } from "../common/clinic-scope";
import { conflictScopeFor } from "../common/conflict-scope";
import { clinicDay } from "../appointments/follow-up";
import { visitDateFromClient } from "../common/visit-date";
import { patientAccess, patientWhereFor } from "../patients/patient-access";
import { callNextIfAutomatic, lockQueue } from "../queue/queue-flow";
import { loadEffectiveOrgControls, offlineRxLimit } from "../org/org.module";
import { featureOn, lockedSpecialtySection } from "../org/feature-locks";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import { parseContentV2, toLegacy } from "../prescriptions/content";
import { DoctorGroupsModule, DoctorGroupsService } from "../doctor-groups/doctor-groups.module";
import { DoctorItemsModule, DoctorItemsService } from "../doctor-items/doctor-items.module";
import { AppointmentsModule, AppointmentsService } from "../appointments/appointments.module";

class SyncOpDto {
  @IsString() id!: string;
  @IsString() type!: string;
  @IsObject() payload!: Record<string, unknown>;
  @IsOptional() @IsString() createdAt?: string;
  /** Client outbox bookkeeping — ignored by the server. */
  @IsOptional() attempts?: number;
  @IsOptional() @IsString() lastError?: string;
}

class SyncPushDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SyncOpDto)
  ops!: SyncOpDto[];
}

class ResolveConflictDto {
  @IsOptional()
  @IsIn(["acknowledged", "closed", "open"])
  status?: "acknowledged" | "closed" | "open";

  @IsOptional()
  @IsString()
  note?: string;
}

type ConflictRow = {
  opId: string;
  type: string;
  entityType: string;
  entityId: string;
  reason: string;
  resolution: "server_wins" | "client_applied" | "idempotent_ack";
  serverUpdatedAt?: string;
};

function normalizeQueueStatus(raw: unknown): string {
  const s = String(raw || "waiting").trim().toLowerCase();
  // Seed + older clients used "called"; doctor/assistant UI use "current".
  if (s === "called" || s === "in_consult" || s === "in-consult" || s === "consult") {
    return "current";
  }
  if (s === "completed" || s === "finished") return "done";
  if (s === "waiting" || s === "current" || s === "done" || s === "skipped") return s;
  // Unknown statuses collapse to waiting — never persist free-text.
  return "waiting";
}

@Controller("sync")
class SyncController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly doctorGroups: DoctorGroupsService,
    private readonly doctorItems: DoctorItemsService,
    private readonly appointments: AppointmentsService,
    private readonly realtime: RealtimeService,
  ) {}

  @Get("status")
  async status() {
    return {
      service: "clinical-os-sync",
      ready: true,
      serverTime: new Date().toISOString(),
      features: ["push", "pull", "conflicts", "auth_required"],
      policy: {
        patients: "last_write_wins",
        queue: "last_write_wins",
        prescriptions: "signed_immutable_idempotent",
      },
    };
  }

  /**
   * Sync conflict cases for admin resolution.
   * `status` filter: open (default) | acknowledged | closed | all
   */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR)
  @Get("conflicts")
  async conflicts(
    @Req() req: { user: User },
    @Query("take") take?: string,
    @Query("page") page?: string,
    @Query("status") status?: string
  ) {
    const limit = Math.min(Math.max(Number(take) || 25, 1), 100);
    const pageN = Math.max(1, Number(page) || 1);
    const skip = (pageN - 1) * limit;
    const st = (status || "open").toLowerCase();
    const statusWhere =
      st === "all"
        ? {}
        : { status: st === "acknowledged" || st === "closed" ? st : "open" };
    const scope = await conflictScopeFor(this.prisma, req.user);
    const where = { ...statusWhere, ...scope };

    const [total, cases] = await this.prisma.$transaction([
      this.prisma.syncConflictCase.count({ where }),
      this.prisma.syncConflictCase.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: limit,
        skip,
        include: {
          resolvedBy: { select: { id: true, fullName: true, role: true } },
        },
      }),
    ]);

    return {
      total,
      page: pageN,
      take: limit,
      pageCount: Math.max(1, Math.ceil(total / limit)),
      conflicts: cases.map((c) => ({
        id: c.id,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        opId: c.opId,
        entityType: c.entityType,
        entityId: c.entityId,
        resolution: c.conflictKind,
        reason: c.reason,
        status: c.status,
        adminNote: c.adminNote,
        resolvedAt: c.resolvedAt,
        resolvedBy: c.resolvedBy,
        sourceAuditId: c.sourceAuditId,
      })),
      serverTime: new Date().toISOString(),
    };
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Patch("conflicts/:id")
  async resolveConflict(
    @Req() req: { user: User },
    @Param("id") id: string,
    @Body() dto: ResolveConflictDto
  ) {
    const existing = await this.prisma.syncConflictCase.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Conflict case not found");
    const visible = await this.prisma.syncConflictCase.findFirst({
      where: { id, ...(await conflictScopeFor(this.prisma, req.user)) },
      select: { id: true },
    });
    if (!visible) throw new NotFoundException("Conflict case not found");

    const nextStatus = dto.status || "acknowledged";
    const updated = await this.prisma.syncConflictCase.update({
      where: { id },
      data: {
        status: nextStatus,
        adminNote: dto.note?.trim() || existing.adminNote,
        resolvedById: nextStatus === "open" ? null : req.user.id,
        resolvedAt: nextStatus === "open" ? null : new Date(),
      },
      include: {
        resolvedBy: { select: { id: true, fullName: true, role: true } },
      },
    });

    await this.prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "sync.conflict.resolve",
        entityType: "SyncConflictCase",
        entityId: id,
        meta: {
          status: nextStatus,
          note: dto.note || null,
          priorStatus: existing.status,
        },
      },
    });

    return updated;
  }

  /**
   * Accept offline outbox ops (JWT required).
   * Conflict policy: LWW by updatedAt; signed Rx create is idempotent by id.
   */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  @Post("push")
  async push(@Req() req: { user: User }, @Body() body: SyncPushDto) {
    const controls = await loadEffectiveOrgControls(this.prisma, req.user);
    if (!controls.syncPushEnabled) {
      throw new ServiceUnavailableException(
        "Sync push is temporarily locked by Super Admin or your clinic plan"
      );
    }
    const actorId = req.user.id;
    const ackedIds: string[] = [];
    const errors: { id: string; message: string }[] = [];
    const conflicts: ConflictRow[] = [];
    const chambers = new Set<string>();
    const patients = new Set<string>();

    for (const op of body.ops || []) {
      try {
        const result = await this.applyOp(op, actorId, req.user, controls);
        ackedIds.push(op.id);
        if (result.chamberId) chambers.add(result.chamberId);
        if (result.patientId) patients.add(result.patientId);
        if (result.conflict) conflicts.push(result.conflict);
        const audit = await this.prisma.auditLog.create({
          data: {
            actorId,
            action: `sync.${op.type}`,
            entityType: "SyncOp",
            entityId: op.id,
            meta: {
              type: op.type,
              conflict: result.conflict || undefined,
            },
          },
        });
        if (result.conflict && result.conflict.resolution !== "idempotent_ack") {
          await this.prisma.syncConflictCase.create({
            data: {
              sourceAuditId: audit.id,
              opId: result.conflict.opId,
              entityType: result.conflict.entityType,
              entityId: result.conflict.entityId,
              conflictKind: result.conflict.resolution,
              reason: result.conflict.reason,
              status: "open",
            },
          });
        }
      } catch (err) {
        errors.push({
          id: op.id,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // Once per chamber and patient, however many changes came in. (Prescriptions signal by themselves.)
    for (const id of chambers) this.realtime.queueChanged(id, "appointments");
    for (const id of patients) void this.realtime.patientChanged(id);

    return {
      ackedIds,
      errors,
      conflicts,
      serverTime: new Date().toISOString(),
      policy: {
        patients: "last_write_wins",
        queue: "last_write_wins",
        prescriptions: "signed_immutable_idempotent",
      },
    };
  }

  /**
   * Incremental pull for multi-device / reconnect.
   * `since` = ISO timestamp cursor (inclusive gte). Defaults to last ~7 days if omitted.
   */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.DOCTOR, Role.ASSISTANT)
  @Get("pull")
  async pull(
    @Req() req: { user: User },
    @Query("since") since?: string,
    @Query("take") take?: string
  ) {
    const limit = Math.min(Math.max(Number(take) || 100, 1), 300);
    const sinceDate = since ? new Date(since) : new Date(Date.now() - 7 * 24 * 3600 * 1000);
    if (Number.isNaN(sinceDate.getTime())) {
      return {
        serverTime: new Date().toISOString(),
        since: null,
        patients: [],
        prescriptions: [],
        queue: [],
        error: "Invalid since cursor",
      };
    }

    const doctorId = req.user.role === Role.DOCTOR ? req.user.id : null;
    const isClinician =
      req.user.role === Role.DOCTOR || req.user.role === Role.ASSISTANT;
    const clinicAdmin = req.user.role === Role.ADMIN && Boolean(req.user.clinicId);
    const chamberIds = isClinician
      ? (
          await this.prisma.userChamber.findMany({
            where: { userId: req.user.id },
            select: { chamberId: true },
          })
        ).map((c) => c.chamberId)
      : clinicAdmin
        ? (
            await this.prisma.chamber.findMany({
              where: { users: { some: { user: { clinicId: req.user.clinicId as string } } } },
              select: { id: true },
            })
          ).map((c) => c.id)
        : [];

    // Assistants must not pull the whole patient table — scope to chamber doctors / queue.
    let patientWhere: Record<string, unknown> = {
      updatedAt: { gte: sinceDate },
      deletedAt: null,
    };
    if (doctorId) {
      patientWhere = { ...patientWhere, ownerDoctorId: doctorId };
    } else if (clinicAdmin) {
      patientWhere = {
        ...patientWhere,
        OR: [
          { ownerDoctor: { clinicId: req.user.clinicId } },
          ...(chamberIds.length ? [{ queueItems: { some: { chamberId: { in: chamberIds } } } }] : []),
        ],
      };
    } else if (req.user.role === Role.ASSISTANT) {
      if (!chamberIds.length) {
        patientWhere = { ...patientWhere, id: { in: [] } };
      } else {
        const chamberDoctors = await this.prisma.userChamber.findMany({
          where: { chamberId: { in: chamberIds }, user: { role: Role.DOCTOR } },
          select: { userId: true },
        });
        const ownerIds = [...new Set(chamberDoctors.map((c) => c.userId))];
        patientWhere = {
          ...patientWhere,
          OR: [
            ...(ownerIds.length ? [{ ownerDoctorId: { in: ownerIds } }] : []),
            { queueItems: { some: { chamberId: { in: chamberIds } } } },
          ],
        };
      }
    }

    // Clinicians with zero chamber memberships must not pull the whole org queue.
    const queueWhere =
      (isClinician || clinicAdmin) && chamberIds.length === 0
        ? null
        : {
            updatedAt: { gte: sinceDate },
            ...(chamberIds.length ? { chamberId: { in: chamberIds } } : {}),
          };

    const deletedWhere = { ...patientWhere, deletedAt: { not: null } };
    const [patients, deletedPatients, prescriptions, queue] = await Promise.all([
      this.prisma.patient.findMany({
        where: patientWhere,
        orderBy: { updatedAt: "asc" },
        take: limit,
      }),
      // Tombstones only: the client drops the patient and never sees the name again.
      this.prisma.patient.findMany({
        where: deletedWhere,
        orderBy: { updatedAt: "asc" },
        take: limit,
        select: { id: true, deletedAt: true, updatedAt: true },
      }),
      this.prisma.prescription.findMany({
        where: {
          updatedAt: { gte: sinceDate },
          status: { in: [PrescriptionStatus.SIGNED, PrescriptionStatus.SUPERSEDED] },
          patient: { deletedAt: null },
          ...(doctorId ? { doctorId } : {}),
          ...(clinicAdmin ? { doctor: { clinicId: req.user.clinicId } } : {}),
          ...(req.user.role === Role.ASSISTANT
            ? { chamberId: { in: chamberIds.length ? chamberIds : ["__none__"] } }
            : {}),
        },
        orderBy: { updatedAt: "asc" },
        take: limit,
        include: {
          lines: { orderBy: { sortOrder: "asc" } },
          patient: { select: { id: true, name: true, phone: true } },
        },
      }),
      queueWhere
        ? this.prisma.queueItem.findMany({
            where: { ...queueWhere, patient: { deletedAt: null } },
            orderBy: { updatedAt: "asc" },
            take: limit,
            include: {
              patient: {
                select: {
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
                },
              },
            },
          })
        : Promise.resolve([]),
    ]);

    const stamps = [
      ...patients.map((p) => p.updatedAt.getTime()),
      ...deletedPatients.map((p) => p.updatedAt.getTime()),
      ...prescriptions.map((p) => p.updatedAt.getTime()),
      ...queue.map((q) => q.updatedAt.getTime()),
    ];
    const hitLimit =
      patients.length >= limit ||
      deletedPatients.length >= limit ||
      prescriptions.length >= limit ||
      queue.length >= limit;
    // When one collection hits `take`, advance only to the earliest truncated
    // tail so the other collections are not skipped on the next pull.
    const truncatedTails = [
      patients.length >= limit ? patients[patients.length - 1]?.updatedAt.getTime() : null,
      deletedPatients.length >= limit ? deletedPatients[deletedPatients.length - 1]?.updatedAt.getTime() : null,
      prescriptions.length >= limit ? prescriptions[prescriptions.length - 1]?.updatedAt.getTime() : null,
      queue.length >= limit ? queue[queue.length - 1]?.updatedAt.getTime() : null,
    ].filter((n): n is number => typeof n === "number");
    const cursor =
      truncatedTails.length > 0
        ? new Date(Math.min(...truncatedTails)).toISOString()
        : stamps.length > 0
          ? new Date(Math.max(...stamps)).toISOString()
          : sinceDate.toISOString();

    return {
      serverTime: new Date().toISOString(),
      since: sinceDate.toISOString(),
      cursor,
      hasMore: hitLimit,
      policy: {
        patients: "last_write_wins",
        queue: "last_write_wins",
        prescriptions: "signed_immutable_idempotent",
      },
      patients: [
        ...patients,
        ...deletedPatients.map((p) => ({
          id: p.id,
          deletedAt: p.deletedAt?.toISOString() ?? null,
          updatedAt: p.updatedAt.toISOString(),
        })),
      ],
      prescriptions,
      queue,
    };
  }

  private clientStamp(op: SyncOpDto, payload: Record<string, unknown>): Date {
    const raw = payload.updatedAt || payload.authoredOn || op.createdAt;
    const d = raw ? new Date(String(raw)) : new Date(0);
    return Number.isNaN(d.getTime()) ? new Date(0) : d;
  }

  /** Doctors own their synced patients. Staff may only name a doctor they can already work with. */
  private async ownerDoctorForSync(user: User, rawOwner: unknown): Promise<string | undefined> {
    if (user.role === Role.DOCTOR) return user.id;
    const requested = rawOwner ? String(rawOwner) : "";
    if (requested) {
      const doctor = await this.prisma.user.findFirst({
        where: { id: requested, role: Role.DOCTOR, isActive: true },
        select: { id: true, clinicId: true },
      });
      if (!doctor) throw new Error("ownerDoctorId must be an active doctor");
      if (user.role === Role.ADMIN && user.clinicId && doctor.clinicId !== user.clinicId) {
        throw new Error("Owner doctor is outside your clinic");
      }
      if (user.role === Role.ASSISTANT) {
        const shared = await this.prisma.userChamber.findFirst({
          where: { userId: doctor.id, chamber: { users: { some: { userId: user.id } } } },
          select: { userId: true },
        });
        if (!shared) throw new Error("Owner doctor is outside your chambers");
      }
      return doctor.id;
    }
    if (user.role === Role.ASSISTANT) {
      const link = await this.prisma.userChamber.findFirst({
        where: { userId: user.id, chamber: { users: { some: { user: { role: Role.DOCTOR, isActive: true } } } } },
        select: { chamberId: true },
      });
      if (!link) return undefined;
      const doctor = await this.prisma.userChamber.findFirst({
        where: { chamberId: link.chamberId, user: { role: Role.DOCTOR, isActive: true } },
        select: { userId: true },
        orderBy: { userId: "asc" },
      });
      return doctor?.userId;
    }
    if (user.role === Role.ADMIN && user.clinicId) {
      const doctor = await this.prisma.user.findFirst({
        where: { clinicId: user.clinicId, role: Role.DOCTOR, isActive: true },
        select: { id: true },
        orderBy: { id: "asc" },
      });
      return doctor?.id;
    }
    return undefined;
  }

  private async applyOp(
    op: SyncOpDto,
    actorId: string,
    user: User,
    controls: Awaited<ReturnType<typeof loadEffectiveOrgControls>>,
  ): Promise<{ conflict?: ConflictRow; chamberId?: string; patientId?: string }> {
    const p = op.payload || {};
    switch (op.type) {
      case "patient.upsert": {
        const id = String(p.id || "");
        const ownerDoctorId = await this.ownerDoctorForSync(user, p.ownerDoctorId);
        // Only overwrite array fields when the client explicitly sends them —
        // a partial upsert must not wipe allergies/conditions to [].
        const allergies = Array.isArray(p.allergies) ? (p.allergies as string[]) : undefined;
        const conditions = Array.isArray(p.conditions) ? (p.conditions as string[]) : undefined;
        const chronicMeds = Array.isArray(p.chronicMeds) ? (p.chronicMeds as string[]) : undefined;
        const base = {
          name: String(p.name || "Unknown"),
          nameBn: p.nameBn ? String(p.nameBn) : undefined,
          phone: p.phone ? String(p.phone) : undefined,
          ageYears: typeof p.ageYears === "number" ? p.ageYears : undefined,
          sex: p.sex ? String(p.sex) : undefined,
          weightKg: typeof p.weightKg === "number" ? p.weightKg : undefined,
          heightCm: typeof p.heightCm === "number" ? p.heightCm : undefined,
          bloodGroup: p.bloodGroup ? String(p.bloodGroup) : undefined,
          address: p.address ? String(p.address) : undefined,
        };
        const createData = {
          ...base,
          ownerDoctorId,
          allergies: allergies ?? [],
          conditions: conditions ?? [],
          chronicMeds: chronicMeds ?? [],
        };
        // Ownership stays with the doctor already on the chart. A later sync must not reassign it.
        const updateData = {
          ...base,
          ...(allergies !== undefined ? { allergies } : {}),
          ...(conditions !== undefined ? { conditions } : {}),
          ...(chronicMeds !== undefined ? { chronicMeds } : {}),
        };
        if (id) {
          const existing = await this.prisma.patient.findUnique({ where: { id } });
          if (existing) {
            const visible = await this.prisma.patient.findFirst({
              where: { AND: [{ id }, patientWhereFor(user)] },
              select: { id: true },
            });
            if (!visible && !existing.deletedAt) throw new Error("Patient is outside your access");
          }
          if (existing?.deletedAt) {
            return {
              conflict: {
                opId: op.id,
                type: op.type,
                entityType: "Patient",
                entityId: id,
                reason: "This patient was deleted",
                resolution: "server_wins",
                serverUpdatedAt: existing.updatedAt.toISOString(),
              },
            };
          }
          if (existing && existing.updatedAt > this.clientStamp(op, p)) {
            return {
              conflict: {
                opId: op.id,
                type: op.type,
                entityType: "Patient",
                entityId: id,
                reason: "Server patient is newer than outbox op — kept server version",
                resolution: "server_wins",
                serverUpdatedAt: existing.updatedAt.toISOString(),
              },
            };
          }
          await this.prisma.patient.upsert({
            where: { id },
            create: { id, ...createData },
            update: updateData,
          });
          return { patientId: id };
        }
        const created = await this.prisma.patient.create({ data: createData });
        return { patientId: created.id };
      }
      case "queue.upsert": {
        const chamberId = String(p.chamberId || "");
        const patientId = String(p.patientId || "");
        if (!chamberId || !patientId) throw new Error("queue.upsert requires chamberId + patientId");
        await assertChamberAccess(this.prisma, user, chamberId);
        const visiblePatient = await this.prisma.patient.findFirst({
          where: { AND: [{ id: patientId }, patientWhereFor(user)] },
          select: { id: true },
        });
        if (!visiblePatient) throw new Error("Patient is outside your access");
        const visitDate = visitDateFromClient(p.visitDate);
        const status = normalizeQueueStatus(p.status);
        if (typeof p.feeBdt === "number" && (!Number.isInteger(p.feeBdt) || p.feeBdt < 0)) {
          throw new Error("feeBdt must be a whole taka amount of 0 or more");
        }
        const feeBdt = typeof p.feeBdt === "number" ? p.feeBdt : undefined;
        let clientSerial = typeof p.serial === "number" ? p.serial : null;
        const existingId = p.id ? String(p.id) : null;
        const vitalsJson =
          p.vitalsJson && typeof p.vitalsJson === "object"
            ? (p.vitalsJson as Prisma.InputJsonValue)
            : p.vitals && typeof p.vitals === "object"
              ? (p.vitals as Prisma.InputJsonValue)
              : undefined;
        let touched = chamberId;
        if (existingId) {
          const existing = await this.prisma.queueItem.findUnique({ where: { id: existingId } });
          if (existing) await assertChamberAccess(this.prisma, user, existing.chamberId);
          if (existing && existing.updatedAt > this.clientStamp(op, p)) {
            if (!(status === "done" && existing.status !== "done")) {
              return {
                conflict: {
                  opId: op.id,
                  type: op.type,
                  entityType: "QueueItem",
                  entityId: existingId,
                  reason: "Server queue row is newer — kept server version",
                  resolution: "server_wins",
                  serverUpdatedAt: existing.updatedAt.toISOString(),
                },
              };
            }
          }
          if (existing) {
            touched = existing.chamberId;
            await this.prisma.$transaction(async (tx) => {
              await lockQueue(tx, existing.chamberId);
              if (status === "current") {
                await tx.queueItem.updateMany({
                  where: {
                    chamberId: existing.chamberId,
                    visitDate: existing.visitDate,
                    status: "current",
                    NOT: { id: existingId },
                  },
                  data: { status: "waiting" },
                });
              }
              await tx.queueItem.update({
                where: { id: existingId },
                data: {
                  status,
                  feeBdt,
                  ...(vitalsJson !== undefined ? { vitalsJson } : {}),
                },
              });
              if ((status === "done" || status === "skipped") && existing.status === "current") {
                await callNextIfAutomatic(tx, {
                  chamberId: existing.chamberId,
                  visitDate: existing.visitDate,
                });
              }
            });
          } else {
            await withSerialRetry(async () => {
              await this.prisma.$transaction(async (tx) => {
                await lockQueue(tx, chamberId);
                const already = await tx.queueItem.findFirst({
                  where: {
                    chamberId,
                    patientId,
                    visitDate,
                    status: { in: ["waiting", "current"] },
                  },
                  select: { id: true },
                });
                if (already) throw new Error("Patient is already in today's queue");
                if (status === "current") {
                  await tx.queueItem.updateMany({
                    where: { chamberId, visitDate, status: "current" },
                    data: { status: "waiting" },
                  });
                }
                const serial =
                  clientSerial ?? (await allocateQueueSerial(tx, chamberId, visitDate));
                try {
                  await tx.queueItem.create({
                    data: {
                      id: existingId,
                      chamberId,
                      patientId,
                      serial,
                      status,
                      feeBdt,
                      vitalsJson,
                      visitDate,
                    },
                  });
                } catch (err) {
                  if (isUniqueViolation(err) && clientSerial != null) clientSerial = null;
                  throw err;
                }
              });
            });
          }
        } else {
          await withSerialRetry(async () => {
            await this.prisma.$transaction(async (tx) => {
              await lockQueue(tx, chamberId);
              const already = await tx.queueItem.findFirst({
                where: {
                  chamberId,
                  patientId,
                  visitDate,
                  status: { in: ["waiting", "current"] },
                },
                select: { id: true },
              });
              if (already) throw new Error("Patient is already in today's queue");
              if (status === "current") {
                await tx.queueItem.updateMany({
                  where: { chamberId, visitDate, status: "current" },
                  data: { status: "waiting" },
                });
              }
              const serial =
                clientSerial ?? (await allocateQueueSerial(tx, chamberId, visitDate));
              try {
                await tx.queueItem.create({
                  data: {
                    chamberId,
                    patientId,
                    serial,
                    status,
                    feeBdt,
                    vitalsJson,
                    visitDate,
                  },
                });
              } catch (err) {
                if (isUniqueViolation(err) && clientSerial != null) clientSerial = null;
                throw err;
              }
            });
          });
        }
        return { chamberId: touched };
      }
      case "prescription.sign": {
        const patientId = String(p.patientId || "");
        // Always bind signed Rx to the authenticated doctor (ignore spoofed payload doctorId)
        const doctorId = actorId;
        if (!patientId) throw new Error("prescription.sign requires patientId");
        if (user.role !== Role.DOCTOR) {
          throw new Error("Only doctors can push signed prescriptions");
        }
        const rxId = p.id ? String(p.id) : undefined;
        if (rxId) {
          const existing = await this.prisma.prescription.findUnique({ where: { id: rxId } });
          if (existing) {
            return {
              conflict: {
                opId: op.id,
                type: op.type,
                entityType: "Prescription",
                entityId: rxId,
                reason: "Prescription already on server — idempotent ack",
                resolution: "idempotent_ack",
                serverUpdatedAt: existing.updatedAt.toISOString(),
              },
            };
          }
        }
        // Also a patient deleted meanwhile: a prescription written offline is never lost.
        const patient = await this.prisma.patient.findFirst({
          where: { AND: [{ id: patientId }, patientAccess(user)] },
        });
        if (!patient) throw new Error(`Unknown patient ${patientId} — sync patient.upsert first`);
        if (p.chamberId) await assertChamberAccess(this.prisma, user, String(p.chamberId));

        const signedAt = p.signedAt ? new Date(String(p.signedAt)) : new Date();
        // v2 content from the new editor: checked like POST /prescriptions/sign (throws on a bad shape).
        const content = p.content ? parseContentV2(p.content) : null;
        const legacy = content ? toLegacy(content, clinicDay(Number.isNaN(signedAt.getTime()) ? new Date() : signedAt)) : null;
        const pushed = Array.isArray(p.lines) ? (p.lines as Record<string, unknown>[]) : [];
        const lines = pushed.length || !legacy ? pushed : (legacy.lines as unknown as Record<string, unknown>[]);
        if (!lines.length && !content) throw new Error("prescription.sign requires at least one line");
        // Same limit as POST /prescriptions/sign, whichever list carries the medicines.
        const most = await offlineRxLimit(this.prisma, signedAt);
        if (Math.max(lines.length, legacy?.lines.length ?? 0) > most) {
          throw new Error(`Prescription limited to ${most} medicine lines by Super Admin`);
        }
        const lockedSection = lockedSpecialtySection(content, controls);
        if (lockedSection) throw new Error(`${lockedSection} is locked by Super Admin or your clinic plan`);

        const clientShare = p.shareToken ? String(p.shareToken) : "";
        const clientVerify = p.verifyCode ? String(p.verifyCode) : "";
        const previousId = p.previousId ? String(p.previousId) : "";
        let signed: { id: string; chamberId: string | null; signedAt: Date | null } | undefined;
        for (let attempt = 0; attempt < 5; attempt += 1) {
          const shareToken = clientShare || randomBytes(16).toString("hex");
          const verifyCode = (clientVerify || randomBytes(8).toString("hex")).toUpperCase();
          try {
            signed = await this.prisma.$transaction(async (tx) => {
              if (previousId) {
                await tx.prescription.updateMany({
                  where: {
                    id: previousId,
                    doctorId,
                    patientId,
                    status: PrescriptionStatus.SIGNED,
                  },
                  data: { status: PrescriptionStatus.SUPERSEDED },
                });
              }
              return tx.prescription.create({
                data: {
                  id: rxId,
                  patientId,
                  doctorId,
                  chamberId: p.chamberId ? String(p.chamberId) : undefined,
                  chiefComplaint: p.chiefComplaint ? String(p.chiefComplaint) : legacy?.chiefComplaint || undefined,
                  diagnosis: p.diagnosis ? String(p.diagnosis) : legacy?.diagnosis || undefined,
                  advice: p.advice ? String(p.advice) : legacy?.advice || undefined,
                  adviceBn: p.adviceBn ? String(p.adviceBn) : legacy?.adviceBn || undefined,
                  followUpDate: p.followUpDate ? String(p.followUpDate) : legacy?.followUpDate || undefined,
                  ...(content ? { content: content as unknown as Prisma.InputJsonObject, schemaVersion: 2 } : {}),
                  status: PrescriptionStatus.SIGNED,
                  signedAt: Number.isNaN(signedAt.getTime()) ? new Date() : signedAt,
                  shareToken,
                  verifyCode,
                  lines: {
                    create: lines.map((line, i) => ({
                      // Skip medicine FK on sync path — invalid/missing ids must not fail the whole Rx
                      medicineId: undefined,
                      brand: String(line.brand || "Medicine"),
                      generic: line.generic ? String(line.generic) : undefined,
                      strength: line.strength ? String(line.strength) : undefined,
                      dose: line.dose ? String(line.dose) : undefined,
                      frequency: line.frequency ? String(line.frequency) : undefined,
                      duration: line.duration ? String(line.duration) : undefined,
                      instructions: line.instructions ? String(line.instructions) : undefined,
                      instructionsBn: line.instructionsBn ? String(line.instructionsBn) : undefined,
                      sortOrder: i,
                    })),
                  },
                },
              });
            });
            break;
          } catch (err) {
            const canRetry = !clientShare && !clientVerify && isUniqueViolation(err) && attempt < 4;
            if (!canRetry) throw err;
          }
        }
        if (!signed) throw new Error("Could not allocate a prescription verify code");
        // The follow-up appointment (A-01); the prescription is saved either way.
        if (controls.appointmentsEnabled) {
          await this.appointments
            .fromPrescription({
              doctorId,
              patientId,
              chamberId: signed.chamberId,
              prescriptionId: signed.id,
              signedAt: signed.signedAt ?? new Date(),
              dates: [legacy?.followUpDate, p.followUpDate],
            })
            .catch((e) => console.error("follow-up appointment failed", signed.id, e));
        }
        return {};
      }
      case "doctorGroup.upsert":
      case "doctorGroup.delete":
      case "doctorGroup.used": {
        if (user.role !== Role.DOCTOR) throw new Error("Only doctors have groups and templates");
        if (!featureOn(controls, "doctorItems")) throw new Error("Templates, groups, and My items are locked by Super Admin or your clinic plan");
        const r =
          op.type === "doctorGroup.upsert"
            ? await this.doctorGroups.upsert(actorId, p)
            : op.type === "doctorGroup.delete"
              ? await this.doctorGroups.remove(actorId, p)
              : await this.doctorGroups.used(actorId, op.id, p);
        if (!r.conflict) return {};
        return {
          conflict: {
            opId: op.id,
            type: op.type,
            entityType: "DoctorGroup",
            entityId: String(p.id || ""),
            reason: r.conflict.reason,
            // A stale group edit is expected with two computers: acknowledged, not a case to review.
            resolution: "idempotent_ack",
          },
        };
      }
      case "doctorItem.put":
      case "doctorItem.delete":
      case "doctorItem.used": {
        if (user.role !== Role.DOCTOR) throw new Error("Only doctors have saved terms and doses");
        if (!featureOn(controls, "doctorItems")) throw new Error("Templates, groups, and My items are locked by Super Admin or your clinic plan");
        const r =
          op.type === "doctorItem.put"
            ? await this.doctorItems.put(actorId, p)
            : op.type === "doctorItem.delete"
              ? await this.doctorItems.remove(actorId, p)
              : await this.doctorItems.used(actorId, op.id, p);
        if (!r.conflict) return {};
        return {
          conflict: {
            opId: op.id,
            type: op.type,
            entityType: "DoctorItem",
            entityId: `${String(p.kind || "")}:${String(p.key || "")}`.slice(0, 300),
            reason: r.conflict.reason,
            resolution: "idempotent_ack",
          },
        };
      }
      case "ping":
        return {};
      default:
        throw new Error(`Unknown sync op type: ${op.type}`);
    }
  }
}

@Module({
  imports: [AuthModule, DoctorGroupsModule, DoctorItemsModule, AppointmentsModule],
  controllers: [SyncController],
})
export class SyncModule {}
