import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { durationOptions, durText, parseDur } from "./durations.ts";

const values = (typed: string) => durationOptions(typed, ["1d", "2w"]).map((o) => o.value);

describe("durationOptions", () => {
  it("shows the presets until something is typed", () => {
    assert.deepEqual(durationOptions("", ["1d", "2w"]).map((o) => o.label), ["1 day", "2 weeks"]);
  });
  it("offers every unit for a number, days first", () => {
    assert.deepEqual(values("3"), ["3d", "3w", "3m", "3y"]);
    assert.deepEqual(durationOptions("1", []).map((o) => o.label), ["1 day", "1 week", "1 month", "1 year"]);
  });
  it("reads units in short, in full and in Bangla", () => {
    for (const t of ["3w", "3 we", "3 Weeks", "3wk", "৩ সপ্তাহ"]) assert.deepEqual(values(t), ["3w"], t);
    assert.deepEqual(values("2 yrs"), ["2y"]);
    assert.deepEqual(values("1 day"), ["1d"]);
  });
  it("offers nothing for zero or other text", () => {
    for (const t of ["0", "childhood", "3 x", "-2"]) assert.deepEqual(values(t), [], t);
  });
});

describe("stored durations", () => {
  it("reads them back, and keeps free text", () => {
    assert.deepEqual(parseDur("6y"), { value: 6, unit: "y" });
    assert.equal(parseDur("childhood"), undefined);
    assert.equal(durText("6 y"), "6 years");
    assert.equal(durText("childhood"), "childhood");
    assert.equal(durText(undefined), "");
  });
});
