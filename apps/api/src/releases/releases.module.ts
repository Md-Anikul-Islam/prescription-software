import {
  BadRequestException,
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
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileFieldsInterceptor } from "@nestjs/platform-express";
import { IsBoolean, IsOptional, IsString } from "class-validator";
import { Role } from "@prisma/client";
import { diskStorage } from "multer";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { PrismaService } from "../prisma/prisma.service";
import {
  ensureDesktopUpdateRoot,
  feedPublicPrefix,
  normalizeLatestYml,
  readFeedStatus,
  safeUpdateFileName,
  sha256File,
} from "./desktop-update.store";

class ReleaseDto {
  @IsString() version!: string;
  @IsOptional() @IsString() platform?: string;
  @IsString() fileName!: string;
  @IsString() downloadUrl!: string;
  @IsOptional() @IsString() sha256?: string;
  @IsOptional() @IsString() releaseNotes?: string;
  @IsOptional() @IsBoolean() isLatest?: boolean;
}

class PatchReleaseDto {
  @IsOptional() @IsString() version?: string;
  @IsOptional() @IsString() fileName?: string;
  @IsOptional() @IsString() downloadUrl?: string;
  @IsOptional() @IsString() sha256?: string;
  @IsOptional() @IsString() releaseNotes?: string;
  @IsOptional() @IsBoolean() isLatest?: boolean;
}

class PublishFeedMetaDto {
  @IsOptional() @IsString() version?: string;
  @IsOptional() @IsString() releaseNotes?: string;
  @IsOptional() @IsString() isLatest?: string;
}

class RegisterFeedDto {
  @IsString() fileName!: string;
  @IsOptional() @IsString() version?: string;
  @IsOptional() @IsString() releaseNotes?: string;
  @IsOptional() @IsBoolean() isLatest?: boolean;
  @IsOptional() @IsString() sha256?: string;
}

type UploadFile = {
  fieldname: string;
  originalname: string;
  filename: string;
  path: string;
  size: number;
};

function publicApiBase(req: {
  protocol?: string;
  get?: (name: string) => string | undefined;
  headers?: Record<string, string | string[] | undefined>;
}): string {
  const fromEnv = String(
    process.env.PUBLIC_API_URL || process.env.CLINICAL_OS_PUBLIC_API_URL || ""
  )
    .trim()
    .replace(/\/$/, "");
  if (fromEnv) return fromEnv;

  const headers = req.headers || {};
  const xfProto = headers["x-forwarded-proto"];
  const xfHost = headers["x-forwarded-host"];
  const proto = String(
    (Array.isArray(xfProto) ? xfProto[0] : xfProto) || req.protocol || "http"
  ).split(",")[0].trim();
  const host = String(
    (Array.isArray(xfHost) ? xfHost[0] : xfHost) ||
      req.get?.("host") ||
      `127.0.0.1:${process.env.API_PORT || 3001}`
  )
    .split(",")[0]
    .trim();
  return `${proto}://${host}`;
}

function parseIsLatest(raw: unknown, fallback = true): boolean {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const s = String(raw).trim().toLowerCase();
  if (["0", "false", "no", "off"].includes(s)) return false;
  if (["1", "true", "yes", "on"].includes(s)) return true;
  return fallback;
}

function versionFromYmlOrName(
  ymlVersion: string | null,
  installerName: string,
  explicit?: string
): string {
  const fromDto = String(explicit || "").trim();
  if (fromDto) return fromDto;
  if (ymlVersion) return ymlVersion;
  const m = installerName.match(/(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.]+)?)/);
  if (m) return m[1];
  throw new BadRequestException(
    "Could not detect version — pass version= or include it in the installer name / latest.yml"
  );
}

@Controller("releases")
class ReleasesController {
  constructor(private readonly prisma: PrismaService) {}

