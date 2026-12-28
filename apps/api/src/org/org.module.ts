import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Module,
  NotFoundException,
  Post,
  Put,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Type } from "class-transformer";
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { memoryStorage } from "multer";
import type { Response } from "express";
import { Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { OptionalJwtAuthGuard } from "../auth/optional-jwt.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import {
  ALL_FEATURES_OFF,
  ALL_FEATURES_ON,
  andFeatures,
  asPlanFeatures,
  type PlanFeatures,
} from "../billing/plan-features";
import { getActiveClinicSubscription } from "../billing/billing.module";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import { topic } from "../realtime/signals";
import { forget, remember } from "../common/shared-cache";
import {
  clearSponsorImage,
  isAllowedSponsorMime,
  publicSponsorImagePath,
  readSponsorImageBytes,
  saveSponsorImageOriginal,
} from "./sponsor-image.store";

const HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

class PharmaBindRuleDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  brand?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  generic?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  company?: string;

  @IsOptional()
  @IsIn(["all", "selected"])
  targetMode?: "all" | "selected";

  @IsOptional()
  @IsArray()
  @IsUUID("4", { each: true })
  doctorIds?: string[];
}

class OrgControlsDto {
  @IsOptional()
  @IsString()
  @Matches(HEX, { message: "brandColor must be a CSS hex color" })
  brandColor?: string;

  @IsOptional()
  @IsString()
  @Matches(HEX)
  brandSoft?: string;

  @IsOptional()
  @IsString()
  @Matches(HEX)
  brandHover?: string;

  @IsOptional()
  @IsBoolean()
  helperEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  helperDiagnoseEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  libraryEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  dictationEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  anatomy3dEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  medicineSearchEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  prescriptionSignEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  patientRegisterEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  queueEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  shareEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  printEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  syncPushEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  maintenanceMode?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  bannerMessage?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(40)
  maxRxLines?: number;

  /** Pharma partner product placement (workbench + login). */
  @IsOptional()
  @IsBoolean()
  sponsorEnabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  sponsorEyebrow?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  sponsorTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  sponsorCaption?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  sponsorImageUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  sponsorLinkUrl?: string;

  /** all = every doctor; selected = only sponsorDoctorIds */
  @IsOptional()
  @IsIn(["all", "selected"])
  sponsorTargetMode?: "all" | "selected";

  @IsOptional()
  @IsArray()
  @IsUUID("4", { each: true })
  sponsorDoctorIds?: string[];

  /** @deprecated Prefer pharmaBindCompany — kept for one-release migration. */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  sponsorCompany?: string;

  /** Product search-bind (separate from spotlight marketing). */
  @IsOptional()
  @IsBoolean()
  pharmaBindEnabled?: boolean;

  /** @deprecated Prefer pharmaBindRules — kept for migration / one-slot clients. */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  pharmaBindBrand?: string;

  /** @deprecated Prefer pharmaBindRules */
  @IsOptional()
  @IsString()
  @MaxLength(160)
  pharmaBindGeneric?: string;

  /** @deprecated Prefer pharmaBindRules */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  pharmaBindCompany?: string;

  /** @deprecated Prefer pharmaBindRules */
  @IsOptional()
  @IsIn(["all", "selected"])
  pharmaBindTargetMode?: "all" | "selected";

  /** @deprecated Prefer pharmaBindRules */
  @IsOptional()
  @IsArray()
  @IsUUID("4", { each: true })
  pharmaBindDoctorIds?: string[];

  /** Many product pins — a doctor may appear on several rules (e.g. Amodis + Seclo). */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PharmaBindRuleDto)
  pharmaBindRules?: PharmaBindRuleDto[];

  /** Substrings blocked in doctor medicine search (case-insensitive). */
  @IsOptional()
  @IsObject()
  searchBlocklist?: { terms?: string[] };
}

