import { strict as assert } from "node:assert";
import { test } from "node:test";
import { assertCollection, changeDue, invoiceNo, periodBounds, todayIso, weekStart } from "./visit-fees-math";

test("changeDue subtracts the visit fee from cash received", () => {
  assert.equal(changeDue(800, 1000), 200);
  assert.equal(changeDue(800, 800), 0);
});

test("assertCollection rejects short payment and fractions", () => {
  assert.deepEqual(assertCollection(500, 500), { feeBdt: 500, tenderedBdt: 500, changeBdt: 0 });
  assert.throws(() => assertCollection(800, 700), /less than the visit fee/);
  assert.throws(() => assertCollection(800.5, 900), /whole taka/);
});

test("periodBounds covers day, Monday week, month, and year", () => {
  assert.deepEqual(periodBounds("day", "2026-12-21"), { from: "2026-12-21", to: "2026-12-21" });
  assert.equal(weekStart("2026-12-21"), "2026-12-21");
  assert.deepEqual(periodBounds("week", "2026-12-23"), { from: "2026-12-21", to: "2026-12-27" });
  assert.deepEqual(periodBounds("month", "2026-12-21"), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(periodBounds("year", "2026-12-21"), { from: "2026-01-01", to: "2026-12-31" });
});

test("invoiceNo is unique-looking and padded", () => {
  assert.equal(invoiceNo(7, "2026-12-21", "abcd1234-xxxx"), "VF-20261221-ABCD-0007");
});

test("todayIso is the Bangladesh clinic day", () => {
  assert.equal(todayIso(new Date("2026-12-16T17:59:00Z")), "2026-12-16");
  assert.equal(todayIso(new Date("2026-12-16T18:00:00Z")), "2026-12-17");
});
