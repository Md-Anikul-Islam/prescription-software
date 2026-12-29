import assert from "node:assert/strict";
import { test } from "node:test";
import { periods, soFar, startOf, topDiagnoses } from "./periods";

test("weeks start on Saturday", () => {
  assert.equal(startOf("week", "2026-12-28"), "2026-12-26"); // Monday
  assert.equal(startOf("week", "2026-12-26"), "2026-12-26");
  assert.equal(startOf("week", "2026-12-25"), "2026-12-19"); // Friday
});

test("months follow each other over a year's end, oldest first", () => {
  assert.deepEqual(periods("month", "2026-02-10", 4), [
    { from: "2025-11-01", to: "2025-11-30" },
    { from: "2025-12-01", to: "2025-12-31" },
    { from: "2026-01-01", to: "2026-01-31" },
    { from: "2026-02-01", to: "2026-02-28" },
  ]);
});

test("days and weeks have no gaps", () => {
  assert.deepEqual(periods("day", "2026-03-01", 2), [{ from: "2026-02-28", to: "2026-02-28" }, { from: "2026-03-01", to: "2026-03-01" }]);
  assert.deepEqual(periods("week", "2026-12-28", 2), [{ from: "2026-12-19", to: "2026-12-25" }, { from: "2026-12-26", to: "2027-01-01" }]);
});

test("an unfinished period is compared with as many days of the one before", () => {
  assert.deepEqual(soFar("week", "2026-12-28"), { now: { from: "2026-12-26", to: "2026-12-28" }, before: { from: "2026-12-19", to: "2026-12-21" } });
  assert.deepEqual(soFar("day", "2026-12-28").before, { from: "2026-12-27", to: "2026-12-27" });
});

test("the 31st is compared with the whole of a shorter month", () => {
  assert.deepEqual(soFar("month", "2026-03-31").before, { from: "2026-02-01", to: "2026-02-28" });
});

test("diagnoses are counted once a prescription, without codes and notes", () => {
  assert.deepEqual(topDiagnoses(["Hypertension [I10]\nDiabetes (type 2)", "hypertension", null, "Diabetes\nDiabetes (left)"]), [
    { name: "Diabetes", count: 2 },
    { name: "Hypertension", count: 2 },
  ]);
});
