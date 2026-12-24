import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addUse, HALF_LIFE_DAYS, itemScore, labelKey, mergeItem, type DoctorItem } from "./itemRules.ts";

const DAY = 86_400_000;
const now = Date.parse("2026-12-17T00:00:00Z");
const ago = (days: number) => new Date(now - days * DAY).toISOString();

const item = (over: Partial<DoctorItem> = {}): DoctorItem => ({
  kind: "term",
  key: "cc|fever",
  data: { label: "Fever" },
  useCount: 1,
  lastUsedAt: ago(0),
  updatedAt: "2026-12-16T10:00:00Z",
  ...over,
});

describe("itemScore", () => {
  it("halves every half-life", () => {
    assert.equal(itemScore({ useCount: 8, lastUsedAt: ago(0) }, now), 8);
    assert.equal(itemScore({ useCount: 8, lastUsedAt: ago(HALF_LIFE_DAYS) }, now), 4);
    assert.equal(itemScore({ useCount: 0, lastUsedAt: ago(0) }, now), 0);
  });

  it("ranks recent use above old heavy use", () => {
    assert.ok(itemScore({ useCount: 4, lastUsedAt: ago(10) }, now) > itemScore({ useCount: 10, lastUsedAt: ago(365) }, now));
  });
});

describe("addUse", () => {
  it("fades old use before adding one, so an old habit does not jump back", () => {
    const old = addUse(item({ useCount: 100, lastUsedAt: ago(365) }), ago(0));
    assert.ok(itemScore(old, now) < 3);
    assert.equal(old.useCount, 101);
  });

  it("keeps the higher score when the server copy misses a use still in the outbox", () => {
    const local = addUse(item({ useCount: 3, score: 3, scoreAt: ago(0) }), ago(0));
    const m = mergeItem(local, item({ useCount: 3, score: 3, scoreAt: ago(0) }));
    assert.equal(m?.score, 4);
    assert.equal(mergeItem(local, item({ useCount: 9, score: 8, scoreAt: ago(0) }))?.score, 8);
  });
});

describe("mergeItem", () => {
  it("takes the server copy, keeping the higher use count", () => {
    const m = mergeItem(item({ useCount: 5 }), item({ data: { label: "Fever!" }, useCount: 3, updatedAt: "2026-12-16T11:00:00Z" }));
    assert.deepEqual(m?.data, { label: "Fever!" });
    assert.equal(m?.useCount, 5);
  });

  it("keeps a newer local edit that is not pushed yet", () => {
    const m = mergeItem(item({ data: { label: "mine" }, updatedAt: "2026-12-16T12:00:00Z" }), item({ useCount: 9 }));
    assert.deepEqual(m?.data, { label: "mine" });
    assert.equal(m?.useCount, 9);
  });

  it("drops a deleted item unless edited here later", () => {
    assert.equal(mergeItem(item(), item({ deleted: true, updatedAt: "2026-12-16T11:00:00Z" })), null);
    assert.equal(mergeItem(undefined, item({ deleted: true })), null);
    assert.ok(mergeItem(item({ updatedAt: "2026-12-16T12:00:00Z" }), item({ deleted: true, updatedAt: "2026-12-16T11:00:00Z" })));
  });

  it("normalises term labels for keys", () => {
    assert.equal(labelKey("  Chest   Pain "), "chest pain");
  });
});
