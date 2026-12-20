import { strict as assert } from "node:assert";
import { test } from "node:test";
import { clinicDay, followUpDay, isoDay } from "./follow-up";

test("clinicDay is the Bangladesh calendar day", () => {
  assert.equal(clinicDay(new Date("2026-12-16T17:59:00Z")), "2026-12-16");
  assert.equal(clinicDay(new Date("2026-12-16T18:00:00Z")), "2026-12-17");
});

test("isoDay accepts only real YYYY-MM-DD days", () => {
  assert.equal(isoDay("2026-12-23"), "2026-12-23");
  assert.equal(isoDay(" 2026-12-23 "), "2026-12-23");
  assert.equal(isoDay("2026-02-30"), null);
  assert.equal(isoDay("23/12/2026"), null);
  assert.equal(isoDay(undefined), null);
});

test("followUpDay books a date on or after the visit and not years away", () => {
  assert.equal(followUpDay("2026-12-16", "2026-12-23"), "2026-12-23");
  assert.equal(followUpDay("2026-12-16", "2026-12-16"), "2026-12-16", "same day is allowed");
  assert.equal(followUpDay("2026-12-16", "2026-12-01"), null, "past");
  assert.equal(followUpDay("2026-12-16", "2031-01-01"), null, "too far");
});

test("followUpDay takes the first real date: content before the sent field", () => {
  assert.equal(followUpDay("2026-12-16", "2026-12-30", "2026-12-23"), "2026-12-30");
  assert.equal(followUpDay("2026-12-16", "", "next week", "2026-12-23"), "2026-12-23");
  assert.equal(followUpDay("2026-12-16", undefined, undefined), null);
});
