import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Role, User } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { loadDgdaRows, type DgdaMedicineRow } from "./dgda-loader";
import {
  DGDA_OFFICIAL_EXPORT_URL,
  fetchOfficialDgdaExport,
  probeOfficialRegister,
} from "./dgda-remote";

const BATCH = 200;

export type DgdaSyncSource = "official" | "pack";

type LastRun = {
  at: string;
  source: DgdaSyncSource;
  created: number;
  updated: number;
  processed: number;
  totalInSource: number;
  url?: string;
  file?: string;
  recordsTotalHint?: number | null;
  trigger: "manual" | "schedule";
  error?: string;
};

@Injectable()
export class DgdaSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(DgdaSyncService.name);
  private lastRun: LastRun | null = null;
  private running = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  onModuleInit() {
    const enabled =
      String(process.env.DGDA_AUTO_SYNC || "1").toLowerCase() !== "0" &&
      String(process.env.DGDA_AUTO_SYNC || "1").toLowerCase() !== "false";
    const hours = Math.max(1, Number(process.env.DGDA_AUTO_SYNC_HOURS) || 24);
    if (!enabled) {
      this.log.log("DGDA auto-sync disabled (DGDA_AUTO_SYNC=0)");
      return;
    }
    const ms = hours * 60 * 60 * 1000;
    this.log.log(
      `DGDA auto-sync every ${hours}h from official register ${DGDA_OFFICIAL_EXPORT_URL}`
    );
    // Delay first tick so boot + DB are ready
    setTimeout(() => {
      void this.runScheduled();
    }, 45_000);
    this.timer = setInterval(() => {
      void this.runScheduled();
    }, ms);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  status() {
    return {
      officialExportUrl: DGDA_OFFICIAL_EXPORT_URL,
      autoSync:
        String(process.env.DGDA_AUTO_SYNC || "1").toLowerCase() !== "0" &&
        String(process.env.DGDA_AUTO_SYNC || "1").toLowerCase() !== "false",
      autoSyncHours: Math.max(1, Number(process.env.DGDA_AUTO_SYNC_HOURS) || 24),
      running: this.running,
      lastRun: this.lastRun,
    };
  }

  async probe() {
    return probeOfficialRegister();
  }

  /**
   * Upsert rows into `medicines`. Preserves boostScore / searchRank / isActive.
   */
  private async upsertRows(
    rows: DgdaMedicineRow[],
    meta: {
      actorId: string | null;
      source: DgdaSyncSource;
      trigger: "manual" | "schedule";
      url?: string;
      file?: string;
      totalInSource: number;
      recordsTotalHint?: number | null;
    }
  ) {
    let created = 0;
    let updated = 0;

    for (let i = 0; i < rows.length; i += BATCH) {
      const chunk = rows.slice(i, i + BATCH);
      const externalIds = chunk.map((r) => r.externalId);
      const existing = await this.prisma.medicine.findMany({
        where: { externalId: { in: externalIds } },
        select: { id: true, externalId: true },
      });
      const byExt = new Map(existing.map((m) => [m.externalId!, m.id]));

      const results = await Promise.all(
        chunk.map(async (row) => {
          const foundId = byExt.get(row.externalId);
          if (foundId) {
            await this.prisma.medicine.update({
              where: { id: foundId },
              data: {
                brand: row.brand,
                generic: row.generic,
                strength: row.strength,
                form: row.form,
                company: row.company,
                dar: row.dar,
                system: row.system,
                useFor: row.useFor,
                priceBdt: row.priceBdt,
              },
            });
            return "u" as const;
          }
          await this.prisma.medicine.create({
            data: {
              externalId: row.externalId,
              brand: row.brand,
              generic: row.generic,
              strength: row.strength,
              form: row.form,
              company: row.company,
              dar: row.dar,
              system: row.system,
              useFor: row.useFor,
              priceBdt: row.priceBdt,
              searchRank: 1000,
              boostScore: 0,
              isActive: true,
            },
          });
          return "c" as const;
        })
      );
      for (const r of results) {
        if (r === "c") created += 1;
        else updated += 1;
      }
    }

    this.lastRun = {
      at: new Date().toISOString(),
      source: meta.source,
      created,
      updated,
      processed: rows.length,
      totalInSource: meta.totalInSource,
      url: meta.url,
      file: meta.file,
      recordsTotalHint: meta.recordsTotalHint ?? null,
      trigger: meta.trigger,
    };

    if (meta.actorId) {
      await this.prisma.auditLog.create({
        data: {
          actorId: meta.actorId,
          action: "medicine.dgda.sync",
          entityType: "Medicine",
          entityId: null,
          meta: { ...this.lastRun },
        },
      });
    }

    this.log.log(
      `DGDA sync (${meta.source}/${meta.trigger}): created=${created} updated=${updated} processed=${rows.length}`
    );

    return {
      ok: true as const,
      ...this.lastRun,
    };
  }

  async syncFromPack(actor: User, opts?: { limit?: number; trigger?: "manual" | "schedule" }) {
    if (this.running) {
      throw new ServiceUnavailableException("A DGDA sync is already running");
    }
    this.running = true;
    try {
      const loaded = loadDgdaRows(opts?.limit);
      if (!loaded.file) {
        throw new ServiceUnavailableException(
          "DGDA pack not found. Run scripts/import-dgda-medicines.py or set DGDA_DRUGS_PATH."
        );
      }
      return await this.upsertRows(loaded.rows, {
        actorId: actor.id,
        source: "pack",
        trigger: opts?.trigger || "manual",
        file: loaded.file,
        totalInSource: loaded.totalInFile,
      });
    } finally {
      this.running = false;
    }
  }

  /**
   * Pull the official DGDA Allopathic CSV (portal-linked public register) and upsert.
   * New DAR rows are inserted; existing externalIds keep ranking / lock flags.
   */
  async syncFromOfficial(
    actor: User | null,
    opts?: { limit?: number; trigger?: "manual" | "schedule" }
  ) {
    if (this.running) {
      throw new ServiceUnavailableException("A DGDA sync is already running");
    }
    this.running = true;
    try {
      const fetched = await fetchOfficialDgdaExport();
      let rows = fetched.rows;
      const total = rows.length;
      if (typeof opts?.limit === "number" && opts.limit > 0) {
        rows = rows.slice(0, Math.floor(opts.limit));
      }
      if (!rows.length) {
        throw new ServiceUnavailableException("Official DGDA export parsed to zero medicine rows");
      }
      return await this.upsertRows(rows, {
        actorId: actor?.id || null,
        source: "official",
        trigger: opts?.trigger || "manual",
        url: fetched.url,
        file: fetched.cacheFile,
        totalInSource: total,
        recordsTotalHint: fetched.recordsTotalHint,
      });
    } catch (err) {
      this.lastRun = {
        at: new Date().toISOString(),
        source: "official",
        created: 0,
        updated: 0,
        processed: 0,
        totalInSource: 0,
        url: DGDA_OFFICIAL_EXPORT_URL,
        trigger: opts?.trigger || "manual",
        error: err instanceof Error ? err.message : String(err),
      };
      throw err;
    } finally {
      this.running = false;
    }
  }

  /** Default Super Admin action: official register first, pack fallback. */
  async syncPreferred(
    actor: User,
    opts?: { source?: DgdaSyncSource; limit?: number; trigger?: "manual" | "schedule" }
  ) {
    const source = opts?.source || "official";
    if (source === "pack") {
      return this.syncFromPack(actor, opts);
    }
    try {
      return await this.syncFromOfficial(actor, opts);
    } catch (err) {
      this.log.warn(
        `Official DGDA sync failed (${err instanceof Error ? err.message : err}); falling back to local pack`
      );
      return this.syncFromPack(actor, opts);
    }
  }

  private async runScheduled() {
    if (this.running) return;
    // With several API servers, one of them does it.
    if (!(await this.redis.claim("dgda-sync", 30 * 60_000))) return;
    try {
      const admin = await this.prisma.user.findFirst({
        where: { role: Role.SUPER_ADMIN, isActive: true },
      });
      await this.syncFromOfficial(admin, { trigger: "schedule" });
    } catch (err) {
      this.log.error(
        `Scheduled DGDA sync failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
}