export type OrgControls = {
  brandColor: string;
  brandSoft: string;
  brandHover: string;
  helperEnabled: boolean;
  helperDiagnoseEnabled: boolean;
  libraryEnabled: boolean;
  dictationEnabled: boolean;
  anatomy3dEnabled: boolean;
  medicineSearchEnabled: boolean;
  prescriptionSignEnabled: boolean;
  patientRegisterEnabled: boolean;
  queueEnabled: boolean;
  shareEnabled: boolean;
  printEnabled: boolean;
  syncPushEnabled: boolean;
  maintenanceMode: boolean;
  bannerMessage: string;
  maxRxLines: number;
  sponsorEnabled: boolean;
  sponsorEyebrow: string;
  sponsorTitle: string;
  sponsorCaption: string;
  sponsorImageUrl: string;
  sponsorLinkUrl: string;
  sponsorTargetMode: "all" | "selected";
  sponsorDoctorIds: string[];
  /** @deprecated Migrates into pharmaBind* when empty. */
  sponsorCompany: string;
  /** Search bind master switch. */
  pharmaBindEnabled: boolean;
  /** @deprecated Prefer pharmaBindRules[0] — kept in sync for older clients. */
  pharmaBindBrand: string;
  pharmaBindGeneric: string;
  pharmaBindCompany: string;
  pharmaBindTargetMode: "all" | "selected";
  pharmaBindDoctorIds: string[];
  /** Multiple product pins; one doctor can be listed on many rules. */
  pharmaBindRules: PharmaBindRule[];
  searchBlocklist: string[];
};

/** A sponsor may bring a whole range of brands. */
const MAX_BIND_RULES = 300;

export type PharmaBindRule = {
  id: string;
  brand: string;
  generic: string;
  company: string;
  targetMode: "all" | "selected";
  doctorIds: string[];
};

const DEFAULTS: OrgControls = {
  brandColor: "#0b5f4b",
  brandSoft: "#e4f3ee",
  brandHover: "#147a61",
  helperEnabled: true,
  helperDiagnoseEnabled: true,
  libraryEnabled: true,
  dictationEnabled: true,
  anatomy3dEnabled: true,
  medicineSearchEnabled: true,
  prescriptionSignEnabled: true,
  patientRegisterEnabled: true,
  queueEnabled: true,
  shareEnabled: true,
  printEnabled: true,
  syncPushEnabled: true,
  maintenanceMode: false,
  bannerMessage: "",
  maxRxLines: 20,
  sponsorEnabled: false,
  sponsorEyebrow: "Partner product",
  sponsorTitle: "",
  sponsorCaption: "",
  sponsorImageUrl: "",
  sponsorLinkUrl: "",
  sponsorTargetMode: "all",
  sponsorDoctorIds: [],
  sponsorCompany: "",
  pharmaBindEnabled: false,
  pharmaBindBrand: "",
  pharmaBindGeneric: "",
  pharmaBindCompany: "",
  pharmaBindTargetMode: "all",
  pharmaBindDoctorIds: [],
  pharmaBindRules: [],
  searchBlocklist: [],
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function asDoctorIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map((id) => String(id).trim()).filter((id) => UUID_RE.test(id)))].slice(
    0,
    200
  );
}

/** Image bytes live on disk (`uploads/sponsor`); DB only stores enable/targeting (+ legacy path). */
function resolveSponsorImageUrl(controls: OrgControls): string {
  const fromDisk = publicSponsorImagePath();
  if (fromDisk) return fromDisk;
  return safeMediaUrl(controls.sponsorImageUrl);
}

function sponsorVisibleTo(controls: OrgControls, doctorId?: string | null): boolean {
  if (!controls.sponsorEnabled) return false;
  if (!resolveSponsorImageUrl(controls)) return false;
  if (controls.sponsorTargetMode === "all") return true;
  // No doctor session (starter / unsigned): still show the chamber creative.
  if (!doctorId) return true;
  return controls.sponsorDoctorIds.includes(doctorId);
}

export type PharmaBind = {
  brand: string;
  generic: string;
  company: string;
};

