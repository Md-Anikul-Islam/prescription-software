import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ConflictException,
  Get,
  Header,
  HttpCode,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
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
import { Prisma, Role, User } from "@prisma/client";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { OptionalJwtAuthGuard } from "../auth/optional-jwt.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import {
  ALL_FEATURES_OFF,
  ALL_FEATURES_ON,
  andFeatures,
  asPlanFeatures,
  FREE_PLAN_ID,
  type PlanFeatures,
} from "../billing/plan-features";
import { getActiveClinicSubscription } from "../billing/billing.module";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import { topic } from "../realtime/signals";
import { remember } from "../common/shared-cache";
import { asBlockRules, MAX_BLOCK_RULES, type BlockRule } from "./blocklist";
import {
  applyScopeLocks,
  asScopeLocks,
  flagFields,
  publicFeatures,
  readFeatureFlags,
  type FeatureScopeLocks,
} from "./feature-locks";
import { blockCatalog, blockedBrands } from "./blocklist-catalog";
import {
  clearSponsorImage,
  isAllowedSponsorMime,
  publicSponsorImagePath,
  readSponsorImageBytes,
  saveSponsorImageOriginal,
} from "./sponsor-image.store";
import {
  asSpotlight,
  asSpotlights,
  DEFAULT_EYEBROW,
  LEGACY_SPOTLIGHT_ID,
  legacySpotlight,
  MAX_SPOTLIGHTS,
  newSpotlightId,
  pickSpotlight,
  spotlightConflict,
  spotlightLink,
  type Spotlight,
} from "./spotlights";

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

class SpotlightDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  eyebrow?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  caption?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  linkUrl?: string;

  @IsOptional()
  @IsIn(["all", "selected"])
  targetMode?: "all" | "selected";

  @IsOptional()
  @IsArray()
  @IsUUID("all", { each: true })
  doctorIds?: string[];
}

/** The last doctor who signed in on this device. `phone` and `bmdc` are accepted from earlier builds and ignored. */
class LoginSponsorDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  doctorId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  bmdc?: string;
}

class OrgControlsDto {
  /** Master switch for all spotlights. The single `sponsor*` fields are kept for older admin panels. */
  @IsOptional()
  @IsBoolean()
  spotlightsEnabled?: boolean;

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
  appointmentsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  printProfilesEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  assistantsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  chambersEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  doctorItemsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  eyeGlassEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  dentalChartEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  dietChartEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  physiotherapyEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  whatsappEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  queueScreenEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  visitFeesEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  assistantPresenceEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  dayCloseEnabled?: boolean;

  @IsOptional()
  @IsObject()
  featureScopeLocks?: FeatureScopeLocks;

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

  /** Spotlights are always for selected doctors; "all" leaves the spotlight off. */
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

