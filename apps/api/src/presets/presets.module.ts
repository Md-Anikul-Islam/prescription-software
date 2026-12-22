import { BadRequestException, Body, Controller, ForbiddenException, Get, Module, Param, Patch, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import { Role, type User } from "@prisma/client";
import { Type } from "class-transformer";
import { Allow, ArrayMaxSize, IsArray, IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from "class-validator";
import type { Request, Response } from "express";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { PresetsService } from "./presets.service";

class ImportFileDto {
  @IsOptional() @IsString() @MaxLength(500) path?: string;
  @IsOptional() @IsString() @MaxLength(80) specialty?: string;
  @IsOptional() @IsString() @MaxLength(20) section?: string;
  @IsOptional() @IsString() @MaxLength(120) subType?: string;
  /** The parsed JSON of the file. */
  @Allow() data!: unknown;
}

class ImportDto {
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => ImportFileDto) files!: ImportFileDto[];
  @IsOptional() @IsBoolean() overwriteScores?: boolean;
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

class CreateTermDto {
  @IsString() @IsNotEmpty() @MaxLength(20) section!: string;
  @IsOptional() @IsString() @MaxLength(80) specialty?: string;
  @IsString() @IsNotEmpty() @MaxLength(500) label!: string;
  @IsOptional() @IsString() @MaxLength(500) labelBn?: string;
  @IsOptional() @IsString() @MaxLength(40) code?: string;
  @IsOptional() @IsString() @MaxLength(120) subType?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100) score?: number;
}

class UpdateTermDto {
  @IsOptional() @IsString() @MaxLength(500) label?: string;
  @IsOptional() @IsString() @MaxLength(500) labelBn?: string | null;
  @IsOptional() @IsString() @MaxLength(40) code?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(100) score?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class BulkUpdateDto {
  @IsArray() @ArrayMaxSize(1000) @IsString({ each: true }) ids!: string[];
  @IsOptional() @IsInt() @Min(0) @Max(100) score?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class UpdateGroupDto {
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100) score?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

/** Platform admin: upload preset JSON (merge), list and edit terms and scores. */
@Controller("admin/presets")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.ADMIN)
class AdminPresetsController {
  constructor(private readonly presets: PresetsService) {}

  private assertPlatform(user: User) {
    if (user.role === Role.ADMIN && user.clinicId) {
      throw new ForbiddenException("Clinic admin cannot change the shared preset catalogue");
    }
  }

  @Get("summary")
  summary() {
    return this.presets.summary();
  }

  @Post("import")
  import(@Req() req: { user: User }, @Body() dto: ImportDto) {
    this.assertPlatform(req.user);
    return this.presets.importFiles(req.user, dto.files, { overwriteScores: dto.overwriteScores, dryRun: dto.dryRun });
  }

  @Get("terms")
  list(
    @Query("section") section?: string,
    @Query("specialty") specialty?: string,
    @Query("q") q?: string,
    @Query("active") active?: string,
    @Query("subType") subType?: string,
    @Query("page") page?: string,
    @Query("take") take?: string,
    @Query("sort") sort?: string,
  ) {
    return this.presets.listTerms({ section, specialty, q, active, subType, page: Number(page), take: Number(take), sort });
  }

  @Post("terms")
  create(@Req() req: { user: User }, @Body() dto: CreateTermDto) {
    this.assertPlatform(req.user);
    return this.presets.createTerm(req.user, dto);
  }

  @Patch("terms/bulk")
  bulk(@Req() req: { user: User }, @Body() dto: BulkUpdateDto) {
    this.assertPlatform(req.user);
    return this.presets.bulkUpdate(req.user, dto);
  }

  @Patch("terms/:id")
  update(@Req() req: { user: User }, @Param("id") id: string, @Body() dto: UpdateTermDto) {
    this.assertPlatform(req.user);
    return this.presets.updateTerm(req.user, id, dto);
  }

  @Get("groups")
  groups(@Query("section") section?: string, @Query("specialty") specialty?: string) {
    return this.presets.listGroups({ section, specialty });
  }

  @Patch("groups/:id")
  updateGroup(@Req() req: { user: User }, @Param("id") id: string, @Body() dto: UpdateGroupDto) {
    this.assertPlatform(req.user);
    return this.presets.updateGroup(req.user, id, dto);
  }
}

/** Sends a pack gzipped when the client accepts it; ETag lets the browser skip unchanged packs. */
function sendPack(req: Request, res: Response, pack: { version: string; gz: Buffer; json: string }) {
  const etag = `"${pack.version}"`;
  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", "private, no-cache");
  if (req.headers["if-none-match"] === etag) {
    res.status(304).end();
    return;
  }
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (/\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""))) {
    res.setHeader("Content-Encoding", "gzip");
    res.setHeader("Vary", "Accept-Encoding");
    res.end(pack.gz);
  } else {
    res.end(pack.json);
  }
}

/** Doctor catalogue for IndexedDB (FEATURE_PLAN §8.3): a full pack once, then only the rows changed since its revision. */
@Controller("catalog")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.DOCTOR, Role.SUPER_ADMIN, Role.ADMIN)
class CatalogController {
  constructor(private readonly presets: PresetsService) {}

  @Get("manifest")
  manifest() {
    return this.presets.manifest();
  }

  @Get("terms")
  async terms(@Req() req: Request, @Res() res: Response) {
    sendPack(req, res, await this.presets.termsPackFor());
  }

  @Get("medicines")
  async medicines(@Req() req: Request, @Res() res: Response) {
    sendPack(req, res, await this.presets.medicinesPackFor());
  }

  /** Rows changed since a revision: `?kind=terms|medicines&since=<rev>`. */
  @Get("changes")
  changes(@Query("kind") kind: string, @Query("since") since: string) {
    if (kind !== "terms" && kind !== "medicines") throw new BadRequestException('kind must be "terms" or "medicines"');
    return this.presets.changes(kind, Number(since));
  }
}

@Module({
  controllers: [AdminPresetsController, CatalogController],
  providers: [PresetsService],
})
export class PresetsModule {}
