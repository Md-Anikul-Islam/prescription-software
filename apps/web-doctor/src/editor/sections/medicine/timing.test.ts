import assert from "node:assert/strict";
import { test } from "node:test";
import { timingBn, timingFromWords, toggleTiming } from "./timing.ts";

test("several When choices, shown with commas", () => {
  const t = toggleTiming(toggleTiming("after_food", "bedtime"), "prn");
  assert.equal(t, "after_food,bedtime,prn");
  assert.equal(timingBn(t), "খাবার পরে, ঘুমানোর আগে, প্রয়োজনে");
  assert.equal(toggleTiming(t, "bedtime"), "after_food,prn");
  assert.equal(toggleTiming("after_food", "after_food"), "");
});

test("a food choice replaces the other, and keeps the rest", () => {
  assert.equal(toggleTiming("after_food,bedtime", "before_food"), "before_food,bedtime");
  assert.equal(toggleTiming("bedtime", "before_food"), "before_food,bedtime");
});

test("older words read back, unknown ones kept", () => {
  assert.equal(timingFromWords("খাবার পরে, Bedtime"), "after_food,bedtime");
  assert.equal(timingFromWords("OD night"), "OD night");
  assert.equal(timingBn("OD night"), "OD night");
  assert.equal(timingFromWords(""), "");
});
