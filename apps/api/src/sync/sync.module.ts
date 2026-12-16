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
import { allocateQueueSerial, withSerialRetry } from "../common/queue-serial";
import { loadEffectiveOrgControls } from "../org/org.module";
import { PrismaService } from "../prisma/prisma.service";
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
    @Query("take") take?: string,
    @Query("page") page?: string,
    @Query("status") status?: string
  ) {
    const limit = Math.min(Math.max(Number(take) || 25, 1), 100);
    const pageN = Math.max(1, Number(page) || 1);
    const skip = (pageN - 1) * limit;
    const st = (status || "open").toLowerCase();
    const where =
      st === "all"
        ? {}
        : { status: st === "acknowledged" || st === "closed" ? st : "open" };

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

    for (const op of body.ops || []) {
      try {
        const result = await this.applyOp(op, actorId, req.user);
        ackedIds.push(op.id);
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
    const chamberIds = isClinician
      ? (
          await this.prisma.userChamber.findMany({
            where: { userId: req.user.id },
            select: { chamberId: true },
          })
        ).map((c) => c.chamberId)
      : [];

    // Assistants must not pull the whole patient table — scope to chamber doctors / queue.
    let patientWhere: Record<string, unknown> = {
      updatedAt: { gte: sinceDate },
    };
    if (doctorId) {
      patientWhere = { ...patientWhere, ownerDoctorId: doctorId };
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
      isClinician && chamberIds.length === 0
        ? null
        : {
            updatedAt: { gte: sinceDate },
            ...(chamberIds.length ? { chamberId: { in: chamberIds } } : {}),
          };

    const [patients, prescriptions, queue] = await Promise.all([
      this.prisma.patient.findMany({
        where: patientWhere,
        orderBy: { updatedAt: "asc" },
        take: limit,
      }),
      this.prisma.prescription.findMany({
        where: {
          updatedAt: { gte: sinceDate },
          status: { in: [PrescriptionStatus.SIGNED, PrescriptionStatus.SUPERSEDED] },
          ...(doctorId ? { doctorId } : {}),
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
            where: queueWhere,
            orderBy: { updatedAt: "asc" },
            take: limit,
            include: {
              patient: {
                select: {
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
                },
              },
            },
          })
        : Promise.resolve([]),
    ]);

    const stamps = [
      ...patients.map((p) => p.updatedAt.getTime()),
      ...prescriptions.map((p) => p.updatedAt.getTime()),
      ...queue.map((q) => q.updatedAt.getTime()),
    ];
    const hitLimit =
      patients.length >= limit || prescriptions.length >= limit || queue.length >= limit;
    const cursor =
      stamps.length > 0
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
      patients,
      prescriptions,
      queue,
    };
  }

  private clientStamp(op: SyncOpDto, payload: Record<string, unknown>): Date {
    const raw = payload.updatedAt || payload.authoredOn || op.createdAt;
    const d = raw ? new Date(String(raw)) : new Date(0);
    return Number.isNaN(d.getTime()) ? new Date(0) : d;
  }

  private async applyOp(
    op: SyncOpDto,
    actorId: string,
    user: User
  ): Promise<{ conflict?: ConflictRow }> {
    const p = op.payload || {};
    switch (op.type) {
      case "patient.upsert": {
        const id = String(p.id || "");
        const ownerDoctorId =
          user.role === Role.DOCTOR ? actorId : p.ownerDoctorId ? String(p.ownerDoctorId) : actorId;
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
          ownerDoctorId,
        };
        const createData = {
          ...base,
          allergies: allergies ?? [],
          conditions: conditions ?? [],
          chronicMeds: chronicMeds ?? [],
        };
        const updateData = {
          ...base,
          ...(allergies !== undefined ? { allergies } : {}),
          ...(conditions !== undefined ? { conditions } : {}),
          ...(chronicMeds !== undefined ? { chronicMeds } : {}),
        };
        if (id) {
          const existing = await this.prisma.patient.findUnique({ where: { id } });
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
        } else {
          await this.prisma.patient.create({ data: createData });
        }
        return {};
      }
      case "queue.upsert": {
        const chamberId = String(p.chamberId || "");
        const patientId = String(p.patientId || "");
        if (!chamberId || !patientId) throw new Error("queue.upsert requires chamberId + patientId");
        const visitDate = p.visitDate ? new Date(String(p.visitDate)) : new Date();
        visitDate.setHours(0, 0, 0, 0);
        const status = normalizeQueueStatus(p.status);
        const clientSerial = typeof p.serial === "number" ? p.serial : null;
        const existingId = p.id ? String(p.id) : null;
        const vitalsJson =
          p.vitalsJson && typeof p.vitalsJson === "object"
            ? (p.vitalsJson as Prisma.InputJsonValue)
            : p.vitals && typeof p.vitals === "object"
              ? (p.vitals as Prisma.InputJsonValue)
              : undefined;
        if (existingId) {
          const existing = await this.prisma.queueItem.findUnique({ where: { id: existingId } });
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
            await this.prisma.$transaction(async (tx) => {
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
                  feeBdt: typeof p.feeBdt === "number" ? p.feeBdt : undefined,
                  ...(vitalsJson !== undefined ? { vitalsJson } : {}),
                },
              });
              if (status === "done") {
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
            });
          } else {
            await withSerialRetry(async () => {
              const serial =
                clientSerial ?? (await allocateQueueSerial(this.prisma, chamberId, visitDate));
              await this.prisma.queueItem.create({
                data: {
                  id: existingId,
                  chamberId,
                  patientId,
                  serial,
                  status,
                  feeBdt: typeof p.feeBdt === "number" ? p.feeBdt : undefined,
                  vitalsJson,
                  visitDate,
                },
              });
            });
          }
        } else {
          await withSerialRetry(async () => {
            const serial =
              clientSerial ?? (await allocateQueueSerial(this.prisma, chamberId, visitDate));
            await this.prisma.queueItem.create({
              data: {
                chamberId,
                patientId,
                serial,
                status,
                feeBdt: typeof p.feeBdt === "number" ? p.feeBdt : undefined,
                vitalsJson,
                visitDate,
              },
            });
          });
        }
        return {};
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
        const patient = await this.prisma.patient.findUnique({ where: { id: patientId } });
        if (!patient) throw new Error(`Unknown patient ${patientId} — sync patient.upsert first`);

        // v2 content from the new editor: checked like POST /prescriptions/sign (throws on a bad shape).
        const content = p.content ? parseContentV2(p.content) : null;
        const legacy = content ? toLegacy(content, new Date().toISOString().slice(0, 10)) : null;
        const pushed = Array.isArray(p.lines) ? (p.lines as Record<string, unknown>[]) : [];
        const lines = pushed.length || !legacy ? pushed : (legacy.lines as unknown as Record<string, unknown>[]);
        if (!lines.length && !content) throw new Error("prescription.sign requires at least one line");

        const shareToken =
          (p.shareToken ? String(p.shareToken) : "") || randomBytes(16).toString("hex");
        const verifyCode =
          (p.verifyCode ? String(p.verifyCode) : "") ||
          randomBytes(4).toString("hex").toUpperCase();

        const signed = await this.prisma.prescription.create({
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
            signedAt: p.signedAt ? new Date(String(p.signedAt)) : new Date(),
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
        // The follow-up appointment (A-01); the prescription is saved either way.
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
        return {};
      }
      case "doctorGroup.upsert":
      case "doctorGroup.delete":
      case "doctorGroup.used": {
        if (user.role !== Role.DOCTOR) throw new Error("Only doctors have groups and templates");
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
