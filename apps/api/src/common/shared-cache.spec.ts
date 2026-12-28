import { strict as assert } from "node:assert";
import { afterEach, beforeEach, test } from "node:test";
import type { RedisService } from "../redis/redis.service";
import { cacheKey, remember, useSharedCache } from "./shared-cache";

class FakeRedis {
  status = "ready";
  data = new Map<string, string>();
  fail = false;
  usedMemory = 100;

  async get(key: string) {
    if (this.fail) throw new Error("Redis down");
    return this.data.get(key) ?? null;
  }

  async info() {
    if (this.fail) throw new Error("Redis down");
    return `used_memory:${this.usedMemory}\r\nmaxmemory:1000\r\n`;
  }

  async eval(_script: string, count: number, ...args: string[]) {
    if (this.fail) throw new Error("Redis down");
    if (count === 2) this.data.set(args[0], args[2]);
    return 1;
  }
}

let redis: FakeRedis;
let revision: number;
let dbFails: boolean;

const db = {
  async $queryRawUnsafe<T>(_query: string, ...values: unknown[]): Promise<T> {
    if (dbFails) throw new Error("missing revision table");
    const domains = values[0] as string[];
    return domains.map((domain) => ({ domain, revision: String(revision) })) as T;
  },
};
const options = { db, domains: ["org" as const] };

beforeEach(() => {
  redis = new FakeRedis();
  revision = 1;
  dbFails = false;
  delete process.env.REDIS_CACHE_ENABLED;
  useSharedCache({ client: redis } as unknown as RedisService);
});

afterEach(() => {
  useSharedCache(null);
  delete process.env.REDIS_CACHE_ENABLED;
});

test("serves repeated reads from Redis and preserves dates, bigints and ordinary text", async () => {
  let loads = 0;
  const value = {
    createdAt: new Date("2026-12-28T00:00:00Z"),
    rev: 12n,
    nested: { endedAt: "2026-12-28", label: "2026-12-28T00:00:00Z" },
    list: [1, null, "a"],
  };
  const load = async () => {
    loads++;
    return value;
  };
  assert.deepEqual(await remember("a", () => 60, load, options), value);
  assert.deepEqual(await remember("a", () => 60, load, options), value);
  assert.equal(loads, 1);
});

test("a database revision change makes the next read load fresh data", async () => {
  let current = "old";
  const load = async () => ({ current });
  assert.deepEqual(await remember("a", () => 60, load, options), { current: "old" });
  current = "new";
  revision++;
  assert.deepEqual(await remember("a", () => 60, load, options), { current: "new" });
});

test("a slow read cannot restore old data after a write", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let started!: () => void;
  const reading = new Promise<void>((resolve) => (started = resolve));

  const slow = remember(
    "a",
    () => 60,
    async () => {
      const old = { value: "old" };
      started();
      await gate;
      return old;
    },
    options,
  );
  await reading;
  revision++;
  assert.deepEqual(await remember("a", () => 60, async () => ({ value: "new" }), options), { value: "new" });
  release();
  await slow;
  assert.deepEqual(await remember("a", () => 60, async () => ({ value: "unexpected" }), options), { value: "new" });
});

test("corrupt cache entries are replaced from the database", async () => {
  await remember("a", () => 60, async () => ({ value: 1 }), options);
  const key = [...redis.data.keys()][0];
  redis.data.set(key, redis.data.get(key)!.replace('\\"value\\":1', '\\"value\\":2'));
  assert.deepEqual(await remember("a", () => 60, async () => ({ value: 3 }), options), { value: 3 });
  redis.data.set(key, "not json");
  assert.deepEqual(await remember("a", () => 60, async () => ({ value: 4 }), options), { value: 4 });
});

test("expired or time-dependent values are not returned", async () => {
  await remember("a", () => 60, async () => ({ active: true }), options);
  const result = await remember("a", () => 60, async () => ({ active: false }), {
    ...options,
    valid: (v) => !v.active,
  });
  assert.deepEqual(result, { active: false });

  await remember("short", () => 0.001, async () => ({ value: 1 }), options);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(await remember("short", () => 60, async () => ({ value: 2 }), options), { value: 2 });
});

test("Redis failure falls back to the database", async () => {
  redis.fail = true;
  assert.deepEqual(await remember("a", () => 60, async () => ({ value: 1 }), options), { value: 1 });
  assert.deepEqual(await remember("a", () => 60, async () => ({ value: 2 }), options), { value: 2 });
});

test("missing database revisions and the disable switch bypass Redis", async () => {
  dbFails = true;
  assert.equal(await remember("a", () => 60, async () => 1, options), 1);
  assert.equal(redis.data.size, 0);

  useSharedCache({ client: redis } as unknown as RedisService);
  dbFails = false;
  process.env.REDIS_CACHE_ENABLED = "0";
  assert.equal(await remember("a", () => 60, async () => 2, options), 2);
  assert.equal(redis.data.size, 0);
});

test("high Redis memory stops new cache writes", async () => {
  redis.usedMemory = 800;
  assert.equal(await remember("a", () => 60, async () => 1, options), 1);
  assert.equal(redis.data.size, 0);
});

test("concurrent misses share one database read and return independent values", async () => {
  let loads = 0;
  const load = async () => {
    loads++;
    await new Promise((r) => setTimeout(r, 10));
    return { list: [1] };
  };
  const [a, b] = await Promise.all([
    remember("a", () => 60, load, options),
    remember("a", () => 60, load, options),
  ]);
  assert.equal(loads, 1);
  a.list.push(2);
  assert.deepEqual(b.list, [1]);
});

test("missing values are not cached and query keys are distinct", async () => {
  assert.equal(await remember("none", () => 60, async () => null, options), null);
  assert.equal(redis.data.size, 0);
  assert.notEqual(cacheKey("search", { q: "a" }), cacheKey("search", { q: "b" }));
});
