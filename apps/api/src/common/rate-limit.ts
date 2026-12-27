import { HttpException, HttpStatus, Injectable, Optional } from "@nestjs/common";
import { PREFIX, RedisService } from "../redis/redis.service";

type Bucket = { count: number; resetAt: number };

/** One step, so a counter can never be left without its expiry. */
const COUNT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return { n, redis.call('PTTL', KEYS[1]) }`;

/**
 * Counts attempts in fixed windows. Shared by all API servers through Redis;
 * without it, or while it is down, each server counts for itself.
 */
@Injectable()
export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(@Optional() private readonly redis?: RedisService) {}

  /** Counts one, and tells how many there are in this window. */
  async count(key: string, windowMs: number): Promise<{ count: number; resetMs: number }> {
    const client = this.redis?.client;
    if (client) {
      try {
        const [count, left] = (await client.eval(COUNT, 1, `${PREFIX}limit:${key}`, windowMs)) as [number, number];
        return { count, resetMs: Math.max(0, left) };
      } catch {
        /* Redis is down: count here */
      }
    }
    const now = Date.now();
    for (const [k, b] of this.buckets) if (now >= b.resetAt) this.buckets.delete(k);
    const bucket = this.buckets.get(key) ?? { count: 0, resetAt: now + windowMs };
    bucket.count += 1;
    this.buckets.set(key, bucket);
    return { count: bucket.count, resetMs: bucket.resetAt - now };
  }

  /** Counts one attempt; past the limit, answers 429. */
  async enforce(key: string, limit: number, windowMs: number, message: string): Promise<void> {
    const { count, resetMs } = await this.count(key, windowMs);
    if (count <= limit) return;
    const retryAfterSec = Math.max(1, Math.ceil(resetMs / 1000));
    const wait = retryAfterSec < 90 ? `${retryAfterSec}s` : `${Math.ceil(retryAfterSec / 60)} min`;
    throw new HttpException(
      { statusCode: HttpStatus.TOO_MANY_REQUESTS, message: `${message} — try again in ${wait}`, retryAfterSec },
      HttpStatus.TOO_MANY_REQUESTS
    );
  }

  async clear(key: string): Promise<void> {
    this.buckets.delete(key);
    await this.redis?.client?.del(`${PREFIX}limit:${key}`).catch(() => undefined);
  }
}
