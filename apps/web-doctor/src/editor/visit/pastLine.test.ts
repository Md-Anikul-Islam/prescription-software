import assert from "node:assert/strict";
import { test } from "node:test";
import { doseHasUnit, pastDuration } from "./pastLine.ts";

test("a past duration keeps its meaning and is never made up", () => {
  assert.equal(pastDuration(""), "");
  assert.equal(pastDuration("30 days"), "30d");
  assert.equal(pastDuration("1 month"), "1m");
  assert.equal(pastDuration("2 Weeks"), "2w");
  assert.equal(pastDuration("continue"), "continue");
  assert.equal(pastDuration("5-7 days"), "5-7 days");
});

test("a dose with its own unit", () => {
  assert.equal(doseHasUnit("1 tablet"), true);
  assert.equal(doseHasUnit("৫ মিলি"), true);
  assert.equal(doseHasUnit("1+0+1"), false);
  assert.equal(doseHasUnit("১+০+১"), false);
});