  /** Medicines doctors cannot find or prescribe. `terms` alone comes from older admin panels. */
  @IsOptional()
  @IsObject()
  searchBlocklist?: { terms?: string[]; rules?: BlockRule[] };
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
  appointmentsEnabled: boolean;
  printProfilesEnabled: boolean;
  assistantsEnabled: boolean;
  chambersEnabled: boolean;
  doctorItemsEnabled: boolean;
  eyeGlassEnabled: boolean;
  dentalChartEnabled: boolean;
  dietChartEnabled: boolean;
  physiotherapyEnabled: boolean;
  whatsappEnabled: boolean;
  queueScreenEnabled: boolean;
  visitFeesEnabled: boolean;
  assistantPresenceEnabled: boolean;
  dayCloseEnabled: boolean;
  featureScopeLocks: FeatureScopeLocks;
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
  /** Many spotlight ads; each assigned doctor sees one. The flat `sponsor*` fields mirror the first. */
  spotlightsEnabled: boolean;
  spotlights: Spotlight[];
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
  /** Values of searchBlockRules, for older clients. */
  searchBlocklist: string[];
  searchBlockRules: BlockRule[];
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
  appointmentsEnabled: true,
  printProfilesEnabled: true,
  assistantsEnabled: true,
  chambersEnabled: true,
  doctorItemsEnabled: true,
  eyeGlassEnabled: true,
  dentalChartEnabled: true,
  dietChartEnabled: true,
  physiotherapyEnabled: true,
  whatsappEnabled: true,
  queueScreenEnabled: true,
  visitFeesEnabled: true,
  assistantPresenceEnabled: true,
  dayCloseEnabled: true,
  featureScopeLocks: { clinics: {}, doctors: {} },
  maintenanceMode: false,
  bannerMessage: "",
  maxRxLines: 20,
  sponsorEnabled: false,
  sponsorEyebrow: "Partner product",
  sponsorTitle: "",
  sponsorCaption: "",
  sponsorImageUrl: "",
  sponsorLinkUrl: "",
  sponsorTargetMode: "selected",
  sponsorDoctorIds: [],
  spotlightsEnabled: true,
  spotlights: [],
  sponsorCompany: "",
  pharmaBindEnabled: false,
  pharmaBindBrand: "",
  pharmaBindGeneric: "",
  pharmaBindCompany: "",
  pharmaBindTargetMode: "all",
  pharmaBindDoctorIds: [],
  pharmaBindRules: [],
  searchBlocklist: [],
  searchBlockRules: [],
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
function spotlightImageUrl(controls: OrgControls, id: string): string {
  return publicSponsorImagePath(id) || (id === LEGACY_SPOTLIGHT_ID ? controls.sponsorImageUrl : "");
}

/** Keep the old single-spotlight fields in step with the first entry. */
function mirrorFirstSpotlight(c: OrgControls): OrgControls {
  const first = c.spotlights[0];
  c.sponsorEnabled = Boolean(c.spotlightsEnabled && first?.enabled);
  c.sponsorEyebrow = first ? first.eyebrow : DEFAULT_EYEBROW;
  c.sponsorTitle = first?.title || "";
  c.sponsorCaption = first?.caption || "";
  c.sponsorLinkUrl = first?.linkUrl || "";
  c.sponsorTargetMode = "selected";
  c.sponsorDoctorIds = first?.doctorIds || [];
  if (!c.spotlights.some((s) => s.id === LEGACY_SPOTLIGHT_ID)) c.sponsorImageUrl = "";
  return c;
}

/** What the admin panel reads: image addresses come from disk. */
function adminView(c: OrgControls) {
  return {
    ...c,
    sponsorImageUrl: c.spotlights[0] ? publicSponsorImagePath(c.spotlights[0].id) : "",
    spotlights: c.spotlights.map((s) => ({ ...s, imageUrl: publicSponsorImagePath(s.id) })),
  };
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

/** The one spotlight for this doctor — never includes search-bind fields or other doctors' ads. */
function sponsorPayload(controls: OrgControls, doctorId?: string | null) {
  const s = controls.spotlightsEnabled
    ? pickSpotlight(controls.spotlights, doctorId, (id) => Boolean(spotlightImageUrl(controls, id)))
    : null;
  if (!s) {
    return { enabled: false, eyebrow: DEFAULT_EYEBROW, title: "", caption: "", imageUrl: "", linkUrl: "", targetMode: "selected", doctorCount: 0 };
  }
  return {
    enabled: true,
    eyebrow: s.eyebrow || DEFAULT_EYEBROW,
    title: s.title,
    caption: s.caption,
    imageUrl: spotlightImageUrl(controls, s.id),
    linkUrl: s.linkUrl,
    targetMode: s.targetMode,
    doctorCount: s.doctorIds.length,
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

const blockValues = (rules: BlockRule[]) => [...new Set(rules.map((r) => r.value))];

/** The blocklist a save asks for. */
function nextBlockRules(current: BlockRule[], sent: OrgControlsDto["searchBlocklist"]): BlockRule[] {
  if (sent?.rules != null) {
    if (!Array.isArray(sent.rules)) throw new BadRequestException("searchBlocklist.rules must be a list");
    const rules = asBlockRules(sent.rules);
    if (rules.length !== sent.rules.length) throw new BadRequestException("Each blocked item needs a type and a name, once");
    if (rules.length > MAX_BLOCK_RULES) throw new BadRequestException(`The blocklist holds up to ${MAX_BLOCK_RULES} items`);
    return rules;
  }
  if (!Array.isArray(sent?.terms)) return current;
  // Older panels send names only: names already listed keep their type.
  return asBlockRules(
    asBlockRules(undefined, sent.terms.map(String)).flatMap((t) => {
      const known = current.filter((r) => r.value.toLowerCase() === t.value.toLowerCase());
      return known.length ? known : [t];
    })
  ).slice(0, MAX_BLOCK_RULES);
}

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
  const blockRules = asBlockRules(v.searchBlockRules, list).slice(0, MAX_BLOCK_RULES);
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
    ...readFeatureFlags(v),
    featureScopeLocks: asScopeLocks(v.featureScopeLocks),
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
    spotlightsEnabled: v.spotlightsEnabled !== false,
    spotlights: [],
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
    searchBlocklist: blockValues(blockRules),
    searchBlockRules: blockRules,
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
  base.spotlights = asSpotlights(v.spotlights, base, () => Boolean(spotlightImageUrl(base, LEGACY_SPOTLIGHT_ID)));
  mirrorFirstSpotlight(base);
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
    const user = req.user;
    const orgFeatures: PlanFeatures = publicFeatures(controls);

    let planFeatures: PlanFeatures = ALL_FEATURES_ON;
    let subscriptionBanner = "";
    let tourMode = false;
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
        tourMode = sub.plan.id === FREE_PLAN_ID || sub.plan.priceBdt === 0;
        if (tourMode) {
          subscriptionBanner =
            "Free plan is a tour. You can look around the clinic. Choose a paid plan to register patients, write prescriptions, and do clinical work.";
        }
      }
    }

    const features = publicFeatures(
      applyScopeLocks({ ...controls, ...flagFields(andFeatures(orgFeatures, planFeatures)) }, user),
    );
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
      tourMode,
      maintenanceMode: controls.maintenanceMode,
      bannerMessage,
      maxRxLines: controls.maxRxLines,
      sponsor: sponsorPayload(controls, req.user?.id || null),
      searchBlocklist: controls.searchBlocklist,
      searchBlockRules: controls.searchBlockRules,
      // Lets the doctor app check a medicine it knows only by name.
      blockedBrands: user ? await blockedBrands(this.prisma, controls.searchBlockRules).catch(() => []) : [],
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
      this.realtime.publish([topic.all], "org");
      return adminView(healed);
    }
    return adminView(controls);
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
      appointmentsEnabled: dto.appointmentsEnabled ?? current.appointmentsEnabled,
      printProfilesEnabled: dto.printProfilesEnabled ?? current.printProfilesEnabled,
      assistantsEnabled: dto.assistantsEnabled ?? current.assistantsEnabled,
      chambersEnabled: dto.chambersEnabled ?? current.chambersEnabled,
      doctorItemsEnabled: dto.doctorItemsEnabled ?? current.doctorItemsEnabled,
      eyeGlassEnabled: dto.eyeGlassEnabled ?? current.eyeGlassEnabled,
      dentalChartEnabled: dto.dentalChartEnabled ?? current.dentalChartEnabled,
      dietChartEnabled: dto.dietChartEnabled ?? current.dietChartEnabled,
      physiotherapyEnabled: dto.physiotherapyEnabled ?? current.physiotherapyEnabled,
      whatsappEnabled: dto.whatsappEnabled ?? current.whatsappEnabled,
      queueScreenEnabled: dto.queueScreenEnabled ?? current.queueScreenEnabled,
      visitFeesEnabled: dto.visitFeesEnabled ?? current.visitFeesEnabled,
      assistantPresenceEnabled: dto.assistantPresenceEnabled ?? current.assistantPresenceEnabled,
      dayCloseEnabled: dto.dayCloseEnabled ?? current.dayCloseEnabled,
      featureScopeLocks: dto.featureScopeLocks != null ? asScopeLocks(dto.featureScopeLocks) : current.featureScopeLocks,
      maintenanceMode: dto.maintenanceMode ?? current.maintenanceMode,
      bannerMessage:
        dto.bannerMessage != null
          ? String(dto.bannerMessage).trim().slice(0, 240)
          : current.bannerMessage,
      maxRxLines: dto.maxRxLines ?? current.maxRxLines,
      spotlightsEnabled: dto.spotlightsEnabled ?? current.spotlightsEnabled,
      spotlights: current.spotlights,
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
      searchBlocklist: current.searchBlocklist,
      searchBlockRules: nextBlockRules(current.searchBlockRules, dto.searchBlocklist),
    };
    next.searchBlocklist = blockValues(next.searchBlockRules);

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

    const legacyEdit = [
      dto.sponsorEnabled,
      dto.sponsorEyebrow,
      dto.sponsorTitle,
      dto.sponsorCaption,
      dto.sponsorImageUrl,
      dto.sponsorLinkUrl,
      dto.sponsorTargetMode,
      dto.sponsorDoctorIds,
    ].some((x) => x != null);
    await mutateControls(this.prisma, async (latest, tx) => {
      // Spotlights have their own endpoints: keep whatever was saved meanwhile.
      next.spotlights = latest.spotlights;
      next.spotlightsEnabled = dto.spotlightsEnabled ?? latest.spotlightsEnabled;
      next.sponsorImageUrl = latest.sponsorImageUrl;
      if (next.maxRxLines < latest.maxRxLines) {
        const value: RxLimitChange = { before: latest.maxRxLines, at: new Date().toISOString() };
        await tx.orgSetting.upsert({ where: { key: RX_LIMIT_KEY }, create: { key: RX_LIMIT_KEY, value }, update: { value } });
      }
      if (legacyEdit) {
        const first = latest.spotlights[0];
        const edited = { ...legacySpotlight(next), id: first?.id || LEGACY_SPOTLIGHT_ID };
        if (dto.sponsorEnabled == null && first) edited.enabled = first.enabled && edited.doctorIds.length > 0;
        if (edited.enabled) {
          next.spotlightsEnabled = dto.spotlightsEnabled ?? true;
          await assertNoConflict(tx, latest.spotlights, edited);
        }
        next.spotlights = [edited, ...latest.spotlights.slice(1)];
      }
      return mirrorFirstSpotlight(next);
    });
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

    return adminView(next);
  }


  /** Older admin panels: the first spotlight's image. */
  @Delete("controls/sponsor-image")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async deleteSponsorImage(@Req() req: { user: User }) {
    const id = await this.firstSpotlightId();
    if (id) await this.removeImage(req.user, id);
    return { ok: true, sponsorImageUrl: "" };
  }

  /** Older admin panels: upload creates the first spotlight when there is none. */
  @Post("controls/sponsor-image")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @UseInterceptors(imageUpload())
  async uploadSponsorImage(@Req() req: { user: User }, @UploadedFile() file?: Upload) {
    const image = checkUpload(file);
    let id = await this.firstSpotlightId();
    if (!id) {
      const created = asSpotlight({ id: LEGACY_SPOTLIGHT_ID, eyebrow: DEFAULT_EYEBROW });
      id = (await mutateControls(this.prisma, async (c) => {
        if (!c.spotlights.length) c.spotlights = [created];
        return mirrorFirstSpotlight(c);
      })).spotlights[0].id;
    }
    const saved = await this.storeImage(req.user, id, image);
    return {
      sponsorImageUrl: saved.imageUrl,
      mime: saved.mime,
      size: saved.size,
      originalName: saved.originalName,
    };
  }

  /* ---------- Spotlights: many ads, one per doctor ---------- */

  @Post("spotlights")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async createSpotlight(@Req() req: { user: User }, @Body() dto: SpotlightDto) {
    const draft = mergeSpotlight(asSpotlight({ id: newSpotlightId() }), dto);
    const saved = await mutateControls(this.prisma, async (c, tx) => {
      if (c.spotlights.length >= MAX_SPOTLIGHTS) {
        throw new BadRequestException(`At most ${MAX_SPOTLIGHTS} spotlights are allowed`);
      }
      const next = await checkedSpotlight(tx, c.spotlights, draft);
      c.spotlights = [...c.spotlights, next];
      await auditSpotlight(tx, req.user, "org.spotlight.create", next);
      return mirrorFirstSpotlight(c);
    });
    this.realtime.publish([topic.all], "org");
    return spotlightView(saved, draft.id);
  }

  @Put("spotlights/:id")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async updateSpotlight(@Req() req: { user: User }, @Param("id") id: string, @Body() dto: SpotlightDto) {
    const saved = await mutateControls(this.prisma, async (c, tx) => {
      const next = await checkedSpotlight(tx, c.spotlights, mergeSpotlight(findSpotlight(c, id), dto));
      c.spotlights = c.spotlights.map((s) => (s.id === id ? next : s));
      await auditSpotlight(tx, req.user, "org.spotlight.update", next);
      return mirrorFirstSpotlight(c);
    });
    this.realtime.publish([topic.all], "org");
    return spotlightView(saved, id);
  }

  @Delete("spotlights/:id")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async deleteSpotlight(@Req() req: { user: User }, @Param("id") id: string) {
    await mutateControls(this.prisma, async (c, tx) => {
      const old = findSpotlight(c, id);
      c.spotlights = c.spotlights.filter((s) => s.id !== id);
      await auditSpotlight(tx, req.user, "org.spotlight.delete", old);
      return mirrorFirstSpotlight(c);
    });
    clearSponsorImage(id);
    this.realtime.publish([topic.all], "org");
    return { ok: true };
  }

  /** Original bytes, one image per spotlight. */
  @Post("spotlights/:id/image")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @UseInterceptors(imageUpload())
  async uploadSpotlightImage(@Req() req: { user: User }, @Param("id") id: string, @UploadedFile() file?: Upload) {
    const saved = await this.storeImage(req.user, id, checkUpload(file));
    return { imageUrl: saved.imageUrl };
  }

  @Delete("spotlights/:id/image")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async deleteSpotlightImage(@Req() req: { user: User }, @Param("id") id: string) {
    await this.removeImage(req.user, id);
    return { ok: true, imageUrl: "" };
  }

  private async firstSpotlightId() {
    const row = await this.prisma.orgSetting.findUnique({ where: { key: KEY } });
    return asControls(row?.value).spotlights[0]?.id || "";
  }

  private async storeImage(user: User, id: string, file: Upload) {
    // The file is written inside the lock, so a concurrent delete cannot leave it orphaned.
    let stored: ReturnType<typeof saveSponsorImageOriginal> | null = null;
    await mutateControls(this.prisma, async (c, tx) => {
      findSpotlight(c, id);
      try {
        stored = saveSponsorImageOriginal(file, id);
      } catch (err) {
        throw new BadRequestException(err instanceof Error ? err.message : "Upload failed");
      }
      if (id === LEGACY_SPOTLIGHT_ID) c.sponsorImageUrl = stored.publicPath;
      const { mime, size, originalName, sha256 } = stored.meta;
      await auditSpotlight(tx, user, "org.sponsor_image.upload", { id, mime, size, originalName, sha256 });
      return c;
    });
    this.realtime.publish([topic.all], "org");
    const { publicPath, meta } = stored!;
    return { imageUrl: publicPath, ...meta };
  }

  private async removeImage(user: User, id: string) {
    await mutateControls(this.prisma, async (c, tx) => {
      findSpotlight(c, id);
      clearSponsorImage(id);
      if (id === LEGACY_SPOTLIGHT_ID) c.sponsorImageUrl = "";
      c.spotlights = c.spotlights.map((s) => (s.id === id ? { ...s, enabled: false } : s));
      await auditSpotlight(tx, user, "org.sponsor_image.clear", { id });
      return mirrorFirstSpotlight(c);
    });
    this.realtime.publish([topic.all], "org");
  }

  /** Spotlight for the sign-in screen of a device a doctor has signed in on before. */
  @Post("sponsor/login")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async loginSponsor(@Body() dto: LoginSponsorDto) {
    const controls = await loadOrgControls(this.prisma);
    const id = dto.doctorId || "";
    const assigned = controls.spotlightsEnabled && controls.spotlights.some((s) => s.enabled && s.doctorIds.includes(id));
    const doctor = assigned
      ? await this.prisma.user.findFirst({ where: { id, role: Role.DOCTOR, isActive: true }, select: { id: true } })
      : null;
    return { sponsor: sponsorPayload(controls, doctor?.id) };
  }

  /** Clinics and doctors that a Super control can lock one by one. */
  @Get("controls/scope-options")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async scopeOptions() {
    const [clinics, doctors] = await Promise.all([
      this.prisma.clinic.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" }, take: 500 }),
      this.prisma.user.findMany({
        where: { role: Role.DOCTOR },
        select: { id: true, fullName: true, clinicId: true },
        orderBy: { fullName: "asc" },
        take: 500,
      }),
    ]);
    return { clinics, doctors };
  }

  /** Generics, brands and companies to pick for the blocklist. */
  @Get("controls/blocklist-choices")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async blocklistChoices(@Query("q") q?: string) {
    return (await blockCatalog(this.prisma)).choices(typeof q === "string" ? q.slice(0, 80) : "");
  }

  /** Public original bytes for doctor <img src> — no quality transform. */
  @Get("sponsor-image")
  @Header("Cache-Control", "public, max-age=31536000, immutable")
  streamSponsorImage(@Res() res: Response) {
    sendImage(res, LEGACY_SPOTLIGHT_ID);
  }

  @Get("sponsor-image/:id")
  @Header("Cache-Control", "public, max-age=31536000, immutable")
  streamSpotlightImage(@Param("id") id: string, @Res() res: Response) {
    sendImage(res, id);
  }
}

