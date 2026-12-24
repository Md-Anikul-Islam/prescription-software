import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DoctorItemsService } from "./doctor-items.module";

type Row = Record<string, any>;

/** One doctor's single item in memory: enough of Prisma for this service. */
function setup() {
  let row: Row | null = null;
  const apply = (data: Row) => {
    const next: Row = { ...row };
    for (const [k, v] of Object.entries(data)) next[k] = v && typeof v === "object" && "increment" in v ? next[k] + v.increment : v;
    row = next;
  };
  const same = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? +a === +b : a === b);
  const doctorItem = {
    count: async () => (row ? 1 : 0),
    findUnique: async () => (row ? { ...row } : null),
    create: async ({ data }: Row) => void (row = { id: "1", deletedAt: null, ...data }),
    update: async ({ data }: Row) => apply(data),
    updateMany: async ({ where, data }: Row) => {
      const ok = !!row && Object.entries(where).every(([k, v]) => same(row![k], v));
      if (ok) apply(data);
      return { count: ok ? 1 : 0 };
    },
  };
  const service = new DoctorItemsService({ doctorItem, auditLog: { findFirst: async () => null } } as never);
  const base = { kind: "term", key: "cc|coughh", data: { label: "Coughh" } };
  let op = 0;
  return {
    row: () => row!,
    use: (at: string) => service.used("d", `op${op++}`, { ...base, at }),
    remove: (updatedAt: string) => service.remove("d", { ...base, updatedAt }),
    put: (updatedAt: string, more: Row = {}) => service.put("d", { ...base, updatedAt, ...more }),
  };
}

const T = (min: number) => new Date(Date.UTC(2026, 11, 20, 10, min)).toISOString();

describe("removed items", () => {
  it("start again from one use when the doctor uses them later", async () => {
    const s = setup();
    for (const m of [0, 1, 2]) await s.use(T(m));
    assert.equal(s.row().useCount, 3);
    await s.remove(T(5));
    await s.use(T(6));
    assert.equal(s.row().deletedAt, null);
    assert.equal(s.row().useCount, 1);
    assert.equal(s.row().score, 1);
  });

  it("stay removed when an older offline use arrives late", async () => {
    const s = setup();
    await s.use(T(0));
    await s.remove(T(5));
    assert.deepEqual(await s.use(T(3)), {});
    assert.ok(s.row().deletedAt);
    assert.equal(s.row().useCount, 1);
  });

  it("come back with their score on undo", async () => {
    const s = setup();
    for (const m of [0, 1, 2]) await s.use(T(m));
    const { score } = s.row();
    await s.remove(T(5));
    await s.put(T(6), { useCount: 3, lastUsedAt: T(2) });
    assert.equal(s.row().deletedAt, null);
    assert.equal(s.row().useCount, 3);
    assert.equal(s.row().score, score);
  });
});
