/**
 * Certificates a doctor writes for a patient (fitness, discharge, sick leave,
 * medical, referral), and the doctor's own wording for each type. The standard
 * wording is in the doctor app (apps/web-doctor/src/patients/certificates).
 * The text is HTML from the app's editor and is cleaned whenever it is shown.
 */

import { Body, Controller, Delete, Get, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Req, UseGuards } from "@nestjs/common";
import { Role, type User } from "@prisma/client";
import { IsDateString, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from "class-validator";
import { asDate } from "../appointments/follow-up";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { assertChamberAccess } from "../common/clinic-scope";
import { patientWhereFor } from "../patients/patient-access";
import { PrismaService } from "../prisma/prisma.service";

const TYPES = ["fitness", "discharge", "sick_leave", "medical", "referral"] as const;
const MAX_HTML = 60_000;

class TemplateDto {
  @IsString() @IsNotEmpty() @MaxLength(160) title!: string;
  @IsString() @MaxLength(MAX_HTML) html!: string;
}
class CreateDto extends TemplateDto {
  @IsIn(TYPES) type!: (typeof TYPES)[number];
  @IsDateString({ strict: true }) @MaxLength(10) issuedOn!: string;
  @IsOptional() @IsUUID() chamberId?: string;
}
class UpdateDto extends TemplateDto {
  @IsDateString({ strict: true }) @MaxLength(10) issuedOn!: string;
}

type Row = { issuedOn: Date };
const shown = <T extends Row>(c: T) => ({ ...c, issuedOn: c.issuedOn.toISOString().slice(0, 10) });

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.DOCTOR)
class CertificatesController {
  constructor(private readonly prisma: PrismaService) {}

  /** This doctor's certificates for the patient, newest first. */
  @Get("patients/:patientId/certificates")
  async list(@Req() req: { user: User }, @Param("patientId", ParseUUIDPipe) patientId: string) {
    await this.assertPatient(req.user, patientId);
    const rows = await this.prisma.patientCertificate.findMany({
      where: { patientId, doctorId: req.user.id },
      orderBy: [{ issuedOn: "desc" }, { createdAt: "desc" }],
      take: 200,
    });
    return rows.map(shown);
  }

  @Post("patients/:patientId/certificates")
  async create(@Req() req: { user: User }, @Param("patientId", ParseUUIDPipe) patientId: string, @Body() dto: CreateDto) {
    await this.assertPatient(req.user, patientId);
    if (dto.chamberId) await assertChamberAccess(this.prisma, req.user, dto.chamberId);
    return shown(
      await this.prisma.patientCertificate.create({
        data: { patientId, doctorId: req.user.id, chamberId: dto.chamberId ?? null, type: dto.type, title: dto.title.trim(), html: dto.html, issuedOn: asDate(dto.issuedOn) },
      }),
    );
  }

  @Patch("certificates/:id")
  async update(@Req() req: { user: User }, @Param("id", ParseUUIDPipe) id: string, @Body() dto: UpdateDto) {
    await this.assertOwn(req.user, id);
    return shown(await this.prisma.patientCertificate.update({ where: { id }, data: { title: dto.title.trim(), html: dto.html, issuedOn: asDate(dto.issuedOn) } }));
  }

  @Delete("certificates/:id")
  async remove(@Req() req: { user: User }, @Param("id", ParseUUIDPipe) id: string) {
    await this.assertOwn(req.user, id);
    await this.prisma.patientCertificate.delete({ where: { id } });
    return { ok: true };
  }

  /** The doctor's own wordings, by type. */
  @Get("certificate-templates")
  templates(@Req() req: { user: User }) {
    return this.prisma.certificateTemplate.findMany({ where: { doctorId: req.user.id }, select: { type: true, title: true, html: true } });
  }

  @Put("certificate-templates/:type")
  async saveTemplate(@Req() req: { user: User }, @Param("type") type: string, @Body() dto: TemplateDto) {
    if (!(TYPES as readonly string[]).includes(type)) throw new NotFoundException("Unknown certificate type");
    const data = { title: dto.title.trim(), html: dto.html };
    return this.prisma.certificateTemplate.upsert({
      where: { doctorId_type: { doctorId: req.user.id, type } },
      create: { doctorId: req.user.id, type, ...data },
      update: data,
      select: { type: true, title: true, html: true },
    });
  }

  /** Back to the standard wording. */
  @Delete("certificate-templates/:type")
  async resetTemplate(@Req() req: { user: User }, @Param("type") type: string) {
    await this.prisma.certificateTemplate.deleteMany({ where: { doctorId: req.user.id, type } });
    return { ok: true };
  }

  private async assertPatient(user: User, id: string) {
    const p = await this.prisma.patient.findFirst({ where: { AND: [{ id }, patientWhereFor(user)] }, select: { id: true } });
    if (!p) throw new NotFoundException("Patient not found");
  }

  private async assertOwn(user: User, id: string) {
    const c = await this.prisma.patientCertificate.findFirst({ where: { id, doctorId: user.id }, select: { id: true } });
    if (!c) throw new NotFoundException("Certificate not found");
  }
}

@Module({ controllers: [CertificatesController] })
export class CertificatesModule {}
