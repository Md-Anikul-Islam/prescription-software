import assert from "node:assert/strict";
import { test } from "node:test";
import { doseHasUnit, linesOfOldCopy, pastDuration } from "./pastLine.ts";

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

test("a copy kept by an earlier version gives its medicines, without the details that version made up", () => {
  const med = { drugId: "line-0", brand: "Tab. Napa", generic: "Paracetamol", strength: "500 mg", dose: "1+0+1", frequency: "Once daily", durationDays: 5, instruction: "After food" };
  assert.deepEqual(linesOfOldCopy([med]), [{ brand: "Tab. Napa", generic: "Paracetamol", strength: "500 mg", dose: "1+0+1", frequency: "", duration: "", note: "After food" }]);
  assert.equal(linesOfOldCopy([{ ...med, frequency: "Every 8 hours" }])[0].frequency, "Every 8 hours");
  assert.deepEqual(linesOfOldCopy(undefined), []);
});