@Module({ controllers: [OrgController] })
export class OrgModule {}

type Upload = { buffer: Buffer; mimetype: string; originalname: string; size: number };

function imageUpload() {
  return FileInterceptor("file", {
    storage: memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  });
}

function checkUpload(file?: Upload): Upload {
  if (!file?.buffer?.length) throw new BadRequestException("Choose an image file to upload");
  if (!isAllowedSponsorMime(file.mimetype)) {
    throw new BadRequestException("Unsupported image type. Use PNG, JPEG, WebP, GIF, or SVG.");
  }
  return file;
}

function sendImage(res: Response, id: string) {
  const packed = readSponsorImageBytes(id);
  if (!packed) {
    throw new NotFoundException("No spotlight image uploaded");
  }
  res.setHeader("Content-Type", packed.meta.mime || "application/octet-stream");
  res.setHeader("Content-Length", String(packed.buffer.length));
  res.setHeader(
    "Content-Disposition",
    // Header values cannot carry every character of a file name.
    `inline; filename="${packed.meta.originalName.replace(/[^\x20-\x7e]|"/g, "_")}"`
  );
  res.send(packed.buffer);
}

/** One writer at a time, so two saves never break the one-spotlight-per-doctor rule. */
function mutateControls(
  prisma: PrismaService,
  change: (c: OrgControls, tx: Prisma.TransactionClient) => Promise<OrgControls>
): Promise<OrgControls> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${KEY}, 0))`;
      const row = await tx.orgSetting.findUnique({ where: { key: KEY } });
      const value = await change(asControls(row?.value), tx);
      await tx.orgSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
      return value;
    },
    { timeout: 15_000 }
  );
}

function findSpotlight(c: OrgControls, id: string): Spotlight {
  const found = c.spotlights.find((s) => s.id === id);
  if (!found) throw new NotFoundException("This spotlight no longer exists");
  return found;
}

function spotlightView(c: OrgControls, id: string) {
  return { ...findSpotlight(c, id), imageUrl: publicSponsorImagePath(id) };
}

function mergeSpotlight(current: Spotlight, dto: SpotlightDto): Spotlight {
  if (dto.linkUrl?.trim() && !spotlightLink(dto.linkUrl)) {
    throw new BadRequestException("Enter a full link that starts with https://");
  }
  if (dto.targetMode === "all") throw new BadRequestException("Select the doctors who should see this spotlight.");
  const given = Object.fromEntries(Object.entries(dto).filter(([, x]) => x != null)) as Partial<Spotlight>;
  return asSpotlight({ ...current, ...given, id: current.id });
}

async function checkedSpotlight(tx: Prisma.TransactionClient, list: Spotlight[], draft: Spotlight): Promise<Spotlight> {
  let next = draft;
  if (draft.doctorIds.length) {
    const doctors = await tx.user.findMany({
      where: { id: { in: draft.doctorIds }, role: Role.DOCTOR },
      select: { id: true },
    });
    const valid = new Set(doctors.map((d) => d.id));
    next = { ...draft, doctorIds: draft.doctorIds.filter((id) => valid.has(id)) };
  }
  if (next.enabled) {
    if (!publicSponsorImagePath(next.id)) throw new BadRequestException("Upload a spotlight image before enabling.");
    if (!next.doctorIds.length) {
      throw new BadRequestException("Select at least one doctor.");
    }
  }
  await assertNoConflict(tx, list, next);
  return next;
}

async function assertNoConflict(tx: Prisma.TransactionClient, list: Spotlight[], next: Spotlight) {
  const hit = spotlightConflict(list, next);
  if (!hit) return;
  const name = hit.other.title || "another spotlight";
  const doctor = await tx.user.findUnique({ where: { id: hit.doctorId }, select: { fullName: true } });
  throw new ConflictException(
    `${doctor?.fullName || "This doctor"} already has the spotlight "${name}". Each doctor can have one active spotlight.`
  );
}

async function auditSpotlight(tx: Prisma.TransactionClient, user: User, action: string, meta: object) {
  await tx.auditLog.create({
    data: { actorId: user.id, action, entityType: "OrgSetting", entityId: KEY, meta },
  });
}

/**
 * Most medicine lines a prescription signed offline may bring. Lowering the limit
 * afterwards does not strand a prescription that fitted when it was signed.
 */
export async function offlineRxLimit(prisma: PrismaService, signedAt: Date): Promise<number> {
  const { maxRxLines } = await loadOrgControls(prisma);
  if (Number.isNaN(signedAt.getTime())) return maxRxLines;
  const change = (await prisma.orgSetting.findUnique({ where: { key: RX_LIMIT_KEY } }))?.value as RxLimitChange | undefined;
  if (!change || !(signedAt.getTime() < Date.parse(change.at))) return maxRxLines;
  return Math.max(maxRxLines, Number(change.before) || 0);
}

type RxLimitChange = { before: number; at: string };
const RX_LIMIT_KEY = "org.rxLimitChange.v1";

export async function loadOrgControls(prisma: PrismaService): Promise<OrgControls> {
  // Read by every write request, and changed rarely.
  const row = await remember(CONTROLS_CACHE, () => 300, () => prisma.orgSetting.findUnique({ where: { key: KEY }, select: { value: true } }), { db: prisma, domains: ["org"] });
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
  const planned = {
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
    appointmentsEnabled: controls.appointmentsEnabled && plan.appointments,
    printProfilesEnabled: controls.printProfilesEnabled && plan.printProfiles,
    assistantsEnabled: controls.assistantsEnabled && plan.assistants,
    chambersEnabled: controls.chambersEnabled && plan.chambers,
    doctorItemsEnabled: controls.doctorItemsEnabled && plan.doctorItems,
    eyeGlassEnabled: controls.eyeGlassEnabled && plan.eyeGlass,
    dentalChartEnabled: controls.dentalChartEnabled && plan.dentalChart,
    dietChartEnabled: controls.dietChartEnabled && plan.dietChart,
    physiotherapyEnabled: controls.physiotherapyEnabled && plan.physiotherapy,
    whatsappEnabled: controls.whatsappEnabled && plan.whatsapp,
    queueScreenEnabled: controls.queueScreenEnabled && plan.queueScreen,
    visitFeesEnabled: controls.visitFeesEnabled && plan.visitFees,
    assistantPresenceEnabled: controls.assistantPresenceEnabled && plan.assistantPresence,
    dayCloseEnabled: controls.dayCloseEnabled && plan.dayClose,
  };
  return applyScopeLocks(planned, user);
}
