import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { afterPush, claimOps, opsFor, type OutboxOp } from "./outboxRules.ts";

const op = (id: string, over: Partial<OutboxOp> = {}): OutboxOp => ({ id, type: "ping", payload: {}, createdAt: "2026-12-24T10:00:00Z", ...over });
const ids = (l: OutboxOp[]) => l.map((o) => o.id);

describe("outbox", () => {
  it("keeps an op added while a push was running", () => {
    const { remaining } = afterPush([op("a"), op("b"), op("new")], new Set(["a", "b"]), new Set(["a", "b"]), new Map(), 8);
    assert.deepEqual(ids(remaining), ["new"]);
    assert.equal(remaining[0].attempts, undefined);
  });

  it("retries a failed op, then gives up", () => {
    const failed = new Map([["a", "bad"]]);
    const first = afterPush([op("a")], new Set(["a"]), new Set(), failed, 2);
    assert.equal(first.remaining[0].attempts, 1);
    assert.equal(first.remaining[0].lastError, "bad");
    assert.deepEqual(ids(afterPush(first.remaining, new Set(["a"]), new Set(), failed, 2).dead), ["a"]);
  });

  it("never sends one doctor's ops for another, and keeps them", () => {
    const all = [op("a", { doctorId: "A" }), op("b", { doctorId: "B" })];
    const sent = opsFor(all, "B");
    assert.deepEqual(ids(sent), ["b"]);
    assert.deepEqual(ids(afterPush(all, new Set(ids(sent)), new Set(["b"]), new Map(), 8).remaining), ["a"]);
  });

  it("claims ops without an owner only when someone is signed in", () => {
    assert.equal(claimOps([op("a")], "A")[0].doctorId, "A");
    assert.equal(claimOps([op("a", { doctorId: "B" })], "A")[0].doctorId, "B");
    assert.equal(claimOps([op("a")], undefined)[0].doctorId, undefined);
  });
});
