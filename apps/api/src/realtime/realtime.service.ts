import { Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from "@nestjs/common";
import type { Response } from "express";
import { todayVisitDateCandidates } from "../common/visit-date";
import { PrismaService } from "../prisma/prisma.service";
import { PREFIX, RedisService } from "../redis/redis.service";
import { SignalHub, topic, type SignalType } from "./signals";

const CHANNEL = "signals";
const PING_MS = 25_000;
/** Streams end and reconnect, so disabled users, lost chamber access and old screen links are checked again. */
const MAX_AGE_MS = 15 * 60_000;
const WATCH_MS = 2000;

type RevisionRow = { domain: string; revision: string };

/** Tells connected devices that something changed. Publish only after the change is saved. */
@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private readonly log = new Logger(RealtimeService.name);
  private readonly hub: SignalHub;
  private readonly open = new Set<() => void>();
  /** Users connected to this server, with how many streams each has. */
  private readonly here = new Map<string, number>();
  private closing = false;
  private watcher: NodeJS.Timeout | null = null;
  private watching = false;
  private revisions: Map<string, string> | null = null;
  private watchFailed = false;

  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
  ) {
    this.hub = new SignalHub((message) => {
      // A failed publish never fails the write: this server's devices were told, the others poll.
      void this.redis.publish(CHANNEL, message).catch((err: Error) => this.log.debug(`Signal not sent: ${err.message}`));
    });
    this.redis.subscribe(CHANNEL, (message) => this.hub.receive(message));
    this.redis.onSubscriberReconnect?.(() => {
      this.hub.publishLocal([topic.all], ["queue", "appointments", "patients", "org", "catalog", "layout"]);
    });
  }

  onModuleInit() {
    if (process.env.REALTIME_ENABLED === "0") return;
    void this.checkRevisions();
    this.watcher = setInterval(() => void this.checkRevisions(), WATCH_MS);
    this.watcher.unref();
  }

  /**
   * Detects every committed change, including seeds and direct SQL, without
   * depending on Redis. Each API server tells its own connected devices.
   */
  private async checkRevisions() {
    if (this.watching || this.closing) return;
    this.watching = true;
    try {
      const rows = await this.prisma.$queryRaw<RevisionRow[]>`
        SELECT "domain", "revision" FROM "cache_revisions" WHERE "domain" NOT LIKE 'layout:%'`;
      const next = new Map(rows.map((r) => [r.domain, r.revision]));
      const prev = this.revisions;
      if (!prev) {
        const layouts = await this.layoutRevisions();
        for (const r of layouts) next.set(r.domain, r.revision);
        this.revisions = next;
        this.watchFailed = false;
        return;
      }

      const global = new Set<SignalType>();
      for (const [domain, revision] of next) {
        if (prev.get(domain) === revision) continue;
        if (domain === "org" || domain === "billing") global.add("org");
        if (domain === "billing" || domain === "settings" || domain === "medicines" || domain === "presets") global.add("catalog");
        if (domain === "layouts") global.add("layout");
      }

      if (prev.get("doctor-layouts") !== next.get("doctor-layouts")) {
        const layouts = await this.layoutRevisions();
        const changed = new Set<string>();
        for (const r of layouts) {
          next.set(r.domain, r.revision);
          if (prev.get(r.domain) !== r.revision) changed.add(r.domain.slice("layout:".length));
        }
        for (const id of changed) this.hub.publishLocal([topic.user(id)], ["layout"]);
      } else {
        for (const [domain, revision] of prev) {
          if (domain.startsWith("layout:")) next.set(domain, revision);
        }
      }

      this.revisions = next;
      if (global.size) this.hub.publishLocal([topic.all], [...global]);
      this.watchFailed = false;
    } catch (err) {
      if (!this.watchFailed) this.log.warn(`Could not check database changes: ${err instanceof Error ? err.message : String(err)}`);
      this.watchFailed = true;
    } finally {
      this.watching = false;
    }
  }

  private layoutRevisions() {
    return this.prisma.$queryRaw<RevisionRow[]>`
      SELECT "domain", "revision" FROM "cache_revisions" WHERE "domain" LIKE 'layout:%'`;
  }

  publish(topics: string[], ...types: SignalType[]) {
    this.hub.publish(topics, types);
  }

  /** A visit in a chamber's queue changed; its board also lists today's bookings. */
  queueChanged(chamberId: string, ...also: SignalType[]) {
    this.publish([topic.chamber(chamberId)], "queue", ...also);
  }

  /** Bookings may have no chamber, so the doctor is told directly too. */
  appointmentChanged(doctorId: string, ...chamberIds: (string | null | undefined)[]) {
    const chambers = chamberIds.filter((id): id is string => !!id).map(topic.chamber);
    this.publish([topic.user(doctorId), ...chambers], "appointments", "queue");
  }

  /** Tells everyone who lists this patient. A changed name also shows in the queue and bookings. */
  async patientChanged(id: string, isNew = false): Promise<void> {
    try {
      const p = await this.prisma.patient.findUnique({
        where: { id },
        select: {
          chamberId: true,
          ownerDoctor: { select: { id: true, clinicId: true, chambers: { select: { chamberId: true } } } },
          queueItems: { where: { visitDate: { in: todayVisitDateCandidates() } }, select: { chamberId: true } },
        },
      });
      if (!p) return;
      const owner = p.ownerDoctor;
      const chambers = [p.chamberId, ...(owner?.chambers ?? []).map((c) => c.chamberId), ...p.queueItems.map((q) => q.chamberId)];
      const topics = chambers.filter((c): c is string => !!c).map(topic.chamber);
      if (owner) topics.push(topic.user(owner.id));
      if (owner?.clinicId) topics.push(topic.clinic(owner.clinicId));
      this.publish(topics, "patients", ...(isNew ? [] : (["queue", "appointments"] as const)));
    } catch (err) {
      this.log.warn(`Patient signal not sent: ${err instanceof Error ? err.message : err}`);
    }
  }

  /**
   * Keeps an event stream open to one device. Written by hand, not with Nest's
   * @Sse, which answers 200 before the access checks have finished.
   */
  stream(res: Response, topics: string[], opts: { only?: SignalType[]; userId?: string } = {}) {
    const { only, userId } = opts;
    if (this.closing || process.env.REALTIME_ENABLED === "0") throw new ServiceUnavailableException("Live updates are off");
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    });
    const say = (event: string) => res.write(`event: ${event}\ndata: {}\n\n`);
    const mute = this.hub.listen(topics, (type) => {
      if (type === "signout") end();
      else if (!only || only.includes(type)) say(type);
    });
    if (userId) this.here.set(userId, (this.here.get(userId) ?? 0) + 1);
    this.seen(userId);
    const ping = setInterval(() => {
      say("ping");
      this.seen(userId);
    }, PING_MS);
    const end = () => {
      if (!this.open.delete(end)) return;
      mute();
      const left = userId ? (this.here.get(userId) ?? 1) - 1 : 0;
      if (userId && left > 0) this.here.set(userId, left);
      else if (userId) this.here.delete(userId);
      clearInterval(ping);
      clearTimeout(age);
      res.end();
    };
    // Spread out, so devices do not all return together.
    const age = setTimeout(end, MAX_AGE_MS - Math.random() * 60_000);
    this.open.add(end);
    res.on("close", end);
    say("ready");
  }

  /** Renewed by every ping, so it ends by itself about a minute after the last device is gone. */
  private seen(userId?: string) {
    if (userId) void this.redis.client?.set(`${PREFIX}online:${userId}`, "1", "EX", 60).catch(() => undefined);
  }

  /** Which of these users have an app open now. */
  async online(userIds: string[]): Promise<Set<string>> {
    const on = new Set(userIds.filter((id) => this.here.has(id)));
    if (!userIds.length || !this.redis.client) return on;
    try {
      const marks = await this.redis.client.mget(userIds.map((id) => `${PREFIX}online:${id}`));
      marks.forEach((m, i) => m && on.add(userIds[i]));
    } catch {
      /* Redis is down: only this server's own */
    }
    return on;
  }

  /** Ends the streams on shutdown, so a deploy does not wait for them. */
  onModuleDestroy() {
    this.closing = true;
    if (this.watcher) clearInterval(this.watcher);
    this.watcher = null;
    for (const end of [...this.open]) end();
  }
}
