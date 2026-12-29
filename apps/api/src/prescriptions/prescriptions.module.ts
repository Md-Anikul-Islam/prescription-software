import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { IsArray, IsIn, IsObject, IsOptional, IsString, IsUUID, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { Prisma, PrescriptionStatus, Role, User } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { AppointmentsModule, AppointmentsService, type AppointmentResult } from "../appointments/appointments.module";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { NotifyModule } from "../notify/notify.module";
import { NotifyService } from "../notify/notify.service";
import type { NotifyChannel } from "../notify/notify.types";
import { clinicDay } from "../appointments/follow-up";
import { MessageRetryService } from "../notify/message-retry.service";
import { RateLimiter } from "../common/rate-limit";
import { loadEffectiveOrgControls } from "../org/org.module";
import { assertFeature, featureOn, lockedSpecialtySection } from "../org/feature-locks";
import { PrismaService } from "../prisma/prisma.service";
import { patientWhereFor } from "../patients/patient-access";
import { maskPhone } from "../common/mask-phone";
import { isUniqueViolation } from "../common/queue-serial";
import { ContentError, parseContentV2, toLegacy, type RxContentV2 } from "./content";

class MedLineDto {
  @IsString() brand!: string;
  @IsOptional() @IsString() generic?: string;
  @IsOptional() @IsString() strength?: string;
  @IsOptional() @IsString() dose?: string;
  @IsOptional() @IsString() frequency?: string;
  @IsOptional() @IsString() duration?: string;
  @IsOptional() @IsString() instructions?: string;
  @IsOptional() @IsString() instructionsBn?: string;
  @IsOptional() @IsString() medicineId?: string;
}

class SignPrescriptionDto {
  @IsUUID() patientId!: string;
  @IsOptional() @IsUUID() chamberId?: string;
  @IsOptional() @IsString() chiefComplaint?: string;
  @IsOptional() @IsString() diagnosis?: string;
  @IsOptional() @IsString() advice?: string;
  @IsOptional() @IsString() adviceBn?: string;
  @IsOptional() @IsString() followUpDate?: string;
  /** Structured content (schemaVersion 2) from the new editor; the text fields above still carry the legacy copy. */
  @IsOptional() @IsObject() content?: Record<string, unknown>;
  /** When the doctor saves again after a change, the earlier signed Rx is marked superseded. */
  @IsOptional() @IsUUID() previousId?: string;
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MedLineDto)
  lines!: MedLineDto[];
}

class SharePrescriptionDto {
  @IsOptional()
  @IsIn(["sms", "whatsapp", "both"])
  channel?: "sms" | "whatsapp" | "both";

  /** Override destination; defaults to patient.phone */
  @IsOptional() @IsString() phone?: string;
}

