import { PREFIX, RedisService } from "../redis/redis.service";

export type OtpLimits = { ttlMs: number; maxAttempts: number; maxSends: number; windowMs: number };
export const RESEND_MS = 30_000;

/** Where login codes wait to be used. Only a keyed hash of the code is given to it. */
export interface OtpStore {
  /** Asks to send a code: too soon after the last one, too many, or fine (and counted). */
  begin(phone: string): Promise<"ok" | "wait" | "limit">;
  /** Keeps a new code; the wrong attempts start again. */
  put(phone: string, hash: string, logId: string): Promise<void>;
  /** The code's log ID when it is right (then it is gone), or null. `any` accepts whatever code is waiting. */
  take(phone: string, hash: string, any: boolean): Promise<string | null>;
}

/** One API server only; a restart loses the codes. */
export class MemoryOtpStore implements OtpStore {
  private readonly codes = new Map<string, { hash: string; logId: string; tries: number; until: number }>();
  private readonly sends = new Map<string, { count: number; until: number; last: number }>();

  constructor(private readonly limits: OtpLimits) {}

  async begin(phone: string) {
    const now = Date.now();
    let s = this.sends.get(phone);
    if (s && now - s.last < RESEND_MS) return "wait" as const;
    if (!s || now >= s.until) s = { count: 0, until: now + this.limits.windowMs, last: 0 };
    if (s.count >= this.limits.maxSends) return "limit" as const;
    this.sends.set(phone, { ...s, count: s.count + 1, last: now });
    return "ok" as const;
  }

  async put(phone: string, hash: string, logId: string) {
    this.codes.set(phone, { hash, logId, tries: 0, until: Date.now() + this.limits.ttlMs });
  }

  async take(phone: string, hash: string, any: boolean) {
    const c = this.codes.get(phone);
    if (!c) return null;
    c.tries += 1;
    const dead = Date.now() > c.until || c.tries > this.limits.maxAttempts;
    const right = !dead && (any || c.hash === hash);
    if (dead || right) this.codes.delete(phone);
    return right ? c.logId : null;
  }
}

// Each script is one step in Redis, so two servers can never both accept a code or lose a count.
const BEGIN = `
if redis.call('EXISTS', KEYS[1]) == 1 then return 'wait' end
if tonumber(redis.call('GET', KEYS[2]) or '0') >= tonumber(ARGV[2]) then return 'limit' end
redis.call('SET', KEYS[1], '1', 'PX', ARGV[1])
if redis.call('INCR', KEYS[2]) == 1 then redis.call('PEXPIRE', KEYS[2], ARGV[3]) end
return 'ok'`;
const TAKE = `
local c = redis.call('HMGET', KEYS[1], 'hash', 'log')
if not c[1] then return false end
local tries = redis.call('HINCRBY', KEYS[1], 'tries', 1)
if tries > tonumber(ARGV[2]) then redis.call('DEL', KEYS[1]) return false end
if ARGV[3] ~= '1' and c[1] ~= ARGV[1] then return false end
redis.call('DEL', KEYS[1])
return c[2]`;

/** Shared by all API servers, and kept over a restart. Throws while Redis is down. */
export class RedisOtpStore implements OtpStore {
  constructor(
    private readonly redis: RedisService,
    private readonly limits: OtpLimits,
  ) {}

  private key = (kind: string, phone: string) => `${PREFIX}otp:${kind}:${phone}`;

  async begin(phone: string) {
    const { maxSends, windowMs } = this.limits;
    return (await this.redis.client!.eval(BEGIN, 2, this.key("wait", phone), this.key("sends", phone), RESEND_MS, maxSends, windowMs)) as "ok" | "wait" | "limit";
  }

  async put(phone: string, hash: string, logId: string) {
    const key = this.key("code", phone);
    const done = await this.redis.client!.multi().del(key).hset(key, { hash, log: logId, tries: 0 }).pexpire(key, this.limits.ttlMs).exec();
    const failed = done?.find(([err]) => err)?.[0];
    if (!done || failed) throw failed ?? new Error("The code was not saved");
  }

  async take(phone: string, hash: string, any: boolean) {
    return (await this.redis.client!.eval(TAKE, 1, this.key("code", phone), hash, this.limits.maxAttempts, any ? "1" : "0")) as string | null;
  }
}
