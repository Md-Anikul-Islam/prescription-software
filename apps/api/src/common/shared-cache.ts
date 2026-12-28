import { Logger } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Redis } from "ioredis";
import { PREFIX, type RedisService } from "../redis/redis.service";

export type CacheDomain = "org" | "settings" | "billing" | "medicines" | "presets";

type RevisionDb = {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
};

type CacheOptions<T> = {
  /** Tables whose database revision makes this value valid. */
  domains: CacheDomain[];
  db: RevisionDb;
  /** Checked on every hit, for values that also depend on time. */
  valid?: (value: NonNullable<T>) => boolean;
};

type Path = (string | number)[];
type Envelope = {
  revision: string;
  expires: number;
  json: string;
  dates: Path[];
  bigints: Path[];
  sum: string;
};

const log = new Logger("SharedCache");
const FORMAT = "v2";
const INDEX = `${PREFIX}cache-index:${FORMAT}`;
const MAX_ENTRY_BYTES = 1024 * 1024;
const MAX_ENTRIES = 5000;
const MAX_TTL_SECONDS = 15 * 60;
const REDIS_TIMEOUT_MS = 300;
const PAUSE_MS = 5000;
const MEMORY_LIMIT = 0.7;

let redis: RedisService | null = null;
let namespace: string | null = null;
let pausedUntil = 0;
let dbPausedUntil = 0;
let memoryCheckedAt = 0;
let memoryHigh = false;
const inflight = new Map<string, Promise<unknown>>();
const stats = { hits: 0, misses: 0, fallbacks: 0 };

/** Called once at start. Without it every read goes to PostgreSQL. */
export function useSharedCache(service: RedisService | null) {
  redis = service;
  pausedUntil = 0;
  dbPausedUntil = 0;
  memoryCheckedAt = 0;
  memoryHigh = false;
  namespace = null;
  inflight.clear();
}

export function cacheEnabled(): boolean {
  return process.env.REDIS_CACHE_ENABLED !== "0";
}

/** Identifies the running API build and the current shared-data revisions. */
export async function publicRevisions(db: RevisionDb): Promise<Record<string, string>> {
  const parts = cacheNamespace().split(":");
  const result: Record<string, string> = { api: parts[parts.length - 2] };
  const rows = await db.$queryRawUnsafe<{ domain: string; revision: string }[]>(
    `SELECT "domain", "revision" FROM "cache_revisions" WHERE "domain" IN ('org', 'settings', 'billing', 'medicines', 'presets', 'layouts') ORDER BY "domain"`,
  );
  for (const row of rows) result[row.domain] = row.revision;
  return result;
}

export function cacheStats() {
  return {
    enabled: cacheEnabled() && !!redis?.client,
    paused: Date.now() < pausedUntil || Date.now() < dbPausedUntil,
    ...stats,
  };
}

/** Short, stable key for a query; never puts the query itself in Redis. */
export function cacheKey(name: string, query: unknown): string {
  return `${name}:${createHash("sha256").update(JSON.stringify(query)).digest("hex").slice(0, 32)}`;
}

/**
 * A new build never reads values written by another build. Servers running the
 * same build share entries, including during a rolling deployment.
 */
function cacheNamespace(): string {
  if (namespace) return namespace;
  let build: string;
  try {
    const root = path.resolve(__dirname, "..");
    const hash = createHash("sha256");
    const files: string[] = [];
    const visit = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) visit(full);
        else if (/\.(js|ts)$/.test(entry.name) && !/\.(d\.ts|spec\.ts|test\.ts)$/.test(entry.name)) files.push(full);
      }
    };
    visit(root);
    files.sort();
    for (const file of files) {
      hash.update(path.relative(root, file).split(path.sep).join("/"));
      hash.update("\0");
      hash.update(fs.readFileSync(file));
      hash.update("\0");
    }
    for (const schema of [path.resolve(root, "../prisma/schema.prisma"), path.resolve(root, "../../prisma/schema.prisma")]) {
      if (fs.existsSync(schema)) {
        hash.update(fs.readFileSync(schema));
        break;
      }
    }
    build = hash.digest("hex").slice(0, 16);
  } catch {
    build = randomUUID();
  }
  let database = "";
  try {
    const url = new URL(process.env.DATABASE_URL || "");
    database = `${url.pathname}?${url.searchParams.get("schema") || "public"}`;
  } catch {
    /* no database URL: the revision values still separate databases */
  }
  const scope = createHash("sha256")
    .update(`${process.env.REDIS_CACHE_NAMESPACE || ""}|${database}`)
    .digest("hex")
    .slice(0, 10);
  namespace = `${PREFIX}cache:${FORMAT}:${scope}:${build}:`;
  return namespace;
}