  /** Public: store CTA + feed health for ops. */
  @Get("latest")
  async latest(
    @Req() req: { protocol?: string; get?: (n: string) => string | undefined; headers?: Record<string, string | string[] | undefined> },
    @Query("platform") platform = "win"
  ) {
    const row = await this.prisma.desktopRelease.findFirst({
      where: { platform: platform || "win", isLatest: true },
      orderBy: { publishedAt: "desc" },
    });
    const feed = readFeedStatus();
    // The registered installer is gone from the feed: offer the one latest.yml points to.
    if (
      row &&
      row.downloadUrl.includes(`${feedPublicPrefix()}/`) &&
      !feed.files.includes(row.fileName)
    ) {
      const exes = feed.files.filter((f) => /\.exe$/i.test(f));
      const onDisk =
        (feed.latestYmlVersion && exes.find((f) => f.includes(feed.latestYmlVersion!))) || exes[0];
      if (onDisk) {
        const version =
          feed.latestYmlVersion || onDisk.match(/\d+\.\d+\.\d+/)?.[0] || row.version;
        return {
          available: true,
          id: row.id,
          version,
          platform: row.platform,
          fileName: onDisk,
          downloadUrl: `${publicApiBase(req)}${feedPublicPrefix()}/${onDisk}`,
          sha256: null,
          releaseNotes: null,
          publishedAt: row.publishedAt,
          feedUrl: `${feedPublicPrefix()}`,
          feedReady: feed.hasLatestYml,
          feedVersion: feed.latestYmlVersion,
        };
      }
    }
    if (!row) {
      return {
        available: false,
        platform: platform || "win",
        message:
          "No published Windows installer yet — Super Admin can upload via Releases or run scripts/publish-desktop-update.ps1.",
        feedUrl: `${feedPublicPrefix()}`,
        feedReady: feed.hasLatestYml,
        feedVersion: feed.latestYmlVersion,
      };
    }
    return {
      available: true,
      id: row.id,
      version: row.version,
      platform: row.platform,
      fileName: row.fileName,
      downloadUrl: row.downloadUrl,
      sha256: row.sha256,
      releaseNotes: row.releaseNotes,
      publishedAt: row.publishedAt,
      feedUrl: `${feedPublicPrefix()}`,
      feedReady: feed.hasLatestYml,
      feedVersion: feed.latestYmlVersion,
    };
  }

