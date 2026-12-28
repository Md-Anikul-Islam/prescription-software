import assert from "node:assert/strict";
import { test } from "node:test";
import { change, niceMax, periodLabel } from "./labels.ts";

test("periods read as a person says them", () => {
  assert.equal(periodLabel("day", "2026-12-28", "2026-12-28"), "28 Dec");
  assert.equal(periodLabel("week", "2026-12-19", "2026-12-25"), "19–25 Dec");
  assert.equal(periodLabel("week", "2026-12-26", "2027-01-01"), "26 Dec – 1 Jan");
  assert.equal(periodLabel("month", "2026-12-01", "2026-12-31"), "Dec 2026");
});

test("comparison and scale", () => {
  assert.deepEqual([change(5, 2), change(2, 5), change(2, 2)], ["3 more than", "3 fewer than", "same as"]);
  assert.deepEqual([[], [3], [7], [41], [100], [101]].map(niceMax), [4, 4, 8, 50, 100, 200]);
});