function setField(target: Record<string, unknown>, key: string, value: unknown) {
  if (key === "__proto__") {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
  } else {
    target[key] = value;
  }
}

/** Keeps Date and BigInt exactly, without changing ordinary JSON text. */
function encode(value: unknown, revision: string, expires: number): string {
  const dates: Path[] = [];
  const bigints: Path[] = [];
  const current: Path = [];
  const walk = (v: unknown): unknown => {
    if (v instanceof Date) {
      dates.push([...current]);
      return v.toISOString();
    }
    if (typeof v === "bigint") {
      bigints.push([...current]);
      return v.toString();
    }
    if (Array.isArray(v)) {
      return v.map((item, i) => {
        current.push(i);
        const out = walk(item);
        current.pop();
        return out ?? null;
      });
    }
    if (v && typeof v === "object") {
      const obj = v as Record<string, unknown>;
      if (typeof obj.toJSON === "function") return (obj.toJSON as () => unknown)();
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(obj)) {
        const item = obj[key];
        if (item === undefined || typeof item === "function" || typeof item === "symbol") continue;
        current.push(key);
        setField(out, key, walk(item));
        current.pop();
      }
      return out;
    }
    return v;
  };
  const json = JSON.stringify(walk(value));
  const body = { revision, expires, json, dates, bigints };
  return JSON.stringify({ ...body, sum: checksum(body) } satisfies Envelope);
}

function checksum(body: Omit<Envelope, "sum">): string {
  return createHash("sha1")
    .update(JSON.stringify([body.revision, body.expires, body.json, body.dates, body.bigints]))
    .digest("base64");
}

function decode<T>(raw: string, revision: string): { hit: true; value: T } | { hit: false } {
  try {
    const entry = JSON.parse(raw) as Envelope;
    if (!entry || entry.revision !== revision || !(entry.expires > Date.now())) return { hit: false };
    if (entry.sum !== checksum(entry)) return { hit: false };
    let value = JSON.parse(entry.json) as unknown;
    const restore = (p: Path, convert: (v: string) => unknown) => {
      if (!p.length) {
        value = convert(value as string);
        return;
      }
      let parent = value as Record<string, unknown>;
      for (let i = 0; i < p.length - 1; i++) parent = parent[p[i]] as Record<string, unknown>;
      const last = p[p.length - 1];
      parent[last] = convert(parent[last] as string);
    };
    for (const p of entry.dates) restore(p, (v) => new Date(v));
    for (const p of entry.bigints) restore(p, (v) => BigInt(v));
    if (value == null) return { hit: false };
    return { hit: true, value: value as T };
  } catch {
    return { hit: false };
  }
}

async function limited<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Redis cache timed out")), REDIS_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function pause(err: unknown) {
  if (Date.now() >= pausedUntil) {
    log.warn(`Cache paused for ${PAUSE_MS / 1000}s; reading PostgreSQL: ${err instanceof Error ? err.message : String(err)}`);
  }
  pausedUntil = Date.now() + PAUSE_MS;
}

function activeClient(): Redis | null {
  if (!cacheEnabled() || Date.now() < pausedUntil) return null;
  const client = redis?.client;
  if (!client || client.status !== "ready") return null;
  return client;
}

/** Bounded cache: only cache entries are removed, never login codes, limits or jobs. */
const STORE = `
redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2])
redis.call('ZADD', KEYS[2], ARGV[3], KEYS[1])
local extra = redis.call('ZCARD', KEYS[2]) - tonumber(ARGV[4])
if extra > 0 then
  local old = redis.call('ZRANGE', KEYS[2], 0, extra - 1)
  for _, key in ipairs(old) do
    redis.call('DEL', key)
    redis.call('ZREM', KEYS[2], key)
  end
end
redis.call('PEXPIRE', KEYS[2], ARGV[5])
return 1`;

