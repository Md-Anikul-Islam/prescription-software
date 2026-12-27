import { Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from "@nestjs/common";
import type { Response } from "express";
import { todayVisitDateCandidates } from "../common/visit-date";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { SignalHub, topic, type SignalType } from "./signals";

const CHANNEL = "signals";
const PING_MS = 25_000;
/** Streams end and reconnect, so disabled users, lost chamber access and old screen links are checked again. */
const MAX_AGE_MS = 15 * 60_000;

/** Tells connected devices that something changed. Publish only after the change is saved. */
@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private readonly log = new Logger(RealtimeService.name);
  private readonly hub: SignalHub;
  private readonly open = new Set<() => void>();
  private closing = false;

  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
  ) {
    this.hub = new SignalHub((message) => {
      // A failed publish never fails the write: this server's devices were told, the others poll.
      void this.redis.publish(CHANNEL, message).catch((err: Error) => this.log.debug(`Signal not sent: ${err.message}`));
    });
    this.redis.subscribe(CHANNEL, (message) => this.hub.receive(message));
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
  stream(res: Response, topics: string[], only?: SignalType[]) {
    if (this.closing || process.env.REALTIME_ENABLED === "0") throw new ServiceUnavailableException("Live updates are off");
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    });
    const say = (event: string) => res.write(`event: ${event}\ndata: {}\n\n`);
    const mute = this.hub.listen(topics, (type) => {
      if (!only || only.includes(type)) say(type);
    });
    const ping = setInterval(() => say("ping"), PING_MS);
    const end = () => {
      if (!this.open.delete(end)) return;
      mute();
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

  /** Ends the streams on shutdown, so a deploy does not wait for them. */
  onModuleDestroy() {
    this.closing = true;
    for (const end of [...this.open]) end();
  }
}
