import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addUse, HALF_LIFE_DAYS, itemHidden, itemScore, labelKey, mergeItem, movePlaces, placedScore, rankItems, type DoctorItem } from "./itemRules.ts";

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

describe("the doctor's own medicine order", () => {
  const med = (key: string, useCount: number, pos?: number, over: Partial<DoctorItem> = {}) => item({ kind: "med", key, useCount, data: { brand: key, ...(pos == null ? {} : { pos }) }, ...over });

  it("goes before use, boosts and admin pins", () => {
    const list = [med("used", 90), med("pinned", 1, undefined, { pinned: true }), med("second", 1, 1), med("first", 2, 0)];
    assert.deepEqual(rankItems(list, now).map((m) => m.key), ["first", "second", "pinned", "used"]);
    assert.ok(placedScore(med("a", 0, 5000)) > 1000 + 90 * 10);
    assert.equal(placedScore(med("a", 9)), 0);
  });

  it("numbers only what is needed when one is moved", () => {
    const list = ["a", "b", "c", "d"].map((k) => med(k, 1));
    assert.deepEqual(movePlaces(list, 2, 0).map((m) => [m.it.key, m.pos]), [["c", 0], ["a", 1], ["b", 2]]);
  });

  it("keeps the places already given below the moved one", () => {
    const list = [med("a", 1, 0), med("b", 1, 1), med("c", 1, 2), med("d", 1)];
    assert.deepEqual(movePlaces(list, 1, 0).map((m) => [m.it.key, m.pos]), [["b", 0], ["a", 1]]);
  });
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

  it("always takes admin pin / boost from the server, even when the local edit wins", () => {
    const m = mergeItem(item({ updatedAt: "2026-12-16T12:00:00Z", pinned: false }), item({ pinned: true, adminAdjust: 10 }));
    assert.equal(m?.pinned, true);
    assert.equal(m?.adminAdjust, 10);
    const cleared = mergeItem(item({ pinned: true, adminAdjust: 10 }), item({ updatedAt: "2026-12-16T11:00:00Z" }));
    assert.equal(cleared?.pinned, false);
    assert.equal(cleared?.adminAdjust, 0);
  });
});

describe("admin pin / boost (M-05)", () => {
  it("adds the admin boost to the decayed use", () => {
    assert.equal(itemScore({ useCount: 2, lastUsedAt: ago(0), adminAdjust: 5 }, now), 7);
    assert.equal(itemScore({ useCount: 0, lastUsedAt: null, adminAdjust: 5 }, now), 5);
  });

  it("puts pins first, then boosted items above more-used ones", () => {
    const a = item({ key: "cc|a", useCount: 20 });
    const b = item({ key: "cc|b", useCount: 1, pinned: true });
    const c = item({ key: "cc|c", useCount: 3, adminAdjust: 25 });
    assert.deepEqual(rankItems([a, b, c], now).map((x) => x.key), ["cc|b", "cc|c", "cc|a"]);
  });

  it("drops an item lowered to nothing, but not a pinned one", () => {
    const low = item({ key: "cc|low", useCount: 2, adminAdjust: -5 });
    assert.equal(itemHidden(low, now), true);
    assert.equal(itemHidden({ ...low, pinned: true }, now), false);
    assert.equal(itemHidden(item({ useCount: 10, adminAdjust: -5 }), now), false);
    assert.deepEqual(rankItems([low, item()], now).map((x) => x.key), ["cc|fever"]);
  });
});