function newBindRuleId(): string {
  return `bind_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function asPharmaBindRules(raw: unknown, legacy: {
  brand: string;
  generic: string;
  company: string;
  targetMode: "all" | "selected";
  doctorIds: string[];
}): PharmaBindRule[] {
  const out: PharmaBindRule[] = [];
  if (Array.isArray(raw)) {
    for (const row of raw.slice(0, MAX_BIND_RULES)) {
      if (!row || typeof row !== "object") continue;
      const r = row as Partial<PharmaBindRule>;
      const brand = typeof r.brand === "string" ? r.brand.trim().slice(0, 120) : "";
      const generic = typeof r.generic === "string" ? r.generic.trim().slice(0, 160) : "";
      const company = typeof r.company === "string" ? r.company.trim().slice(0, 120) : "";
      if (!brand && !generic) continue;
      out.push({
        id:
          typeof r.id === "string" && r.id.trim()
            ? r.id.trim().slice(0, 64)
            : newBindRuleId(),
        brand,
        generic,
        company,
        targetMode: r.targetMode === "selected" ? "selected" : "all",
        doctorIds: asDoctorIds(r.doctorIds),
      });
    }
  }
  if (out.length) return out;
  // Migrate legacy single-slot bind into one rule.
  if (legacy.brand || legacy.generic) {
    return [
      {
        id: "legacy-primary",
        brand: legacy.brand,
        generic: legacy.generic,
        company: legacy.company,
        targetMode: legacy.targetMode,
        doctorIds: legacy.doctorIds,
      },
    ];
  }
  return [];
}

function syncLegacyBindFields(rules: PharmaBindRule[]): {
  brand: string;
  generic: string;
  company: string;
  targetMode: "all" | "selected";
  doctorIds: string[];
} {
  const first = rules[0];
  if (!first) {
    return { brand: "", generic: "", company: "", targetMode: "all", doctorIds: [] };
  }
  return {
    brand: first.brand,
    generic: first.generic,
    company: first.company,
    targetMode: first.targetMode,
    doctorIds: first.doctorIds,
  };
}

/** All product binds that apply to this doctor (may be many). */
export function pharmaBindsForDoctor(
  controls: OrgControls,
  doctorId?: string | null
): PharmaBind[] {
  if (!controls.pharmaBindEnabled || !doctorId) return [];
  const rules =
    controls.pharmaBindRules?.length > 0
      ? controls.pharmaBindRules
      : asPharmaBindRules(null, {
          brand: controls.pharmaBindBrand,
          generic: controls.pharmaBindGeneric,
          company: controls.pharmaBindCompany,
          targetMode: controls.pharmaBindTargetMode,
          doctorIds: controls.pharmaBindDoctorIds,
        });
  return rules
    .filter((rule) => {
      if (rule.targetMode === "selected") {
        return rule.doctorIds.includes(doctorId);
      }
      return true;
    })
    .map((rule) => ({
      brand: rule.brand,
      generic: rule.generic,
      company: rule.company,
    }))
    .filter((b) => b.brand || b.generic);
}

/** @deprecated Prefer pharmaBindsForDoctor — returns the first matching bind only. */
export function pharmaBindForDoctor(
  controls: OrgControls,
  doctorId?: string | null
): PharmaBind | null {
  return pharmaBindsForDoctor(controls, doctorId)[0] || null;
}

/** @deprecated Use pharmaBindForDoctor — legacy company-only boost. */
export function sponsorCompanyForDoctor(
  controls: OrgControls,
  doctorId?: string | null
): string {
  return pharmaBindForDoctor(controls, doctorId)?.company || "";
}

/** Marketing spotlight payload only — never includes search-bind fields. */
function sponsorPayload(controls: OrgControls, doctorId?: string | null) {
  const visible = sponsorVisibleTo(controls, doctorId);
  const imageUrl = resolveSponsorImageUrl(controls);
  return {
    enabled: visible,
    eyebrow: controls.sponsorEyebrow,
    title: controls.sponsorTitle,
    caption: controls.sponsorCaption,
    imageUrl: visible ? imageUrl : "",
    linkUrl: visible ? controls.sponsorLinkUrl : "",
    targetMode: controls.sponsorTargetMode,
    doctorCount: controls.sponsorDoctorIds.length,
  };
}

function safeMediaUrl(v: unknown, max = 500): string {
  if (typeof v !== "string") return "";
  const s = v.trim().slice(0, max);
  if (!s) return "";
  // Spotlight creatives are uploaded originals served from /org/sponsor-image.
  if (s.startsWith("/org/sponsor-image")) return s;
  if (s.startsWith("/") || /^https?:\/\//i.test(s) || s.startsWith("data:image/")) return s;
  return "";
}

const KEY = "org.controls.v1";

function asControls(raw: unknown): OrgControls {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<OrgControls> & {
    searchBlocklist?: unknown;
  };
  let list: string[] = [];
  if (Array.isArray(v.searchBlocklist)) {
    list = v.searchBlocklist.map((t) => String(t));
  } else if (
    v.searchBlocklist &&
    typeof v.searchBlocklist === "object" &&
    Array.isArray((v.searchBlocklist as { terms?: unknown }).terms)
  ) {
    list = ((v.searchBlocklist as { terms: unknown[] }).terms).map((t) => String(t));
  }
  const maxRx =
    typeof v.maxRxLines === "number" && Number.isFinite(v.maxRxLines)
      ? Math.min(40, Math.max(1, Math.floor(v.maxRxLines)))
      : DEFAULTS.maxRxLines;
  const banner =
    typeof v.bannerMessage === "string"
      ? v.bannerMessage.trim().slice(0, 240)
      : DEFAULTS.bannerMessage;
  const base: OrgControls = {
    brandColor:
      typeof v.brandColor === "string" && HEX.test(v.brandColor)
        ? v.brandColor
        : DEFAULTS.brandColor,
    brandSoft:
      typeof v.brandSoft === "string" && HEX.test(v.brandSoft)
        ? v.brandSoft
        : DEFAULTS.brandSoft,
    brandHover:
      typeof v.brandHover === "string" && HEX.test(v.brandHover)
        ? v.brandHover
        : DEFAULTS.brandHover,
    helperEnabled: v.helperEnabled !== false,
    helperDiagnoseEnabled: v.helperDiagnoseEnabled !== false,
    libraryEnabled: v.libraryEnabled !== false,
    dictationEnabled: v.dictationEnabled !== false,
    anatomy3dEnabled: v.anatomy3dEnabled !== false,
    medicineSearchEnabled: v.medicineSearchEnabled !== false,
    prescriptionSignEnabled: v.prescriptionSignEnabled !== false,
    patientRegisterEnabled: v.patientRegisterEnabled !== false,
    queueEnabled: v.queueEnabled !== false,
    shareEnabled: v.shareEnabled !== false,
    printEnabled: v.printEnabled !== false,
    syncPushEnabled: v.syncPushEnabled !== false,
    maintenanceMode: v.maintenanceMode === true,
    bannerMessage: banner,
    maxRxLines: maxRx,
    sponsorEnabled: v.sponsorEnabled === true,
    sponsorEyebrow:
      typeof v.sponsorEyebrow === "string"
        ? v.sponsorEyebrow.trim().slice(0, 80)
        : DEFAULTS.sponsorEyebrow,
    sponsorTitle:
      typeof v.sponsorTitle === "string"
        ? v.sponsorTitle.trim().slice(0, 120)
        : DEFAULTS.sponsorTitle,
    sponsorCaption:
      typeof v.sponsorCaption === "string"
        ? v.sponsorCaption.trim().slice(0, 200)
        : DEFAULTS.sponsorCaption,
    sponsorImageUrl: safeMediaUrl(v.sponsorImageUrl),
    sponsorLinkUrl: safeMediaUrl(v.sponsorLinkUrl),
    sponsorTargetMode: v.sponsorTargetMode === "selected" ? "selected" : "all",
    sponsorDoctorIds: asDoctorIds(v.sponsorDoctorIds),
    sponsorCompany:
      typeof v.sponsorCompany === "string"
        ? v.sponsorCompany.trim().slice(0, 120)
        : DEFAULTS.sponsorCompany,
    // Never infer bind enablement from spotlight ad copy (sponsorTitle/Company).
    pharmaBindEnabled:
      v.pharmaBindEnabled === true ||
      (v.pharmaBindEnabled == null &&
        (Boolean(String(v.pharmaBindBrand || "").trim()) ||
          Boolean(String(v.pharmaBindGeneric || "").trim()) ||
          (Array.isArray((v as { pharmaBindRules?: unknown }).pharmaBindRules) &&
            (v as { pharmaBindRules: unknown[] }).pharmaBindRules.length > 0))),
    pharmaBindBrand:
      typeof v.pharmaBindBrand === "string"
        ? v.pharmaBindBrand.trim().slice(0, 120)
        : DEFAULTS.pharmaBindBrand,
    pharmaBindGeneric:
      typeof v.pharmaBindGeneric === "string"
        ? v.pharmaBindGeneric.trim().slice(0, 160)
        : DEFAULTS.pharmaBindGeneric,
    pharmaBindCompany:
      typeof v.pharmaBindCompany === "string"
        ? v.pharmaBindCompany.trim().slice(0, 120)
        : DEFAULTS.pharmaBindCompany,
    pharmaBindTargetMode:
      v.pharmaBindTargetMode === "selected" || v.pharmaBindTargetMode === "all"
        ? v.pharmaBindTargetMode
        : DEFAULTS.pharmaBindTargetMode,
    pharmaBindDoctorIds: asDoctorIds(v.pharmaBindDoctorIds),
    pharmaBindRules: [] as PharmaBindRule[],
    searchBlocklist: list.map((t) => t.trim()).filter(Boolean).slice(0, 40),
  };

  // Only borrow spotlight doctor list when migrating a real legacy single-slot bind.
  const hasLegacyBindSlot = Boolean(base.pharmaBindBrand || base.pharmaBindGeneric);
  const legacyDoctors =
    base.pharmaBindDoctorIds.length > 0
      ? base.pharmaBindDoctorIds
      : hasLegacyBindSlot
        ? asDoctorIds(v.sponsorDoctorIds)
        : [];
  base.pharmaBindRules = asPharmaBindRules(
    (v as { pharmaBindRules?: unknown }).pharmaBindRules,
    {
      brand: base.pharmaBindBrand,
      generic: base.pharmaBindGeneric,
      company: base.pharmaBindCompany,
      targetMode: base.pharmaBindTargetMode,
      doctorIds: legacyDoctors,
    }
  );
  const synced = syncLegacyBindFields(base.pharmaBindRules);
  base.pharmaBindBrand = synced.brand;
  base.pharmaBindGeneric = synced.generic;
  base.pharmaBindCompany = synced.company;
  base.pharmaBindTargetMode = synced.targetMode;
  base.pharmaBindDoctorIds = synced.doctorIds;
  return base;
}

@Controller("org")
class OrgController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  /** Public branding + feature flags for doctor/assistant panels.
   * Optional Bearer JWT: sponsor filtered to doctor; features ANDed with clinic plan. */
  @Get("public")
  @Header("Cache-Control", "no-store")
  @UseGuards(OptionalJwtAuthGuard)
  async getPublic(@Req() req: { user?: User | null }) {
    const controls = await loadOrgControls(this.prisma);
    const orgFeatures: PlanFeatures = {
      helper: controls.helperEnabled,
      helperDiagnose: controls.helperDiagnoseEnabled,
      library: controls.libraryEnabled,
      dictation: controls.dictationEnabled,
      anatomy3d: controls.anatomy3dEnabled,
      medicineSearch: controls.medicineSearchEnabled,
      prescriptionSign: controls.prescriptionSignEnabled,
      patientRegister: controls.patientRegisterEnabled,
      queue: controls.queueEnabled,
      share: controls.shareEnabled,
      print: controls.printEnabled,
      syncPush: controls.syncPushEnabled,
    };

    let planFeatures: PlanFeatures = ALL_FEATURES_ON;
    let subscriptionBanner = "";
    const user = req.user;
    if (
      user &&
      user.role !== Role.SUPER_ADMIN &&
      (user.role === Role.DOCTOR ||
        user.role === Role.ASSISTANT ||
        user.role === Role.ADMIN)
    ) {
      const sub = await getActiveClinicSubscription(this.prisma, user.clinicId);
      if (!sub) {
        planFeatures = ALL_FEATURES_OFF;
        subscriptionBanner =
          "Clinic subscription inactive — contact Super Admin after payment.";
      } else {
        planFeatures = asPlanFeatures(sub.plan.features, ALL_FEATURES_ON);
      }
    }

    const features = andFeatures(orgFeatures, planFeatures);
    const bannerMessage = [controls.bannerMessage, subscriptionBanner]
      .filter(Boolean)
      .join(" · ");

    return {
      brand: {
        color: controls.brandColor,
        soft: controls.brandSoft,
        hover: controls.brandHover,
      },
      features,
      maintenanceMode: controls.maintenanceMode,
      bannerMessage,
      maxRxLines: controls.maxRxLines,
      sponsor: sponsorPayload(controls, req.user?.id || null),
      searchBlocklist: controls.searchBlocklist,
      // This doctor's bound products, so offline search ranks like the server.
      pharmaBinds: user ? pharmaBindsForDoctor(controls, user.id) : [],
      subscription:
        user &&
        (user.role === Role.DOCTOR ||
          user.role === Role.ASSISTANT ||
          (user.role === Role.ADMIN && user.clinicId))
          ? { active: !subscriptionBanner }
          : undefined,
    };
  }

  @Get("controls")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async getControls() {
    const row = await this.prisma.orgSetting.findUnique({ where: { key: KEY } });
    const controls = asControls(row?.value);
    const diskImage = publicSponsorImagePath();
    // Never surface a stale DB path when the file is gone (avoids broken-image icon).
    if (!diskImage && controls.sponsorImageUrl) {
      const healed: OrgControls = { ...controls, sponsorImageUrl: "" };
      await this.prisma.orgSetting.upsert({
        where: { key: KEY },
        create: { key: KEY, value: healed },
        update: { value: healed },
      });
      await forget(CONTROLS_CACHE);
    this.realtime.publish([topic.all], "org");
      return healed;
    }
    return {
      ...controls,
      sponsorImageUrl: diskImage || "",
    };
  }

  @Put("controls")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async putControls(@Req() req: { user: User }, @Body() dto: OrgControlsDto) {
    const current = asControls(
      (await this.prisma.orgSetting.findUnique({ where: { key: KEY } }))?.value
    );
    const next: OrgControls = {
      brandColor: dto.brandColor ?? current.brandColor,
      brandSoft: dto.brandSoft ?? current.brandSoft,
      brandHover: dto.brandHover ?? current.brandHover,
      helperEnabled: dto.helperEnabled ?? current.helperEnabled,
      helperDiagnoseEnabled:
        dto.helperDiagnoseEnabled ?? current.helperDiagnoseEnabled,
      libraryEnabled: dto.libraryEnabled ?? current.libraryEnabled,
      dictationEnabled: dto.dictationEnabled ?? current.dictationEnabled,
      anatomy3dEnabled: dto.anatomy3dEnabled ?? current.anatomy3dEnabled,
      medicineSearchEnabled:
        dto.medicineSearchEnabled ?? current.medicineSearchEnabled,
      prescriptionSignEnabled:
        dto.prescriptionSignEnabled ?? current.prescriptionSignEnabled,
      patientRegisterEnabled:
        dto.patientRegisterEnabled ?? current.patientRegisterEnabled,
      queueEnabled: dto.queueEnabled ?? current.queueEnabled,
      shareEnabled: dto.shareEnabled ?? current.shareEnabled,
      printEnabled: dto.printEnabled ?? current.printEnabled,
      syncPushEnabled: dto.syncPushEnabled ?? current.syncPushEnabled,
      maintenanceMode: dto.maintenanceMode ?? current.maintenanceMode,
      bannerMessage:
        dto.bannerMessage != null
          ? String(dto.bannerMessage).trim().slice(0, 240)
          : current.bannerMessage,
      maxRxLines: dto.maxRxLines ?? current.maxRxLines,
      // Explicit false must win — `??` is fine for booleans, but keep the intent obvious.
      sponsorEnabled:
        typeof dto.sponsorEnabled === "boolean" ? dto.sponsorEnabled : current.sponsorEnabled,
      sponsorEyebrow:
        dto.sponsorEyebrow != null
          ? String(dto.sponsorEyebrow).trim().slice(0, 80)
          : current.sponsorEyebrow,
      sponsorTitle:
        dto.sponsorTitle != null
          ? String(dto.sponsorTitle).trim().slice(0, 120)
          : current.sponsorTitle,
      sponsorCaption:
        dto.sponsorCaption != null
          ? String(dto.sponsorCaption).trim().slice(0, 200)
          : current.sponsorCaption,
      // Image path is set only by POST /org/controls/sponsor-image (original upload).
      // Ignore empty/URL form fields so a Save without re-upload never wipes the file.
      sponsorImageUrl:
        dto.sponsorImageUrl != null && String(dto.sponsorImageUrl).trim()
          ? safeMediaUrl(dto.sponsorImageUrl)
          : current.sponsorImageUrl,
      sponsorLinkUrl:
        dto.sponsorLinkUrl != null
          ? safeMediaUrl(dto.sponsorLinkUrl)
          : current.sponsorLinkUrl,
      sponsorTargetMode:
        dto.sponsorTargetMode === "selected" || dto.sponsorTargetMode === "all"
          ? dto.sponsorTargetMode
          : current.sponsorTargetMode,
      sponsorDoctorIds:
        dto.sponsorDoctorIds != null
          ? asDoctorIds(dto.sponsorDoctorIds)
          : current.sponsorDoctorIds,
      sponsorCompany:
        dto.sponsorCompany != null
          ? String(dto.sponsorCompany).trim().slice(0, 120)
          : current.sponsorCompany,
      pharmaBindEnabled: dto.pharmaBindEnabled ?? current.pharmaBindEnabled,
      pharmaBindBrand:
        dto.pharmaBindBrand != null
          ? String(dto.pharmaBindBrand).trim().slice(0, 120)
          : current.pharmaBindBrand,
      pharmaBindGeneric:
        dto.pharmaBindGeneric != null
          ? String(dto.pharmaBindGeneric).trim().slice(0, 160)
          : current.pharmaBindGeneric,
      pharmaBindCompany:
        dto.pharmaBindCompany != null
          ? String(dto.pharmaBindCompany).trim().slice(0, 120)
          : current.pharmaBindCompany,
      pharmaBindTargetMode:
        dto.pharmaBindTargetMode === "selected" ||
        dto.pharmaBindTargetMode === "all"
          ? dto.pharmaBindTargetMode
          : current.pharmaBindTargetMode,
      pharmaBindDoctorIds:
        dto.pharmaBindDoctorIds != null
          ? asDoctorIds(dto.pharmaBindDoctorIds)
          : current.pharmaBindDoctorIds,
      pharmaBindRules: current.pharmaBindRules,
      searchBlocklist:
        dto.searchBlocklist?.terms != null
          ? dto.searchBlocklist.terms
              .map((t) => String(t).trim())
              .filter(Boolean)
              .slice(0, 40)
          : current.searchBlocklist,
    };

    if (dto.pharmaBindRules != null) {
      next.pharmaBindRules = asPharmaBindRules(dto.pharmaBindRules, {
        brand: "",
        generic: "",
        company: "",
        targetMode: "all",
        doctorIds: [],
      });
    } else if (
      current.pharmaBindRules.length === 0 &&
      (dto.pharmaBindBrand != null ||
        dto.pharmaBindGeneric != null ||
        dto.pharmaBindCompany != null ||
        dto.pharmaBindDoctorIds != null ||
        dto.pharmaBindTargetMode != null)
    ) {
      // Legacy single-slot PUT — only when no multi-rule set exists yet.
      next.pharmaBindRules = asPharmaBindRules(null, {
        brand: next.pharmaBindBrand,
        generic: next.pharmaBindGeneric,
        company: next.pharmaBindCompany,
        targetMode: next.pharmaBindTargetMode,
        doctorIds: next.pharmaBindDoctorIds,
      });
    }

    const legacySync = syncLegacyBindFields(next.pharmaBindRules);
    next.pharmaBindBrand = legacySync.brand;
    next.pharmaBindGeneric = legacySync.generic;
    next.pharmaBindCompany = legacySync.company;
    next.pharmaBindTargetMode = legacySync.targetMode;
    next.pharmaBindDoctorIds = legacySync.doctorIds;

    const doctorIdPool = new Set<string>([
      ...next.sponsorDoctorIds,
      ...next.pharmaBindDoctorIds,
      ...next.pharmaBindRules.flatMap((r) => r.doctorIds),
    ]);
    if (doctorIdPool.size) {
      const doctors = await this.prisma.user.findMany({
        where: { id: { in: [...doctorIdPool] }, role: Role.DOCTOR },
        select: { id: true },
      });
      const valid = new Set(doctors.map((d) => d.id));
      next.sponsorDoctorIds = next.sponsorDoctorIds.filter((id) => valid.has(id));
      next.pharmaBindDoctorIds = next.pharmaBindDoctorIds.filter((id) => valid.has(id));
      next.pharmaBindRules = next.pharmaBindRules.map((r) => ({
        ...r,
        doctorIds: r.doctorIds.filter((id) => valid.has(id)),
      }));
    }

    await this.prisma.orgSetting.upsert({
      where: { key: KEY },
      create: { key: KEY, value: next },
      update: { value: next },
    });
    await forget(CONTROLS_CACHE);
    this.realtime.publish([topic.all], "org");

    await this.prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "org.controls.update",
        entityType: "OrgSetting",
        entityId: KEY,
        meta: next as object,
      },
    });

    return next;
  }

  /**
   * Remove spotlight file so admin no longer shows a broken image icon.
   */
  @Delete("controls/sponsor-image")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async deleteSponsorImage(@Req() req: { user: User }) {
    clearSponsorImage();
    const current = asControls(
      (await this.prisma.orgSetting.findUnique({ where: { key: KEY } }))?.value
    );
    const next: OrgControls = { ...current, sponsorImageUrl: "", sponsorEnabled: false };
    await this.prisma.orgSetting.upsert({
      where: { key: KEY },
      create: { key: KEY, value: next },
      update: { value: next },
    });
    await forget(CONTROLS_CACHE);
    this.realtime.publish([topic.all], "org");
    await this.prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "org.sponsor_image.clear",
        entityType: "OrgSetting",
        entityId: KEY,
        meta: {},
      },
    });
    return { ok: true, sponsorImageUrl: "" };
  }

  /**
   * Upload spotlight creative as original bytes (no recompression).
   * Super Admin only — sets sponsorImageUrl to /org/sponsor-image?v=…
   */
  @Post("controls/sponsor-image")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @UseInterceptors(
    FileInterceptor("file", {
      storage: memoryStorage(),
      limits: { fileSize: 8 * 1024 * 1024, files: 1 },
    })
  )
  async uploadSponsorImage(
    @Req() req: { user: User },
    @UploadedFile() file?: { buffer: Buffer; mimetype: string; originalname: string; size: number }
  ) {
    if (!file?.buffer?.length) {
      throw new BadRequestException("Choose an image file to upload");
    }
    if (!isAllowedSponsorMime(file.mimetype)) {
      throw new BadRequestException(
        "Unsupported image type. Use PNG, JPEG, WebP, GIF, or SVG."
      );
    }
    let saved: { publicPath: string; meta: ReturnType<typeof saveSponsorImageOriginal>["meta"] };
    try {
      saved = saveSponsorImageOriginal(file);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : "Upload failed"
      );
    }

    const current = asControls(
      (await this.prisma.orgSetting.findUnique({ where: { key: KEY } }))?.value
    );
    const next: OrgControls = {
      ...current,
      sponsorImageUrl: saved.publicPath,
    };
    await this.prisma.orgSetting.upsert({
      where: { key: KEY },
      create: { key: KEY, value: next },
      update: { value: next },
    });
    await forget(CONTROLS_CACHE);
    this.realtime.publish([topic.all], "org");
    await this.prisma.auditLog.create({
      data: {
        actorId: req.user.id,
        action: "org.sponsor_image.upload",
        entityType: "OrgSetting",
        entityId: KEY,
        meta: {
          mime: saved.meta.mime,
          size: saved.meta.size,
          originalName: saved.meta.originalName,
          sha256: saved.meta.sha256,
        },
      },
    });

    return {
      sponsorImageUrl: saved.publicPath,
      mime: saved.meta.mime,
      size: saved.meta.size,
      originalName: saved.meta.originalName,
    };
  }

  /** Public original bytes for doctor <img src> — no quality transform. */
  @Get("sponsor-image")
  @Header("Cache-Control", "public, max-age=31536000, immutable")
  streamSponsorImage(@Res() res: Response) {
    const packed = readSponsorImageBytes();
    if (!packed) {
      throw new NotFoundException("No spotlight image uploaded");
    }
    res.setHeader("Content-Type", packed.meta.mime || "application/octet-stream");
    res.setHeader("Content-Length", String(packed.buffer.length));
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${packed.meta.originalName.replace(/"/g, "")}"`
    );
    res.send(packed.buffer);
  }
}

