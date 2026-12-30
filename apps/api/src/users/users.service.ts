import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, Role, User } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { clinicChamberWhere, isPlatformOperator } from "../common/clinic-scope";
import { COMPANY_ROLES, newReferralCode } from "../company/company.module";
import { SessionsService } from "../auth/sessions.service";
import { PrismaService } from "../prisma/prisma.service";
import { CreateUserDto, UpdateUserDto } from "./dto/create-user.dto";
import { ListUsersDto } from "./dto/list-users.dto";

const userSelect = {
  id: true,
  email: true,
  phone: true,
  fullName: true,
  role: true,
  bmdcNumber: true,
  specialty: true,
  isActive: true,
  clinicId: true,
  companyManager: true,
  referralCode: true,
  createdAt: true,
  updatedAt: true,
  chambers: {
    select: {
      chamber: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
  ) {}

  private async actorChamberIds(actorId: string): Promise<string[]> {
    const rows = await this.prisma.userChamber.findMany({
      where: { userId: actorId },
      select: { chamberId: true },
    });
    return rows.map((r) => r.chamberId);
  }

  private assertDoctorClinic(actor: User): string {
    if (!actor.clinicId) {
      throw new ForbiddenException("Doctor must belong to a clinic to manage assistants");
    }
    return actor.clinicId;
  }

  /** Doctor may only manage assistants they created or who share a chamber. */
  private async assertDoctorMayTouch(actor: User, target: User) {
    if (actor.role !== Role.DOCTOR) return;
    const clinicId = this.assertDoctorClinic(actor);
    if (target.role !== Role.ASSISTANT) {
      throw new ForbiddenException("Doctors may only manage assistants");
    }
    if (target.clinicId !== clinicId) {
      throw new ForbiddenException("Assistant is outside your clinic");
    }
    const created = await this.prisma.auditLog.findFirst({
      where: { actorId: actor.id, action: "user.create", entityType: "User", entityId: target.id },
      select: { id: true },
    });
    if (created) return;
    const chamberIds = await this.actorChamberIds(actor.id);
    if (chamberIds.length) {
      const shared = await this.prisma.userChamber.findFirst({
        where: { userId: target.id, chamberId: { in: chamberIds } },
        select: { userId: true },
      });
      if (shared) return;
    }
    throw new ForbiddenException("Assistant is outside your chambers");
  }

  private staffNeedsChamber(role: Role) {
    return role === Role.DOCTOR || role === Role.ASSISTANT;
  }

  private assertStaffChamberRequired(role: Role, chamberIds: string[]) {
    if (this.staffNeedsChamber(role) && !chamberIds.length) {
      throw new BadRequestException("Doctors and assistants must be assigned to at least one chamber");
    }
  }

  private async assertChambersAllowed(actor: User, chamberIds: string[]) {
    if (!chamberIds.length) return;
    if (actor.role === Role.DOCTOR) {
      const allowed = new Set(await this.actorChamberIds(actor.id));
      const bad = chamberIds.filter((id) => !allowed.has(id));
      if (bad.length) {
        throw new ForbiddenException(
          "You can only assign chambers you work in"
        );
      }
    }
    const found = await this.prisma.chamber.findMany({
      where: {
        id: { in: chamberIds },
        ...(actor.role === Role.ADMIN && actor.clinicId ? clinicChamberWhere(actor.clinicId) : {}),
      },
      select: { id: true },
    });
    if (found.length !== chamberIds.length) {
      throw new BadRequestException("One or more chamberIds are invalid");
    }
  }

  /** Clear 409 when email/phone already belongs to another user. */
  private async assertContactAvailable(opts: {
    email?: string | null;
    phone?: string | null;
    excludeUserId?: string;
  }) {
    const email = opts.email?.trim() || "";
    const phone = opts.phone?.trim() || "";
    if (email) {
      const hit = await this.prisma.user.findFirst({
        where: {
          email: { equals: email, mode: "insensitive" },
          ...(opts.excludeUserId ? { id: { not: opts.excludeUserId } } : {}),
        },
        select: { fullName: true, role: true, email: true },
      });
      if (hit) {
        throw new ConflictException(
          `Email “${email}” is already used by ${hit.fullName} (${hit.role})`
        );
      }
    }
    if (phone) {
      const hit = await this.prisma.user.findFirst({
        where: {
          phone,
          ...(opts.excludeUserId ? { id: { not: opts.excludeUserId } } : {}),
        },
        select: { fullName: true, role: true, phone: true },
      });
      if (hit) {
        throw new ConflictException(
          `Phone “${phone}” is already used by ${hit.fullName} (${hit.role})`
        );
      }
    }
  }

  private mapUniqueConflict(err: unknown): never {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const target = Array.isArray(err.meta?.target)
        ? (err.meta?.target as string[]).join(", ")
        : String(err.meta?.target || "field");
      if (/phone/i.test(target)) {
        throw new ConflictException("That phone number is already registered to another user");
      }
      if (/email/i.test(target)) {
        throw new ConflictException("That email is already registered to another user");
      }
      throw new ConflictException(`A user with this ${target} already exists`);
    }
    throw err;
  }

  private shape(u: {
    chambers: { chamber: { id: string; name: string } }[];
    [key: string]: unknown;
  }) {
    return {
      ...u,
      chambers: u.chambers.map((c) => c.chamber),
    };
  }

  async list(actor: User, query: ListUsersDto = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const take = Math.min(100, Math.max(1, Number(query.take) || 25));
    const skip = (page - 1) * take;
    const q = String(query.q || "").trim();
    const status = query.status || "all";

    if (actor.role === Role.DOCTOR) {
      const clinicId = this.assertDoctorClinic(actor);
      if (query.role && query.role !== Role.ASSISTANT) {
        throw new ForbiddenException("Doctors may only list assistants");
      }
      // Assistants this doctor created, plus anyone assigned to a chamber they work in.
      const created = await this.prisma.auditLog.findMany({
        where: { actorId: actor.id, action: "user.create", entityType: "User" },
        select: { entityId: true },
      });
      const createdIds = [
        ...new Set(
          created
            .map((r) => r.entityId)
            .filter((id): id is string => typeof id === "string" && id.length > 0)
        ),
      ];
      const chamberIds = await this.actorChamberIds(actor.id);
      const visible: Prisma.UserWhereInput[] = [];
      if (createdIds.length) visible.push({ id: { in: createdIds } });
      if (chamberIds.length) visible.push({ chambers: { some: { chamberId: { in: chamberIds } } } });
      const where: Prisma.UserWhereInput = {
        role: Role.ASSISTANT,
        clinicId,
        AND: [
          visible.length ? { OR: visible } : { id: { in: ["__none__"] } },
          ...(q
            ? [
                {
                  OR: [
                    { fullName: { contains: q, mode: "insensitive" as const } },
                    { email: { contains: q, mode: "insensitive" as const } },
                    { phone: { contains: q, mode: "insensitive" as const } },
                  ],
                },
              ]
            : []),
        ],
        ...(status === "active"
          ? { isActive: true }
          : status === "locked"
            ? { isActive: false }
            : {}),
      };
      const [total, rows] = await this.prisma.$transaction([
        this.prisma.user.count({ where }),
        this.prisma.user.findMany({
          where,
          orderBy: [{ fullName: "asc" }],
          skip,
          take,
          select: userSelect,
        }),
      ]);
      return {
        items: rows.map((u) => this.shape(u)),
        total,
        page,
        take,
        pageCount: Math.max(1, Math.ceil(total / take)),
      };
    }

    const where: Prisma.UserWhereInput = {
      ...(actor.role === Role.SUPER_ADMIN
        ? {}
        : { role: { not: Role.SUPER_ADMIN } }),
      ...(actor.role === Role.ADMIN && actor.clinicId
        ? { clinicId: actor.clinicId }
        : {}),
      ...(query.role ? { role: query.role } : {}),
      ...(status === "active"
        ? { isActive: true }
        : status === "locked"
          ? { isActive: false }
          : {}),
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
              { bmdcNumber: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: [{ role: "asc" }, { fullName: "asc" }],
        skip,
        take,
        select: userSelect,
      }),
    ]);

    return {
      items: rows.map((u) => this.shape(u)),
      total,
      page,
      take,
      pageCount: Math.max(1, Math.ceil(total / take)),
    };
  }

  async create(actor: User, dto: CreateUserDto) {
    if (dto.role === Role.SUPER_ADMIN && actor.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Only SUPER_ADMIN can create SUPER_ADMIN");
    }
    if (dto.role === Role.ADMIN && actor.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Only SUPER_ADMIN can create ADMIN");
    }
    if (COMPANY_ROLES.includes(dto.role) && !isPlatformOperator(actor)) {
      throw new ForbiddenException("Only platform admin can create company staff");
    }

    let clinicId: string | null | undefined = undefined;
    if (actor.role === Role.DOCTOR) {
      clinicId = this.assertDoctorClinic(actor);
      if (dto.role !== Role.ASSISTANT) {
        throw new ForbiddenException("Doctors may only create assistants");
      }
    } else if (actor.role === Role.ADMIN && actor.clinicId) {
      clinicId = actor.clinicId;
      if (dto.role !== Role.DOCTOR && dto.role !== Role.ASSISTANT) {
        throw new ForbiddenException("Clinic admin can only create doctors and assistants");
      }
    } else if (dto.role === Role.ASSISTANT && actor.clinicId) {
      clinicId = actor.clinicId;
    }

    const passwordHash = dto.password ? await bcrypt.hash(dto.password, 10) : null;
    const companyRole = COMPANY_ROLES.includes(dto.role);
    const chamberIds = companyRole ? [] : [...new Set(dto.chamberIds || [])];
    if (companyRole) clinicId = undefined;
    this.assertStaffChamberRequired(dto.role, chamberIds);
    await this.assertChambersAllowed(actor, chamberIds);
    await this.assertContactAvailable({ email: dto.email, phone: dto.phone });

    let user;
    try {
      user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            fullName: dto.fullName,
            role: dto.role,
            email: dto.email?.trim() || undefined,
            phone: dto.phone?.trim() || undefined,
            bmdcNumber: dto.bmdcNumber,
            specialty: dto.specialty?.trim() || "general",
            passwordHash,
            isActive: dto.isActive ?? true,
            companyManager: dto.role === Role.SALES ? Boolean(dto.companyManager) : false,
            referralCode:
              dto.role === Role.AGENT ? (dto.referralCode?.trim().toUpperCase() || newReferralCode()) : null,
            ...(clinicId ? { clinicId } : {}),
          },
        });
        if (chamberIds.length) {
          await tx.userChamber.createMany({
            data: chamberIds.map((chamberId) => ({ userId: created.id, chamberId })),
            skipDuplicates: true,
          });
        }
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            action: "user.create",
            entityType: "User",
            entityId: created.id,
            meta: { role: created.role, chamberIds, clinicId: clinicId ?? null },
          },
        });
        return created;
      });
    } catch (err) {
      this.mapUniqueConflict(err);
    }

    const { passwordHash: _, ...safe } = user;
    const chambers = await this.prisma.userChamber.findMany({
      where: { userId: user.id },
      select: { chamber: { select: { id: true, name: true } } },
    });
    return { ...safe, chambers: chambers.map((c) => c.chamber) };
  }

  async update(actor: User, id: string, dto: UpdateUserDto) {
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("User not found");

    if (existing.role === Role.SUPER_ADMIN && actor.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Cannot modify SUPER_ADMIN");
    }
    if (dto.role === Role.SUPER_ADMIN && actor.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Only SUPER_ADMIN can assign SUPER_ADMIN");
    }
    if (dto.role === Role.ADMIN && actor.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException("Only SUPER_ADMIN can assign ADMIN");
    }
    if (dto.role && COMPANY_ROLES.includes(dto.role) && !isPlatformOperator(actor)) {
      throw new ForbiddenException("Only platform admin can assign company staff roles");
    }
    if (COMPANY_ROLES.includes(existing.role) && !isPlatformOperator(actor)) {
      throw new ForbiddenException("Only platform admin can modify company staff");
    }
    if (actor.role === Role.ADMIN && actor.clinicId) {
      if (existing.clinicId !== actor.clinicId) {
        throw new ForbiddenException("User is outside your clinic");
      }
      if ((existing.role === Role.ADMIN || existing.role === Role.SUPER_ADMIN) && existing.id !== actor.id) {
        throw new ForbiddenException("Clinic admin cannot modify another admin");
      }
      if (dto.role != null && dto.role !== Role.DOCTOR && dto.role !== Role.ASSISTANT) {
        throw new ForbiddenException("Clinic admin can only assign doctor or assistant roles");
      }
    }

    await this.assertDoctorMayTouch(actor, existing);

    if (actor.role === Role.DOCTOR) {
      // Doctors: lock/unlock, password, name/contact, chamber assign — not role changes.
      if (dto.role != null && dto.role !== Role.ASSISTANT) {
        throw new ForbiddenException("Doctors cannot change assistant role");
      }
    }

    const passwordHash = dto.password ? await bcrypt.hash(dto.password, 10) : undefined;
    let chamberIds =
      dto.chamberIds === undefined ? undefined : [...new Set(dto.chamberIds)];
    const nextRole = actor.role === Role.DOCTOR ? existing.role : dto.role ?? existing.role;

    if (chamberIds !== undefined) {
      await this.assertChambersAllowed(actor, chamberIds);
    }
    if (this.staffNeedsChamber(nextRole)) {
      if (chamberIds !== undefined) {
        if (actor.role === Role.DOCTOR) {
          const myChambers = new Set(await this.actorChamberIds(actor.id));
          const current = await this.prisma.userChamber.findMany({
            where: { userId: id },
            select: { chamberId: true },
          });
          const keep = current.map((c) => c.chamberId).filter((cid) => !myChambers.has(cid));
          this.assertStaffChamberRequired(nextRole, [...new Set([...keep, ...chamberIds])]);
        } else {
          this.assertStaffChamberRequired(nextRole, chamberIds);
        }
      } else {
        const currentCount = await this.prisma.userChamber.count({ where: { userId: id } });
        if (!currentCount) {
          throw new BadRequestException("Doctors and assistants must be assigned to at least one chamber");
        }
      }
    }

    if (dto.email !== undefined || dto.phone !== undefined) {
      await this.assertContactAvailable({
        email: dto.email,
        phone: dto.phone,
        excludeUserId: id,
      });
    }

    let user;
    try {
      user = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.user.update({
          where: { id },
          data: {
            fullName: dto.fullName,
            role: actor.role === Role.DOCTOR ? undefined : dto.role,
            email: dto.email === undefined ? undefined : dto.email?.trim() || null,
            phone: dto.phone === undefined ? undefined : dto.phone?.trim() || null,
            bmdcNumber: dto.bmdcNumber,
            specialty: dto.specialty?.trim() || undefined,
            isActive: dto.isActive,
            ...(passwordHash ? { passwordHash } : {}),
            ...(isPlatformOperator(actor) && dto.companyManager !== undefined
              ? { companyManager: nextRole === Role.SALES ? dto.companyManager : false }
              : {}),
            ...(isPlatformOperator(actor) && nextRole === Role.AGENT
              ? {
                  referralCode:
                    dto.referralCode?.trim().toUpperCase() || existing.referralCode || newReferralCode(),
                }
              : {}),
            ...(COMPANY_ROLES.includes(nextRole) ? { clinicId: null } : {}),
          },
        });

        if (chamberIds !== undefined) {
          if (actor.role === Role.DOCTOR) {
            // Keep assignments outside the doctor's chambers; replace only within their set.
            const myChambers = new Set(await this.actorChamberIds(actor.id));
            const current = await tx.userChamber.findMany({
              where: { userId: id },
              select: { chamberId: true },
            });
            const keep = current
              .map((c) => c.chamberId)
              .filter((cid) => !myChambers.has(cid));
            const next = [...new Set([...keep, ...chamberIds])];
            await tx.userChamber.deleteMany({ where: { userId: id } });
            if (next.length) {
              await tx.userChamber.createMany({
                data: next.map((chamberId) => ({ userId: id, chamberId })),
                skipDuplicates: true,
              });
            }
            chamberIds = next;
          } else {
            await tx.userChamber.deleteMany({ where: { userId: id } });
            if (chamberIds.length) {
              await tx.userChamber.createMany({
                data: chamberIds.map((chamberId) => ({ userId: id, chamberId })),
                skipDuplicates: true,
              });
            }
          }
        }

        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            action: "user.update",
            entityType: "User",
            entityId: updated.id,
            meta: {
              fields: Object.keys(dto),
              ...(chamberIds !== undefined ? { chamberIds } : {}),
            },
          },
        });
        return updated;
      });
    } catch (err) {
      this.mapUniqueConflict(err);
    }
    // A new password or a lock signs the person out on every device.
    if (passwordHash || dto.isActive === false) await this.sessions.closeAll(id);

    const { passwordHash: _, ...safe } = user;
    const chambers = await this.prisma.userChamber.findMany({
      where: { userId: user.id },
      select: { chamber: { select: { id: true, name: true } } },
    });
    return { ...safe, chambers: chambers.map((c) => c.chamber) };
  }
}
