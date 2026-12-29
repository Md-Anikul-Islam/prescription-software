import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Module, Param, Patch, Post, Put, Query, Req, Res, UseGuards } from "@nestjs/common";
import { Role, type User } from "@prisma/client";
import { Type } from "class-transformer";
import { Allow, ArrayMaxSize, IsArray, IsBoolean, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from "class-validator";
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
  @Allow() meta?: Record<string, unknown>;
}

class UpdateTermDto {
  @IsOptional() @IsString() @MaxLength(500) label?: string;
  @IsOptional() @IsString() @MaxLength(500) labelBn?: string | null;
  @IsOptional() @IsString() @MaxLength(40) code?: string | null;
  @IsOptional() @IsString() @MaxLength(120) subType?: string | null;
  @IsOptional() @IsString() @MaxLength(80) specialty?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100) score?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @Allow() meta?: Record<string, unknown> | null;
}

class ImportTermsCsvDto {
  @IsString() @IsNotEmpty() csv!: string;
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

class BulkUpdateDto {
  @IsArray() @ArrayMaxSize(1000) @IsString({ each: true }) ids!: string[];
  @IsOptional() @IsInt() @Min(0) @Max(100) score?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class GroupItemDto {
  @IsString() @IsNotEmpty() @MaxLength(500) label!: string;
  @IsOptional() @IsString() @MaxLength(500) labelBn?: string;
  @IsOptional() @IsString() @MaxLength(20) kind?: string;
  @IsOptional() @IsString() @MaxLength(20) section?: string;
  @IsOptional() @IsString() @MaxLength(80) medicineId?: string;
  @IsOptional() @IsString() @MaxLength(500) brand?: string;
  @IsOptional() @IsString() @MaxLength(2000) generic?: string;
  @IsOptional() @IsString() @MaxLength(200) form?: string;
  @IsOptional() @IsString() @MaxLength(500) strength?: string;
  @IsOptional() @IsString() @MaxLength(120) dose?: string;
  @IsOptional() @IsString() @MaxLength(40) duration?: string;
}

class CreateGroupDto {
  @IsString() @IsNotEmpty() @MaxLength(20) section!: string;
  @IsOptional() @IsString() @MaxLength(80) specialty?: string;
  @IsString() @IsNotEmpty() @MaxLength(200) name!: string;
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => GroupItemDto) items!: GroupItemDto[];
  @IsOptional() @IsInt() @Min(0) @Max(100) score?: number;
}

class UpdateGroupDto {
  @IsOptional() @IsString() @MaxLength(20) section?: string;
  @IsOptional() @IsString() @MaxLength(80) specialty?: string;
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => GroupItemDto) items?: GroupItemDto[];
  @IsOptional() @IsInt() @Min(0) @Max(100) score?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

/** Child, kidney and pregnancy advice on a dose rule (dose-rules.ts). Null clears a number. */
class DoseRuleGuideDto {
  @IsOptional() @IsNumber() @Min(0.0001) @Max(100) childMgPerKg?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(4) childTimes?: number | null;
  @IsOptional() @IsNumber() @Min(0.0001) @Max(100000) childMaxMg?: number | null;
  @IsOptional() @IsString() @MaxLength(500) childNote?: string;
  @IsOptional() @IsNumber() @Min(1) @Max(150) renalEgfrBelow?: number | null;
  @IsOptional() @IsString() @MaxLength(500) renalNote?: string;
  @IsOptional() @IsString() @MaxLength(500) pregnancyNote?: string;
}

class CreateDoseRuleDto extends DoseRuleGuideDto {
  @IsString() @IsNotEmpty() @MaxLength(200) generic!: string;
  @IsOptional() @IsString() @MaxLength(80) form?: string;
  @IsOptional() @IsString() @MaxLength(80) strength?: string;
  /** Standard dose; may be left out when the rule has other advice. */
  @IsOptional() @IsString() @MaxLength(120) dose?: string;
  @IsOptional() @IsString() @MaxLength(120) duration?: string;
  @IsOptional() @IsString() @MaxLength(120) meal?: string;
  @IsOptional() @IsString() @MaxLength(80) route?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

class UpdateDoseRuleDto extends DoseRuleGuideDto {
  @IsOptional() @IsString() @MaxLength(200) generic?: string;
  @IsOptional() @IsString() @MaxLength(80) form?: string;
  @IsOptional() @IsString() @MaxLength(80) strength?: string;
  @IsOptional() @IsString() @MaxLength(120) dose?: string;
  @IsOptional() @IsString() @MaxLength(120) duration?: string;
  @IsOptional() @IsString() @MaxLength(120) meal?: string;
  @IsOptional() @IsString() @MaxLength(80) route?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class ImportDoseRulesDto {
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => CreateDoseRuleDto) rules!: CreateDoseRuleDto[];
  @IsOptional() @IsBoolean() overwrite?: boolean;
}

class VitalDefDto {
  @IsString() @IsNotEmpty() @MaxLength(40) key!: string;
  @IsString() @IsNotEmpty() @MaxLength(80) label!: string;
  @IsOptional() @IsString() @MaxLength(40) unit?: string;
  @IsOptional() @IsString() @MaxLength(80) placeholder?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
}

class RankingWeightsDto {
  @IsOptional() @IsInt() @Min(0) @Max(100) doctorPersonal?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) platformScore?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) pharmaBoost?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) prefixMatch?: number;
}