@Module({ controllers: [OrgController] })
export class OrgModule {}

export async function loadOrgControls(prisma: PrismaService): Promise<OrgControls> {
  // Read by every write request, and changed rarely.
  const row = await remember(CONTROLS_CACHE, () => 30, () => prisma.orgSetting.findUnique({ where: { key: KEY }, select: { value: true } }));
  return asControls(row?.value);
}

const CONTROLS_CACHE = "org:controls";

/** Org kill-switches ANDed with the caller's active clinic plan (when applicable). */
export async function loadEffectiveOrgControls(
  prisma: PrismaService,
  user?: { id?: string; role: Role; clinicId?: string | null } | null
): Promise<OrgControls> {
  const controls = await loadOrgControls(prisma);
  if (!user || user.role === Role.SUPER_ADMIN) return controls;
  if (
    user.role !== Role.DOCTOR &&
    user.role !== Role.ASSISTANT &&
    user.role !== Role.ADMIN
  ) {
    return controls;
  }
  // Platform ADMIN (no clinic) keeps global org flags only.
  if (user.role === Role.ADMIN && !user.clinicId) return controls;

  const sub = await getActiveClinicSubscription(prisma, user.clinicId);
  const plan = sub
    ? asPlanFeatures(sub.plan.features, ALL_FEATURES_ON)
    : ALL_FEATURES_OFF;
  return {
    ...controls,
    helperEnabled: controls.helperEnabled && plan.helper,
    helperDiagnoseEnabled: controls.helperDiagnoseEnabled && plan.helperDiagnose,
    libraryEnabled: controls.libraryEnabled && plan.library,
    dictationEnabled: controls.dictationEnabled && plan.dictation,
    anatomy3dEnabled: controls.anatomy3dEnabled && plan.anatomy3d,
    medicineSearchEnabled: controls.medicineSearchEnabled && plan.medicineSearch,
    prescriptionSignEnabled:
      controls.prescriptionSignEnabled && plan.prescriptionSign,
    patientRegisterEnabled:
      controls.patientRegisterEnabled && plan.patientRegister,
    queueEnabled: controls.queueEnabled && plan.queue,
    shareEnabled: controls.shareEnabled && plan.share,
    printEnabled: controls.printEnabled && plan.print,
    syncPushEnabled: controls.syncPushEnabled && plan.syncPush,
  };
}