@Controller("prescriptions")
class PrescriptionsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notify: NotifyService,
    private readonly appointments: AppointmentsService,
    private readonly limits: RateLimiter,
    private readonly retry: MessageRetryService
  ) {}

  /** Timeline / admin overview — filter by patientId when provided.
   * Doctors only see their own signed Rx. Other doctors' Rx stay on the patient chart.
   * `days` (1 / 3 / 7 / 15 / 30) limits the list to prescriptions created in that many
   * Bangladesh clinic days, including today. Admin dashboard uses this with a higher take. */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.DOCTOR, Role.SUPER_ADMIN, Role.ADMIN)
  @Get()
  async list(
    @Req() req: { user: User },
    @Query("patientId") patientId?: string,
    @Query("take") take?: string,
    @Query("days") daysRaw?: string
  ) {
    const allowedDays = new Set([1, 3, 7, 15, 30]);
    const days = daysRaw == null || daysRaw === "" ? null : Number(daysRaw);
    if (days != null && !allowedDays.has(days)) {
      throw new BadRequestException("days must be 1, 3, 7, 15, or 30");
    }
    const cap = days != null ? 2000 : 100;
    const fallback = days != null ? 2000 : 30;
    const limit = Math.min(Number(take) || fallback, cap);
    const doctorScope = req.user.role === Role.DOCTOR ? { doctorId: req.user.id } : {};
    const clinicScope =
      req.user.role === Role.ADMIN && req.user.clinicId ? { doctor: { clinicId: req.user.clinicId } } : {};
    const createdFrom =
      days != null
        ? new Date(
            new Date(`${clinicDay(new Date())}T00:00:00+06:00`).getTime() - (days - 1) * 86_400_000
          )
        : null;
    return this.prisma.prescription.findMany({
      where: {
        ...(patientId ? { patientId } : {}),
        ...doctorScope,
        ...clinicScope,
        patient: { deletedAt: null },
        status: { in: [PrescriptionStatus.SIGNED, PrescriptionStatus.SUPERSEDED] },
        ...(createdFrom ? { createdAt: { gte: createdFrom } } : {}),
      },
      orderBy: days != null ? { createdAt: "desc" } : { signedAt: "desc" },
      take: limit,
      include: {
        lines: { orderBy: { sortOrder: "asc" } },
        patient: { select: { id: true, name: true, phone: true } },
        doctor: { select: { id: true, fullName: true, bmdcNumber: true } },
        chamber: { select: { id: true, name: true } },
      },
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.DOCTOR)
  @Post("sign")
  async sign(@Req() req: { user: User }, @Body() dto: SignPrescriptionDto) {
    const controls = await loadEffectiveOrgControls(this.prisma, req.user);
    if (!controls.prescriptionSignEnabled) {
      throw new ServiceUnavailableException(
        "Prescription signing is temporarily locked by Super Admin or your clinic plan"
      );
    }
    if ((dto.lines?.length || 0) > controls.maxRxLines) {
      throw new BadRequestException(
        `Prescription limited to ${controls.maxRxLines} medicine lines by Super Admin`
      );
    }

    // v2 content is checked and cleaned before it is stored (F-02). The legacy
    // fields the client sends (pad-formatted) win; toLegacy fills any it left out.
    let content: RxContentV2 | null = null;
    if (dto.content) {
      try {
        content = parseContentV2(dto.content);
      } catch (e) {
        if (e instanceof ContentError) throw new BadRequestException(e.message);
        throw e;
      }
    }
    const patient = await this.prisma.patient.findFirst({
      where: { AND: [{ id: dto.patientId }, patientWhereFor(req.user)] },
      select: { id: true },
    });
    if (!patient) throw new NotFoundException("Patient not found");
    if (dto.chamberId) {
      const member = await this.prisma.userChamber.findUnique({
        where: { userId_chamberId: { userId: req.user.id, chamberId: dto.chamberId } },
      });
      if (!member) throw new BadRequestException("You are not assigned to this chamber");
    }

    const legacy = content ? toLegacy(content, clinicDay(new Date())) : null;
    const lines: MedLineDto[] = dto.lines?.length || !legacy ? dto.lines ?? [] : legacy.lines;
    if (lines.length > controls.maxRxLines) {
      throw new BadRequestException(`Prescription limited to ${controls.maxRxLines} medicine lines by Super Admin`);
    }
    const lockedSection = lockedSpecialtySection(content, controls);
    if (lockedSection) {
      throw new ServiceUnavailableException(`${lockedSection} is locked by Super Admin or your clinic plan`);
    }

    let rx: Awaited<ReturnType<typeof this.prisma.prescription.create>> & {
      lines: unknown;
      patient: unknown;
    } | null = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const shareToken = randomBytes(16).toString("hex");
      const verifyCode = randomBytes(8).toString("hex").toUpperCase();
      try {
        rx = await this.prisma.$transaction(async (tx) => {
          if (dto.previousId) {
            await tx.prescription.updateMany({
              where: {
                id: dto.previousId,
                doctorId: req.user.id,
                patientId: dto.patientId,
                status: PrescriptionStatus.SIGNED,
              },
              data: { status: PrescriptionStatus.SUPERSEDED },
            });
          }
          return tx.prescription.create({
            data: {
              patientId: dto.patientId,
              doctorId: req.user.id,
              chamberId: dto.chamberId,
              chiefComplaint: dto.chiefComplaint ?? (legacy?.chiefComplaint || undefined),
              diagnosis: dto.diagnosis ?? (legacy?.diagnosis || undefined),
              advice: dto.advice ?? (legacy?.advice || undefined),
              adviceBn: dto.adviceBn ?? (legacy?.adviceBn || undefined),
              followUpDate: dto.followUpDate ?? (legacy?.followUpDate || undefined),
              ...(content ? { content: content as unknown as Prisma.InputJsonObject, schemaVersion: 2 } : {}),
              status: PrescriptionStatus.SIGNED,
              signedAt: new Date(),
              shareToken,
              verifyCode,
              lines: {
                create: lines.map((line, i) => ({
                  brand: line.brand,
                  generic: line.generic,
                  strength: line.strength,
                  dose: line.dose,
                  frequency: line.frequency,
                  duration: line.duration,
                  instructions: line.instructions,
                  instructionsBn: line.instructionsBn,
                  medicineId: line.medicineId,
                  sortOrder: i,
                })),
              },
            },
            include: { lines: true, patient: true },
          });
        });
        break;
      } catch (err) {
        if (!isUniqueViolation(err) || attempt === 4) throw err;
      }
    }
    if (!rx) throw new BadRequestException("Could not allocate a prescription verify code");

    await this.prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "prescription.sign",
        entityType: "Prescription",
        entityId: rx.id,
      },
    });

    // The follow-up appointment (A-01). The prescription is saved either way.
    let followUp: AppointmentResult = { status: "none" };
    try {
      if (controls.appointmentsEnabled) followUp = await this.appointments.fromPrescription({
        doctorId: req.user.id,
        patientId: dto.patientId,
        chamberId: dto.chamberId,
        prescriptionId: rx.id,
        signedAt: rx.signedAt ?? new Date(),
        dates: [legacy?.followUpDate, dto.followUpDate],
      });
    } catch (e) {
      console.error("follow-up appointment failed", rx.id, e);
    }

    return { ...rx, followUp };
  }

  /** HL7 FHIR R4 Bundle for a signed prescription (Patient + Practitioner + MedicationRequest*). */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.DOCTOR, Role.SUPER_ADMIN, Role.ADMIN, Role.PHARMACIST)
  @Get(":id/fhir")
  async fhirBundle(
    @Req() req: { user: User },
    @Param("id") id: string,
    @Query("verifyCode") verifyCode?: string,
  ) {
    const rx = await this.prisma.prescription.findUnique({
      where: { id },
      include: {
        lines: { orderBy: { sortOrder: "asc" } },
        patient: true,
        doctor: { select: { id: true, fullName: true, bmdcNumber: true, phone: true } },
        chamber: { select: { id: true, name: true, address: true, phone: true } },
      },
    });
    if (!rx || rx.status === PrescriptionStatus.DRAFT) {
      throw new NotFoundException("Signed prescription not found");
    }
    if (req.user.role === Role.DOCTOR && rx.doctorId !== req.user.id) {
      throw new NotFoundException("Signed prescription not found");
    }
    if (req.user.role === Role.ADMIN && req.user.clinicId) {
      const doctor = await this.prisma.user.findUnique({ where: { id: rx.doctorId }, select: { clinicId: true } });
      if (doctor?.clinicId !== req.user.clinicId) throw new NotFoundException("Signed prescription not found");
    }
    if (req.user.role === Role.PHARMACIST) {
      const presented = String(verifyCode || "").trim().toUpperCase();
      if (!presented || presented !== String(rx.verifyCode || "").toUpperCase()) {
        throw new NotFoundException("Signed prescription not found");
      }
    }

    const patientRef = `Patient/${rx.patientId}`;
    const practitionerRef = `Practitioner/${rx.doctorId}`;
    const entries: object[] = [
      {
        fullUrl: patientRef,
        resource: {
          resourceType: "Patient",
          id: rx.patientId,
          name: [{ text: rx.patient.name }],
          telecom: rx.patient.phone
            ? [{ system: "phone", value: rx.patient.phone }]
            : [],
          gender:
            rx.patient.sex === "male"
              ? "male"
              : rx.patient.sex === "female"
                ? "female"
                : "unknown",
          extension:
            rx.patient.ageYears != null
              ? [
                  {
                    url: "https://clinicalos.local/fhir/StructureDefinition/age-years",
                    valueInteger: rx.patient.ageYears,
                  },
                ]
              : [],
        },
      },
      {
        fullUrl: practitionerRef,
        resource: {
          resourceType: "Practitioner",
          id: rx.doctorId,
          name: [{ text: rx.doctor.fullName }],
          identifier: rx.doctor.bmdcNumber
            ? [
                {
                  system: "https://bmdc.org.bd/doctor",
                  value: rx.doctor.bmdcNumber,
                },
              ]
            : [],
        },
      },
    ];

    for (const [i, line] of rx.lines.entries()) {
      const medId = `MedicationRequest/${rx.id}-${i}`;
      entries.push({
        fullUrl: medId,
        resource: {
          resourceType: "MedicationRequest",
          id: `${rx.id}-${i}`,
          status: rx.status === PrescriptionStatus.SIGNED ? "active" : "completed",
          intent: "order",
          medicationCodeableConcept: {
            text: [line.brand, line.strength, line.generic].filter(Boolean).join(" — "),
            coding: line.medicineId
              ? [{ system: "https://clinicalos.local/medicines", code: line.medicineId }]
              : [],
          },
          subject: { reference: patientRef },
          requester: { reference: practitionerRef },
          authoredOn: (rx.signedAt || rx.createdAt).toISOString(),
          dosageInstruction: [
            {
              text: [line.dose, line.frequency, line.duration, line.instructions]
                .filter(Boolean)
                .join("; "),
            },
          ],
          note: rx.diagnosis ? [{ text: `Dx: ${rx.diagnosis}` }] : [],
        },
      });
    }

    return {
      resourceType: "Bundle",
      id: `rx-${rx.id}`,
      type: "document",
      timestamp: new Date().toISOString(),
      identifier: {
        system: "https://clinicalos.local/prescriptions",
        value: rx.id,
      },
      meta: {
        tag: [
          { system: "https://clinicalos.local/fhir", code: "clinical-os-rx" },
          { system: "https://clinicalos.local/rx-version", code: String(rx.version) },
        ],
      },
      entry: entries,
    };
  }

  /**
   * Doctor: deliver share link + verify code via SMS and/or WhatsApp.
   * Uses console dry-run until NOTIFY_* provider credentials are set.
   */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.DOCTOR, Role.SUPER_ADMIN, Role.ADMIN)
  @Post(":id/share")
  async share(
    @Req() req: { user: User },
    @Param("id") id: string,
    @Body() dto: SharePrescriptionDto
  ) {
    const controls = await loadEffectiveOrgControls(this.prisma, req.user);
    if (!controls.shareEnabled) {
      throw new ServiceUnavailableException(
        "Prescription sharing is temporarily locked by Super Admin or your clinic plan"
      );
    }
    const channelPrefEarly = dto.channel || "sms";
    if ((channelPrefEarly === "whatsapp" || channelPrefEarly === "both") && !featureOn(controls, "whatsapp")) {
      throw new ServiceUnavailableException("WhatsApp is locked by Super Admin or your clinic plan");
    }
    const rx = await this.prisma.prescription.findUnique({
      where: { id },
      include: {
        patient: { select: { id: true, name: true, phone: true, deletedAt: true } },
        doctor: { select: { id: true, fullName: true } },
      },
    });
    if (!rx || !rx.shareToken || rx.status !== PrescriptionStatus.SIGNED || rx.patient.deletedAt) {
      throw new NotFoundException("Signed prescription not found");
    }
    if (req.user.role === Role.DOCTOR && rx.doctorId !== req.user.id) {
      throw new NotFoundException("Signed prescription not found");
    }
    if (req.user.role === Role.ADMIN && req.user.clinicId) {
      const doctor = await this.prisma.user.findUnique({ where: { id: rx.doctorId }, select: { clinicId: true } });
      if (doctor?.clinicId !== req.user.clinicId) throw new NotFoundException("Signed prescription not found");
    }

    const to = (dto.phone || rx.patient.phone || "").trim();
    if (!to) {
      throw new BadRequestException("Patient has no phone — pass phone in the request body");
    }

    const channelPref = dto.channel || "sms";
    const channels: NotifyChannel[] =
      channelPref === "both" ? ["sms", "whatsapp"] : [channelPref];

    const body = this.notify.buildShareBody({
      patientName: rx.patient.name,
      doctorName: rx.doctor.fullName,
      verifyCode: rx.verifyCode,
      shareToken: rx.shareToken,
    });

    const deliveries = await this.notify.sendChannels(channels, { to, body });

    const audit = await this.prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "prescription.share",
        entityType: "Prescription",
        entityId: rx.id,
        meta: {
          to,
          channels,
          deliveries: JSON.parse(JSON.stringify(deliveries)),
          shareUrl: this.notify.buildShareUrl(rx.shareToken),
        },
      },
    });
    for (const d of deliveries) this.retry.share(audit.id, d);

    return {
      prescriptionId: rx.id,
      shareToken: rx.shareToken,
      verifyCode: rx.verifyCode,
      shareUrl: this.notify.buildShareUrl(rx.shareToken),
      to,
      deliveries,
      notify: this.notify.status(),
    };
  }

  /** Patient panel — view by share token (no auth) */
  @Get("share/:token")
  async byShare(@Param("token") token: string) {
    const rx = await this.prisma.prescription.findUnique({
      where: { shareToken: token },
      include: {
        lines: { orderBy: { sortOrder: "asc" } },
        patient: {
          select: {
            name: true,
            nameBn: true,
            ageYears: true,
            sex: true,
            phone: true,
            weightKg: true,
            heightCm: true,
            bloodGroup: true,
            address: true,
            allergies: true,
            conditions: true,
          },
        },
        doctor: { select: { fullName: true, bmdcNumber: true, specialty: true } },
        chamber: {
          select: {
            name: true,
            address: true,
            phone: true,
            hours: true,
            logoUrl: true,
            padAccent: true,
            paperDefault: true,
          },
        },
      },
    });
    if (!rx || rx.status !== PrescriptionStatus.SIGNED) {
      throw new NotFoundException("Prescription not found");
    }
    return rx;
  }

  /** Pharmacy verify */
  @Get("verify/:code")
  async verify(@Param("code") code: string, @Req() req: { ip?: string }) {
    await this.limits.enforce(`rx-verify:${req.ip || "unknown"}`, 30, 60_000, "Too many verify attempts");
    const rx = await this.prisma.prescription.findUnique({
      where: { verifyCode: code.toUpperCase() },
      include: {
        lines: { orderBy: { sortOrder: "asc" } },
        patient: {
          select: {
            name: true,
            nameBn: true,
            ageYears: true,
            sex: true,
            phone: true,
            weightKg: true,
            bloodGroup: true,
            allergies: true,
            conditions: true,
          },
        },
        doctor: { select: { fullName: true, bmdcNumber: true, specialty: true } },
        chamber: {
          select: {
            name: true,
            address: true,
            phone: true,
            hours: true,
            logoUrl: true,
            padAccent: true,
            paperDefault: true,
          },
        },
      },
    });
    if (!rx || (rx.status !== PrescriptionStatus.SIGNED && rx.status !== PrescriptionStatus.SUPERSEDED)) {
      throw new NotFoundException("Invalid verify code");
    }
    return {
      valid: true,
      isLatest: rx.status === PrescriptionStatus.SIGNED,
      version: rx.version,
      status: rx.status,
      signedAt: rx.signedAt,
      verifyCode: rx.verifyCode,
      chiefComplaint: rx.chiefComplaint,
      diagnosis: rx.diagnosis,
      advice: rx.advice,
      adviceBn: rx.adviceBn,
      followUpDate: rx.followUpDate,
      content: rx.content,
      schemaVersion: rx.schemaVersion,
      doctor: rx.doctor,
      patient: { ...rx.patient, phone: maskPhone(rx.patient.phone) },
      chamber: rx.chamber,
      lines: rx.lines,
    };
  }
}

@Module({
  imports: [NotifyModule, AppointmentsModule],
  controllers: [PrescriptionsController],
})
export class PrescriptionsModule {}
