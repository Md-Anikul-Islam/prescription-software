import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import Redis, { type RedisOptions } from "ioredis";

export const PREFIX = "cos:";
export type RedisState = "up" | "down" | "off";

/**
 * The Redis connections. Redis is optional: without REDIS_URL `client` is null,
 * and each feature uses its in-memory or PostgreSQL version. Clinic data never
 * lives only here.
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly log = new Logger(RedisService.name);
  /** For normal commands. Fails at once while Redis is down, so requests never hang on it. */
  readonly client: Redis | null = null;
  /** A subscribed connection cannot run other commands, so it is separate. */
  private readonly subscriber: Redis | null = null;
  private readonly handlers = new Map<string, (message: string) => void>();
  private readonly reconnected = new Set<() => void>();

  constructor() {
    const url = (process.env.REDIS_URL || "").trim();
    if (!url) {
      this.log.log("REDIS_URL is not set: using in-memory versions (one API server only)");
      return;
    }
    this.client = this.open(url, "commands", { maxRetriesPerRequest: 1, enableOfflineQueue: false, commandTimeout: 2000 });
    // null = keep a subscribe waiting until Redis is back, however long that takes.
    this.subscriber = this.open(url, "signals", { maxRetriesPerRequest: null });
    this.subscriber.on("message", (channel: string, message: string) => this.handlers.get(channel)?.(message));
    let connectedBefore = false;
    this.subscriber.on("ready", () => {
      if (connectedBefore) {
        // Messages sent while disconnected are lost. Tell local devices to reload.
        setTimeout(() => this.reconnected.forEach((fn) => fn()), 250).unref();
      }
      connectedBefore = true;
    });
  }

  onSubscriberReconnect(handler: () => void): () => void {
    this.reconnected.add(handler);
    return () => void this.reconnected.delete(handler);
  }

  private open(url: string, name: string, options: RedisOptions): Redis {
    const redis = new Redis(url, { connectTimeout: 5000, retryStrategy: (n) => Math.min(n * 200, 5000), ...options });
    let up: boolean | null = null;
    redis.on("ready", () => {
      if (up !== true) this.log.log(`Redis connected (${name})`);
      up = true;
    });
    // Needed: an "error" event nobody handles would stop the API. Logged once per outage.
    redis.on("error", (err: Error) => {
      if (up !== false) this.log.warn(`Redis unavailable (${name}): ${err.message}`);
      up = false;
    });
    redis.on("close", () => {
      if (up) this.log.warn(`Redis connection lost (${name})`);
      up = false;
    });
    return redis;
  }

  state(): RedisState {
    if (!this.client) return "off";
    return this.client.status === "ready" ? "up" : "down";
  }

  async publish(channel: string, message: string): Promise<void> {
    await this.client?.publish(PREFIX + channel, message);
  }

  subscribe(channel: string, handler: (message: string) => void): void {
    if (!this.subscriber) return;
    this.handlers.set(PREFIX + channel, handler);
    void this.subscriber.subscribe(PREFIX + channel).catch((err: Error) => this.log.warn(`Could not subscribe: ${err.message}`));
  }

  /** True for the one server that may do a scheduled job now. Always true without Redis. */
  async claim(job: string, ms: number): Promise<boolean> {
    if (!this.client) return true;
    try {
      return (await this.client.set(`${PREFIX}job:${job}`, "1", "PX", ms, "NX")) === "OK";
    } catch {
      return false; // down: the next turn does it
    }
  }

  onModuleDestroy() {
    this.client?.disconnect();
    this.subscriber?.disconnect();
  }
}
