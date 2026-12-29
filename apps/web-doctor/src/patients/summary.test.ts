import assert from "node:assert/strict";
import { test } from "node:test";
import { numberIn, summaryDays, testGrid } from "./summary.ts";
import type { LabRow } from "./timeline.ts";

const lab = (at: string, name: string, value: string, unit = "%", flag: LabRow["flag"] = ""): LabRow => ({ id: at + name, at, name, value, unit, flag, note: "", fromPrescription: false });

test("one row per date, newest first, without repeats", () => {
  const v = (day: string, dx: string[]) => ({ day, complaints: ["Fever"], diagnoses: dx, investigations: [] });
  assert.deepEqual(summaryDays([v("2026-12-01", ["Flu"]), v("2026-12-10", ["HTN"]), v("2026-12-10", ["htn", "DM", " "])]), [
    { day: "2026-12-10", complaints: ["Fever"], diagnoses: ["HTN", "DM"], investigations: [] },
    { day: "2026-12-01", complaints: ["Fever"], diagnoses: ["Flu"], investigations: [] },
  ]);
});

test("only plain numbers make a trend", () => {
  assert.deepEqual(["7.8", "1,200", "1,50,000", "< 0.5", "120/80", "Positive", ""].map(numberIn), [7.8, 1200, 150000, 0.5, null, null, null]);
});

test("tests by date, with points oldest first and only in the latest unit", () => {
  const g = testGrid(
    [lab("2026-12-10", "HbA1c", "6.9", "%", "high"), lab("2026-12-10", "hba1c", "9"), lab("2026-11-01", "HbA1c", "7.8", " % "), lab("2026-10-01", "HBA1C", "62", "mmol/mol"), lab("2026-11-01", "HBsAg", "Negative", "")],
    (d) => d,
  );
  assert.deepEqual(g.days, ["2026-12-10", "2026-11-01", "2026-10-01"]);
  assert.deepEqual(g.tests.map((t) => t.name), ["HbA1c", "HBsAg"]);
  assert.equal(g.tests[0].cells["2026-12-10"].value, "6.9");
  assert.deepEqual(g.tests[0].points.map((p) => p.value), [7.8, 6.9]);
  assert.deepEqual(g.tests[1].points, []);
});
