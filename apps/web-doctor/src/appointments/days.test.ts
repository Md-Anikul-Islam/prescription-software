import { strict as assert } from "node:assert";
import { test } from "node:test";
import { addDays, clinicToday, clock, dayText, weekOf } from "./days.ts";

test("clinic day turns at midnight in Bangladesh", () => {
  assert.equal(clinicToday(Date.parse("2026-12-20T17:59:00Z")), "2026-12-20");
  assert.equal(clinicToday(Date.parse("2026-12-20T18:00:00Z")), "2026-12-21");
});

test("days and weeks cross months and years", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
  // 2026-12-21 is a Monday.
  assert.deepEqual([weekOf("2026-12-21")[0], weekOf("2026-12-21")[6]], ["2026-12-19", "2026-12-25"]);
  assert.equal(weekOf("2026-12-19")[0], "2026-12-19");
  assert.equal(weekOf("2026-12-25")[0], "2026-12-19");
});

test("clock and dayText read naturally", () => {
  assert.deepEqual(["00:05", "09:00", "12:30", "17:30"].map(clock), ["12:05 am", "9:00 am", "12:30 pm", "5:30 pm"]);
  assert.match(dayText("2026-12-21"), /Monday.* 21 December/);
});