  /** Public: whether electron-updater artifacts are on disk. */
  @Get("feed-status")
  feedStatus(@Req() req: { protocol?: string; get?: (n: string) => string | undefined; headers?: Record<string, string | string[] | undefined> }) {
    const feed = readFeedStatus();
    const base = publicApiBase(req);
    // Do not expose absolute disk `root` to clients.
    return {
      publicPrefix: feed.publicPrefix,
      hasLatestYml: feed.hasLatestYml,
      files: feed.files,
      latestYmlVersion: feed.latestYmlVersion,
      feedUrl: `${base}${feed.publicPrefix}`,
      latestYmlUrl: feed.hasLatestYml
        ? `${base}${feed.publicPrefix}/latest.yml`
        : null,
    };
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  list() {
    return this.prisma.desktopRelease.findMany({
      orderBy: [{ publishedAt: "desc" }],
      take: 50,
    });
  }

  /**
   * Upload NSIS + latest.yml (+ optional blockmap) onto the API-hosted feed.
   * Packaged desktops pull from GET /updates/desktop (electron-updater generic).
   */
  @Post("publish-feed")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: "installer", maxCount: 1 },
        { name: "latestYml", maxCount: 1 },
        { name: "blockmap", maxCount: 1 },
      ],
      {
        storage: diskStorage({
          destination: (_req, _file, cb) => {
            try {
              cb(null, ensureDesktopUpdateRoot());
            } catch (err) {
              cb(err as Error, "");
            }
          },
          filename: (_req, file, cb) => {
            try {
              if (file.fieldname === "latestYml") {
                cb(null, "latest.yml");
                return;
              }
              cb(null, safeUpdateFileName(file.originalname));
            } catch (err) {
              cb(err as Error, "");
            }
          },
        }),
        limits: { fileSize: 600 * 1024 * 1024, files: 3 },
      }
    )
  )
  async publishFeed(
    @Req()
    req: {
      protocol?: string;
      get?: (n: string) => string | undefined;
      headers?: Record<string, string | string[] | undefined>;
      body?: PublishFeedMetaDto;
    },
    @UploadedFiles()
    files?: {
      installer?: UploadFile[];
      latestYml?: UploadFile[];
      blockmap?: UploadFile[];
    },
    @Body() body?: PublishFeedMetaDto
  ) {
    const installer = files?.installer?.[0];
    const latestYml = files?.latestYml?.[0];
    if (!installer?.path) {
      throw new BadRequestException(
        "Upload the Windows installer as field \"installer\" (.exe)"
      );
    }
    if (!latestYml?.path) {
      throw new BadRequestException(
        "Upload electron-builder latest.yml as field \"latestYml\""
      );
    }
    if (!/\.exe$/i.test(installer.filename)) {
      throw new BadRequestException("Installer must be a .exe (NSIS) file");
    }

    normalizeLatestYml(latestYml.path);
    const feed = readFeedStatus();
    const version = versionFromYmlOrName(
      feed.latestYmlVersion,
      installer.filename,
      body?.version
    );
    const sha256 = await sha256File(installer.path);
    const base = publicApiBase(req);
    const downloadUrl = `${base}${feedPublicPrefix()}/${installer.filename}`;
    const isLatest = parseIsLatest(body?.isLatest, true);
    const platform = "win";

    const row = await this.upsertRelease({
      version,
      platform,
      fileName: installer.filename,
      downloadUrl,
      sha256,
      releaseNotes: body?.releaseNotes?.trim() || null,
      isLatest,
    });

    return {
      release: row,
      feedUrl: `${base}${feedPublicPrefix()}`,
      latestYmlUrl: `${base}${feedPublicPrefix()}/latest.yml`,
      downloadUrl,
      files: readFeedStatus().files,
      blockmap: files?.blockmap?.[0]?.filename || null,
    };
  }

  /**
   * Register a release when artifacts were copied onto disk by
   * scripts/publish-desktop-update.ps1 (no multipart).
   */
  @Post("register-feed")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async registerFeed(
    @Req()
    req: {
      protocol?: string;
      get?: (n: string) => string | undefined;
      headers?: Record<string, string | string[] | undefined>;
    },
    @Body() dto: RegisterFeedDto
  ) {
    const fileName = safeUpdateFileName(dto.fileName);
    const root = ensureDesktopUpdateRoot();
    const abs = join(root, fileName);
    if (!existsSync(abs)) {
      throw new BadRequestException(
        `${fileName} not found under ${feedPublicPrefix()} — copy release artifacts first`
      );
    }
    const ymlPath = join(root, "latest.yml");
    if (existsSync(ymlPath)) normalizeLatestYml(ymlPath);
    const feed = readFeedStatus();
    if (!feed.hasLatestYml) {
      throw new BadRequestException(
        "latest.yml missing — copy it next to the installer before registering"
      );
    }
    const version = versionFromYmlOrName(
      feed.latestYmlVersion,
      fileName,
      dto.version
    );
    const sha256 = dto.sha256?.trim() || (await sha256File(abs));
    const base = publicApiBase(req);
    const downloadUrl = `${base}${feedPublicPrefix()}/${fileName}`;
    const platform = "win";
    const isLatest = dto.isLatest !== false;

    const row = await this.upsertRelease({
      version,
      platform,
      fileName,
      downloadUrl,
      sha256,
      releaseNotes: dto.releaseNotes?.trim() || null,
      isLatest,
    });

    return {
      release: row,
      feedUrl: `${base}${feedPublicPrefix()}`,
      latestYmlUrl: `${base}${feedPublicPrefix()}/latest.yml`,
      downloadUrl,
      files: feed.files,
    };
  }

  private async upsertRelease(data: {
    version: string;
    platform: string;
    fileName: string;
    downloadUrl: string;
    sha256: string | null;
    releaseNotes: string | null;
    isLatest: boolean;
  }) {
    if (data.isLatest) {
      await this.prisma.desktopRelease.updateMany({
        where: { platform: data.platform, isLatest: true },
        data: { isLatest: false },
      });
    }
    const existing = await this.prisma.desktopRelease.findFirst({
      where: { version: data.version, platform: data.platform },
      orderBy: { publishedAt: "desc" },
    });
    if (existing) {
      return this.prisma.desktopRelease.update({
        where: { id: existing.id },
        data: {
          fileName: data.fileName,
          downloadUrl: data.downloadUrl,
          sha256: data.sha256,
          releaseNotes: data.releaseNotes,
          isLatest: data.isLatest,
          publishedAt: new Date(),
        },
      });
    }
    return this.prisma.desktopRelease.create({ data });
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async create(@Body() dto: ReleaseDto) {
    const platform = dto.platform || "win";
    if (dto.isLatest !== false) {
      await this.prisma.desktopRelease.updateMany({
        where: { platform, isLatest: true },
        data: { isLatest: false },
      });
    }
    return this.prisma.desktopRelease.create({
      data: {
        version: dto.version.trim(),
        platform,
        fileName: dto.fileName.trim(),
        downloadUrl: dto.downloadUrl.trim(),
        sha256: dto.sha256?.trim() || null,
        releaseNotes: dto.releaseNotes?.trim() || null,
        isLatest: dto.isLatest !== false,
      },
    });
  }

  @Patch(":id")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  async update(@Param("id") id: string, @Body() dto: PatchReleaseDto) {
    const existing = await this.prisma.desktopRelease.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException("Release not found");
    if (dto.isLatest === true) {
      await this.prisma.desktopRelease.updateMany({
        where: { platform: existing.platform, isLatest: true },
        data: { isLatest: false },
      });
    }
    return this.prisma.desktopRelease.update({
      where: { id },
      data: {
        ...(dto.version !== undefined ? { version: dto.version.trim() } : {}),
        ...(dto.fileName !== undefined ? { fileName: dto.fileName.trim() } : {}),
        ...(dto.downloadUrl !== undefined
          ? { downloadUrl: dto.downloadUrl.trim() }
          : {}),
        ...(dto.sha256 !== undefined
          ? { sha256: dto.sha256?.trim() || null }
          : {}),
        ...(dto.releaseNotes !== undefined
          ? { releaseNotes: dto.releaseNotes?.trim() || null }
          : {}),
        ...(dto.isLatest !== undefined ? { isLatest: dto.isLatest } : {}),
      },
    });
  }
}

@Module({ controllers: [ReleasesController] })
export class ReleasesModule {}
