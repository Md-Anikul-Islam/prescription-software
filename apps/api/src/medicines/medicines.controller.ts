import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { OptionalJwtAuthGuard } from "../auth/optional-jwt.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { pruneRateLimitBuckets, takeToken } from "../common/rate-limit";
import { DgdaSyncService } from "./dgda-sync.service";
import {
  BulkRankingDto,
  DgdaSyncQueryDto,
  DoctorPrefsDto,
  FacetsQueryDto,
  SearchQueryDto,
  UpdateRankingDto,
} from "./dto/medicine.dto";
import { MedicinesService } from "./medicines.service";

@Controller("medicines")
export class MedicinesController {
  constructor(
    private readonly medicines: MedicinesService,
    private readonly dgdaSync: DgdaSyncService
  ) {}

  /**
   * Open search (desktop offline formulary UX); optional Bearer JWT boosts favorites.
   * Anonymous callers are rate-limited per IP.
   */
  @Get("search")
  @UseGuards(OptionalJwtAuthGuard)
  search(
    @Query() query: SearchQueryDto,
    @Req()
    req: {
      user?: User | null;
      ip?: string;
      headers?: { "x-forwarded-for"?: string };
      socket?: { remoteAddress?: string };
    }
  ) {
    if (!req.user) {
      pruneRateLimitBuckets();
      const fwd = String(req.headers?.["x-forwarded-for"] || "")
        .split(",")[0]
        .trim();
      const ip = fwd || req.ip || req.socket?.remoteAddress || "anon";
      const gate = takeToken(`med-search:${ip}`, 90, 60_000);
      if (!gate.ok) {
        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            message: `Medicine search rate limit — retry in ${gate.retryAfterSec}s`,
            retryAfterSec: gate.retryAfterSec,
          },
          HttpStatus.TOO_MANY_REQUESTS
        );
      }
    }
    const doctorId =
      req.user?.role === Role.DOCTOR || req.user?.role === Role.SUPER_ADMIN
        ? req.user.id
        : null;
    return this.medicines.search(query, doctorId, req.user || null);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.DOCTOR, Role.SUPER_ADMIN)
  @Get("prefs")
  getPrefs(@Req() req: { user: User }, @Query("discipline") discipline?: string) {
    const disc =
      discipline ||
      req.user.specialty ||
      "general";
    return this.medicines.getPrefs(req.user.id, disc);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.DOCTOR, Role.SUPER_ADMIN)
  @Put("prefs")
  putPrefs(@Req() req: { user: User }, @Body() dto: DoctorPrefsDto) {
    if (!dto.discipline) {
      dto.discipline = req.user.specialty || "general";
    }
    return this.medicines.putPrefs(req.user.id, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @Get("dgda-sync/status")
  dgdaSyncStatus() {
    return this.dgdaSync.status();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @Get("dgda-sync/probe")
  dgdaSyncProbe() {
    return this.dgdaSync.probe();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @Post("dgda-sync")
  dgdaSyncRun(@Req() req: { user: User }, @Query() query: DgdaSyncQueryDto) {
    return this.dgdaSync.syncPreferred(req.user, {
      limit: query.limit,
      source: query.source || "official",
      trigger: "manual",
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Get("stats")
  stats() {
    return this.medicines.stats();
  }

  /** A manufacturer's brands, for binding a sponsor's products together. */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Get("company-products")
  companyProducts(@Query("company") company?: string) {
    return this.medicines.companyProducts(String(company ?? ""));
  }

  /** Catalog facet values for Pharma bind searchable dropdowns. */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Get("facets")
  facets(@Query() query: FacetsQueryDto) {
    const field = String(query.field || "").toLowerCase();
    if (field !== "brand" && field !== "generic" && field !== "company") {
      throw new HttpException(
        { statusCode: HttpStatus.BAD_REQUEST, message: "field must be brand|generic|company" },
        HttpStatus.BAD_REQUEST
      );
    }
    return this.medicines.facets(field, {
      q: query.q,
      brand: query.brand,
      generic: query.generic,
      company: query.company,
      take: query.take,
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Get()
  list(
    @Query("q") q?: string,
    @Query("take") take?: string,
    @Query("skip") skip?: string,
    @Query("page") page?: string,
    @Query("active") active?: string
  ) {
    const activeFilter =
      active === "true" ? true : active === "false" ? false : undefined;
    const takeN = Math.min(100, Math.max(1, Number(take) || 25));
    const pageN = Math.max(1, Number(page) || 0);
    const skipN =
      pageN > 0 ? (pageN - 1) * takeN : Math.max(0, Number(skip) || 0);
    return this.medicines.listForAdmin(q, takeN, skipN, activeFilter);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @Patch("ranking/bulk")
  bulkRanking(@Req() req: { user: User }, @Body() dto: BulkRankingDto) {
    return this.medicines.bulkRanking(req.user, dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @Patch(":id/ranking")
  updateRanking(
    @Req() req: { user: User },
    @Param("id") id: string,
    @Body() dto: UpdateRankingDto
  ) {
    return this.medicines.updateRanking(req.user, id, dto);
  }
}
