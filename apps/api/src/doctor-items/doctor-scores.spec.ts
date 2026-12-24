import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ADJUST_MAX, ADJUST_MIN, applyAction, decayedUse, effectiveScore, HALF_LIFE_DAYS, termLabelKey } from "./doctor-scores";

const DAY = 86_400_000;
const now = Date.parse("2026-12-24T00:00:00Z");
const ago = (days: number) => new Date(now - days * DAY);

describe("doctor scores (M-05)", () => {
  it("decays use the same way as the doctor client", () => {
    assert.equal(decayedUse(8, ago(0), now), 8);
    assert.equal(decayedUse(8, ago(HALF_LIFE_DAYS), now), 4);
    assert.equal(decayedUse(0, ago(0), now), 0);
  });

  it("adds the admin adjust to the decayed use", () => {
    assert.equal(effectiveScore({ useCount: 4, lastUsedAt: ago(0), adminAdjust: 10 }, now), 14);
    assert.equal(effectiveScore({ useCount: 0, lastUsedAt: null, adminAdjust: -5 }, now), -5);
  });

  it("pins, boosts, lowers and resets", () => {
    const start = { adminAdjust: 0, pinned: false };
    assert.deepEqual(applyAction(start, "pin"), { adminAdjust: 0, pinned: true });
    assert.deepEqual(applyAction({ adminAdjust: 5, pinned: true }, "unpin"), { adminAdjust: 5, pinned: false });
    assert.deepEqual(applyAction(start, "boost"), { adminAdjust: 5, pinned: false });
    assert.deepEqual(applyAction(start, "lower", 10), { adminAdjust: -10, pinned: false });
    assert.deepEqual(applyAction({ adminAdjust: 30, pinned: true }, "reset"), { adminAdjust: 0, pinned: false });
  });

  it("keeps the adjust within bounds", () => {
    assert.equal(applyAction({ adminAdjust: ADJUST_MAX, pinned: false }, "boost").adminAdjust, ADJUST_MAX);
    assert.equal(applyAction({ adminAdjust: ADJUST_MIN, pinned: false }, "lower").adminAdjust, ADJUST_MIN);
  });

  it("builds term keys the way the editor does", () => {
    assert.equal(termLabelKey("  Chest   Pain "), "chest pain");
  });
});