const TRIM = `
local count = redis.call('ZCARD', KEYS[1])
if count == 0 then return 0 end
local n = math.max(1, math.floor(count / 5))
local old = redis.call('ZRANGE', KEYS[1], 0, n - 1)
for _, key in ipairs(old) do
  redis.call('DEL', key)
  redis.call('ZREM', KEYS[1], key)
end
return #old`;

async function hasMemory(client: Redis): Promise<boolean> {
  if (Date.now() - memoryCheckedAt >= 2000) {
    const info = await limited(client.info("memory"));
    const used = Number(info.match(/^used_memory:(\d+)/m)?.[1] ?? 0);
    const max = Number(info.match(/^maxmemory:(\d+)/m)?.[1] ?? 0);
    memoryHigh = max > 0 && used >= max * MEMORY_LIMIT;
    memoryCheckedAt = Date.now();
    if (memoryHigh) {
      log.warn("Redis memory is high; removing older cache entries and reading PostgreSQL");
      await limited(client.eval(TRIM, 1, INDEX));
    }
  }
  return !memoryHigh;
}

async function revisionOf(options: { domains: CacheDomain[]; db: RevisionDb }): Promise<string | null> {
  if (Date.now() < dbPausedUntil) return null;
  try {
    const rows = await options.db.$queryRawUnsafe<{ domain: string; revision: string }[]>(
      'SELECT "domain", "revision" FROM "cache_revisions" WHERE "domain" = ANY($1::text[]) ORDER BY "domain"',
      options.domains,
    );
    if (rows.length !== new Set(options.domains).size) return null;
    return rows.map((r) => `${r.domain}=${r.revision}`).join(",");
  } catch (err) {
    dbPausedUntil = Date.now() + PAUSE_MS;
    log.warn(`Cache revisions unavailable; reading PostgreSQL: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/**
 * Shared, non-patient data. PostgreSQL triggers change the revision whenever
 * the underlying data changes, so a cached value is used only while it matches
 * the database. "Nothing found" is never kept.
 */
export async function remember<T>(
  key: string,
  seconds: (value: NonNullable<T>) => number,
  load: () => Promise<T>,
  options: CacheOptions<T>,
): Promise<T> {
  const client = activeClient();
  if (!client) return load();

  const revision = await revisionOf(options);
  if (!revision) {
    stats.fallbacks++;
    return load();
  }

  const fullKey = cacheNamespace() + key;
  try {
    const raw = await limited(client.get(fullKey));
    if (raw) {
      const decoded = decode<T>(raw, revision);
      if (decoded.hit && (!options.valid || options.valid(decoded.value as NonNullable<T>))) {
        stats.hits++;
        return decoded.value;
      }
    }
  } catch (err) {
    pause(err);
    stats.fallbacks++;
    return load();
  }

  stats.misses++;
  const flightKey = `${fullKey}|${revision}`;
  const pending = inflight.get(flightKey) as Promise<T> | undefined;
  if (pending) return structuredClone(await pending);

  const work = (async () => {
    const value = await load();
    if (value == null) return value;
    const requested = seconds(value as NonNullable<T>);
    if (!Number.isFinite(requested) && requested !== Infinity) return value;
    const ttlMs = Math.floor(Math.min(requested, MAX_TTL_SECONDS) * 1000);
    if (!(ttlMs > 0)) return value;
    try {
      const expires = Date.now() + ttlMs;
      const encoded = encode(value, revision, expires);
      if (Buffer.byteLength(encoded) > MAX_ENTRY_BYTES) return value;
      if (activeClient() !== client || !(await hasMemory(client))) return value;
      // Do not store a value if the database changed while it was being read.
      const after = await revisionOf(options);
      if (after !== revision) return value;
      await limited(
        client.eval(
          STORE,
          2,
          fullKey,
          INDEX,
          encoded,
          String(ttlMs),
          String(Date.now()),
          String(MAX_ENTRIES),
          String((MAX_TTL_SECONDS + 60) * 1000),
        ),
      );
    } catch (err) {
      pause(err);
    }
    return value;
  })();

  inflight.set(flightKey, work);
  try {
    return await work;
  } finally {
    if (inflight.get(flightKey) === work) inflight.delete(flightKey);
  }
}