class UpdateClinicalSettingsDto {
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsInt({ each: true }) followUpDays?: number[];
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => VitalDefDto) vitals?: VitalDefDto[];
  @IsOptional() @ValidateNested() @Type(() => RankingWeightsDto) rankingWeights?: RankingWeightsDto;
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

  @Get("terms/export")
  exportTerms(
    @Req() req: { user: User },
    @Query("section") section?: string,
    @Query("specialty") specialty?: string,
    @Query("q") q?: string,
    @Query("active") active?: string,
    @Query("subType") subType?: string,
  ) {
    this.assertPlatform(req.user);
    return this.presets.exportTermsCsv({ section, specialty, q, active, subType });
  }

  @Post("terms/import-csv")
  importCsv(@Req() req: { user: User }, @Body() dto: ImportTermsCsvDto) {
    this.assertPlatform(req.user);
    return this.presets.importTermsCsv(req.user, dto.csv, !!dto.dryRun);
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

  @Post("groups")
  createGroup(@Req() req: { user: User }, @Body() dto: CreateGroupDto) {
    this.assertPlatform(req.user);
    return this.presets.createGroup(req.user, dto);
  }

  @Patch("groups/:id")
  updateGroup(@Req() req: { user: User }, @Param("id") id: string, @Body() dto: UpdateGroupDto) {
    this.assertPlatform(req.user);
    return this.presets.updateGroup(req.user, id, dto);
  }

  @Get("dose-rules")
  listDoseRules(
    @Query("q") q?: string,
    @Query("active") active?: string,
    @Query("page") page?: string,
    @Query("take") take?: string,
  ) {
    return this.presets.listDoseRules({ q, active, page: Number(page), take: Number(take) });
  }

  @Post("dose-rules")
  createDoseRule(@Req() req: { user: User }, @Body() dto: CreateDoseRuleDto) {
    this.assertPlatform(req.user);
    return this.presets.createDoseRule(req.user, dto);
  }

  @Post("dose-rules/import")
  importDoseRules(@Req() req: { user: User }, @Body() dto: ImportDoseRulesDto) {
    this.assertPlatform(req.user);
    return this.presets.importDoseRules(req.user, dto.rules, !!dto.overwrite);
  }

  @Patch("dose-rules/:id")
  updateDoseRule(@Req() req: { user: User }, @Param("id") id: string, @Body() dto: UpdateDoseRuleDto) {
    this.assertPlatform(req.user);
    return this.presets.updateDoseRule(req.user, id, dto);
  }

  @Delete("dose-rules/:id")
  deleteDoseRule(@Req() req: { user: User }, @Param("id") id: string) {
    this.assertPlatform(req.user);
    return this.presets.deleteDoseRule(req.user, id);
  }

  @Get("settings")
  getSettings() {
    return this.presets.getClinicalSettings();
  }

  @Put("settings")
  updateSettings(@Req() req: { user: User }, @Body() dto: UpdateClinicalSettingsDto) {
    this.assertPlatform(req.user);
    return this.presets.updateClinicalSettings(req.user, {
      followUpDays: dto.followUpDays,
      vitals: dto.vitals?.map((v) => ({
        key: v.key,
        label: v.label,
        unit: v.unit ?? "",
        placeholder: v.placeholder ?? "",
        enabled: v.enabled !== false,
      })),
      rankingWeights: dto.rankingWeights,
    });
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

  @Get("dose-rules")
  doseRules() {
    return this.presets.activeDoseRules();
  }

  @Get("settings")
  settings() {
    return this.presets.getClinicalSettings();
  }
}

@Module({
  controllers: [AdminPresetsController, CatalogController],
  providers: [PresetsService],
})
export class PresetsModule {}
