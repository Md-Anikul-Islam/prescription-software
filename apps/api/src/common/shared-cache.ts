import { PREFIX, type RedisService } from "../redis/redis.service";

let redis: RedisService | null = null;

/** Called once at start. Without it every read goes to PostgreSQL. */
export function useSharedCache(service: RedisService | null) {
  redis = service;
}

/** Dates come back from JSON as text. */
const DATE_FIELD = /(At|Start|End)$/;
const revive = (key: string, value: unknown) =>
  typeof value === "string" && DATE_FIELD.test(key) && !Number.isNaN(Date.parse(value)) ? new Date(value) : value;

/**
 * The cached value, or a fresh one kept for `seconds(value)`. "Nothing found"
 * is never kept. Only for shared settings: no patient data.
 */
export async function remember<T>(key: string, seconds: (value: NonNullable<T>) => number, load: () => Promise<T>): Promise<T> {
  const client = redis?.client;
  if (!client) return load();
  try {
    const hit = await client.get(`${PREFIX}cache:${key}`);
    if (hit) return JSON.parse(hit, revive) as T;
  } catch {
    return load();
  }
  const value = await load();
  const ttl = value == null ? 0 : Math.floor(seconds(value as NonNullable<T>));
  if (ttl > 0) await client.set(`${PREFIX}cache:${key}`, JSON.stringify(value), "EX", ttl).catch(() => undefined);
  return value;
}

/** Call after the change is saved. */
export async function forget(...keys: string[]): Promise<void> {
  if (!keys.length) return;
  await redis?.client?.del(...keys.map((k) => `${PREFIX}cache:${k}`)).catch(() => undefined);
}
