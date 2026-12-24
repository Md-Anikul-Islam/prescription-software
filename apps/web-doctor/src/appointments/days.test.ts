import { strict as assert } from "node:assert";
import { test } from "node:test";
import { addDays, clinicToday, clock, dayText, monthOf, rangeOf } from "./days.ts";

test("clinic day turns at midnight in Bangladesh", () => {
  assert.equal(clinicToday(Date.parse("2026-12-20T17:59:00Z")), "2026-12-20");
  assert.equal(clinicToday(Date.parse("2026-12-20T18:00:00Z")), "2026-12-21");
});

test("days cross months and years", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
});

test("clock and dayText read naturally", () => {
  assert.deepEqual(["00:05", "09:00", "12:30", "17:30"].map(clock), ["12:05 am", "9:00 am", "12:30 pm", "5:30 pm"]);
  assert.match(dayText("2026-12-21"), /Monday.* 21 December/);
});

test("the range starts on today, keeps to after from, and stops at 92 days", () => {
  assert.deepEqual(rangeOf(null, null, "2026-12-23"), { from: "2026-12-23", to: "2026-12-23" });
  assert.deepEqual(rangeOf("2026-12-20", "2026-12-10", "2026-12-23"), { from: "2026-12-20", to: "2026-12-20" });
  assert.deepEqual(rangeOf("nonsense", "2026-12-28", "2026-12-23"), { from: "2026-12-28", to: "2026-12-28" });
  assert.equal(rangeOf("2026-01-01", "2026-12-31", "2026-12-23").to, "2026-04-02");
});

test("a month runs from its first to its last day", () => {
  assert.deepEqual(monthOf("2026-12-23"), ["2026-12-01", "2026-12-31"]);
  assert.deepEqual(monthOf("2028-02-10"), ["2028-02-01", "2028-02-29"]);
});
