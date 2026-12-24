import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addUse, higherScore, scoreNow, type Score } from "./item-score";

const day = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000);
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const none: Score = { score: 0, scoreAt: null };

describe("doctor item score", () => {
  it("adds one per use and halves every 60 days", () => {
    const s = addUse(addUse(none, day(0)), day(0));
    near(s.score, 2);
    near(scoreNow(s, day(60)), 1);
    near(addUse(s, day(60)).score, 2);
  });

  it("does not bring an old habit back with one use", () => {
    const old: Score = { score: 100, scoreAt: day(0) };
    const again = addUse(old, day(365));
    assert.ok(again.score < 3);
  });

  it("gives the same total when an offline use arrives late", () => {
    const inOrder = addUse(addUse(none, day(1)), day(30));
    const late = addUse(addUse(none, day(30)), day(1));
    near(inOrder.score, late.score);
    assert.deepEqual(inOrder.scoreAt, late.scoreAt);
  });

  it("compares scores at the same moment", () => {
    const old: Score = { score: 10, scoreAt: day(0) };
    const recent: Score = { score: 4, scoreAt: day(360) };
    assert.equal(higherScore(old, recent), recent);
    assert.equal(higherScore(none, old), old);
  });
});
