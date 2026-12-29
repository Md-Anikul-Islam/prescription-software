/**
 * Files kept with a patient. Doctors and assistants who may open the patient
 * can add and view them; an assistant can remove only their own uploads.
 * Files are on disk (ATTACHMENT_UPLOAD_DIR, default uploads/attachments) and
 * have no public address: every read goes through the check here.
 */

import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Role, type User } from "@prisma/client";
import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import { memoryStorage } from "multer";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { patientWhereFor } from "../patients/patient-access";
import { PrismaService } from "../prisma/prisma.service";
import { acceptFile, cleanFileName, MAX_ATTACHMENT_BYTES } from "./attachment-file";

const KINDS = ["report", "imaging", "prescription", "other"] as const;
const MAX_PER_PATIENT = 200;

const root = () => String(process.env.ATTACHMENT_UPLOAD_DIR || "").trim() || join(process.cwd(), "uploads", "attachments");

const SHOWN = {
  id: true,
  title: true,
  kind: true,
  fileName: true,
  mime: true,
  size: true,
  createdAt: true,
  uploadedBy: { select: { id: true, fullName: true, role: true } },
} as const;

class UploadDto {
  @IsOptional() @IsString() @MaxLength(160) title?: string;
  @IsOptional() @IsIn(KINDS) kind?: (typeof KINDS)[number];
}

type Upload = { buffer: Buffer; originalname: string; size: number };

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.DOCTOR, Role.ASSISTANT)
class AttachmentsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("patients/:patientId/attachments")
  async list(@Req() req: { user: User }, @Param("patientId", ParseUUIDPipe) patientId: string) {
    await this.assertPatient(req.user, patientId);
    return this.prisma.patientAttachment.findMany({ where: { patientId }, orderBy: { createdAt: "desc" }, select: SHOWN });
  }

  @Post("patients/:patientId/attachments")
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 } }))
  async add(@Req() req: { user: User }, @Param("patientId", ParseUUIDPipe) patientId: string, @Body() dto: UploadDto, @UploadedFile() file?: Upload) {
    await this.assertPatient(req.user, patientId);
    if (!file?.buffer?.length) throw new BadRequestException("Choose a file to upload");
    const fileName = cleanFileName(file.originalname);
    const kept = acceptFile(fileName, file.buffer);
    if (!kept) throw new BadRequestException("This kind of file cannot be attached. Use a photo, PDF or office document.");
    if ((await this.prisma.patientAttachment.count({ where: { patientId } })) >= MAX_PER_PATIENT) {
      throw new BadRequestException(`A patient can have at most ${MAX_PER_PATIENT} attachments`);
    }
    const storageKey = `${randomUUID()}.${kept.ext}`;
    const path = join(root(), storageKey);
    await mkdir(root(), { recursive: true });
    await writeFile(path, file.buffer, { mode: 0o600 });
    try {
      const row = await this.prisma.patientAttachment.create({
        data: {
          patientId,
          title: dto.title?.trim() || fileName.replace(/\.[^.]+$/, ""),
          kind: dto.kind ?? "other",
          fileName,
          mime: kept.mime,
          size: file.buffer.length,
          storageKey,
          uploadedById: req.user.id,
        },
        select: SHOWN,
      });
      await this.log(req.user, "patient.attachment.add", row.id, patientId);
      return row;
    } catch (e) {
      await unlink(path).catch(() => undefined);
      throw e;
    }
  }

  @Get("attachments/:id/file")
  async file(@Req() req: { user: User }, @Param("id", ParseUUIDPipe) id: string) {
    const row = await this.find(req.user, id);
    const path = join(root(), row.storageKey);
    const info = await stat(path).catch(() => null);
    if (!info) throw new NotFoundException("The file is missing on the server");
    return new StreamableFile(createReadStream(path), {
      type: row.mime,
      length: info.size,
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(row.fileName).replace(/['()]/g, escape)}`,
    });
  }

  @Delete("attachments/:id")
  async remove(@Req() req: { user: User }, @Param("id", ParseUUIDPipe) id: string) {
    const row = await this.find(req.user, id);
    if (req.user.role !== Role.DOCTOR && row.uploadedById !== req.user.id) {
      throw new ForbiddenException("Only the doctor or the person who uploaded this file can remove it");
    }
    await this.prisma.patientAttachment.delete({ where: { id } });
    await unlink(join(root(), row.storageKey)).catch(() => undefined);
    await this.log(req.user, "patient.attachment.remove", id, row.patientId);
    return { ok: true };
  }

  private async find(user: User, id: string) {
    const row = await this.prisma.patientAttachment.findFirst({ where: { id, patient: patientWhereFor(user) } });
    if (!row) throw new NotFoundException("Attachment not found");
    return row;
  }

  private async assertPatient(user: User, id: string) {
    const p = await this.prisma.patient.findFirst({ where: { AND: [{ id }, patientWhereFor(user)] }, select: { id: true } });
    if (!p) throw new NotFoundException("Patient not found");
  }

  private log(user: User, action: string, entityId: string, patientId: string) {
    return this.prisma.auditLog.create({ data: { actorId: user.id, action, entityType: "PatientAttachment", entityId, meta: { patientId } } });
  }
}

@Module({ controllers: [AttachmentsController] })
export class AttachmentsModule {}
